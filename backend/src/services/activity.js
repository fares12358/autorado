// The boost log (every request the bot looked at) and the Activity page (runs and errors).
// The worker (phase 4) calls appendLog / appendRun / appendError; the website only reads, filters and clears.
const KEEP = { bootLogs: 500, botRuns: 200, botErrors: 200 };
const DAY = 86_400_000;

// Keeping only the newest KEEP rows: looked at every 25th write (per collection and account), ids only. Old rows are never read in full.
const writes = new Map();
async function trim(store, coll, userId) {
  const k = `${coll}:${userId}`;
  const n = (writes.get(k) || 0) + 1;
  writes.set(k, n);
  if (n % 25 !== 1) return;
  const old = await store.find(coll, { userId }, { sort: { ts: -1 }, skip: KEEP[coll], limit: 100000, fields: ['id'] });
  if (old.length) await store.delete(coll, { id: { $in: old.map((o) => o.id) } });
}
// A log write must never crash the server. An entry's own `id` (the Eldorado request id) is kept as `requestId`: it must not become the row id,
// because the same request is logged many times (that clash was a DuplicateKeyError in bootLogs).
async function add(store, coll, userId, entry) {
  try {
    const { id: requestId, ...rest } = entry;
    const row = await store.insert(coll, { ...rest, ...(requestId !== undefined ? { requestId } : {}), userId, ts: entry.ts || Date.now() });
    await trim(store, coll, userId).catch((e) => console.error(`[activity] trim ${coll} failed:`, e?.message));
    return row;
  } catch (e) {
    console.error(`[activity] could not write to ${coll}:`, e?.message || e);
    return null;
  }
}

export const appendLog = (store, userId, entry) => add(store, 'bootLogs', userId, entry);
export const appendRun = (store, userId, run) => add(store, 'botRuns', userId, run); // { start, end, mode, checks, offers, skipped, errors }
export const appendError = (store, userId, e) => add(store, 'botErrors', userId, e); // { kind, status, method, endpoint, detail, text }

const state = async (store, userId) => (await store.findOne('botState', { userId })) || null;
// The row's id is remembered, so a write is ONE call (no read first). If the row is gone, it is looked up again.
const stateIds = new WeakMap(); // store -> Map(userId -> row id)
async function setState(store, userId, patch) {
  let ids = stateIds.get(store);
  if (!ids) stateIds.set(store, (ids = new Map()));
  const known = ids.get(userId);
  if (known && (await store.update('botState', { id: known }, patch))) return;
  const s = await state(store, userId);
  if (s) { ids.set(userId, s.id); await store.update('botState', { id: s.id }, patch); }
  else ids.set(userId, (await store.insert('botState', { userId, ...patch })).id);
}

// ---- boost chats waiting for the buyer: one small row each in `pendingChats` (they used to sit inside botState and made it huge) ----
export const PENDING_MAX_MS = 1800e3; // fares: a chat the buyer has not opened within 30 minutes is given up
export const pendingDelay = (ageMs) => (ageMs < 300e3 ? 5_000 : 20_000); // looked at every 5 s in the first 5 minutes, then every 20 s
export async function putPending(store, userId, req, plan, at, patch = {}) {
  const row = await store.findOne('pendingChats', { userId, requestId: req.id });
  if (row) { await store.update('pendingChats', { id: row.id }, patch); return row.id; }
  const fresh = await store.insert('pendingChats', { userId, requestId: req.id, req: { id: req.id, buyer: req.buyer, buyerStartsChat: req.buyerStartsChat }, plan, since: at, tries: 0, nextCheckAt: at + pendingDelay(0), ...patch });
  return fresh.id;
}
export const getPending = (store, userId, requestId) => store.findOne('pendingChats', { userId, requestId });
export const dropPending = (store, userId, requestId) => store.delete('pendingChats', { userId, requestId });
export const countPending = (store, userId) => store.count('pendingChats', { userId });
export const duePending = (store, userId, at, limit) => store.find('pendingChats', { userId, nextCheckAt: { $lte: at } }, { sort: { nextCheckAt: 1 }, limit });
export const expirePending = (store, userId, at) => store.delete('pendingChats', { userId, since: { $lt: at - PENDING_MAX_MS } });
export const touchPending = (store, id, patch) => store.update('pendingChats', { id }, patch);
// Old versions kept the waiting chats inside botState. Move the young ones over, drop the rest. Returns { moved, dropped }.
export async function migratePending(store, userId, st, at) {
  const old = st && st.pendingChats;
  if (!old || typeof old !== 'object') return { moved: 0, dropped: 0 };
  let moved = 0, dropped = 0;
  for (const [id, w] of Object.entries(old)) {
    if (at - (w.since || 0) > PENDING_MAX_MS) { dropped += 1; continue; }
    try { await store.insert('pendingChats', { userId, requestId: id, req: w.req, plan: w.plan, since: w.since || at, tries: w.tries || 0, nextCheckAt: Math.max(w.retryAt || 0, at) }); moved += 1; } catch { /* already moved */ }
  }
  await setState(store, userId, { pendingChats: null });
  return { moved, dropped };
}

// ---- boost log ----
export const statusOf = (l) => (l.kind === 'request' ? (l.action === 'offer' ? 'offer' : 'skip') : l.kind === 'error' ? 'error' : 'other');
const haystack = (l) => [l.buyer, l.category, l.gameName, l.game, l.outcome, l.text, l.message, (l.reasons || []).join(' '), Object.values(l.fields || {}).join(' '), l.price, l.delivery].join(' ').toLowerCase();
const RANGE = { '1h': 3_600_000, '24h': DAY, '7d': 7 * DAY };

export async function listLogs(store, userId, q = {}) {
  const all = await store.find('bootLogs', { userId }, { sort: { ts: -1 } });
  const now = Date.now();
  const from = q.range === 'custom' ? (Number(q.from) || -Infinity) : RANGE[q.range] ? now - RANGE[q.range] : -Infinity;
  const to = q.range === 'custom' ? (Number(q.to) || Infinity) : Infinity;
  const text = String(q.q || '').trim().toLowerCase();
  const base = (l) => (!q.game || String(l.game ?? '') === String(q.game)) && (!q.cat || (l.category || '') === q.cat) && l.ts >= from && l.ts <= to && (!text || haystack(l).includes(text));
  const baseRows = all.filter(base);
  const wanted = new Set(String(q.status || 'offer,skip,error,other').split(','));
  const rows = baseRows.filter((l) => wanted.has(statusOf(l)));
  const counts = { offer: 0, skip: 0, error: 0, other: 0 };
  baseRows.forEach((l) => { counts[statusOf(l)] += 1; });
  const size = [10, 25, 50, 100].includes(Number(q.size)) ? Number(q.size) : 25;
  const page = Math.max(1, Number(q.page) || 1);
  const games = [...new Map(all.filter((l) => l.game != null && l.game !== '').map((l) => [String(l.game), l.gameName || ''])).entries()].map(([id, name]) => ({ id, name }));
  const categories = [...new Set(all.filter((l) => l.category && (!q.game || String(l.game) === String(q.game))).map((l) => l.category))];
  return { total: all.length, matched: rows.length, counts, games, categories, page, size, entries: rows.slice((page - 1) * size, page * size) };
}
export const clearLogs = (store, userId) => store.delete('bootLogs', { userId });
// Going Live again after Off: what arrived meanwhile is marked as seen, not answered (the worker reads this flag).
export const markNeedBaseline = (store, userId) => setState(store, userId, { needBaseline: true });
export const getState = state;
export const patchState = setState;

// "Reset starting point": the bot forgets which requests it has seen (the worker reads this).
export const resetStart = (store, userId) => setState(store, userId, { seen: [], seenResetAt: Date.now(), needBaseline: true });

// ---- Activity page: runs and errors (rate limits and blocks from Eldorado are errors too) ----
const LIMIT_KIND = { 429: 'rate-limit', 403: 'forbidden' };
export async function listActivity(store, userId, q = {}) {
  const st = await state(store, userId);
  const since = (st && st.activityClearedAt) || 0;
  const [runs, errs, limits] = await Promise.all([
    store.find('botRuns', { userId }, { sort: { ts: -1 } }),
    store.find('botErrors', { userId }, { sort: { ts: -1 } }),
    store.find('limitEvents', { userId }, { sort: { at: -1 }, limit: 200 }),
  ]);
  const rows = [
    ...runs.map((r) => ({ type: 'run', ts: r.end || r.ts, from: r.start, mode: r.mode, checks: r.checks || 0, offers: r.offers || 0, skipped: r.skipped || 0, errors: r.errors || 0 })),
    ...errs.map((e) => ({ type: 'error', ts: e.ts, kind: e.kind, status: e.status || null, method: e.method || '', endpoint: e.endpoint || '', text: e.text || '', detail: e.detail || '' })),
    ...limits.map((e) => ({ type: 'error', ts: new Date(e.at).getTime(), kind: LIMIT_KIND[e.status] || 'http', status: e.status, endpoint: e.endpoint, section: e.section, text: e.waitedS ? `Waited ${e.waitedS} s` : '' })),
  ].filter((x) => x.ts > since).sort((a, b) => b.ts - a.ts);

  const now = Date.now();
  const lo = RANGE[q.range] ? now - RANGE[q.range] : -Infinity;
  const text = String(q.q || '').trim().toLowerCase();
  const inRange = (x) => x.ts >= lo && (!text || JSON.stringify(x).toLowerCase().includes(text));
  const base = rows.filter(inRange);
  const list = base.filter((x) => !q.type || q.type === 'all' || x.type === q.type);
  const size = [10, 25, 50, 100].includes(Number(q.size)) ? Number(q.size) : 25;
  const page = Math.max(1, Number(q.page) || 1);
  const day = rows.filter((x) => x.ts >= now - DAY);
  return {
    counts: { all: base.length, run: base.filter((x) => x.type === 'run').length, error: base.filter((x) => x.type === 'error').length },
    last24h: { runs: day.filter((x) => x.type === 'run').length, errors: day.filter((x) => x.type === 'error').length },
    total: all(rows), matched: list.length, page, size, entries: list.slice((page - 1) * size, page * size),
  };
}
const all = (rows) => rows.length;
export const clearActivity = (store, userId) => setState(store, userId, { activityClearedAt: Date.now() });

// ---- numbers for Home and for the admin "Bots" page ----
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

export async function botStatus(store, userId, now = Date.now()) {
  const st = (await state(store, userId)) || {};
  // Only the few fields the numbers need (a full log row carries the whole request and price breakdown).
  const logs = (await store.find('bootLogs', { userId, ts: { $gte: now - DAY } }, { sort: { ts: -1 }, limit: 600, fields: ['ts', 'kind', 'action', 'outcome', 'gameName', 'game', 'category', 'buyer', 'price', 'delivery'] }));
  const today = logs.filter((l) => l.ts >= startOfDay(now) && l.kind === 'request');
  const sent = (l) => String(l.outcome || '').startsWith('SENT');
  return {
    lastCheckAt: st.lastCheckAt || null,
    backoffUntil: st.backoffUntil && st.backoffUntil > now ? st.backoffUntil : null,
    waitingChats: await countPending(store, userId),
    today: { requests: today.length, offers: today.filter(sent).length, skipped: today.filter((l) => l.action !== 'offer').length, errors: logs.filter((l) => l.kind === 'error' && l.ts >= startOfDay(now)).length },
    recent: logs.filter((l) => l.kind === 'request' && sent(l)).slice(0, 5).map((l) => ({ ts: l.ts, game: l.gameName || l.game, category: l.category, buyer: l.buyer, price: l.price, delivery: l.delivery })),
  };
}

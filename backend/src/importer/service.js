// Item importer for one account at a time: copy another seller's public items and publish them to this account.
// The reading, checking, queue and 20 s spacing are the extension's own code (core/src/importer-engine.js and importer-bg.js, unchanged).
// This file gives that code a storage (collection importData), the admin's permissions, and one way to reach Eldorado:
// plain calls with the account's seller token. Pictures: only ones already on Eldorado (a copy of the source offer's picture), no upload.
import { createRequire } from 'node:module';
import { decryptJson } from '../lib/secrets.js';
import { bad, HttpError } from '../lib/http.js';
import { accessState } from '../services/defaults.js';
import { gameAllowed, sectionAllowed } from '../services/permissions.js';
import { notifyText } from '../services/alerts.js';
import { ALL_GAMES } from '../services/games.js';

const require = createRequire(import.meta.url);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// Only these Eldorado paths may be called from here (same list as the extension's page helper).
const ALLOWED = /^\/api\/(authentication\/seller\/token$|v1\/item-management\/(me\/)?offers|files\/me\/Offer$|users\/[^/?#]+\/publicByUsername$|library(\?locale=en-US|\/\d+\/CustomItem(\/attributes)?\?locale=en-US)$)/;

let loaded = null;
function loadCode() {
  if (loaded) return loaded;
  const I = require('../../core/src/importer-engine.js');
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'self'), prev = globalThis.self;
  globalThis.self = globalThis; globalThis.EldoImport = I;
  try { require('../../core/src/importer-bg.js'); loaded = { I, B: globalThis.EldoImportBg }; }
  finally { delete globalThis.EldoImport; delete globalThis.EldoImportBg; if (had) globalThis.self = prev; else delete globalThis.self; }
  return loaded;
}

export function createImporterService(ctx, { fetchImpl, fetchGiven = !!fetchImpl, now = () => Date.now(), sleep, gapMs, readGapMs } = {}) {
  const { store, ring, cfg } = ctx;
  const { I, B } = loadCode();
  // The extension code only knew 8 games (I.GAMES, also used by I.gameAllowed). The list is an ordinary object, so every game of the
  // service's own list (data/games.json, importer flag) is added to it here; the admin's per-account game list decides who may use which.
  const CORE_GAMES = Object.keys(I.GAMES);
  for (const g of ALL_GAMES) if (g.importer && !I.GAMES[g.id]) I.GAMES[g.id] = g.name;
  const doFetch = fetchImpl || ((...a) => fetch(...a));
  const runtimes = new Map();

  async function rt(userId) {
    let r = runtimes.get(userId);
    if (r) return r;
    const row = await store.findOne('importData', { userId });
    r = { data: clone(row?.data) || {}, saving: Promise.resolve(), hasRow: !!row, bot: null, token: null, tokenExp: 0 };
    runtimes.set(userId, r);
    return r;
  }
  const queuedOf = (data) => { const q = data?.importQueue; return !!(q && !q.paused && (q.rows || []).some((x) => x.status === 'queued')); }; // the scheduler reads only this
  const persist = (userId, r) => {
    r.saving = r.saving.then(async () => {
      const queued = queuedOf(r.data);
      if (r.hasRow) await store.update('importData', { userId }, { data: r.data, queued });
      else { await store.insert('importData', { userId, data: r.data, queued }); r.hasRow = true; }
    }).catch((e) => console.error('[importer] save failed:', e?.message));
    return r.saving;
  };
  async function lockReason(user) {
    if (!user || user.status !== 'active') return 'the account is not active';
    if (accessState(user) === 'expired') return 'the access (trial or subscription) ended';
    const c = await store.findOne('credentials', { userId: user.id });
    if (!c || c.status !== 'ok') return 'there are no working Eldorado keys';
    return null;
  }
  async function token(userId, r) {
    if (r.token && now() < r.tokenExp - 60e3) return r.token;
    const c = await store.findOne('credentials', { userId });
    if (!c || c.status !== 'ok') throw new Error('Save your Eldorado keys first.');
    const k = decryptJson(ring, c.enc);
    const res = await doFetch(`${cfg.eldoradoBase}/api/authentication/seller/token`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ clientId: k.clientId, clientSecret: k.clientSecret }) });
    const j = JSON.parse((await res.text()) || '{}');
    if (!j.accessToken) throw Object.assign(new Error(`Eldorado refused the keys (${res.status}).`), { code: 'AUTH' });
    r.token = j.accessToken; r.tokenExp = now() + (Number(j.expiresIn) || 900) * 1000;
    return r.token;
  }

  // Real progress of a shop read: the page number and total pages of the seller's list, game by game (0 to 70 percent; the rest is reading the choices).
  function noteReadPage(r, path, text) {
    const m = /\/item-management\/offers\?userId=.*?&gameId=(\d+)&pageIndex=(\d+)/.exec(path);
    if (!m) return;
    let total = 1; try { total = Math.max(1, Number(JSON.parse(text).totalPages) || 1); } catch { /* keep 1 */ }
    const games = r.progress.games, gi = Math.max(0, games.indexOf(m[1])), frac = (gi + Math.min(1, Number(m[2]) / total)) / Math.max(1, games.length);
    r.progress = { ...r.progress, pct: Math.max(r.progress.pct, Math.round(frac * 70)), text: `Reading the items of ${I.GAMES[m[1]] || 'the shop'}: page ${m[2]} of ${total}` };
  }

  async function bot(userId) {
    if (!fetchGiven && cfg.eldoradoMode !== 'real') throw new HttpError(503, 'eldorado_off', 'Eldorado calls are switched off on this server');
    const r = await rt(userId);
    if (r.bot) return r.bot;
    const user = () => store.findOne('users', { id: userId });
    const storage = {
      get: async (keys) => { const out = {}; for (const k of Array.isArray(keys) ? keys : [keys]) if (k in r.data) out[k] = clone(r.data[k]); return out; },
      set: async (obj) => {
        for (const [k, v] of Object.entries(obj)) r.data[k] = clone(v);
        // "Reading the choices of each item… 5 of 40" is the second part of a read: 70 to 100 percent.
        const m = r.progress && obj.importBusy && /(\d+) of (\d+)/.exec(String(obj.importBusy.text || ''));
        if (m && Number(m[2]) > 0) r.progress = { ...r.progress, pct: Math.round(70 + 30 * (Number(m[1]) / Number(m[2]))), text: obj.importBusy.text };
        await persist(userId, r);
      },
    };
    // The extension's "page" call: { type:'itemsFetch', method, path, headers, body } -> { status, text }
    const send = async (m) => {
      if (m.type === 'importImage') { // one picture of the person's own: POST /api/files/me/Offer (multipart, field "image"), seller token
        try {
          const mt = String(m.mime || '').toLowerCase(), b64 = String(m.dataUrl || '').split(',')[1] || '';
          if (!/^image\/(png|jpe?g|webp)$/.test(mt) || !b64) return { status: 0, text: '', error: 'Choose a PNG, JPG or WebP picture.' };
          const bytes = Buffer.from(b64, 'base64');
          if (bytes.length > 2_000_000) return { status: 0, text: '', error: 'The picture is bigger than 2 MB.' };
          const form = new FormData(); form.append('image', new Blob([bytes], { type: mt }), String(m.name || 'image').replace(/[^\w.\-]/g, '_').slice(0, 80));
          const res = await doFetch(`${cfg.eldoradoBase}/api/files/me/Offer`, { method: 'POST', headers: { Accept: 'application/json', Authorization: `Bearer ${await token(userId, r)}` }, body: form });
          if (res.status === 401) r.token = null;
          return { status: res.status, text: await res.text().catch(() => '') };
        } catch (e) { return { status: 0, text: '', error: String(e?.message || e) }; }
      }
      if (r.job && r.job.status === 'running' && r.job.cancel) return { status: 0, text: '', error: 'Cancelled' }; // a cancelled read makes no more calls
      const method = String(m.method || 'GET').toUpperCase(), path = String(m.path || '');
      if (m.type !== 'itemsFetch' || !['GET', 'POST'].includes(method) || !ALLOWED.test(path) || path.includes('..')) return { status: 0, text: '', error: 'This call is not allowed.' };
      try {
        const headers = { ...(m.headers || {}), Authorization: `Bearer ${await token(userId, r)}` };
        const res = await doFetch(cfg.eldoradoBase + path, { method, headers, body: m.body });
        const text = await res.text().catch(() => '');
        if (res.status === 401) r.token = null;
        if (r.progress && method === 'GET') noteReadPage(r, path, text);
        return { status: res.status, text };
      } catch (e) { return { status: 0, text: '', error: String(e?.message || e) }; }
    };
    r.bot = B.make({
      storage, send, now, sleep, gapMs, readGapMs,
      getSettings: async () => { const why = await lockReason(await user()); return why ? { lockedReason: why, lockedMessage: why } : {}; },
      permission: async () => {
        const u = await user();
        return { enabled: !!u && sectionAllowed(u, 'importer'), perDay: Math.min(1000, Math.max(1, Number(u?.permissions?.importerPerDay) || 100)), games: (id) => !!u && gameAllowed(u, id, 'importer') && (!r.only || r.only.has(String(id))) };
      },
      notify: (title, text) => { notifyText(ctx, userId, `${title}: ${text}`).catch(() => {}); },
    });
    r.bot.loop().catch(() => {});
    return r.bot;
  }

  // The games a seller has items in (one pass over the shop without a game). If it cannot be read, only the 8 games the extension knew are tried.
  async function sellerGames(userId, r, sp) {
    const fallback = new Set(CORE_GAMES);
    try {
      const get = async (path) => {
        const res = await doFetch(cfg.eldoradoBase + path, { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${await token(userId, r)}` } });
        if (res.status === 401) r.token = null;
        return res.ok ? JSON.parse(await res.text()) : null;
      };
      const seller = await get('/api/users/' + encodeURIComponent(sp.username) + '/publicByUsername');
      if (!seller || !seller.id) return fallback;
      const found = new Set();
      for (let page = 1; page <= 60; page++) {
        const j = await get('/api/v1/item-management/offers?userId=' + encodeURIComponent(seller.id) + '&category=CustomItem&pageIndex=' + page + '&pageSize=50');
        if (!j) return found.size ? found : fallback;
        for (const x of j.results || []) { const g = (x.offer || x).gameId; if (g != null) found.add(String(g)); }
        r.progress = { ...r.progress, text: `Finding the games of this seller (page ${page} of ${j.totalPages || 1})…` };
        if (!j.totalPages || page >= j.totalPages) break;
        await (sleep || ((ms) => new Promise((x) => setTimeout(x, ms))))(readGapMs ?? 300);
      }
      return found;
    } catch { return fallback; }
  }

  // One line in the importer's Logs tab (the same list the publishing code writes to), newest first, last 200.
  async function addLog(userId, kind, msg) {
    const r = await rt(userId);
    r.data.importLog = [{ ts: now(), kind, msg: String(msg).slice(0, 300) }, ...(r.data.importLog || [])].slice(0, 200);
    await persist(userId, r);
  }

  const call = async (userId, type, extra = {}) => (await bot(userId)).handle({ type: `import:${type}`, ...extra });
  async function wakeAll() { // the scheduler: continue queues that rested (the extension used an alarm every minute)
    for (let row of await store.find('importData', {}, { limit: 100000, fields: ['userId', 'queued'] })) {
      if (row.queued === undefined) { // saved before the summary existed
        const full = await store.findOne('importData', { userId: row.userId });
        if (!full) continue;
        row = { userId: full.userId, queued: queuedOf(full.data) };
        await store.update('importData', { userId: row.userId }, { queued: row.queued });
      }
      if (row.queued) { try { await (await bot(row.userId)).onAlarm(); } catch { /* one account must not stop the others */ } }
    }
  }
  const api = {
    I, call, wakeAll,
    bad,
    state: (u) => call(u, 'state'),
    read: async (u, url, opt = {}) => {
      const r = await rt(u), user = await store.findOne('users', { id: u }), sp = I.parseShopUrl(String(url || ''));
      r.progress = { pct: 0, text: 'Reading the seller shop…', games: [], at: now() };
      try {
        // A link without a game: find out which games the seller has items in first, so only those are read (not all games).
        r.only = null;
        if (sp && !sp.gameId) r.only = await sellerGames(u, r, sp);
        const games = sp && sp.gameId ? [String(sp.gameId)] : Object.keys(I.GAMES).filter((g) => user && gameAllowed(user, g, 'importer') && (!r.only || r.only.has(g)));
        r.progress = { ...r.progress, games };
        return await call(u, 'read', { url: String(url || '') });
      } finally { if (!opt.keepProgress) r.progress = null; r.only = null; }
    },
    // Reading a big shop takes minutes, longer than a browser or proxy waits for one answer. So the page only STARTS the read; the server keeps
    // working on it by itself (also while the page is closed or refreshed) and the page asks how far it is and fetches the finished list.
    startRead: async (u, url) => {
      const r = await rt(u);
      if (r.job && r.job.status === 'running') return { ok: true, running: true };
      const job = { status: 'running', url: String(url || ''), at: now() };
      r.job = job;
      r.progress = { pct: 0, text: 'Reading the seller shop…', games: [], at: now() };
      await addLog(u, 'read', `Read started: ${job.url.slice(0, 120)}`);
      (async () => {
        try {
          const out = await api.read(u, url, { keepProgress: true });
          if (job.cancel) { r.job = { ...job, status: 'cancelled' }; await addLog(u, 'cancel', 'Read cancelled by you. Nothing was added.'); return; }
          if (!out || out.ok === false) { r.job = { ...job, status: 'error', message: (out && out.message) || 'It did not work.' }; await addLog(u, 'error', `Read failed: ${(out && out.message) || 'It did not work.'}`); return; }
          r.progress = { ...r.progress, pct: 97, text: 'Checking the items against your store…' };
          const prep = await api.prepare(u, { rows: out.rows, checkStore: true });
          if (job.cancel) { r.job = { ...job, status: 'cancelled' }; await addLog(u, 'cancel', 'Read cancelled by you. Nothing was added.'); return; }
          if (!prep || prep.ok === false) { r.job = { ...job, status: 'error', message: (prep && prep.message) || 'It did not work.' }; await addLog(u, 'error', `Read failed: ${(prep && prep.message) || 'It did not work.'}`); return; }
          r.job = { ...job, status: 'done', at: now(), result: { ok: true, seller: out.seller, games: out.games, note: out.note, ...prep } };
          await addLog(u, 'read', `Read finished: ${prep.rows.length} items from ${out.seller?.name || 'the shop'}.`);
        } catch (e) {
          r.job = job.cancel ? { ...job, status: 'cancelled' } : { ...job, status: 'error', message: e?.message || 'It did not work.', code: e?.code };
          await addLog(u, job.cancel ? 'cancel' : 'error', job.cancel ? 'Read cancelled by you. Nothing was added.' : `Read failed: ${e?.message || 'It did not work.'}`).catch(() => {});
        }
        finally { r.progress = null; r.only = null; }
      })();
      return { ok: true, started: true };
    },
    // { reading, pct, text } while working; { done: true } or { error } when it ended; the list itself comes from readResult.
    progress: async (u) => {
      const r = await rt(u), p = r.progress;
      if (r.job && r.job.status === 'done') return { reading: false, done: true, url: r.job.url };
      if (r.job && r.job.status === 'cancelled') return { reading: false, cancelled: true, url: r.job.url };
      if (r.job && r.job.status === 'error') return { reading: false, error: r.job.message, code: r.job.code, url: r.job.url };
      return p ? { reading: true, pct: p.pct, text: p.text, url: r.job?.url } : { reading: false };
    },
    readResult: async (u) => { const r = await rt(u); return r.job && r.job.status === 'done' ? r.job.result : { ok: false, message: 'No finished read is waiting.' }; },
    // Stop a read that is running. Nothing was added to the review list yet, so nothing is kept from it.
    cancelRead: async (u) => {
      const r = await rt(u);
      if (!r.job || r.job.status !== 'running') return { ok: true, idle: true };
      r.job.cancel = true; r.progress = { ...(r.progress || { pct: 0, games: [], at: now() }), text: 'Cancelling…' };
      return { ok: true };
    },
    clearRead: async (u) => { const r = await rt(u); if (r.job && r.job.status !== 'running') r.job = null; return { ok: true }; },
    libraries: (u, gameIds) => call(u, 'libraries', { gameIds: Array.isArray(gameIds) ? gameIds.slice(0, 20) : [] }),
    own: (u) => call(u, 'own'),
    image: (u, file) => call(u, 'image', { dataUrl: String(file?.dataUrl || ''), name: file?.name, mime: file?.mime }),
    publish: (u, rows, confirmedFirst) => call(u, 'publish', { rows: Array.isArray(rows) ? rows.slice(0, 3000) : [], confirmedFirst: !!confirmedFirst }),
    // 'cancel' = stop publishing now: items already sent stay as they are, the ones still waiting are taken out of the queue.
    control: async (u, action, id) => {
      if (action !== 'cancel') return call(u, 'control', { action, id });
      await call(u, 'control', { action: 'stop' });
      const r = await rt(u), q = r.data.importQueue;
      if (!q) return { ok: true, count: 0 };
      const keep = (q.rows || []).filter((x) => x.status !== 'queued'), count = (q.rows || []).length - keep.length;
      r.data.importQueue = { ...q, rows: keep, paused: false, stopped: '' };
      await persist(u, r);
      await addLog(u, 'cancel', `Publishing cancelled by you. ${count} waiting item${count === 1 ? '' : 's'} removed; items already sent stay.`);
      return { ok: true, count };
    },
    // Check the rows the page holds (after the user edited them): bulk edits, errors, warnings and duplicates, all with the extension's own functions.
    async prepare(u, input) {
      const rows = (Array.isArray(input.rows) ? input.rows : []).slice(0, 3000), e = input.edit || {};
      const pick = rows.filter((r) => (Array.isArray(e.ids) ? e.ids.includes(r.id) : true));
      if (e.price) I.editPrice(pick, { mode: String(e.price.mode), value: e.price.value, round: e.price.round });
      if (e.qty) I.editQty(pick, e.qty);
      if (e.delivery) I.editDelivery(pick, String(e.delivery));
      const lib = await call(u, 'libraries', { gameIds: [...new Set(rows.map((r) => String(r.gameId)))].slice(0, 20) });
      if (!lib.ok) return lib;
      // After the person edits one row the page does not read the store again: it sends back the index it got the last time.
      let index = input.index && typeof input.index === 'object' && !Array.isArray(input.index) ? input.index : {}, ownCount = null;
      if (input.checkStore !== false) { const own = await call(u, 'own'); if (!own.ok) return own; index = own.index; ownCount = own.count; }
      rows.forEach((r) => { const f = lib.forms[r.gameId]; r.errors = I.validate(r, f); r.warns = I.warnings(r, f); r.blocked = r.errors.length > 0; });
      const dups = I.markDuplicates(rows, index, { same: true });
      return { ok: true, rows, dups, ownCount, index: input.checkStore !== false ? index : undefined, forms: lib.forms };
    },
    queue: async (u) => (await rt(u)).data.importQueue || { rows: [] },
    log: async (u) => ((await rt(u)).data.importLog || []).slice(0, 200),
  };
  return api;
}

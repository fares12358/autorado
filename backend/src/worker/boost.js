// The boost engine for ONE user: look at new requests, decide with the same rules as the extension (core/), send the offer,
// open the chat and send the message. Everything that really sends goes through a "claim" first (collection offerClaims,
// unique per user and request), so a crash or a second worker can never send the same thing twice.
//
// Eldorado is reached only through `eldorado` (the client) and `talk` (TalkJS), both passed in, so tests use fakes.
import R from '../../core/src/rules.js';
import { EldoradoError } from '../eldorado/client.js';
import { sendChat, createChatPool } from '../eldorado/chat.js';
import { decryptJson } from '../lib/secrets.js';
import { DuplicateKeyError } from '../store/schema.js';
import { accessState } from '../services/defaults.js';
import { loadSettings, haltLive } from '../services/botSettings.js';
import { appendLog, appendRun, appendError, getState, patchState, PENDING_MAX_MS, pendingDelay, putPending, getPending, dropPending as dropPendingRow, duePending, expirePending, touchPending, migratePending } from '../services/activity.js';
import { changes } from '../store/changes.js';
import { notifyOffer, notifyText } from '../services/alerts.js';
import { recordLimitEvent } from '../services/limits.js';
import { readImageFile } from '../services/chatImages.js';
import { sectionAllowed, gameAllowed } from '../services/permissions.js';
import { noopTrace } from '../lib/trace.js';

const WAIT_429_MS = 60_000; // fares: on a 429 wait 60 s
const SEEN_KEEP = 100; // the list holds at most 20 active requests, so the last 100 ids are plenty
const CHECKS_PER_CYCLE = 3; // waiting chats looked at per cycle (each one is an Eldorado call)
const LAST_CHECK_EVERY_MS = 10_000; // 'last check' on the website is written at most this often
const RUN_WRITE_EVERY_MS = 30_000;
const CHAT_RETRY_MS = 2_000, CHAT_TRIES = 3; // a failed chat is tried again after 2 s
const MAX_OFFER_RETRIES = 5;
const errText = (e) => `${e?.message || e}${e?.detail ? ` (${e.detail})` : ''}`;

export function createBoostWorker(ctx, { createClient, talk, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), detailGapMs = 700 } = {}) {
  let keysKept = false;
  const { store, ring } = ctx;
  const tr = ctx.trace || noopTrace; // timing only (BOOST_TRACE), never changes what the bot does
  const short = (id) => String(id || '').slice(0, 8);
  const ageOf = (item) => { const t = Date.parse(item?.createdDate); return Number.isFinite(t) ? Date.now() - t : null; };
  const tokens = new Map(); // userId -> { token, exp }   (memory only, never stored)
  const retries = new Map(); // requestId -> offer retries after 429/403
  const inflight = new Set(); // background chat jobs
  const track = (p) => { inflight.add(p); p.finally(() => inflight.delete(p)); return p; };
  const pool = createChatPool(talk); // one warm TalkJS session per account
  const chatTokens = new Map(); // userId -> { token, exp } (the chat token lives about an hour)
  const warming = new Set();
  const tokenExp = (t) => { try { return Number(JSON.parse(Buffer.from(String(t).split('.')[1], 'base64url').toString('utf8')).exp) * 1000 || 0; } catch { return 0; } };
  async function chatTokenFor(userId, client, token) {
    const c = chatTokens.get(userId);
    if (c && c.exp > now() + 120_000) return c.token;
    const t = (await client.getChatToken(token))?.token;
    if (t) chatTokens.set(userId, { token: t, exp: tokenExp(t) || now() + 30 * 60_000 });
    return t;
  }
  // Before any request comes: get the chat token and open the TalkJS connection, so the first message does not pay for them.
  function warmChat(userId, client, token) {
    const c = chatTokens.get(userId);
    if ((c && c.exp > now() + 300_000 && pool.has(userId, c.token)) || warming.has(userId)) return;
    warming.add(userId);
    (async () => { const t = await chatTokenFor(userId, client, token); if (t) pool.warm(userId, t); })().catch(() => {}).finally(() => warming.delete(userId));
  }
  const holds = new Map(); // userId -> until when the WHOLE bot waits (429 on the list, a request or an offer)
  const chatPause = new Map(); // userId -> until when only the waiting-chat checks and chat sends rest (429 on chat calls)
  const runs = new Map(); // userId -> the open run row and its counters, written every 30 s
  const lastCheckWrite = new Map();
  const lastExpire = new Map();

  // A few rows are kept in memory for a few seconds (ctx.cacheMs, set by the server; 0 = off). The stores tell us when a collection
  // is written, so a save on the website is seen at once.
  const cacheMs = Number(ctx.cacheMs) || 0;
  const memo = new Map();
  changes.on('changed', (coll) => { if (!cacheMs) return; const p = `${coll}:`; for (const k of [...memo.keys()]) if (k.startsWith(p)) memo.delete(k); });
  async function cached(coll, userId, load) {
    if (!cacheMs) return load();
    const key = `${coll}:${userId}`, hit = memo.get(key);
    if (hit && hit.exp > Date.now()) return hit.v;
    const v = await load();
    memo.set(key, { v, exp: Date.now() + cacheMs });
    return v;
  }
  const settingsFor = async (userId) => {
    const r = await cached('userSettings', userId, () => loadSettings(store, userId));
    return cacheMs ? structuredClone(r.settings) : r.settings;
  };
  const userFor = (userId) => cached('users', userId, () => store.findOne('users', { id: userId }));

  const clientFor = (userId, section = 'boost') => createClient({
    onCall: (e) => tr.eldoCall(short(userId), e.endpoint),
    onLimit: (e) => { tr.eldoLimit(short(userId), e.endpoint, e.status); recordLimitEvent(store, { userId, section, endpoint: e.endpoint, status: e.status, retryAfter: e.retryAfter, waitedS: WAIT_429_MS / 1000 }).catch(() => {}); },
  });

  async function tokenFor(userId, client) {
    const t = tokens.get(userId);
    if (t && t.exp > now() + 60_000) return t.token;
    const row = await store.findOne('credentials', { userId });
    if (!row || row.status !== 'ok') throw new EldoradoError('rejected', 0, 'No working Eldorado keys saved');
    const keys = decryptJson(ring, row.enc);
    const { accessToken, expiresInS } = await client.getToken(keys);
    tokens.set(userId, { token: accessToken, exp: now() + expiresInS * 1000 });
    return accessToken;
  }

  const log = (userId, entry) => appendLog(store, userId, { ts: now(), ...entry });

  // ---------- who may run ----------
  // Returns a reason string when the bot must stop, or null when all is fine.
  async function stopReason(user, settings) {
    if (user.status !== 'active') return 'the account is not active';
    if (!sectionAllowed(user, 'boost')) return 'Boosting is not allowed for this account';
    if (accessState(user) === 'expired') return 'the access (trial or subscription) ended';
    const cred = await cached('credentials', user.id, () => store.findOne('credentials', { userId: user.id }, { fields: ['status'] }));
    if (!cred || cred.status !== 'ok') return 'there are no working Eldorado keys';
    if (!(await cached('stores', user.id, () => store.findOne('stores', { ownerUserId: user.id }, { fields: ['ownerUserId'] })))) return 'this account has no approved store';
    return null;
  }

  async function halt(user, why) {
    await haltLive(store, user.id);
    tokens.delete(user.id);
    await log(user.id, { kind: 'error', text: `The bot was switched Off: ${why}.` });
    await appendError(store, user.id, { kind: 'halt', text: `Off: ${why}` });
    await notifyText(ctx, user.id, `Autorado: your bot was switched Off. Reason: ${why}.`).catch(() => {});
  }

  // ---------- claims: the only way to send ----------
  async function claim(userId, requestId, extra = {}) {
    try { await store.insert('offerClaims', { userId, requestId, at: now(), status: 'sending', ...extra }); return true; }
    catch (e) { if (e instanceof DuplicateKeyError) return false; throw e; }
  }
  const settle = (userId, requestId, patch) => store.update('offerClaims', { userId, requestId }, patch);
  const release = (userId, requestId) => store.delete('offerClaims', { userId, requestId });

  async function capReached(userId, settings) {
    const hour = Number(settings.maxOffersPerHour) || 0, day = Number(settings.maxOffersPerDay) || 0;
    if (!hour && !day) return null;
    const t = now();
    const sent = (await store.find('offerClaims', { userId, status: 'sent', at: { $gte: t - 864e5 } })).map((c) => c.at);
    if (hour && sent.filter((a) => a >= t - 36e5).length >= hour) return `the limit of ${hour} offers per hour is reached`;
    if (day && sent.length >= day) return `the limit of ${day} offers per day is reached`;
    return null;
  }

  // ---------- chat ----------
  const chatNote = (userId, req, text, extra) => log(userId, { kind: 'info', id: req.id, chat: true, text: `Chat with ${req.buyer}: ${text}`, ...extra });

  const addPending = (userId, req, plan, patch = {}) => putPending(store, userId, req, plan, now(), patch);
  const dropPending = (userId, id) => dropPendingRow(store, userId, id);

  // Sends the chat for one request. conversationId null = open it first. Returns 'sent' | 'wait' | 'skipped' | 'failed'.
  const sendChatFor = (user, req, plan, conversationId) => tr.scope('chat', { req: short(req.id), opened: !conversationId }, async () => {
    const r = await sendChatForRaw(user, req, plan, conversationId);
    tr.note({ result: r });
    return r;
  });
  async function sendChatForRaw(user, req, plan, conversationId) {
    const key = `chat:${req.id}`;
    if (!(await claim(user.id, key))) { await chatNote(user.id, req, 'not sent, this request already got its chat message (or another send is running)'); await dropPending(user.id, req.id); return 'skipped'; }
    const client = clientFor(user.id, 'chat');
    tr.mark('claimed');
    let stage = 'start';
    try {
      if (plan.delaySeconds) await sleep(plan.delaySeconds * 1000);
      tr.mark('delay_done', { delayS: plan.delaySeconds || 0 });
      const settings = await settingsFor(user.id);
      tr.mark('settings');
      if (settings.mode !== 'live') { await release(user.id, key); await chatNote(user.id, req, 'not sent now, the bot is Off. It waits and sends when Live is back.'); await addPending(user.id, req, plan); return 'wait'; }
      stage = 'Eldorado token';
      const token = await tokenFor(user.id, client);
      tr.mark('token');
      let convId = conversationId;
      if (!convId) {
        stage = 'open the conversation';
        const conv = await client.createConversation(token, req.id);
        tr.mark('conversation_opened');
        convId = conv?.talkJsConversationId;
        if (!convId) throw new Error('Eldorado did not return a conversation id (the chat may not be open to sellers yet)');
      }
      stage = 'chat token';
      const chatToken = await chatTokenFor(user.id, client, token);
      tr.mark('chat_token');
      if (!chatToken) throw new Error('no chat token from Eldorado');
      let image = null;
      if (plan.image) {
        const row = (plan.imageKey && (await readImageFile(store, user.id, plan.imageKey))) || (await readImageFile(store, user.id, 'global'));
        if (row) image = { mime: row.mime, bytes: row.bytes };
        else await chatNote(user.id, req, 'no picture saved for this, sending the text only');
      }
      tr.mark('image_ready', { image: !!image });
      stage = 'TalkJS';
      const r = await sendChat(talk, { token: chatToken, conversationId: convId, text: plan.text, image, pool, key: user.id });
      tr.mark('talk_sent');
      tr.note({ talk: r.steps });
      await settle(user.id, key, { status: 'sent' });
      await dropPending(user.id, req.id);
      tr.mark('settled');
      await chatNote(user.id, req, `sent${r.imageSent ? ' (text and picture)' : ' (text)'}. Steps: ${r.steps.join(' > ')}`);
      return 'sent';
    } catch (e) {
      await release(user.id, key); // a failed send never counts as sent
      const where = e?.step || stage; // names the step only, never a key or token
      if (!(e instanceof EldoradoError) || (e.kind !== 'rate_limit' && e.kind !== 'forbidden')) chatTokens.delete(user.id);
      if (e instanceof EldoradoError && (e.kind === 'rate_limit' || e.kind === 'forbidden')) {
        chatPause.set(user.id, now() + WAIT_429_MS); // only the chat rests: new requests and offers go on
        await addPending(user.id, req, plan, { retryAt: now() + WAIT_429_MS, nextCheckAt: now() + WAIT_429_MS });
        await chatNote(user.id, req, `Eldorado limited the chat (${e.status}). The chat waits 60 s and tries again by itself (offers are not held).`);
        return 'wait';
      }
      const tries = ((await getPending(store, user.id, req.id))?.tries || 0) + 1;
      if (tries < CHAT_TRIES) {
        await addPending(user.id, req, plan, { tries, retryAt: now() + CHAT_RETRY_MS, nextCheckAt: now() + CHAT_RETRY_MS });
        await chatNote(user.id, req, `FAILED (${tries}/${CHAT_TRIES}) at step "${where}": ${errText(e)}. Trying again in 2 s.`);
      } else {
        await dropPending(user.id, req.id);
        await chatNote(user.id, req, `FAILED at step "${where}": ${errText(e)}. Gave up after ${CHAT_TRIES} tries.`);
        await appendError(store, user.id, { kind: 'chat', text: `step "${where}": ${errText(e)}` });
      }
      return 'failed';
    }
  }

  async function startChat(user, req, plan) {
    if (!plan) return;
    if (req.conversationId) return sendChatFor(user, req, plan, req.conversationId);
    if (req.buyerStartsChat === false) return sendChatFor(user, req, plan, null); // the seller may open the chat itself
    // The buyer must start the chat (or we cannot tell): do not call createConversationForSeller, wait for the buyer.
    await addPending(user.id, req, plan);
    await chatNote(user.id, req, 'chat skipped for now: the buyer starts the chat. Waiting for the buyer to open it, then the message is sent.');
  }

  // Chats waiting for the buyer to open them. At most CHECKS_PER_CYCLE per cycle, each one only when it is due (every 5 s in its first
  // 5 minutes, every 20 s after that), and given up after 30 minutes. A 429 here only pauses these checks.
  async function checkPending(user, client, token) {
    const t = now();
    if ((chatPause.get(user.id) || 0) > t) return;
    if (t - (lastExpire.get(user.id) || 0) > 60_000) {
      lastExpire.set(user.id, t);
      const n = await expirePending(store, user.id, t);
      if (n) await log(user.id, { kind: 'info', chat: true, text: `${n} waiting chat(s) given up: the buyer did not open the chat within 30 minutes.` });
    }
    const due = await duePending(store, user.id, t, CHECKS_PER_CYCLE);
    tr.note({ pending: due.length });
    for (const w of due) {
      let detail;
      try { detail = await client.getRequest(token, w.requestId); }
      catch (e) {
        if (e instanceof EldoradoError && e.kind === 'rejected') throw e; // the keys: handled by the cycle
        if (e instanceof EldoradoError && (e.kind === 'rate_limit' || e.kind === 'forbidden')) {
          chatPause.set(user.id, t + WAIT_429_MS);
          await log(user.id, { kind: 'info', text: `Eldorado limited the waiting-chat checks (${e.status}). Only those checks wait 60 s; new requests and offers go on.` });
          return;
        }
        await touchPending(store, w.id, { nextCheckAt: t + 20_000 }); // any other error: later, the cycle goes on
        continue;
      }
      const convId = detail?.sellerDetails?.talkJsConversationId;
      if (!convId && w.req.buyerStartsChat !== false) { await touchPending(store, w.id, { nextCheckAt: t + pendingDelay(t - w.since) }); continue; } // the buyer has not opened it yet
      await touchPending(store, w.id, { nextCheckAt: t + 30_000 }); // a send starts now: no second one meanwhile
      track(sendChatFor(user, w.req, w.plan, convId || null).catch(() => {}));
    }
  }

  async function backoff(userId, why) {
    holds.set(userId, now() + WAIT_429_MS);
    await patchState(store, userId, { backoffUntil: now() + WAIT_429_MS });
    await log(userId, { kind: 'info', text: `${why}. The bot waits 60 s.` });
  }

  // ---------- one request ----------
  async function handle(user, settings, item, client, token) {
    const g = settings.games?.[item.gameId];
    if (!g || !g.enabled || g.active === false) return 'ignored';
    if (!gameAllowed(user, item.gameId)) return 'ignored';
    const tb = R.testBuyerName(settings);
    if (tb && String(item.buyerUsername || '').trim().toLowerCase() !== tb.toLowerCase()) {
      await log(user.id, { kind: 'request', id: item.id, mode: 'live', game: item.gameId, gameName: g.name, category: item.boostingCategoryTitle, buyer: item.buyerUsername, action: 'skip', reasons: [`test buyer mode: skipped (buyer "${item.buyerUsername}" is not "${tb}")`], outcome: 'skipped' });
      return 'skipped';
    }
    let detail;
    try { detail = await client.getRequest(token, item.id); tr.mark('detail'); }
    catch (e) {
      if (e instanceof EldoradoError && (e.kind === 'rate_limit' || e.kind === 'forbidden')) { await backoff(user.id, `Eldorado limited the request reading (${e.status})`); return 'retry'; }
      await log(user.id, { kind: 'error', id: item.id, text: `detail fetch failed: ${errText(e)}` });
      return 'error';
    }
    const req = R.parseRequest(item, detail);
    const offer = R.computeOffer(req, settings);
    tr.mark('computed');
    const entry = { kind: 'request', id: req.id, mode: 'live', game: req.gameId, gameName: g.name, category: req.categoryTitle, buyer: req.buyer, fields: req.fields, action: offer.action, reasons: offer.reasons, price: offer.price, delivery: offer.delivery?.label, message: offer.message, breakdown: offer.breakdown, outcome: '' };
    if (offer.action !== 'offer') { entry.outcome = 'skipped'; await log(user.id, entry); tr.mark('skip_logged'); return 'skipped'; }
    const payload = R.buildOfferPayload(req, offer);
    entry.payload = payload;
    const plan = R.chatPlan(req, offer, settings);
    if (!plan) entry.chatOutcome = 'no chat: the Chat switch is off for this category (or its text and picture are both empty)';

    // ---- guards, in this order, right before sending ----
    const fresh = { settings: await settingsFor(user.id) };
    if (fresh.settings.mode !== 'live') { entry.outcome = 'not sent: the bot was switched Off'; await log(user.id, entry); return 'skipped'; }
    tr.mark('fresh_settings');
    const cap = await capReached(user.id, settings);
    if (cap) { entry.outcome = `not sent: ${cap}`; await log(user.id, entry); return 'skipped'; }
    if (!(await claim(user.id, req.id))) { entry.outcome = 'not sent: this request already got an offer from the bot'; await log(user.id, entry); return 'skipped'; }
    tr.mark('claimed');
    try {
      const res = await client.createOffer(token, payload.body.details);
      tr.mark('offer_sent', { ageMs: ageOf(item) });
      track(startChat(user, req, plan).catch((e) => log(user.id, { kind: 'error', id: req.id, text: `chat failed: ${errText(e)}` }))); // the chat starts at once, in parallel with the bookkeeping and the alert
      tr.mark('chat_started');
      await settle(user.id, req.id, { status: 'sent', offerId: res?.id ?? null, sentAt: now() });
      tr.mark('settled');
      entry.outcome = `SENT${res?.id ? ` (offer ${res.id})` : ''}`;
      await log(user.id, entry);
      tr.mark('logged');
      const dv = detail?.boostingRequestDetails?.descriptionValues || [];
      notifyOffer(ctx, user.id, {
        game: req.gameName || g.name, request: req.categoryTitle, price: offer.price, delivery: offer.delivery?.label, message: offer.message, buyer: req.buyer,
        link: `https://www.eldorado.gg/boosting-request/${req.id}`, details: dv.map((v) => [v.label, v.value]),
      }).catch(() => {});
      tr.mark('alert_started');
      return 'offer';
    } catch (e) {
      const status = e.status || 0;
      if (e instanceof EldoradoError && (e.kind === 'rate_limit' || e.kind === 'forbidden')) {
        // Eldorado said "slow down": nothing was created. Wait 60 s, then this request is tried again (a few times at most).
        await release(user.id, req.id);
        const n = (retries.get(req.id) || 0) + 1; retries.set(req.id, n);
        entry.outcome = `not sent: Eldorado answered ${status}. Waiting 60 s${n < MAX_OFFER_RETRIES ? ' then trying again' : ', gave up on this request'}`;
        await log(user.id, entry);
        await backoff(user.id, `Eldorado limited the offer (${status})`);
        return n < MAX_OFFER_RETRIES ? 'retry' : 'error';
      }
      // Any other failure: if the answer is unclear (network) we do not know whether it was created, so we never send it again.
      await settle(user.id, req.id, { status: status ? 'failed' : 'unknown' });
      const stop = settings.stopOnError !== false;
      entry.outcome = `send failed (${status || 'network'}): ${errText(e)}${stop ? '. The bot was switched Off.' : '. The bot keeps running (auto-stop is off).'}`;
      await log(user.id, entry);
      await appendError(store, user.id, { kind: 'http', status, method: 'POST', endpoint: '/api/boostingOffers', detail: e.detail || '', text: errText(e) });
      if (stop) await halt(user, `sending an offer failed (${status || 'network error'})`);
      return 'error';
    }
  }

  // ---------- one cycle for one user ----------
  // Returns { ran, checks, offers, skipped, errors } (ran=false when nothing was done).
  async function cycle(user) {
    const settings = await settingsFor(user.id);
    const st0 = (await getState(store, user.id)) || {};
    tr.mark('settings_state');
    if (settings.mode !== 'live') return { ran: false, settings };
    if (st0.pendingChats) { // older versions kept the waiting chats inside this row: move the young ones, drop the rest
      const m = await migratePending(store, user.id, st0, now());
      st0.pendingChats = null;
      if (m.moved || m.dropped) await log(user.id, { kind: 'info', chat: true, text: `Waiting chats cleaned up: ${m.moved} kept, ${m.dropped} older than 30 minutes dropped.` });
    }
    const why = await stopReason(user, settings);
    tr.mark('stop_checks');
    if (why) { await halt(user, why); return { ran: false, settings }; }
    if ((st0.backoffUntil && now() < st0.backoffUntil) || (holds.get(user.id) || 0) > now()) return { ran: false, settings };

    const client = clientFor(user.id);
    if (now() - (lastCheckWrite.get(user.id) || -Infinity) >= LAST_CHECK_EVERY_MS) { lastCheckWrite.set(user.id, now()); await patchState(store, user.id, { lastCheckAt: now() }); }
    tr.mark('last_check_saved');
    const sum = { ran: true, checks: 1, offers: 0, skipped: 0, errors: 0, settings };
    try {
      const token = await tokenFor(user.id, client);
      tr.mark('token');
      warmChat(user.id, client, token);
      const list = await client.listReceivedRequests(token, {});
      const items = Array.isArray(list) ? list : list?.results || list?.items || [];
      tr.mark('list');
      if (!keysKept && items[0]) { keysKept = true; tr.keep('listItemFields', Object.keys(items[0])); } // names only, never values
      const tList = tr.now();
      let seen = Array.isArray(st0.seen) ? st0.seen : null;
      if (st0.needBaseline || seen === null) {
        seen = settings.processExistingOnStart ? [] : items.map((i) => i.id);
        await patchState(store, user.id, { seen: seen.slice(-SEEN_KEEP), needBaseline: false });
        await log(user.id, { kind: 'info', text: `Baseline: ${items.length} existing request(s) ${settings.processExistingOnStart ? 'will be processed' : 'marked as seen'}` });
        if (!settings.processExistingOnStart) return sum;
      }
      const todo = items.filter((i) => !seen.includes(i.id)).reverse(); // oldest first
      tr.note({ listed: items.length, fresh: todo.length });
      let first = true;
      for (const item of todo) {
        if ((holds.get(user.id) || 0) > now()) break;
        if (!first) await sleep(detailGapMs);
        tr.mark('item_gap');
        first = false;
        seen.push(item.id);
        await patchState(store, user.id, { seen: seen.slice(-SEEN_KEEP) });
        tr.mark('item_seen_saved');
        const r = await tr.scope('request', { req: short(item.id), game: item.gameId, queuedMs: Math.round(tr.now() - tList), ageAtDetectMs: ageOf(item) }, async () => {
          const out = await handle(user, settings, item, client, token);
          tr.note({ outcome: out });
          return out;
        });
        tr.mark('item_done');
        if (r === 'retry') { seen = seen.filter((x) => x !== item.id); await patchState(store, user.id, { seen: seen.slice(-SEEN_KEEP) }); break; }
        if (r === 'offer') sum.offers += 1; else if (r === 'skipped') sum.skipped += 1; else if (r === 'error') sum.errors += 1;
      }
      await checkPending(user, client, token); // new requests first, then the waiting chats
      tr.mark('pending_checked');
    } catch (e) {
      sum.errors += 1;
      if (e instanceof EldoradoError && (e.kind === 'rate_limit' || e.kind === 'forbidden')) await backoff(user.id, `Eldorado limited the request list (${e.status})`);
      else if (e instanceof EldoradoError && e.kind === 'rejected') {
        tokens.delete(user.id);
        await store.update('credentials', { userId: user.id }, { status: 'rejected' });
        await halt(user, 'Eldorado did not accept your keys. Enter them again on the Setup page');
      } else {
        await log(user.id, { kind: 'error', text: `poll failed: ${errText(e)}` });
        await appendError(store, user.id, { kind: e?.kind || 'error', status: e?.status || null, method: 'GET', endpoint: 'boosting requests', text: errText(e) });
      }
    }
    return sum;
  }

  // One "run" row per Live session for the Activity page. The counters are kept here and written at most every 30 s
  // (at once when something happened: an offer, a skip or an error), and when the bot goes Off.
  const zero = () => ({ checks: 0, offers: 0, skipped: 0, errors: 0 });
  const flushRun = async (r) => {
    r.lastWrite = now();
    await store.update('botRuns', { id: r.id }, { checks: r.base.checks + r.acc.checks, offers: r.base.offers + r.acc.offers, skipped: r.base.skipped + r.acc.skipped, errors: r.base.errors + r.acc.errors, end: now() });
  };
  async function recordRun(user, sum, isLive) {
    let r = runs.get(user.id);
    if (isLive && sum.ran) {
      if (!r) {
        const st = (await getState(store, user.id)) || {};
        if (st.runId) {
          const row = await store.findOne('botRuns', { id: st.runId });
          if (row) r = { id: row.id, base: { checks: row.checks || 0, offers: row.offers || 0, skipped: row.skipped || 0, errors: row.errors || 0 }, acc: zero(), lastWrite: 0 };
        }
        if (!r) {
          const row = await appendRun(store, user.id, { start: now(), end: null, mode: 'live', checks: 0, offers: 0, skipped: 0, errors: 0 });
          if (!row) return;
          await patchState(store, user.id, { runId: row.id });
          r = { id: row.id, base: zero(), acc: zero(), lastWrite: 0 };
        }
        runs.set(user.id, r);
      }
      r.acc.checks += sum.checks; r.acc.offers += sum.offers; r.acc.skipped += sum.skipped; r.acc.errors += sum.errors;
      if (sum.offers || sum.skipped || sum.errors || now() - r.lastWrite >= RUN_WRITE_EVERY_MS) await flushRun(r);
    } else if (!isLive) {
      const runId = r?.id || (await getState(store, user.id))?.runId;
      if (!runId) return;
      if (r) await flushRun(r); else await store.update('botRuns', { id: runId }, { end: now() });
      runs.delete(user.id);
      await patchState(store, user.id, { runId: null });
    }
  }

  return { cycle, recordRun, userFor, closeChats: () => pool.closeAll(), settingsFor, idle: () => Promise.all([...inflight]), tokens };
}

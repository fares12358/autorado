// The boost engine for ONE user: look at new requests, decide with the same rules as the extension (core/), send the offer,
// open the chat and send the message. Everything that really sends goes through a "claim" first (collection offerClaims,
// unique per user and request), so a crash or a second worker can never send the same thing twice.
//
// Eldorado is reached only through `eldorado` (the client) and `talk` (TalkJS), both passed in, so tests use fakes.
import R from '../../core/src/rules.js';
import { EldoradoError } from '../eldorado/client.js';
import { sendChat } from '../eldorado/chat.js';
import { decryptJson } from '../lib/secrets.js';
import { DuplicateKeyError } from '../store/schema.js';
import { accessState } from '../services/defaults.js';
import { loadSettings, haltLive } from '../services/botSettings.js';
import { appendLog, appendRun, appendError, getState, patchState } from '../services/activity.js';
import { notifyOffer, notifyText } from '../services/alerts.js';
import { recordLimitEvent } from '../services/limits.js';
import { readImageFile } from '../services/chatImages.js';
import { sectionAllowed, gameAllowed } from '../services/permissions.js';
import { noopTrace } from '../lib/trace.js';

const WAIT_429_MS = 60_000; // fares: on a 429 wait 60 s
const SEEN_KEEP = 600;
const PENDING_MAX_MS = 48 * 3600e3;
const CHAT_RETRY_MS = 60_000, CHAT_TRIES = 3;
const MAX_OFFER_RETRIES = 5;
const errText = (e) => `${e?.message || e}${e?.detail ? ` (${e.detail})` : ''}`;

export function createBoostWorker(ctx, { createClient, talk, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), detailGapMs = 700 } = {}) {
  const { store, ring } = ctx;
  const tr = ctx.trace || noopTrace; // timing only (BOOST_TRACE), never changes what the bot does
  const short = (id) => String(id || '').slice(0, 8);
  const ageOf = (item) => { const t = Date.parse(item?.createdDate); return Number.isFinite(t) ? Date.now() - t : null; };
  const tokens = new Map(); // userId -> { token, exp }   (memory only, never stored)
  const retries = new Map(); // requestId -> offer retries after 429/403
  const inflight = new Set(); // background chat jobs
  const track = (p) => { inflight.add(p); p.finally(() => inflight.delete(p)); return p; };

  const clientFor = (userId, section = 'boost') => createClient({
    onLimit: (e) => { recordLimitEvent(store, { userId, section, endpoint: e.endpoint, status: e.status, retryAfter: e.retryAfter, waitedS: WAIT_429_MS / 1000 }).catch(() => {}); },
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
    const cred = await store.findOne('credentials', { userId: user.id });
    if (!cred || cred.status !== 'ok') return 'there are no working Eldorado keys';
    if (!(await store.findOne('stores', { ownerUserId: user.id }))) return 'this account has no approved store';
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

  async function addPending(userId, req, plan, patch = {}) {
    const st = (await getState(store, userId)) || {};
    const pending = { ...(st.pendingChats || {}) };
    pending[req.id] = { req: { id: req.id, buyer: req.buyer, buyerStartsChat: req.buyerStartsChat }, plan, since: pending[req.id]?.since || now(), tries: 0, retryAt: 0, ...pending[req.id], ...patch };
    await patchState(store, userId, { pendingChats: pending });
  }
  async function dropPending(userId, id) {
    const st = (await getState(store, userId)) || {};
    if (!st.pendingChats?.[id]) return;
    const pending = { ...st.pendingChats }; delete pending[id];
    await patchState(store, userId, { pendingChats: pending });
  }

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
    try {
      if (plan.delaySeconds) await sleep(plan.delaySeconds * 1000);
      tr.mark('delay_done', { delayS: plan.delaySeconds || 0 });
      const { settings } = await loadSettings(store, user.id);
      tr.mark('settings');
      if (settings.mode !== 'live') { await release(user.id, key); await chatNote(user.id, req, 'not sent now, the bot is Off. It waits and sends when Live is back.'); await addPending(user.id, req, plan); return 'wait'; }
      const token = await tokenFor(user.id, client);
      tr.mark('token');
      let convId = conversationId;
      if (!convId) {
        const conv = await client.createConversation(token, req.id);
        tr.mark('conversation_opened');
        convId = conv?.talkJsConversationId;
        if (!convId) throw new Error('Eldorado did not return a conversation id (the chat may not be open to sellers yet)');
      }
      const chatToken = (await client.getChatToken(token))?.token;
      tr.mark('chat_token');
      if (!chatToken) throw new Error('no chat token from Eldorado');
      let image = null;
      if (plan.image) {
        const row = (plan.imageKey && (await readImageFile(store, user.id, plan.imageKey))) || (await readImageFile(store, user.id, 'global'));
        if (row) image = { mime: row.mime, bytes: row.bytes };
        else await chatNote(user.id, req, 'no picture saved for this, sending the text only');
      }
      tr.mark('image_ready', { image: !!image });
      const r = await sendChat(talk, { token: chatToken, conversationId: convId, text: plan.text, image });
      tr.mark('talk_sent');
      tr.note({ talk: r.steps });
      await settle(user.id, key, { status: 'sent' });
      await dropPending(user.id, req.id);
      tr.mark('settled');
      await chatNote(user.id, req, `sent${r.imageSent ? ' (text and picture)' : ' (text)'}. Steps: ${r.steps.join(' > ')}`);
      return 'sent';
    } catch (e) {
      await release(user.id, key); // a failed send never counts as sent
      if (e instanceof EldoradoError && (e.kind === 'rate_limit' || e.kind === 'forbidden')) {
        await backoff(user.id, `Eldorado limited the chat (${e.status})`);
        await addPending(user.id, req, plan, { retryAt: now() + WAIT_429_MS });
        await chatNote(user.id, req, `Eldorado limited the chat (${e.status}). It waits 60 s and tries again by itself.`);
        return 'wait';
      }
      const st = (await getState(store, user.id)) || {};
      const tries = (st.pendingChats?.[req.id]?.tries || 0) + 1;
      if (tries < CHAT_TRIES) {
        await addPending(user.id, req, plan, { tries, retryAt: now() + CHAT_RETRY_MS });
        await chatNote(user.id, req, `FAILED (${tries}/${CHAT_TRIES}): ${errText(e)}. Trying again in 60 s.`);
      } else {
        await dropPending(user.id, req.id);
        await chatNote(user.id, req, `FAILED: ${errText(e)}. Gave up after ${CHAT_TRIES} tries.`);
        await appendError(store, user.id, { kind: 'chat', text: errText(e) });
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

  async function checkPending(user, client, token) {
    const st = (await getState(store, user.id)) || {};
    tr.note({ pending: Object.keys(st.pendingChats || {}).length });
    for (const [id, w] of Object.entries(st.pendingChats || {})) {
      if (now() - w.since > PENDING_MAX_MS) { await dropPending(user.id, id); await chatNote(user.id, w.req, 'gave up waiting: the buyer did not open the chat within 2 days'); continue; }
      if (w.retryAt && now() < w.retryAt) continue;
      const detail = await client.getRequest(token, id);
      const convId = detail?.sellerDetails?.talkJsConversationId;
      if (!convId && w.req.buyerStartsChat !== false) continue; // the buyer has not opened it yet
      track(sendChatFor(user, w.req, w.plan, convId || null).catch(() => {}));
    }
  }

  async function backoff(userId, why) {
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
    const fresh = await loadSettings(store, user.id);
    if (fresh.settings.mode !== 'live') { entry.outcome = 'not sent: the bot was switched Off'; await log(user.id, entry); return 'skipped'; }
    tr.mark('fresh_settings');
    const cap = await capReached(user.id, settings);
    if (cap) { entry.outcome = `not sent: ${cap}`; await log(user.id, entry); return 'skipped'; }
    if (!(await claim(user.id, req.id))) { entry.outcome = 'not sent: this request already got an offer from the bot'; await log(user.id, entry); return 'skipped'; }
    tr.mark('claimed');
    try {
      const res = await client.createOffer(token, payload.body.details);
      tr.mark('offer_sent', { ageMs: ageOf(item) });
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
      track(startChat(user, req, plan).catch((e) => log(user.id, { kind: 'error', id: req.id, text: `chat failed: ${errText(e)}` })));
      tr.mark('chat_started');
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
    const { settings } = await loadSettings(store, user.id);
    const st0 = (await getState(store, user.id)) || {};
    tr.mark('settings_state');
    if (settings.mode !== 'live') return { ran: false };
    const why = await stopReason(user, settings);
    tr.mark('stop_checks');
    if (why) { await halt(user, why); return { ran: false }; }
    if (st0.backoffUntil && now() < st0.backoffUntil) return { ran: false };

    const client = clientFor(user.id);
    await patchState(store, user.id, { lastCheckAt: now() });
    tr.mark('last_check_saved');
    const sum = { ran: true, checks: 1, offers: 0, skipped: 0, errors: 0 };
    try {
      const token = await tokenFor(user.id, client);
      tr.mark('token');
      const list = await client.listReceivedRequests(token, {});
      const items = Array.isArray(list) ? list : list?.results || list?.items || [];
      tr.mark('list');
      const tList = tr.now();
      let seen = Array.isArray(st0.seen) ? st0.seen : null;
      if (st0.needBaseline || seen === null) {
        seen = settings.processExistingOnStart ? [] : items.map((i) => i.id);
        await patchState(store, user.id, { seen, needBaseline: false });
        await log(user.id, { kind: 'info', text: `Baseline: ${items.length} existing request(s) ${settings.processExistingOnStart ? 'will be processed' : 'marked as seen'}` });
        if (!settings.processExistingOnStart) return sum;
      }
      await checkPending(user, client, token);
      tr.mark('pending_checked');
      const todo = items.filter((i) => !seen.includes(i.id)).reverse(); // oldest first
      tr.note({ listed: items.length, fresh: todo.length });
      let first = true;
      for (const item of todo) {
        const cur = await getState(store, user.id);
        tr.mark('item_state');
        if (cur?.backoffUntil && now() < cur.backoffUntil) break;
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

  // One "run" row per Live session for the Activity page: counters are added up here, the row closes when the bot goes Off.
  async function recordRun(user, sum, isLive) {
    const st = (await getState(store, user.id)) || {};
    if (isLive && sum.ran) {
      if (!st.runId) {
        const row = await appendRun(store, user.id, { start: now(), end: null, mode: 'live', checks: 0, offers: 0, skipped: 0, errors: 0 });
        if (row) { await patchState(store, user.id, { runId: row.id }); st.runId = row.id; }
      }
      const run = st.runId ? await store.findOne('botRuns', { id: st.runId }) : null;
      if (run) await store.update('botRuns', { id: run.id }, { checks: (run.checks || 0) + sum.checks, offers: (run.offers || 0) + sum.offers, skipped: (run.skipped || 0) + sum.skipped, errors: (run.errors || 0) + sum.errors, end: now() });
    } else if (!isLive && st.runId) {
      await store.update('botRuns', { id: st.runId }, { end: now() });
      await patchState(store, user.id, { runId: null });
    }
  }

  return { cycle, recordRun, idle: () => Promise.all([...inflight]), tokens };
}

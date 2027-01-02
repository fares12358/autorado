// Items and top-ups auto-pricing for one account at a time. The decisions and every Eldorado call are the extension's own code
// (core/src/items-engine.js and items-bg.js). This file only gives that code what a browser used to give it:
//   - a storage (one document per account in collection itemData, instead of chrome.storage),
//   - the account's Eldorado keys (decrypted only here, never returned),
//   - the admin's permissions, and a clock / fetch that tests can replace.
import { decryptJson } from '../lib/secrets.js';
import { bad, forbidden, HttpError } from '../lib/http.js';
import { accessState } from '../services/defaults.js';
import { gameAllowed, sectionAllowed } from '../services/permissions.js';
import { notifyText } from '../services/alerts.js';
import { loadItemsCode } from './load.js';

export const KINDS = ['items', 'topups'];
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// The code keeps top-up data under topupX names (itemX -> topupX). "creds" and the call spacing keep their names.
const KEY = { items: (k) => k, topups: (k) => (/^item/.test(k) && k !== 'itemLastCall' ? k.replace(/^items?/, 'topup') : k) };
const NAMES = ['Pricing', 'Cache', 'Runtime', 'Log', 'Halt', 'Backoff', 'Read', 'Reading', 'Running', 'ReadRest', 'LastCycle', 'PriceLog', 'PubRest', 'Keys'];

export function createItemsService(ctx, { fetchImpl, fetchGiven = !!fetchImpl, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const { store, ring } = ctx;
  const { E, B } = loadItemsCode();
  const doFetch = fetchImpl || ((...a) => fetch(...a));
  // The extension code reads at most 10 pages (500 items) of "my offers" and then calls the list incomplete. Here the first page request
  // is answered with ALL pages joined into one (totalPages 1), so any number of items is read. The code itself stays unchanged.
  const MY_LIST = /\/api\/v1\/(item-management|predefined-offer-management)\/me\/offers\?/, MAX_PAGES = 400;
  const answer = (status, text) => ({ status, ok: status >= 200 && status < 300, text: async () => text });
  // "Cheapest" pricing: the same other-sellers list, but sorted by price (the site's "Cheapest first"). Recommended is the site's default order.
  const OTHERS = /\/api\/v1\/item-management\/offers\/[^/?]+\/product\?|\/api\/v1\/predefined-offer-management\/offers\?.*category=TopUp/;
  // Top-up offers have no own picture: the site shows the pack's picture (the attribute value's imageLocation, or the offer's imageLocation).
  // The extension code only reads mainOfferImage, so the full link is put there (same links as the site: assetsdelivery.eldorado.gg).
  const ASSETS = 'https://assetsdelivery.eldorado.gg/v7/_assets_';
  function topupPicture(x) {
    const o = (x && x.offer) || x || {};
    if (!o || o.mainOfferImage) return;
    const attr = (o.attributes || []).find((a) => a && a.id && a.values && a.values[0] && a.values[0].imageLocation);
    const link = attr ? `${ASSETS}/attributes/v2/${attr.id}/${attr.values[0].imageLocation}` : o.imageLocation && o.gameId != null ? `${ASSETS}/predefined-offers/v8/${o.gameId}/${o.imageLocation}` : '';
    if (link) o.mainOfferImage = { smallImage: `${link}?w=150&h=150` };
  }
  const withPictures = (kind, j, key) => { if (kind === 'topups' && j) (Array.isArray(j) ? j : j[key] || []).forEach(topupPicture); return j; };
  async function pagedFetch(url, opts, priceBy, kind) {
    if ((opts?.method || 'GET') === 'GET' && OTHERS.test(String(url)) && !/offerSortingCriterion=/.test(String(url)) && (await priceBy?.()) === 'cheapest') url = `${url}&offerSortingCriterion=Price&isAscending=true`;
    const first = await doFetch(url, opts);
    if ((opts?.method || 'GET') !== 'GET' || !MY_LIST.test(String(url)) || !/[?&]pageIndex=1(&|$)/.test(String(url)) || !first.ok) return first;
    const text = await first.text();
    let j; try { j = JSON.parse(text); } catch { return answer(first.status, text); }
    const total = Math.min(Number(j && j.totalPages) || 1, MAX_PAGES);
    const key = ['results', 'items', 'data'].find((k) => Array.isArray(j && j[k])) || 'results';
    if (total <= 1 || Array.isArray(j)) return kind === 'topups' ? answer(first.status, JSON.stringify(withPictures(kind, j, key))) : answer(first.status, text);
    const all = [...(j[key] || [])];
    for (let page = 2; page <= total; page++) {
      const res = await doFetch(String(url).replace(/([?&]pageIndex=)\d+/, '$1' + page), opts);
      if (!res.ok) return res; // a 429 or an error on any page is handled by the extension code like on a normal read
      let pj; try { pj = JSON.parse(await res.text()); } catch { break; }
      all.push(...(Array.isArray(pj) ? pj : pj[key] || []));
    }
    return answer(200, JSON.stringify(withPictures(kind, { ...j, [key]: all, totalPages: 1 }, key)));
  }
  const runtimes = new Map(); // userId -> { data, shared, bots, saving }

  async function rt(userId) {
    let r = runtimes.get(userId);
    if (r) return r;
    const row = await store.findOne('itemData', { userId });
    r = { data: clone(row?.data) || {}, shared: {}, bots: {}, hasRow: !!row };
    runtimes.set(userId, r);
    return r;
  }
  // A small summary is saved next to the big data, so the scheduler reads only this (who is Live and how often) and not every account's full data.
  // "sync" is the background sync of the list (its own switch and seconds, apart from pricing): who syncs and how often.
  const liveOf = (data) => Object.fromEntries(KINDS.map((kind) => { const c = data?.[KEY[kind]('itemPricing')]; const m = E.mergeConfig(c); return [kind, { on: !!c && c.mode === 'live', runSeconds: c ? m.runSeconds : 0, sync: m.listOn, syncSeconds: m.listSeconds }]; }));
  // Saves are joined: the sync writes every few seconds, so several changes that arrive while a save runs become ONE next save.
  const persist = (userId, r) => {
    r.dirty = true;
    if (!r.flushing) {
      r.flushing = (async () => {
        while (r.dirty) {
          r.dirty = false;
          try {
            const live = liveOf(r.data);
            if (r.hasRow) await store.update('itemData', { userId }, { data: r.data, live });
            else { await store.insert('itemData', { userId, data: r.data, live }); r.hasRow = true; }
          } catch (e) { console.error('[items] save failed:', e?.message); }
        }
        r.flushing = null;
      })();
    }
    return r.flushing;
  };

  async function creds(userId) {
    const row = await store.findOne('credentials', { userId });
    if (!row || row.status !== 'ok') return {};
    return decryptJson(ring, row.enc);
  }
  // Why this account may not run the bot, or null.
  async function lockReason(userId, kind) {
    const user = await store.findOne('users', { id: userId });
    if (!user || user.status !== 'active') return 'the account is not active';
    if (accessState(user) === 'expired') return 'the access (trial or subscription) ended';
    if (!sectionAllowed(user, kind)) return `${kind === 'items' ? 'Item' : 'Top-up'} auto pricing is not allowed for this account`;
    const c = await store.findOne('credentials', { userId });
    if (!c || c.status !== 'ok') return 'there are no working Eldorado keys';
    return null;
  }

  async function bot(userId, kind) {
    // Nothing may reach the real Eldorado unless the server was started for it (ELDORADO_MODE=real). Tests give their own fake fetch.
    if (!fetchGiven && ctx.cfg.eldoradoMode !== 'real') throw new HttpError(503, 'eldorado_off', 'Eldorado calls are switched off on this server');
    const r = await rt(userId);
    if (r.bots[kind]) return r.bots[kind];
    const k = KEY[kind];
    const storage = {
      get: async (keys) => {
        const out = {};
        for (const key of Array.isArray(keys) ? keys : [keys]) {
          if (key === 'creds') out.creds = await creds(userId);
          else if (key in r.data) out[key] = clone(r.data[key]);
        }
        return out;
      },
      set: async (obj) => { for (const [key, v] of Object.entries(obj)) r.data[key] = clone(v); await persist(userId, r); },
    };
    r.bots[kind] = B.make({
      kind, storage, shared: r.shared, fetch: (u, o) => pagedFetch(u, o, async () => (await rt(userId)).data[KEY[kind]('itemPriceBy')], kind), now, sleep,
      getSettings: async () => { const why = await lockReason(userId, kind); return why ? { lockedReason: why, lockedMessage: why } : {}; },
      allowed: async (type) => { const u = await store.findOne('users', { id: userId }); return !!u && (type === 'items' || type === 'topups') && sectionAllowed(u, type); },
      gameAllowed: async () => { const u = await store.findOne('users', { id: userId }); return (id) => !!u && gameAllowed(u, id, kind); },
      onRun: (run) => { r.data.itemRuns = [{ ...run, kind }, ...(r.data.itemRuns || [])].slice(0, 100); persist(userId, r); },
      notify: (title, text) => { notifyText(ctx, userId, `${title}: ${text}`).catch(() => {}); },
    });
    r.bots[kind].key = k;
    return r.bots[kind];
  }

  const get = async (userId, kind, name) => (await rt(userId)).data[KEY[kind](name)];

  // ---- what the website shows ----
  async function view(userId, kind) {
    const d = (await rt(userId)).data, k = KEY[kind];
    const cfg = E.mergeConfig(d[k('itemPricing')]);
    const cache = d[k('itemsCache')] || null;
    const lock = await lockReason(userId, kind);
    const t = now();
    const alive = (b) => (b && b.until > t ? b : null);
    // When may each auto-priced item be changed again? (the engine's own rule: 3.5 min after its last change, or the end of its own rest)
    const plog = d[k('itemPriceLog')] || {}, rtm = d[k('itemRuntime')] || {};
    const priceNext = {};
    for (const [iid, it] of Object.entries(cfg.items || {})) if (it && it.auto) priceNext[iid] = E.nextPriceAt((plog.calls || {})[iid] || [], (plog.rest || {})[iid], (rtm[iid] || {}).lastChangeAt, cfg, t);
    return {
      priceBy: d[k('itemPriceBy')] === 'cheapest' ? 'cheapest' : 'recommended',
      priceNext, nextRun: cfg.mode === 'live' ? (nextAt.get(`${userId}:${kind}`) || null) : null,
      nextSync: cfg.listOn ? (syncNext.get(`${userId}:${kind}`) || null) : null,
      config: cfg, items: cache ? cache.items : [], listedAt: cache ? cache.at : null,
      runtime: d[k('itemRuntime')] || {}, log: (d[k('itemLog')] || []).slice(0, 100),
      status: {
        locked: lock, read: d[k('itemRead')] || null, reading: !!d[k('itemReading')], running: !!d[k('itemRunning')],
        halt: d[k('itemHalt')] || null, backoff: alive(d[k('itemBackoff')]), readRest: alive(d[k('itemReadRest')]), lastCycle: d[k('itemLastCycle')] || null,
        priceRest: Object.fromEntries(Object.entries((d[k('itemPriceLog')] || {}).rest || {}).filter(([, v]) => v.until > t).map(([id, v]) => [id, v.until])),
      },
    };
  }

  // Save from the page. The mode is never changed here (its own call), and unknown fields are dropped by mergeConfig.
  async function saveConfig(userId, kind, incoming) {
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw bad('invalid_settings');
    if (JSON.stringify(incoming).length > 400_000) throw bad('settings_too_big');
    const r = await rt(userId), k = KEY[kind];
    const cur = E.mergeConfig(r.data[k('itemPricing')]);
    const next = E.mergeConfig({ ...incoming, mode: cur.mode });
    r.data[k('itemPricing')] = next;
    await persist(userId, r);
    syncAgain();
    return next;
  }

  // Which other seller to follow: 'recommended' (the first listed seller) or 'cheapest' (the lowest price). Saved apart from the pricing settings.
  async function setPriceBy(userId, kind, by) {
    if (!['recommended', 'cheapest'].includes(by)) throw bad('invalid_price_by');
    const r = await rt(userId);
    r.data[KEY[kind]('itemPriceBy')] = by;
    await persist(userId, r);
  }
  async function setMode(userId, kind, mode) {
    if (!['off', 'live'].includes(mode)) throw bad('invalid_mode');
    if (mode === 'live') {
      const why = await lockReason(userId, kind);
      if (why) throw forbidden(why.includes('not allowed') ? 'section_not_allowed' : 'access_expired');
    }
    const r = await rt(userId), k = KEY[kind];
    const cfg = E.mergeConfig(r.data[k('itemPricing')]);
    cfg.mode = mode;
    r.data[k('itemPricing')] = cfg;
    if (mode === 'live') delete r.data[k('itemHalt')];
    await persist(userId, r);
    return cfg;
  }

  async function refresh(userId, kind) { return (await bot(userId, kind)).handle({ type: `${kind}:list` }); }
  async function op(userId, kind, what, ids) {
    if (!['pause', 'resume', 'delete'].includes(what)) throw bad('invalid_action');
    return (await bot(userId, kind)).handle({ type: `${kind}:op`, kind: what, ids: (ids || []).map(String).slice(0, 100) });
  }
  async function clearLog(userId, kind) { const r = await rt(userId); delete r.data[KEY[kind]('itemLog')]; await persist(userId, r); }

  // ---- the scheduler calls this ----
  const nextAt = new Map(); // `${userId}:${kind}` -> time
  async function haltFor(userId, kind, why) {
    const r = await rt(userId), k = KEY[kind];
    const cfg = E.mergeConfig(r.data[k('itemPricing')]);
    cfg.mode = 'off';
    r.data[k('itemPricing')] = cfg;
    r.data[k('itemHalt')] = { at: now(), why: String(why).slice(0, 400) };
    await persist(userId, r);
    notifyText(ctx, userId, `Autorado: ${kind === 'items' ? 'item' : 'top-up'} pricing was switched Off. Reason: ${why}.`).catch(() => {});
  }
  async function runDue() {
    const rows = await store.find('itemData', {}, { limit: 100000, fields: ['userId', 'live'] });
    for (let row of rows) {
      if (!row.live) { // saved before the summary existed: read the full row once and write the summary
        const full = await store.findOne('itemData', { userId: row.userId });
        if (!full) continue;
        row = { userId: full.userId, live: liveOf(full.data) };
        await store.update('itemData', { userId: row.userId }, { live: row.live });
      }
      for (const kind of KINDS) {
        if (!row.live[kind]?.on) continue;
        const id = `${row.userId}:${kind}`;
        if (now() < (nextAt.get(id) || 0)) continue;
        nextAt.set(id, now() + (row.live[kind].runSeconds || 60) * 1000);
        const why = await lockReason(row.userId, kind);
        if (why) { await haltFor(row.userId, kind, why); continue; }
        // not awaited: a slow account never holds up the others (each account's own calls are queued by the engine)
        bot(row.userId, kind).then((b) => b.cycle(false)).catch((e) => console.error('[items] cycle failed:', e?.message));
      }
    }
  }

  // ---- the background sync: reads the list on its own, whatever the pricing mode is (Off, Dry or Live) ----
  // Pricing and sync do not wait for each other: reads skip the write queue and the pause between writes, and each has its own
  // timer, its own 429 rest (60 s, reading only) and its own log line. Only a locked account (no access, no keys) is skipped.
  let syncRows = [], syncRowsAt = 0;
  const syncNext = new Map(); // `${userId}:${kind}` -> time
  async function syncDue() {
    if (now() - syncRowsAt > 10_000) {
      syncRowsAt = now();
      const rows = await store.find('itemData', {}, { limit: 100000, fields: ['userId', 'live'] });
      syncRows = [];
      for (let row of rows) {
        if (!row.live || !row.live.items || row.live.items.sync === undefined) { // saved before the sync summary existed
          const full = await store.findOne('itemData', { userId: row.userId });
          if (!full) continue;
          row = { userId: full.userId, live: liveOf(full.data) };
          await store.update('itemData', { userId: row.userId }, { live: row.live });
        }
        syncRows.push(row);
      }
    }
    for (const row of syncRows) {
      for (const kind of KINDS) {
        const s = row.live[kind];
        if (!s || s.sync === false) continue;
        const id = `${row.userId}:${kind}`;
        if (now() < (syncNext.get(id) || 0)) continue;
        syncNext.set(id, now() + (s.syncSeconds || 5) * 1000); // start to start
        // not awaited: a slow account never holds up the others
        (async () => { if (await lockReason(row.userId, kind)) { syncNext.set(id, now() + 30_000); return; } await (await bot(row.userId, kind)).refreshList(); })().catch((e) => console.error('[items] sync failed:', e?.message));
      }
    }
  }
  const syncAgain = () => { syncRowsAt = 0; }; // a saved setting is picked up at the next tick

  return { view, syncDue, saveConfig, setPriceBy, setMode, refresh, op, clearLog, runDue, bot, get, E, NAMES };
}

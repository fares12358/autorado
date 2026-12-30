// Autorado_Boost: item auto-pricing, the service-worker part. Talks to the Eldorado seller API with the client ID and secret
// (token route), never through a page. ONE queue for every call, always `gap` apart. A 429 stops everything for a back-off
// period and is never worked around (no new token, no retry before the period is over).
// Storage keys: itemPricing (settings + the auto items), itemsCache (last list of my items), itemRuntime (last decision per item),
// itemLog (last 300 decisions), itemBackoff ({until, step}), itemHalt (why Live stopped), creds.clientId / creds.clientSecret.
(function (root) {
  const E = root.EldoItems;
  const BASE = 'https://www.eldorado.gg';
  const ME_ITEMS = '/api/v1/item-management/me/offers', ME_TOPUPS = '/api/v1/predefined-offer-management/me/offers';

  function make(o) {
    // Two bots share this code: the items bot (default) and the top-ups bot (o.kind 'topups'). The top-ups bot has its own storage keys (itemX becomes topupX,
    // itemsCache becomes topupCache), its own alarms and its own messages. Both share ONE call queue, one token and the call spacing (o.shared), so they never collide.
    const TOP = o.kind === 'topups', ME = TOP ? ME_TOPUPS : ME_ITEMS, ALLOW = TOP ? 'topups' : 'items', AL = TOP ? { cycle: 'topup-cycle', list: 'topup-list', wake: 'topup-wake' } : { cycle: 'item-cycle', list: 'item-list', wake: 'item-wake' };
    const MT = TOP ? 'topups:' : 'items:', LBL = TOP ? 'Top-up' : 'Item', PM = TOP ? 'PUT' : 'POST', NORM = TOP ? E.normalizeTopup : E.normalizeOffer;
    const keyOf = (k) => (TOP && /^item/.test(k) && k !== 'itemLastCall') ? k.replace(/^items?/, 'topup') : k; // creds and the shared call spacing keep their names
    const st = TOP ? { get: async (ks) => { const arr = Array.isArray(ks) ? ks : [ks], got = await o.storage.get(arr.map(keyOf)), out = {}; arr.forEach((k) => { if (keyOf(k) in got) out[k] = got[keyOf(k)]; }); return out; }, set: (obj) => { const m = {}; Object.keys(obj).forEach((k) => { m[keyOf(k)] = obj[k]; }); return o.storage.set(m); } } : o.storage;
    const fetchFn = o.fetch || ((...a) => root.fetch(...a)), now = o.now || (() => Date.now());
    const sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const S = o.shared || {}; S.jobs = S.jobs || []; S.seq = S.seq || 0; S.token = S.token || null; S.tokenExp = S.tokenExp || 0; S.lastCallAt = S.lastCallAt || 0;
    let running = false, reading = null;
    // ONE queue for every call to Eldorado's seller API, one call at a time. Writes (price, pause, resume, delete, token) go before reads, so a list
    // read never delays a price change by more than the call already running; reads wait their turn.
    function enqueue(run, pri) { return new Promise((resolve, reject) => { S.jobs.push({ run, pri, resolve, reject, n: S.seq++ }); pump(); }); }
    async function pump() {
      if (S.pumping) return; S.pumping = true;
      try { while (S.jobs.length) { S.jobs.sort((a, b) => a.pri - b.pri || a.n - b.n); const j = S.jobs.shift(); try { j.resolve(await j.run()); } catch (e) { j.reject(e); } } } finally { S.pumping = false; }
    }

    const read = async (k) => (await st.get(k))[k];
    // The global switch (storage `master`) forces this bot Off without touching the saved mode, which comes back when the switch is on again.
    const masterOff = async () => { const m = (await st.get('master')).master; return !!(m && m.on === false); };
    const cfg = async () => { const c = E.mergeConfig(await read('itemPricing')); if (await masterOff()) c.mode = 'off'; return c; };
    const saveCfg = async (c) => { if (await masterOff()) { const raw = E.mergeConfig(await read('itemPricing')); c = Object.assign({}, c, { mode: raw.mode }); } return st.set({ itemPricing: c }); };
    async function secrets() { const c = (await read('creds')) || {}; return { id: String(c.clientId || ''), secret: String(c.clientSecret || '') }; }
    const clean = async (s) => { let t = String(s || ''); const k = await secrets(); [k.secret, k.id, S.token].forEach((x) => { if (x && x.length > 5) t = t.split(x).join('***'); }); return t.replace(/bearer\s+\S+/gi, 'Bearer ***').replace(/\s+/g, ' ').slice(0, 300); };
    const fail = (status, message, extra) => Object.assign(new Error(message), { status, ...extra });

    async function log(entry) {
      const l = (await read('itemLog')) || [];
      l.unshift(Object.assign({ ts: now() }, entry));
      await st.set({ itemLog: l.slice(0, 300) });
    }
    async function backoff() { const b = await read('itemBackoff'); return b && b.until > now() ? b : null; }
    // Reading the item list rests on its own (10 min after a 429); prices keep going from the last list. Only a refused token rests both.
    async function readRest() { const b = await read('itemReadRest'); return b && b.until > now() ? b : null; }
    async function startReadRest() { const b = { until: now() + E.backoffMinutes(0) * 60e3, at: now() }; await st.set({ itemReadRest: b }); return b; }
    async function startBackoff(why, scope) {
      const prev = (await read('itemBackoff')) || {}; const step = prev.until && now() - prev.until < 6 * 3600e3 ? Math.min(4, (prev.step || 0) + 1) : 0;
      const mins = E.backoffMinutes(step), b = { until: now() + mins * 60e3, step, at: now(), why: why || 'Eldorado answered 429 (too many requests)', scope: scope || 'write' };
      await st.set({ itemBackoff: b }); return b;
    }

    // One HTTP call through the queue. Waits so that two calls are never closer than `gap` seconds.
    function http(method, path, body, opt) {
      if (method === 'POST' && body === undefined && !(opt && opt.noBody)) body = {}; // an empty POST is refused by some servers; send {} with a JSON type
      const run = async () => {
        // The token route is a different endpoint from the item calls: it neither waits for the pause nor starts one (a click used to wait 4 s for its own token).
        const free = !!(opt && opt.noAuth);
        if (!free) {
          const gap = ((opt && opt.gap) || (await cfg()).gapSeconds) * 1000;
          if (!S.lastCallAt) S.lastCallAt = Number(await read('itemLastCall')) || 0; // survives a worker restart, so the pause between calls still holds
          const wait = S.lastCallAt + gap - now(); if (wait > 0) await sleep(wait);
          S.lastCallAt = now(); await st.set({ itemLastCall: S.lastCallAt });
        }
        const headers = { Accept: 'application/json' };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (!(opt && opt.noAuth)) headers.Authorization = 'Bearer ' + S.token;
        headers.swagger = 'Swager request';
        let res;
        try { res = await fetchFn(BASE + path, { method, headers, credentials: 'omit', body: body === undefined ? undefined : JSON.stringify(body) }); }
        catch (e) { throw fail(0, 'Could not reach eldorado.gg (' + (await clean(e.message)) + ')', e && e.code === 'NO_TAB' ? { code: 'NO_TAB' } : {}); }
        let text = ''; try { text = await res.text(); } catch (e) { /* empty */ }
        let json = null; try { json = text ? JSON.parse(text) : null; } catch (e) { /* not json */ }
        if (res.status === 429 && opt && opt.price) throw fail(429, 'Eldorado refused this price change (too many price changes for this offer).', { priceLimit: true }); // only this item rests, nothing else is blocked
        if (res.status === 429 && opt && opt.read) { const b = await startReadRest(); throw fail(429, 'Eldorado answered 429 on reading. Reading waits ' + Math.round((b.until - now()) / 60e3) + ' min; price changes go on.', { readRest: b }); }
        if (res.status === 429) { const b = await startBackoff(null, opt && opt.noAuth ? 'token' : 'write'); throw fail(429, 'Eldorado answered 429. ' + LBL + ' pricing waits ' + Math.round((b.until - now()) / 60e3) + ' min.', { backoff: b }); }
        if (!res.ok) throw fail(res.status, 'HTTP ' + res.status + ' on ' + method + ' ' + path.split('?')[0].replace(/[0-9a-f-]{36}/i, '{id}') + ': ' + (await clean(text)));
        return { status: res.status, json };
      };
      return enqueue(run, opt && opt.read ? 1 : 0);
    }
    async function ensureToken(force) {
      if (!force && S.token && now() < S.tokenExp - 60e3) return;
      if (S.tokenP) return S.tokenP; // parallel callers (and both bots) share ONE token request
      S.tokenP = getToken().finally(() => { S.tokenP = null; }); return S.tokenP;
    }
    async function getToken() {
      const k = await secrets(); if (!k.id || !k.secret) throw fail(0, 'Save the API client ID and secret first.', { code: 'NO_CREDS' });
      S.token = null;
      const r = await http('POST', '/api/authentication/seller/token', { clientId: k.id, clientSecret: k.secret }, { noAuth: true });
      if (!r.json || !r.json.accessToken) throw fail(0, 'The token answer had no access token.');
      S.token = r.json.accessToken; S.tokenExp = now() + (Number(r.json.expiresIn) || 900) * 1000;
    }
    // A call with a token. One renewal after a 401, never more.
    async function api(method, path, body, opt) {
      await ensureToken(false);
      try { return await http(method, path, body, opt); }
      catch (e) { if (e.status !== 401) throw e; await ensureToken(true); return http(method, path, body, opt); }
    }
    // The admin's switch (profile.autoPricing). Checked for every automatic check, in Dry and Live alike.
    const isAllowed = async (type) => (o.allowed ? await o.allowed(type) : true);
    const NOT_ALLOWED = 'Auto pricing is not enabled for your account. Ask the admin to allow it.';
    async function gate(kind) {
      const s = o.getSettings ? await o.getSettings() : {};
      if (s.lockedReason) throw fail(0, 'Log in to the account first: ' + (s.lockedMessage || 'the bot is locked.'), { code: 'LOCKED' });
      if (kind === 'read') {
        const r = await readRest(); if (r) throw fail(429, 'Reading the item list rests until ' + new Date(r.until).toLocaleTimeString() + ' (Eldorado asked to slow down).', { readRest: r });
        const t = await backoff(); if (t && t.scope === 'token') throw fail(429, 'Eldorado asked to slow down. ' + LBL + ' pricing waits until ' + new Date(t.until).toLocaleTimeString() + '.', { backoff: t });
        return;
      }
      const b = await backoff(); if (b) throw fail(429, 'Eldorado asked to slow down. ' + LBL + ' pricing waits until ' + new Date(b.until).toLocaleTimeString() + '.', { backoff: b });
    }

    // An old percent step becomes a money amount once, using the item's price (cents, at least 0.01).
    async function convertPercentSteps(list) {
      const c = await cfg(); let changed = false;
      Object.keys(c.items).forEach((id) => {
        const it = c.items[id], o = list.find((x) => x.id === id);
        if (it.stepWasPercent && o && o.price) { it.step = Math.max(0.01, E.cents(o.price * it.stepWasPercent / 100)); it.stepNote = 'Step was ' + it.stepWasPercent + '%. Now ' + it.step.toFixed(2) + ' in money.'; delete it.stepWasPercent; changed = true; }
      });
      if (changed) { const keep = {}; Object.keys(c.items).forEach((id) => { keep[id] = Object.assign({}, c.items[id]); }); await saveCfg(Object.assign({}, c, { items: keep })); }
    }

    // ---- reading my items ----
    async function listItems() {
      await gate('read');
      const out = []; let page = 1, pages = 1, complete = true;
      const prev = (await read('itemsCache')) || {};
      const gameOk = o.gameAllowed ? await o.gameAllowed(TOP ? 'topups' : 'items') : () => true; // only the games the admin allowed in this section
      try {
        do {
          const r = await api('GET', ME + '?' + (TOP ? 'category=TopUp&' : '') + 'pageIndex=' + page + '&pageSize=50' + (TOP ? '' : '&offerSortingCriterion=Date&isAscending=false'), undefined, { read: true });
          const j = r.json || {};
          E.list(j).forEach((x) => { const n = NORM(x); if (gameOk(n.gameId)) out.push(n); });
          const total = Number(j.totalPages) || 1; if (total > 10) complete = false; pages = Math.min(10, total); page++;
        } while (page <= pages);
      } catch (e) { try { await st.set({ itemRead: { at: now(), ok: false, error: String(await clean(e.message)).slice(0, 200), count: (prev.items || []).length } }); } catch (x) { /* status only */ } throw e; }
      await st.set({ itemsCache: { at: now(), items: out }, itemRead: { at: now(), ok: true, count: out.length } });
      await convertPercentSteps(out);
      await markGone(out, complete, prev.items || []);
      return out;
    }
    // The background refresh of My items (alarm every listMinutes). One read at a time; skipped while reading rests, locked or without credentials.
    let listAfter = false;
    function refreshList() {
      if (reading) return reading;
      if (running) { listAfter = true; return Promise.resolve({ ok: false, skipped: 'pricing first' }); } // price checks go first, the refresh follows when they are done
      reading = (async () => {
        try {
          const k = await secrets(); if (!k.id || !k.secret) return { ok: false, skipped: 'no credentials' };
          const s = o.getSettings ? await o.getSettings() : {}; if (s.lockedReason) return { ok: false, skipped: 'locked' };
          if (await readRest()) return { ok: false, skipped: 'resting' };
          const t = await backoff(); if (t && t.scope === 'token') return { ok: false, skipped: 'resting' };
          await st.set({ itemReading: { at: now() } });
          const l = await listItems(); return { ok: true, count: l.length };
        } catch (e) { return { ok: false, message: e.message }; }
        finally { try { await st.set({ itemReading: null }); } catch (e) { /* ignore */ } reading = null; }
      })();
      return reading;
    }
    // A check that the clock starts uses the list the refresh read a moment ago (no second read); while reading rests it uses the last list for up to 20 min.
    async function listForCheck(manual) {
      if (manual) return listItems();
      const cache = await read('itemsCache'), age = cache ? now() - cache.at : Infinity;
      if (cache && age < 65e3) return cache.items;
      if (cache && age < 20 * 60e3) { const t = await backoff(); if ((await readRest()) || (t && t.scope === 'token')) return cache.items; }
      return listItems();
    }
    // An auto-pricing item that is no longer in the full list read was deleted on Eldorado: mark it "gone" and never price it. The user removes it and
    // adds the new offer by hand (the bot never links a new offer to old settings). If the id shows up again, the mark is cleared. Needs a complete read.
    async function markGone(list, complete, prevItems) {
      if (!complete) return;
      const c = await cfg(), have = new Set(list.map((x) => x.id)), rt = (await read('itemRuntime')) || {}; let changed = false;
      for (const id of Object.keys(c.items)) {
        const was = rt[id] && rt[id].gone;
        if (have.has(id)) { if (was) { delete rt[id].gone; if (rt[id].action === 'gone') { rt[id].action = 'skip'; rt[id].reason = 'Back on Eldorado'; } changed = true; } continue; }
        if (was || !c.items[id].auto) continue;
        const old = (prevItems || []).find((x) => x.id === id), title = (old && old.title) || c.items[id].title || '';
        rt[id] = Object.assign(rt[id] || {}, { gone: { at: now(), title }, action: 'gone', reason: 'Gone from Eldorado. Not priced.', pending: false, nextAt: null }); changed = true;
        await log({ kind: 'action', id, title, text: 'This offer is gone from Eldorado (deleted). Auto pricing stops for it. Remove it here and switch on the new offer.' });
      }
      if (changed) await st.set({ itemRuntime: rt });
    }

    // ---- one-off actions from the My items page (each is a user click) ----
    async function op(kind, ids, args) {
      await gate();
      const done = [], failed = [];
      for (const id of ids) {
        try {
          if (kind === 'pause') await api(PM, ME + '/' + id + '/pause', undefined);
          else if (kind === 'resume') await api(PM, ME + '/' + id + '/resume', undefined);
          else if (kind === 'delete') await api('DELETE', ME + '/' + id, undefined);
          else throw fail(0, 'Unknown action');
          done.push(id);
          const cache = await read('itemsCache');
          if (cache) { cache.items = cache.items.map((x) => x.id === id ? Object.assign({}, x, { state: kind === 'pause' ? 'Paused' : kind === 'resume' ? 'Active' : x.state }) : x).filter((x) => !(kind === 'delete' && x.id === id)); await st.set({ itemsCache: cache }); }
          if (kind === 'delete') { const c = await cfg(); delete c.items[id]; await saveCfg(c); }
          if (kind === 'pause') { const c = await cfg(); if (c.items[id] && c.items[id].auto) { c.items[id].auto = false; await saveCfg(c); } } // a paused item is not priced: auto pricing goes off for it (floor, step and ceiling stay)
        } catch (e) { failed.push({ id, status: e.status, error: e.message }); if (e.status === 429 || e.status === 401) break; }
      }
      await log({ kind: failed.length ? 'error' : 'action', text: ({ pause: 'Paused', resume: 'Resumed', delete: 'Deleted' }[kind] || kind) + ' ' + done.length + ' of ' + ids.length + ' item(s)' + (failed.length ? '. ' + failed[0].error : '') });
      return { ok: !failed.length, done, failed };
    }

    // ---- price timing: Eldorado limits price changes per offer (measured: 3 min apart refused the 4th change, 3.5 min passed 9 of 9). ----
    // One offer: at most one change per 3.5 min. Other offers do not wait for it. storage itemPriceLog = { calls: { id: [time of its last change call] }, rest: { id: { until } } }
    async function priceLog() {
      const l = (await read('itemPriceLog')) || {}, t = now(); const out = { calls: l.calls || {}, rest: l.rest || {} };
      Object.keys(out.calls).forEach((k) => { out.calls[k] = (out.calls[k] || []).map((x) => Math.min(x, t)); }); // a clock set back never makes a wait longer
      Object.keys(out.rest).forEach((k) => { const r = out.rest[k]; if (r.until > t + 301e3) r.until = t + 301e3; if (r.until < t - 3600e3) delete out.rest[k]; });
      return out;
    }
    async function priceNext(id) { const l = await priceLog(), rt = ((await read('itemRuntime')) || {})[id] || {}; return E.nextPriceAt(l.calls[id] || [], l.rest[id], rt.lastChangeAt, await cfg(), now()); }
    async function touchCall(id) { const l = await priceLog(); l.calls[id] = [now()]; await st.set({ itemPriceLog: l }); } // the wait counts from the call itself, not from when it was queued
    async function noteCall(id) {
      const l = await priceLog(), win = (await cfg()).priceGapSeconds * 1000 + E.PRICE_MARGIN_MS; l.calls[id] = [now()];
      Object.keys(l.calls).forEach((k) => { l.calls[k] = l.calls[k].filter((t) => now() < t + win); if (!l.calls[k].length) delete l.calls[k]; });
      await st.set({ itemPriceLog: l });
    }
    async function okCall(id) { const l = await priceLog(); if (l.rest[id]) { delete l.rest[id]; await st.set({ itemPriceLog: l }); } }
    // Eldorado refused a price change with 429. Only this offer holds, always 5 minutes (also when it repeats). The refused try does not count as a change. No tab (never sent) rests it one minute only.
    async function onPriceLimit(id, neverSent) {
      const l = await priceLog(); delete l.calls[id];
      const prev = l.rest[id], until = now() + (neverSent ? 60e3 : E.PRICE_HOLD_MIN * 60e3);
      l.rest[id] = { until, at: now(), n: (prev ? prev.n : 0) + 1 }; await st.set({ itemPriceLog: l });
      return until;
    }
    const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

    // ---- rivals: public search by product key (no token, outside the price budget) ----
    async function setRuntime(id, patch) { const rt = (await read('itemRuntime')) || {}; rt[id] = Object.assign(rt[id] || {}, patch); await st.set({ itemRuntime: rt }); return rt[id]; }
    async function pubRest() { const r = await read('itemPubRest'); return r && r.until > now() ? r : null; }
    // One public call. A refusal makes the whole public search rest (429: 60 s, sign-in/bot/503/web page: 10 min, time-out: 60 s).
    async function pubGet(path) {
      const rest = await pubRest(); if (rest) throw fail(0, 'Rival search is resting until ' + new Date(rest.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.', { rest: true });
      let res, text = '', json = null;
      const stop = async (mins, why, status) => { const u = now() + mins * 60e3; await st.set({ itemPubRest: { until: u, why } }); throw fail(status || 0, 'Rival search refused (' + why + '). It rests until ' + new Date(u).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.', { rest: true }); };
      try { res = await fetchFn(BASE + path, { method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit' }); }
      catch (e) { if (e && e.code === 'NO_TAB') throw fail(0, e.message, { code: 'NO_TAB' }); await stop(1, 'network', 0); }
      try { text = await res.text(); } catch (e) { /* empty */ }
      try { json = text ? JSON.parse(text) : null; } catch (e) { /* not json */ }
      if (res.status === 429) await stop(10, '429', 429);
      if ([401, 403, 503].includes(res.status) || (res.ok && json === null)) await stop(10, 'HTTP ' + res.status + ' or not data', res.status);
      if (!res.ok) throw fail(res.status, 'Rival search: HTTP ' + res.status);
      return json;
    }
    // Our own product key. Cached 24 h. A public read like the rival search: no token, no 4 s seller pause, can run in parallel.
    async function readKey(offer, force) {
      const keys = (await read('itemKeys')) || {}, k = keys[offer.id];
      if (!force && k && k.v === 2 && now() - k.at < 24 * 3600e3 && k.title === offer.title && k.game === offer.gameId) return { ok: true, info: k };
      let r; try { r = { json: await pubGet(ME.replace('/me', '') + '/' + offer.id + '?includeProduct=true') }; }
      catch (e) { if (e.status === 404) return { ok: false, reason: 'Not visible to buyers (Eldorado says not found)' }; throw e; }
      const info = E.normalizeProduct(r.json);
      if (!info.key) return { ok: false, reason: 'No product key (Eldorado gives none for this Item)' };
      if (info.levels.some((l) => /^other$/i.test(l.name))) return { ok: false, reason: 'An Item named "Other" is never matched' };
      if (k && k.key && k.key !== info.key) return { ok: false, reason: 'The product changed on Eldorado: check the Item, then switch it off and on' };
      if (!info.levels.length) return { ok: false, reason: 'Eldorado gives no item levels for this Item' };
      if (info.titleChroma && !info.chroma) return { ok: false, reason: 'The title says Chroma but Eldorado does not confirm it: not priced' };
      // v2: levels hold the VALUE the search wants (older cached levels held field labels)
      const saved = Object.assign({ v: 2, at: now(), title: offer.title, game: offer.gameId }, info); keys[offer.id] = saved; await st.set({ itemKeys: keys });
      return { ok: true, info: saved };
    }
    // "Top seller" = the first row of Eldorado's own "Recommended" list for our product (the site's default order: Automated delivery first,
    // then a ranking that is not price). One public read of page 1 (10 rows) per item. Our own row, if it comes first, means we already lead.
    // Walks the Recommended listing from the top and stops at the first right place: skips rows that cannot be followed (paused, none left, no price) and
    // rivals priced under the floor (we never go that low), and follows the first rival at or above the floor. Our own offer met first = already placed.
    // Reads page 1 and, only if nothing was found there, up to two more pages. Recommended is not ordered by price after the Automated sellers, so "first
    // rival at or above the floor" is the best place we can reach, not the cheapest price.
    async function readTop(offer, ownIds, floor) {
      let seen = 0, under = 0, top = null; // top = the first seller of the listing (what the row shows as "First listed seller"); it can be our own offer
      const out = (extra) => Object.assign({ comp: null, prices: [], first: false, top, seen, under, rivals: 0, group: 0, partial: false, otherVersion: 0 }, extra);
      for (let page = 1; page <= 5; page++) {
        const path = TOP ? E.topupRivalPath(offer, page) : E.topPath(offer.id, page);
        if (!path) throw fail(0, 'This top-up offer has no pack or region in the list, so its sellers cannot be read.');
        const j = await pubGet(path);
        const rows = E.list(j).map(E.normalizeRival); seen += rows.length;
        for (const r of rows) {
          const usable = r.id && r.price !== null && r.price > 0 && r.qty !== 0 && !/^(paused|closed)$/i.test(r.state);
          if (usable && !top) top = r;
          if (ownIds && ownIds.has(r.id)) return out({ first: true }); // we are listed before any seller at or above the floor
          if (!usable) continue;
          if (floor > 0 && r.price < floor) { under++; continue; }
          return out({ comp: r, prices: [r.price], rivals: 1, group: 1 });
        }
        if (rows.length < 10) break;
      }
      return out({});
    }
    // One item: key, then rivals, then the decision. Returns { patch, plan } and never writes storage itself (the pool runs in parallel).
    async function examine(c, id, item, offer, ownIds, reads) {
      const label = offer.title, base = { checkedAt: now(), current: offer.price, currency: offer.currency, pending: false, nextAt: null };
      if (offer.currency !== 'USD') return { patch: Object.assign(base, { action: 'skip', reason: 'The price of this Item is not known in US dollars' }) };
      let rv;
      if (reads.has(id)) rv = reads.get(id); else { rv = await readTop(offer, ownIds, item.floor); reads.set(id, rv); }
      const shown = rv.top; // the row shows the price of the first seller in the listing
      const patch = Object.assign(base, { competitor: shown ? { price: shown.price, title: shown.title } : null, rivals: rv.rivals, otherVersion: rv.otherVersion });
      const it = Object.assign({}, item, { raise: c.raise });
      let d;
      if (rv.comp) d = E.decide(it, offer.price, rv.prices, true);
      else if (rv.first || rv.under) { // nobody at or above the floor is listed above us: the price stays, only a price under the floor is lifted
        d = E.decide(it, offer.price, [], true);
        if (d.action === 'hold') d = { action: 'hold', target: offer.price, reason: rv.under ? 'Every seller listed above you is under your floor, price kept' : 'Already the first listed seller, price kept' };
      } else d = { action: 'hold', target: offer.price, reason: 'No sellers could be read, price kept' }; // an empty or unusable read never changes a price
      if (d.rival != null && rv.comp) { const pick = rv.prices.indexOf(d.rival); if (pick > 0) patch.competitor = { price: d.rival, title: '' }; }
      Object.assign(patch, { target: d.target, action: d.action, read: { seen: rv.seen, same: rv.rivals, group: rv.group, other: rv.otherVersion }, reason: d.reason + (rv.otherVersion && rv.comp ? ' (' + rv.otherVersion + ' other version(s) left out)' : '') });
      return { patch, d, label };
    }

    // ---- the repricing check ----
    async function cycle(manual) { // one check, plus one line in the run history when it really ran
      const start = now(), c = await cfg(), r = await check(manual);
      if (o.onRun && r.ran) o.onRun({ start, end: now(), mode: c.mode, manual: !!manual, ok: !!r.ok, checked: r.checked || 0, changes: r.changes || 0, errors: r.errors || 0, why: r.ok ? '' : String(r.message || (r.rest ? 'Rival search is resting' : '')).slice(0, 300) });
      return r;
    }
    async function check(manual) {
      if (running) return { ok: false, message: 'A check is already running.' };
      running = true;
      try { await st.set({ itemRunning: { at: now() } }); } catch (e) { /* only for the status bar */ }
      const t0 = now(); let changes = 0, checked = 0, errors = 0;
      try {
        const c = await cfg();
        if (c.mode === 'off') return { ok: false, message: LBL + ' pricing is Off. Choose Dry or Live first.' };
        if (!(await isAllowed(ALLOW))) return { ok: false, message: NOT_ALLOWED };
        const ids = Object.keys(c.items).filter((id) => c.items[id].auto && c.items[id].on !== false);
        if (!ids.length) return { ok: false, message: 'No item has auto pricing on.' };
        await gate();
        const mine = await listForCheck(manual);
        const byId = new Map(mine.map((x) => [x.id, x])), ownIds = new Set(mine.map((x) => x.id));
        const rt0 = (await read('itemRuntime')) || {};
        ids.sort((a, b) => ((rt0[a] || {}).checkedAt || 0) - ((rt0[b] || {}).checkedAt || 0)); // the longest waiting first
        const reads = new Map(), patches = new Map(), plans = [];
        // each item's result is saved as soon as it is known, so the rows fill in while the check is still running
        let saving = Promise.resolve(); const setPatch = patches.set.bind(patches);
        patches.set = (id, pt) => { setPatch(id, pt); saving = saving.then(async () => { const r0 = (await read('itemRuntime')) || {}; r0[id] = Object.assign(r0[id] || {}, pt); await st.set({ itemRuntime: r0 }); }).catch(() => {}); return patches; };
        let abort = null; const queue2 = ids.slice();
        const work = async () => {
          while (queue2.length && !abort) {
            const id = queue2.shift();
            if (now() - t0 > 4 * 60e3) return; // the rest is first in line next time
            const item = c.items[id], offer = byId.get(id), base = { checkedAt: now(), pending: false, nextAt: null };
            if (!offer) { patches.set(id, Object.assign(base, { action: 'gone', reason: 'Gone from Eldorado. Not priced.' })); continue; }
            const label = offer.title;
            if (offer.state === 'Paused') { const c2 = await cfg(); if (c2.items[id] && c2.items[id].auto) { c2.items[id].auto = false; await saveCfg(c2); await log({ kind: 'action', id, title: label, text: 'Paused on Eldorado: auto pricing is off for this item.' }); } patches.set(id, Object.assign(base, { current: offer.price, action: 'skip', reason: 'Paused. Auto pricing is off for this item.' })); continue; }
            if (offer.state !== 'Active') { patches.set(id, Object.assign(base, { current: offer.price, action: 'skip', reason: 'Offer is ' + (offer.state || 'not active').toLowerCase() + ', not priced' })); continue; }
            if (!(await isAllowed(TOP ? 'topups' : E.typeOf(offer.category)))) { patches.set(id, Object.assign(base, { current: offer.price, action: 'skip', reason: NOT_ALLOWED })); continue; }
            const pr = E.problems(item);
            if (pr.length) { patches.set(id, Object.assign(base, { current: offer.price, action: 'skip', reason: pr[0] })); continue; }
            // an offer is read only when its turn has come: 3.5 minutes after its last change (and not while it holds after a 429)
            if (c.mode === 'live' || c.mode === 'dry') { const nx = await priceNext(id); if (nx.at > now()) { patches.set(id, { current: offer.price, pending: true, nextAt: nx.at, action: 'wait', reason: nx.why === 'rest' ? 'Holding after a refused change. It can change again at ' + clock(nx.at) + '.' : 'One price change per 3.5 minutes for each offer. Read again at ' + clock(nx.at) + '.' }); continue; } }
            try {
              const r = await examine(c, id, item, offer, ownIds, reads); checked++;
              patches.set(id, r.patch); if (r.d && r.d.action === 'change') plans.push({ id, offer, item, d: r.d, label });
            } catch (e) {
              if (e.status === 429 && !e.rest) { abort = { limited: true, message: e.message }; await log({ kind: 'limited', text: e.message }); return; }
              if (e.code === 'NO_TAB') { patches.set(id, Object.assign(base, { current: offer.price, action: 'skip', reason: e.message })); if (!abort) abort = { message: e.message }; continue; }
              if (e.rest) { patches.set(id, Object.assign(base, { current: offer.price, action: 'skip', reason: e.message })); if (!abort) abort = { rest: true }; continue; }
              errors++; await log({ kind: 'error', id, title: label, text: e.message });
              patches.set(id, Object.assign(base, { action: 'error', reason: e.message }));
              if (e.status === 401 || e.status === 403 || e.code === 'NO_CREDS' || errors >= 3) { abort = { message: e.message }; return; }
            }
          }
        };
        // key reads and rival reads are public: several items at once
        await Promise.all(Array.from({ length: Math.min(c.readParallel, ids.length) }, work));
        // phase 2: apply, biggest gap to the rival first
        plans.sort((a, b) => Math.abs(b.d.target - b.offer.price) - Math.abs(a.d.target - a.offer.price));
        let stopWrites = abort && abort.limited;
        for (const p of plans) {
          const { id, offer, d, label } = p, patch = patches.get(id), rt = (await read('itemRuntime') || {})[id] || {};
          if (stopWrites) { patch.action = 'wait'; patch.reason = 'Eldorado asked to slow down, nothing written'; continue; }
          if (changes >= c.maxChanges) { patch.action = 'wait'; patch.reason = 'This check already made ' + c.maxChanges + ' changes, next check'; continue; }
          if (c.mode === 'dry') { if (rt.lastDryTarget !== d.target) await log({ kind: 'dry', id, title: label, from: offer.price, to: d.target, competitor: patch.competitor && patch.competitor.price, currency: offer.currency, text: 'Would change ' + offer.price.toFixed(2) + ' to ' + d.target.toFixed(2) + '. ' + d.reason }); patch.lastDryTarget = d.target; continue; }
          const waitFor = async () => { const nx = await priceNext(id); if (nx.at <= now()) return false; patch.action = 'wait'; patch.pending = true; patch.nextAt = nx.at; patch.reason = nx.why === 'rest' ? 'Eldorado limited this item. It can change again at ' + clock(nx.at) + '.' : 'One price change per 3.5 minutes for each offer. The next is allowed at ' + clock(nx.at) + '.'; return true; };
          if (await waitFor()) continue;
          if (await waitFor()) continue; await noteCall(id);
          try {
            try { await api('PUT', ME + '/' + id + '/price', { amount: d.target, currency: offer.currency }, { price: true }); } finally { await touchCall(id); } changes++; await okCall(id);
            patch.lastChangeAt = now(); patch.current = d.target; patch.pending = false; patch.nextAt = null; await setRuntime(id, { lastChangeAt: patch.lastChangeAt, current: d.target });
            await log({ kind: 'change', id, title: label, from: offer.price, to: d.target, competitor: patch.competitor && patch.competitor.price, currency: offer.currency, text: 'Changed ' + offer.price.toFixed(2) + ' to ' + d.target.toFixed(2) + '. ' + d.reason });
          } catch (e) {
            if (e.priceLimit || e.code === 'NO_TAB') { const u = await onPriceLimit(id, e.code === 'NO_TAB'); await log({ kind: 'limited', id, title: label, text: e.code === 'NO_TAB' ? e.message : 'Eldorado limited price changes for this item. It can change again at ' + clock(u) + '.' }); patch.action = 'wait'; patch.pending = true; patch.nextAt = u; patch.reason = e.code === 'NO_TAB' ? e.message : 'Eldorado limited this item. It can change again at ' + clock(u) + '.'; continue; }
            if (e.status === 429) { await log({ kind: 'limited', text: e.message }); stopWrites = true; abort = { limited: true, message: e.message }; patch.action = 'wait'; patch.reason = e.message; continue; }
            errors++; await log({ kind: 'error', id, title: label, text: e.message }); patch.action = 'error'; patch.reason = e.message;
            if (c.mode === 'live' && c.stopOnError) { await haltLive(e.message); abort = { halted: true, message: e.message }; break; }
          }
        }
        await saving;
        const rt = (await read('itemRuntime')) || {};
        patches.forEach((pt, id) => { rt[id] = Object.assign(rt[id] || {}, pt); }); await st.set({ itemRuntime: rt });
        if (abort && (abort.limited || abort.halted || abort.message)) return Object.assign({ ok: false, ran: true, changes, checked, errors }, abort);
        await st.set({ itemLastCycle: { at: now(), changes, checked, errors, mode: c.mode } });
        return { ok: true, ran: true, changes, checked, errors };
      } catch (e) {
        await log({ kind: e.status === 429 ? 'limited' : 'error', text: e.message });
        return { ok: false, ran: true, message: e.message, limited: e.status === 429, changes, checked, errors: errors + 1 };
      } finally { running = false; try { await st.set({ itemRunning: null }); } catch (e) { /* ignore */ } try { await scheduleWake(); } catch (e) { /* the next check still runs */ } if (listAfter) { listAfter = false; cfg().then((cc) => { if (cc.listOn !== false) refreshList(); }); } }
    }
    async function haltLive(why) {
      const c = await cfg(); c.mode = 'off'; await saveCfg(c);
      await st.set({ itemHalt: { at: now(), why: String(why).slice(0, 400) } });
      if (o.notify) o.notify('Autorado_Boost: ' + LBL.toLowerCase() + ' pricing stopped', String(why).slice(0, 120) + '. It is now Off.');
    }

    // ---- connection test ----
    async function test() { const items = await listItems(); return { ok: true, count: items.length }; }

    // ---- messages and the clock ----
    async function handle(msg) {
      try {
        if (msg.type === (MT + 'list')) return { ok: true, items: await listItems() };
        if (msg.type === (MT + 'op')) return await op(msg.kind, (msg.ids || []).map(String).slice(0, 100), { amount: msg.amount });
        if (msg.type === (MT + 'run')) return await cycle(true);
        if (msg.type === (MT + 'test')) return await test();
        if (msg.type === (MT + 'rekey')) { const k = (await read('itemKeys')) || {}; (msg.ids || []).forEach((i) => { delete k[String(i)]; }); await st.set({ itemKeys: k }); return { ok: true }; }
        return { ok: false, message: 'Unknown request' };
      } catch (e) { return { ok: false, status: e.status || 0, code: e.code, message: e.message, backoff: e.backoff }; }
    }
    // One alarm wakes the bot when the earliest item that is only waiting for time becomes free, so it does not wait for the next 10-minute check.
    async function scheduleWake() {
      if (!o.alarms) return; const c = await cfg(), rt = (await read('itemRuntime')) || {};
      const due = c.mode === 'live' ? Object.keys(rt).filter((id) => rt[id].pending && rt[id].nextAt && c.items[id] && c.items[id].auto).map((id) => rt[id].nextAt) : [];
      if (!due.length) { o.alarms.clear(AL.wake); return; }
      const bo = await backoff(); o.alarms.create(AL.wake, { when: Math.max(Math.min(...due), bo ? bo.until : 0, now() + 30e3) });
    }
    async function rescheduleList(force, c) {
      if (c.listOn === false) { o.alarms.clear(AL.list); return; } // the sync switch is Off: no background refresh (the Refresh button still works)
      let cur = null; try { cur = o.alarms.get ? await o.alarms.get(AL.list) : null; } catch (e) { /* create it */ }
      if (force || !cur || cur.periodInMinutes !== c.listMinutes) o.alarms.create(AL.list, { delayInMinutes: 1, periodInMinutes: c.listMinutes });
    }
    async function reschedule(force) {
      if (!o.alarms) return; const c = await cfg();
      await rescheduleList(force, c); // the My items refresh runs in every mode
      if (c.mode === 'off') { o.alarms.clear(AL.cycle); o.alarms.clear(AL.wake); return; }
      let cur = null; try { cur = o.alarms.get ? await o.alarms.get(AL.cycle) : null; } catch (e) { /* create it */ }
      const per = c.runSeconds / 60; if (force || !cur || Math.abs(cur.periodInMinutes - per) > 1e-6) o.alarms.create(AL.cycle, { delayInMinutes: per, periodInMinutes: per }); // a worker restart must not push the next check back
      await scheduleWake();
    }
    async function onAlarm(name) { if (name === AL.list) { if ((await cfg()).listOn !== false) await refreshList(); return; } if (name !== AL.cycle && name !== AL.wake) return; const c = await cfg(); if (c.mode !== 'off' && (await isAllowed(ALLOW))) await cycle(false); }

    return { handle, cycle, onAlarm, reschedule, scheduleWake, listItems, refreshList, _state: () => ({ running, token: S.token }) };
  }
  root.EldoItemsBg = { make };
})(typeof self !== 'undefined' ? self : this);

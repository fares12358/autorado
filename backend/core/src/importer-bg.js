// Autorado_Boost: item importer, the service-worker part. Reads another seller's public shop, our own store (for duplicates) and the game forms,
// and publishes rows ONE BY ONE with the site's own add-item call (POST /api/v1/item-management/me/offers, one offer per call; the bulk CSV route does not support CustomItem). Every call goes through an open
// eldorado.gg page (items-page.js), so it carries the site's own session and XSRF header. Nothing here uses the seller API token.
// Rules (fares, 2026-12-29): a fixed 20 s between two uploads; a daily cap from the admin (profile.permissions.importer.perDay, default 100);
// the very first real upload is ONE row that the user confirms; a 429 or 403 rests 10 min and the same row goes again afterwards,
// a second one in a row stops the queue; an answer we cannot read (no reply after the send) is never repeated by itself (it may have been created).
// Storage keys: importQueue {rows:[{id,item,status,error,offerId,envMode,tries}], paused, stopped, startedAt}, importDay {date,n}, importFirst {done,at},
// importRest {until,n}, importLastCall, importLib {games:{id:name}, at}, importForms {gameId:{name,tree,at}}, importOwn {at,items:[...]}, importLog (last 200).
(function (root) {
  const I = root.EldoImport;
  const BASE_GAP = I ? I.LIMITS.gapMs : 20000;

  function make(o) {
    const st = o.storage, now = o.now || (() => Date.now()), sleep = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const gapMs = o.gapMs == null ? BASE_GAP : o.gapMs, readGap = o.readGapMs == null ? 700 : o.readGapMs;
    const read = async (k) => (await st.get(k))[k];
    let running = null, lastRead = 0;
    const fail = (message, extra) => Object.assign(new Error(message), extra || {});

    async function log(entry) { const l = (await read('importLog')) || []; l.unshift(Object.assign({ ts: now() }, entry)); await st.set({ importLog: l.slice(0, 200) }); }
    async function gate() {
      const s = o.getSettings ? await o.getSettings() : {};
      if (s.lockedReason) throw fail('Log in to the account first: ' + (s.lockedMessage || 'the bot is locked.'), { code: 'LOCKED' });
      const m = (await read('master')); if (m && m.on === false) throw fail('The extension is switched Off (the master switch).', { code: 'MASTER_OFF' });
      const p = o.permission ? await o.permission() : { enabled: true, perDay: I.LIMITS.perDay, games: () => true };
      if (!p.enabled) throw fail('The item importer is not enabled for your account. Ask the admin to allow it.', { code: 'NOT_ALLOWED' });
      return p;
    }

    // One call through the page. Reads wait `readGap` after the last read, so a long shop is read calmly.
    async function page(msg, isRead) {
      if (isRead) { const w = lastRead + readGap - now(); if (w > 0) await sleep(w); lastRead = now(); }
      let r; try { r = await o.send(msg); } catch (e) { throw fail(e.message || 'No eldorado.gg page is ready.', { code: e.code || 'NO_TAB' }); }
      if (!r) throw fail('No eldorado.gg page is ready.', { code: 'NO_TAB' });
      return r;
    }
    async function getJson(path) {
      const r = await page({ type: 'itemsFetch', method: 'GET', path, headers: { Accept: 'application/json' } }, true);
      if (r.error && !r.status) throw fail(r.error, { code: 'NET' });
      if (r.status === 429) throw fail('Eldorado asked to slow down (429). Try again in a few minutes.', { status: 429 });
      if (r.status === 401 || r.status === 403) throw fail('Eldorado refused the read (' + r.status + '). Open eldorado.gg, sign in, then try again.', { status: r.status });
      if (r.status < 200 || r.status >= 300) throw fail('Eldorado answered ' + r.status + ' on ' + path.split('?')[0].replace(/[0-9a-f-]{36}/i, '{id}') + '.', { status: r.status });
      try { return JSON.parse(r.text); } catch (e) { throw fail('Eldorado sent an answer that is not JSON.'); }
    }

    // game id -> name, for Items games (cached 7 days)
    async function gameNames() {
      const c = await read('importLib'); if (c && c.at && now() - c.at < 7 * 864e5 && c.games) return c.games;
      const L = await getJson('/api/library?locale=en-US'), games = {};
      (Array.isArray(L) ? L : []).forEach((g) => { if (g && g.category === 'CustomItem') games[String(g.gameId)] = String(g.gameName || g.title || ''); });
      await st.set({ importLib: { at: now(), games } }); return games;
    }
    const treeOf = (nodes) => (nodes || []).filter((n) => !n.isHidden).map((n) => ({ id: String(n.id), value: String(n.value || ''), name: String(n.name || ''), children: treeOf(n.childTradeEnvironments) }));
    async function forms(ids) {
      const cache = (await read('importForms')) || {}, out = {};
      for (const id of ids) {
        const c = cache[id];
        if (c && c.v === 3 && now() - c.at < 24 * 36e5) { out[id] = c; continue; }
        try {
          const j = await getJson('/api/library/' + encodeURIComponent(id) + '/CustomItem?locale=en-US'); let attrs = [];
          try { const a = await getJson('/api/library/' + encodeURIComponent(id) + '/CustomItem/attributes?locale=en-US'); attrs = (Array.isArray(a.attributes) ? a.attributes : []).filter((x) => x && x.id && !x.isTradeEnvironment).map((x) => ({ id: String(x.id), name: String(x.name || x.id), type: String(x.type), required: x.isRequired !== false, multi: !!x.isMultiselect, values: (x.selectValues || []).map((v) => String(v.id)), opts: (x.selectValues || []).map((v) => ({ id: String(v.id), name: String(v.name || v.id) })) })); } catch (e) { if (e.status === 429) throw e; }
          cache[id] = out[id] = { at: now(), name: String(j.gameName || j.title || ''), tree: treeOf(j.tradeEnvironments), attrs, v: 3 };
        }
        catch (e) { if (e.status === 429) throw e; out[id] = null; }
      }
      await st.set({ importForms: cache }); return out;
    }

    // ---------- reading another seller ----------
    async function readShop(url, progress) {
      await gate();
      const p = I.parseShopUrl(url); if (!p) return { ok: false, message: 'That is not an Eldorado seller shop link. Example: https://www.eldorado.gg/users/NAME/shop/CustomItem?gameId=319' };
      const u = await getJson('/api/users/' + encodeURIComponent(p.username) + '/publicByUsername');
      if (!u || !u.id) return { ok: false, message: 'Seller "' + p.username + '" was not found.' };
      const perm0 = o.permission ? await o.permission() : null, mine = Object.keys(I.GAMES).filter((g) => !perm0 || !perm0.games || perm0.games(g)); // supported games the account may import
      if (!mine.length) return { ok: false, message: 'Your account has no games for the importer yet. Ask the admin to add games.' };
      if (p.gameId && !I.gameAllowed(p.gameId)) return { ok: false, message: 'The importer handles only these games for now: ' + mine.map((g) => I.GAMES[g]).join(', ') + '.' };
      if (p.gameId && !mine.includes(String(p.gameId))) return { ok: false, message: 'Your account may not import items of ' + I.GAMES[String(p.gameId)] + '. Allowed: ' + mine.map((g) => I.GAMES[g]).join(', ') + '.' };
      const names = await gameNames(), raw = [];
      for (const gid of (p.gameId ? [String(p.gameId)] : mine)) { // one game at a time: only the supported and allowed games are read
        for (let page = 1; page <= 60; page++) { // 60 pages of 50 = 3000 offers at most
          const j = await getJson('/api/v1/item-management/offers?userId=' + encodeURIComponent(u.id) + '&category=CustomItem&gameId=' + gid + '&pageIndex=' + page + '&pageSize=50');
          (j.results || []).forEach((x) => raw.push(x));
          if (progress) await progress('Reading ' + raw.length + ' items (' + I.GAMES[gid] + ')…');
          if (!j.totalPages || page >= j.totalPages) break;
        }
      }
      const rows = I.toRows(raw, names).filter((r) => I.gameAllowed(r.gameId)), perm = perm0;
      rows.forEach((r) => { if (perm && perm.games && !perm.games(r.gameId)) r.errors = ['Your account is not allowed to sell items in this game.']; r.blocked = !!(r.errors && r.errors.length); });
      // The list answer hides some attributes (Blox Fruits "Fruit type"); the single-offer answer has all of them. Read it only for rows that lack a defined input.
      let detailNote = '';
      try {
        const fm = await forms([...new Set(rows.map((r) => r.gameId))]), need = rows.filter((r) => { const lib = fm[r.gameId]; return lib && (lib.attrs || []).some((a) => (a.type === 'Numeric' ? !((r.nums || {})[a.id] >= 0) : !((r.attrs || {})[a.id] || []).length)); });
        for (let i = 0; i < need.length; i++) {
          if (progress && i % 5 === 0) await progress('Reading the choices of each item… ' + i + ' of ' + need.length);
          try { const d = await getJson('/api/v1/item-management/offers/' + encodeURIComponent(need[i].srcId) + '?includeProduct=true'), o = d && (d.offer || d), pa = I.parseAttrs(o && o.attributes); need[i].attrs = pa.attrs; need[i].nums = pa.nums; }
          catch (e) { if (e.status === 429) { detailNote = 'Eldorado asked to slow down while reading the choices of the items. Read again in a few minutes.'; break; } }
        }
      } catch (e) { if (e.status === 429) detailNote = 'Eldorado asked to slow down while reading the choices. Read again in a few minutes.'; }
      const games = {}; rows.forEach((r) => { games[r.gameId] = games[r.gameId] || { id: r.gameId, name: r.game, count: 0 }; games[r.gameId].count++; });
      return { ok: true, seller: { name: u.username || p.username, id: u.id }, gameId: p.gameId, rows, games: Object.values(games), note: detailNote };
    }
    async function libraries(ids) { await gate(); return { ok: true, forms: await forms([...new Set((ids || []).map(String))]) }; }
    async function readOwn() {
      await gate(); const raw = [];
      for (let page = 1; page <= 100; page++) {
        const j = await getJson('/api/v1/item-management/me/offers?pageIndex=' + page + '&pageSize=50');
        (j.results || []).forEach((x) => raw.push(x));
        if (!j.totalPages || page >= j.totalPages) break;
      }
      const idx = I.ownIndex(raw); await st.set({ importOwn: { at: now(), count: raw.length } });
      return { ok: true, count: raw.length, index: idx, at: now() };
    }

    // ---------- publishing ----------
    async function uploadImage(msg) { // one picture of the user's, uploaded once and used by many rows. Same 20 s rule, same permission.
      await gate();
      const w = Number(await read('importLastCall') || 0) + gapMs - now(); if (w > 0) await sleep(w);
      await st.set({ importLastCall: now() });
      const r = await page({ type: 'importImage', dataUrl: String(msg.dataUrl || ''), name: String(msg.name || 'image'), mime: String(msg.mime || '') });
      if (r.error && !r.status) return { ok: false, message: r.error };
      if (r.status === 429 || r.status === 403) { await st.set({ importRest: { until: now() + I.LIMITS.restMin * 60e3, n: 1, at: now() } }); return { ok: false, message: 'Eldorado answered ' + r.status + '. Wait ' + I.LIMITS.restMin + ' minutes.' }; }
      if (r.status < 200 || r.status >= 300) return { ok: false, message: 'Eldorado answered ' + r.status + ': ' + String(r.text || '').replace(/\s+/g, ' ').slice(0, 160) };
      let j = null; try { j = JSON.parse(r.text); } catch (e) { /* not json */ }
      const paths = j && Array.isArray(j.localPaths) ? j.localPaths : [];
      const urls = paths.map(I.imgUrl).filter(Boolean); if (!urls.length) return { ok: false, message: 'The picture was uploaded but Eldorado sent no picture path.' };
      await log({ kind: 'image', msg: 'Picture uploaded' });
      const sets = {}; sets[urls[urls.length - 1]] = { s: paths[0] || '', l: paths[1] || '', o: paths[paths.length - 1] || '' };
      return { ok: true, url: urls[urls.length - 1], urls, sets };
    }

    const qget = async () => (await read('importQueue')) || { rows: [], paused: false, stopped: '' };
    const qset = (q) => st.set({ importQueue: q });
    const summary = (q) => { const c = { queued: 0, sending: 0, done: 0, failed: 0, unsure: 0 }; q.rows.forEach((r) => { c[r.status] = (c[r.status] || 0) + 1; }); return c; };

    async function enqueue(rows, confirmedFirst) {
      const perm = await gate(), q = await qget();
      const active = q.rows.some((r) => r.status === 'queued' || r.status === 'sending');
      if (active) return { ok: false, message: 'A publish is still running. Stop it or wait until it is done.' };
      const first = await read('importFirst'), list = (rows || []).filter((r) => r && r.item);
      if (!list.length) return { ok: false, message: 'There is nothing to publish.' };
      if (!(first && first.done) && list.length !== 1) return { ok: false, message: 'The first real upload must be ONE item. Select one item (give it a very high price and quantity 1), publish it, then check it on Eldorado.' };
      if (!(first && first.done) && parseInt(list[0].item.qty, 10) !== 1) return { ok: false, message: 'The first real upload must have quantity 1. Change the quantity to 1, publish it, then check it on Eldorado.' };
      if (!(first && first.done) && !confirmedFirst) return { ok: false, message: 'The first upload needs your confirmation.' };
      const off = list.find((r) => !I.gameAllowed(r.item.gameId)); if (off) return { ok: false, message: '"' + off.item.game + '" is not one of the games the importer handles yet.' };
      const bad = list.find((r) => perm.games && !perm.games(r.item.gameId)); if (bad) return { ok: false, message: 'Your account is not allowed to sell items in "' + bad.item.game + '".' };
      const shallow = list.find((r) => !(r.item.price >= 0.01) || !(parseInt(r.item.qty, 10) >= 1) || !String(r.item.title || '').trim() || !(r.item.images || []).length);
      if (shallow) return { ok: false, message: '"' + (shallow.item.title || 'An item') + '" is missing a title, price, quantity or picture.' };
      await qset({ rows: list.map((r) => ({ id: String(r.id), item: r.item, status: 'queued', error: '', offerId: '', envMode: 'name', tries: 0 })), paused: false, stopped: '', startedAt: now() });
      await st.set({ importRest: null });
      await log({ kind: 'start', msg: 'Publish started: ' + list.length + ' item(s)' });
      schedule(); loop().catch(() => {});
      return { ok: true, count: list.length };
    }

    async function saveRow(r) { const cur = await qget(), i = cur.rows.findIndex((x) => x.id === r.id); if (i >= 0) cur.rows[i] = r; await qset(cur); return cur; } // never overwrites a stop or resume pressed meanwhile
    async function setStop(q, why, notify) { const cur = await qget(); cur.stopped = why; cur.paused = true; await qset(cur); await log({ kind: 'stop', msg: why }); if (notify && o.notify) o.notify('Item importer stopped', why); }

    async function sendOne(q, r) {
      r.status = 'sending'; r.tries++; await saveRow(r);
      const body = JSON.stringify(I.createBody(r.item));
      const w = Number(await read('importLastCall') || 0) + gapMs - now(); if (w > 0) await sleep(w);
      await st.set({ importLastCall: now() });
      let res;
      try { res = await page({ type: 'itemsFetch', method: 'POST', path: '/api/v1/item-management/me/offers', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body }); }
      catch (e) { // nothing was sent: no page was ready
        r.status = 'queued'; r.tries = Math.max(0, r.tries - 1); await saveRow(r);
        await st.set({ importRest: { until: now() + 60e3, n: ((await read('importRest')) || {}).n || 0, at: now(), note: 'No eldorado.gg page is ready' } }); return 'wait';
      }
      if (res.error && !res.status) { // the send started but no answer came: it may exist on Eldorado. Never repeat on its own.
        r.status = 'unsure'; r.error = 'No answer from Eldorado (' + String(res.error).slice(0, 120) + '). Check your items before sending this one again.'; await saveRow(r); await setStop(q, 'No answer for "' + r.item.title.slice(0, 40) + '". Check your items first.', true); return 'stop';
      }
      const p = I.parseReply(res.status, res.text);
      if (p.ok) {
        r.status = 'done'; r.error = ''; r.offerId = p.ids[0] || ''; r.at = now();
        const day = await read('importDay'), n = I.usedToday(day, now()) + 1;
        await st.set({ importDay: { date: I.dayKey(now()), n }, importFirst: { done: true, at: now() }, importRest: null });
        await log({ kind: 'done', msg: 'Published "' + r.item.title.slice(0, 60) + '"' + (r.offerId ? ' (' + r.offerId + ')' : ''), id: r.offerId });
        await saveRow(r); return 'ok';
      }
      if (res.status === 429 || res.status === 403) {
        const rest = (await read('importRest')) || {}, n = (rest.n || 0) + 1;
        r.status = 'queued'; await saveRow(r);
        if (n >= 2) { r.error = 'Eldorado refused twice in a row (' + res.status + ').'; await saveRow(r); await setStop(q, 'Eldorado answered ' + res.status + ' twice in a row. The queue is stopped; resume it later by hand.', true); return 'stop'; }
        await st.set({ importRest: { until: now() + I.LIMITS.restMin * 60e3, n, at: now(), status: res.status } });
        await log({ kind: 'rest', msg: 'Eldorado answered ' + res.status + '. Waiting ' + I.LIMITS.restMin + ' min, then the same item goes again.' }); return 'wait';
      }
      if (res.status === 401) { r.status = 'queued'; r.tries = Math.max(0, r.tries - 1); await setStop(q, 'Eldorado says you are signed out (401). Sign in on eldorado.gg and resume.', true); return 'stop'; }
      // a 4xx about the row itself
      const text = p.messages.join(' | ') || ('HTTP ' + res.status);
      r.status = 'failed'; r.error = text.slice(0, 240); await log({ kind: 'fail', msg: '"' + r.item.title.slice(0, 40) + '": ' + text.slice(0, 160) }); await saveRow(r);
      return 'ok';
    }

    // The worker loop. Safe to start twice (one runs). Every pass re-checks the permission, the master switch, the cap and the rest.
    function loop() { if (!running) { running = runLoop().finally(() => { running = null; }); } return running; }
    async function runLoop() {
      let worked = false;
      try {
        for (;;) {
          const q = await qget(); if (q.paused) return;
          const r = q.rows.find((x) => x.status === 'queued'); if (!r) { if (worked) await log({ kind: 'end', msg: 'Publish finished' }).catch(() => {}); return; }
          let perm; try { perm = await gate(); } catch (e) { await setStop(q, e.message, false); return; }
          const rest = await read('importRest'); if (rest && rest.until > now()) return; // the alarm wakes us after the rest
          const cap = Math.max(1, Number(perm.perDay) || I.LIMITS.perDay), used = I.usedToday(await read('importDay'), now());
          if (used >= cap) { await st.set({ importRest: { until: I.midnight(now()), n: 0, at: now(), note: 'Daily limit of ' + cap + ' reached' } }); await log({ kind: 'cap', msg: 'Daily limit of ' + cap + ' reached. Continues tomorrow.' }); return; }
          if (perm.games && !perm.games(r.item.gameId)) { r.status = 'failed'; r.error = 'Your account is not allowed to sell items in this game.'; await saveRow(r); continue; }
          if ((await qget()).paused) return;
          const out = await sendOne(q, r); worked = true; if (out === 'stop' || out === 'wait') return;
        }
      } finally { /* one pass ends */ }
    }
    function schedule() { if (o.alarms) { try { o.alarms.create('import-resume', { periodInMinutes: 1 }); } catch (e) { /* no alarms */ } } }
    async function onAlarm() { const q = await qget(); if (q.paused || !q.rows.some((r) => r.status === 'queued')) { if (o.alarms && !q.rows.some((r) => r.status === 'queued')) { try { o.alarms.clear('import-resume'); } catch (e) { /* ignore */ } } return; } await loop(); }

    async function control(action, id) {
      const q = await qget();
      if (action === 'stop') { q.paused = true; q.stopped = q.stopped || 'Stopped by you.'; await qset(q); return { ok: true }; }
      if (action === 'resume') { q.rows.forEach((r) => { if (r.status === 'sending') r.status = 'unsure'; }); q.paused = false; q.stopped = ''; await qset(q); await st.set({ importRest: null }); schedule(); loop().catch(() => {}); return { ok: true }; }
      if (action === 'retry') { let n = 0; q.rows.forEach((r) => { if (r.status === 'failed') { r.status = 'queued'; r.error = ''; r.envMode = 'name'; n++; } }); await qset(q); return { ok: true, count: n }; }
      if (action === 'requeue') { const r = q.rows.find((x) => x.id === String(id) && (x.status === 'unsure' || x.status === 'failed')); if (!r) return { ok: false, message: 'That item cannot be sent again.' }; r.status = 'queued'; r.error = ''; r.envMode = 'name'; await qset(q); return { ok: true }; }
      if (action === 'clear') { if (q.rows.some((r) => r.status === 'queued' || r.status === 'sending') && !q.paused) return { ok: false, message: 'Stop the publish first.' }; await qset({ rows: [], paused: false, stopped: '' }); return { ok: true }; }
      return { ok: false, message: 'Unknown action.' };
    }

    async function handle(msg) {
      const t = String(msg.type || '').slice(7);
      try {
        if (t === 'read') return await readShop(msg.url, async (text) => { await st.set({ importBusy: { text, at: now() } }); });
        if (t === 'libraries') return await libraries(msg.gameIds);
        if (t === 'own') return await readOwn();
        if (t === 'image') return await uploadImage(msg);
        if (t === 'publish') return await enqueue(msg.rows, !!msg.confirmedFirst);
        if (t === 'control') return await control(String(msg.action), msg.id);
        if (t === 'state') { const q = await qget(), perm = o.permission ? await o.permission() : null; return { ok: true, summary: summary(q), perDay: perm && perm.perDay, used: I.usedToday(await read('importDay'), now()), first: !!((await read('importFirst')) || {}).done }; }
      } catch (e) { return { ok: false, message: e.message || 'It did not work.', code: e.code || '', status: e.status || 0 }; } finally { if (t === 'read') await st.set({ importBusy: null }); }
      return { ok: false, message: 'Unknown request.' };
    }
    return { handle, onAlarm, loop, resume: async () => { const q = await qget(); if (q.paused || !q.rows.some((r) => r.status === 'queued' || r.status === 'sending')) return; const cut = q.rows.filter((r) => r.status === 'sending'); if (cut.length) { cut.forEach((r) => { r.status = 'unsure'; r.error = 'The browser stopped while this item was being sent. Check your items before sending it again.'; }); await setStop(q, 'The browser stopped during an upload. Check your items, then resume.', false); return; } schedule(); return loop(); }, _q: qget };
  }
  root.EldoImportBg = { make };
})(typeof self !== 'undefined' ? self : this);

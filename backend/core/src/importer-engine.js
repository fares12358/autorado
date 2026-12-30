// Autorado_Boost: item importer, the pure part (no network, no chrome API). Reads another seller's public item offers into plain rows,
// finds duplicates against our own store, applies bulk edits, checks a row against the game's form, and writes one CSV row for Eldorado's
// official bulk upload (POST /api/offerUser/me/bulkUploadCsv, field csvFile). Used by the service worker, the options page and the tests.
(function (root) {
  const BLOB = 'https://fileserviceusprod.blob.core.windows.net';
  const HEADER = ['Game', 'Offer Title', 'Environment 1', 'Environment 2', 'Environment 3', 'Attributes', 'Image Links', 'Description', 'Quantity', 'Price per Item (USD)', 'Discounts', 'Guaranteed Delivery Time'];
  // GuaranteedDeliveryTime values a seller can pick (Eldorado's enum without Automated and NotApplicable, which are not seller choices).
  const DELIVERY = ['Minute5', 'Minute20', 'Hour1', 'Hour2', 'Hour3', 'Hour5', 'Hour8', 'Hour12', 'Day1', 'Day2', 'Day3', 'Day5', 'Day7', 'Day10', 'Day14', 'Day28', 'Day45', 'Day60', 'Day80', 'Day100', 'Instant'];
  const DELIVERY_LABEL = { Minute5: '5 min', Minute20: '20 min', Hour1: '1 h', Hour2: '2 h', Hour3: '3 h', Hour5: '5 h', Hour8: '8 h', Hour12: '12 h', Day1: '1 day', Day2: '2 days', Day3: '3 days', Day5: '5 days', Day7: '7 days', Day10: '10 days', Day14: '14 days', Day28: '28 days', Day45: '45 days', Day60: '60 days', Day80: '80 days', Day100: '100 days', Instant: 'Instant' };
  const LIMITS = { title: 160, desc: 2000, gapMs: 20000, restMin: 10, perDay: 100 };
  const cents = (n) => Math.round(Number(n) * 100) / 100;
  const str = (v) => (v == null ? '' : String(v));
  const norm = (s) => str(s).toLowerCase().replace(/\s+/g, ' ').trim();

  // Seller page link or bare name -> { username, gameId }. The category must be items (or missing).
  function parseShopUrl(input) {
    const t = str(input).trim(); if (!t) return null;
    if (!/[/.]/.test(t)) return /^[\w.\-]{2,40}$/.test(t) ? { username: t, gameId: null } : null;
    let u; try { u = new URL(/^https?:/i.test(t) ? t : 'https://' + t); } catch (e) { return null; }
    if (!/(^|\.)eldorado\.gg$/i.test(u.hostname)) return null;
    const m = u.pathname.match(/\/users\/([^/]+)\/shop(?:\/([A-Za-z]+))?/i); if (!m) return null;
    if (m[2] && m[2].toLowerCase() !== 'customitem') return null;
    const g = u.searchParams.get('gameId');
    return { username: decodeURIComponent(m[1]), gameId: g && /^\d+$/.test(g) ? g : null };
  }
  // The games the importer handles for now (fares, 2026-12-29): matched by Eldorado game id.
  const GAMES = { '70': 'Roblox', '319': 'Arc Raiders', '204': 'Murder Mystery 2', '202': 'Blox Fruits', '515': 'ROB RUN', '207': 'Roblox Rivals', '201': 'Adopt Me', '452': 'Steal an Egg' };
  const gameAllowed = (id) => Object.prototype.hasOwnProperty.call(GAMES, String(id));
  const imgUrl = (name) => { const n = str(name); if (!n) return ''; if (/^https:\/\//i.test(n)) return n; return BLOB + (n.charAt(0) === '/' ? n : '/offerimages/' + n); };
  const bestImage = (im) => (im ? imgUrl(im.originalSizeImage || im.largeImage || im.smallImage) : '');

  // Attributes of an offer: Select = values list, Numeric = a plain number. NOTE: the LIST answer leaves out some attributes (for example Blox Fruits "Fruit type");
  // the single-offer answer has them all.
  function parseAttrs(list) {
    const attrs = {}, nums = {};
    (list || []).forEach((a) => { if (a && a.id) { const ids = (Array.isArray(a.values) ? a.values : []).map((v) => str(v && v.id)).filter(Boolean); if (ids.length) attrs[a.id] = ids; else if (a.type === 'Numeric' && typeof a.value === 'number' && isFinite(a.value)) nums[a.id] = a.value; } });
    return { attrs, nums };
  }
  // One offer (public row {offer, ...} or own row, flat) -> a plain row.
  function fromOffer(raw, names) {
    const f = raw && raw.offer ? raw.offer : raw; if (!f) return null;
    const envs = (f.tradeEnvironmentValues || []).map((v) => ({ name: str(v.name), value: str(v.value), id: str(v.id) }));
    const { attrs, nums } = parseAttrs(f.attributes);
    const usd = f.pricePerUnitInUSD && Number(f.pricePerUnitInUSD.amount) > 0 ? f.pricePerUnitInUSD.amount : (f.pricePerUnit && (!f.pricePerUnit.currency || f.pricePerUnit.currency === 'USD') ? f.pricePerUnit.amount : null);
    const images = [bestImage(f.mainOfferImage)].concat((f.offerImages || []).map(bestImage)).filter(Boolean);
    const imgSets = {}; [f.mainOfferImage].concat(f.offerImages || []).forEach((im) => { if (im && bestImage(im)) imgSets[bestImage(im)] = { s: str(im.smallImage), l: str(im.largeImage), o: str(im.originalSizeImage) }; });
    return {
      srcId: str(f.id), gameId: str(f.gameId), game: (names && names[f.gameId]) || str(f.gameCategoryTitle) || ('Game ' + f.gameId),
      title: str(f.offerTitle), desc: str(f.description), price: usd == null ? null : cents(usd), qty: Math.max(0, parseInt(f.quantity, 10) || 0),
      delivery: str(f.guaranteedDeliveryTime), envs, attrs, nums,
      discounts: (f.volumeDiscounts || []).map((d) => ({ q: Number(d.quantity), p: Number(d.percentage) })).filter((d) => d.q > 0 && d.p > 0),
      images, imgSets, state: str(f.offerState)
    };
  }
  // Rows get a local id and the working fields (status, errors, dup). Order is kept.
  function toRows(list, names, seed) {
    let n = seed || 0; const seen = new Set(), out = [];
    (list || []).forEach((r) => { const it = fromOffer(r, names); if (!it || (it.srcId && seen.has(it.srcId))) return; if (it.srcId) seen.add(it.srcId); it.id = 'r' + (++n); it.errors = []; it.dup = null; it.pub = null; out.push(it); });
    return out;
  }

  // Duplicate key: same game + same product (environment path), and for games without products the same title. Attributes count too.
  function dupKey(it) {
    const attrs = Object.keys(it.attrs || {}).sort().map((k) => k + '=' + (it.attrs[k] || []).slice().sort().join(',')).join(';');
    const prod = (it.envs && it.envs.length) ? it.envs.map((e) => e.id).join('>') : 'T:' + norm(it.title);
    const nm = Object.keys(it.nums || {}).sort().map((k) => k + '=' + it.nums[k]).join(';');
    return str(it.gameId) + '|' + prod + '|' + attrs + (nm ? '|' + nm : '');
  }
  function ownIndex(ownRows) {
    const idx = {};
    (ownRows || []).forEach((r) => { const it = fromOffer(r); if (it) { const k = dupKey(it); (idx[k] = idx[k] || []).push({ id: it.srcId, title: it.title, state: it.state }); } });
    return idx;
  }
  // Marks rows that already exist in our store (dup = {id, title, state}). `inQueue` = keys of rows already in this import, to catch the same product twice.
  function markDuplicates(rows, idx, opt) {
    const seen = new Map(); let n = 0;
    rows.forEach((r) => {
      const k = dupKey(r), own = idx && idx[k] && idx[k][0];
      r.dup = own ? { kind: 'store', id: own.id, title: own.title, state: own.state } : (r.pub && r.pub.status === 'done' ? null : (opt && opt.same && seen.has(k) ? { kind: 'same', id: seen.get(k) } : null));
      if (!seen.has(k)) seen.set(k, r.id);
      if (r.dup) n++;
    });
    return n;
  }

  // ---------- bulk edits (each returns the changed row count) ----------
  function roundPrice(p, how) {
    if (how === '0.5') return Math.round(p * 2) / 2; if (how === '1') return Math.round(p);
    if (how === '.99') return Math.max(0.99, Math.floor(p) + 0.99); if (how === '.49') return Math.max(0.49, Math.floor(p) + 0.49);
    return cents(p);
  }
  // rule: { mode: 'set' | 'add' | 'pct' | 'mul', value, round }
  function newPrice(p, rule) {
    const v = Number(String(rule.value).replace(',', '.')); if (!isFinite(v)) return null;
    let x = rule.mode === 'set' ? v : rule.mode === 'add' ? Number(p) + v : rule.mode === 'pct' ? Number(p) * (1 + v / 100) : rule.mode === 'mul' ? Number(p) * v : null;
    if (x == null || !isFinite(x)) return null;
    x = roundPrice(x, rule.round); return x >= 0.01 ? cents(x) : null;
  }
  function editPrice(rows, rule) { let n = 0; rows.forEach((r) => { const p = r.price == null && rule.mode !== 'set' ? null : newPrice(r.price, rule); if (p != null && p !== r.price) { r.price = p; n++; } }); return n; }
  function editQty(rows, q) { const v = parseInt(q, 10); if (!(v >= 1)) return 0; let n = 0; rows.forEach((r) => { if (r.qty !== v) { r.qty = v; n++; } }); return n; }
  function editDelivery(rows, d) { if (!DELIVERY.includes(d)) return 0; let n = 0; rows.forEach((r) => { if (r.delivery !== d) { r.delivery = d; n++; } }); return n; }
  // rule: { mode: 'replace' | 'prefix' | 'suffix' | 'find', text, find }. Tokens {title}, {game}. Cut to the limit.
  function fill(t, r) { return str(t).replace(/\{title\}/gi, r.title).replace(/\{game\}/gi, r.game); }
  function editText(rows, field, rule) {
    const max = field === 'title' ? LIMITS.title : LIMITS.desc; let n = 0;
    rows.forEach((r) => {
      const cur = str(r[field]), t = fill(rule.text, r); let v;
      if (rule.mode === 'replace') v = t; else if (rule.mode === 'prefix') v = t + cur; else if (rule.mode === 'suffix') v = cur + t;
      else if (rule.mode === 'find') { if (!rule.find) return; v = cur.split(rule.find).join(t); } else return;
      v = v.slice(0, max); if (v !== cur) { r[field] = v; n++; }
    });
    return n;
  }
  function editImages(rows, urls) { const u = (urls || []).map(str).filter((x) => /^https:\/\//i.test(x)); if (!u.length) return 0; rows.forEach((r) => { r.images = u.slice(); }); return rows.length; }
  const cleanUrls = (text) => str(text).split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);

  // ---------- checking a row against the game's form ----------
  // lib = { name, tree } with tree = [{id, value, name, children:[...]}]. Returns a list of problems (empty = ready).
  function pathCheck(tree, envs) {
    if (!tree || !tree.length) return envs.length ? [] : []; // a game without environments: nothing to choose (extra values are dropped when the row is written)
    let level = tree; const probs = [];
    for (let i = 0; i < envs.length; i++) {
      const node = level.find((x) => x.id === envs[i].id);
      if (!node) { probs.push('"' + (envs[i].value || envs[i].id) + '" is not a choice in this game any more.'); return probs; }
      level = node.children || [];
    }
    if (!envs.length) probs.push('Choose the ' + str(tree[0].name || 'item type').toLowerCase() + ' (and the next choices) in Edit.'); else if (level.length) probs.push('Pick the next choice (' + str(level[0].name) + ').');
    return probs;
  }
  function validate(it, lib) {
    const p = [];
    if (!lib) p.push('The game form could not be read.');
    else p.push(...pathCheck(lib.tree, it.envs || []));
    if (lib && Array.isArray(lib.attrs)) lib.attrs.forEach((a) => { // a wrong value blocks; a missing one is only a warning (see warnings())
      if (a.type === 'Numeric') return;
      const v = (it.attrs || {})[a.id] || [];
      if (v.some((x) => a.values.length && !a.values.includes(x))) p.push('"' + a.name + '" has a choice this game does not offer.');
    });
    if (!str(it.title).trim()) p.push('The title is empty.'); else if (it.title.length > LIMITS.title) p.push('The title is longer than ' + LIMITS.title + '.');
    if (str(it.desc).length > LIMITS.desc) p.push('The description is longer than ' + LIMITS.desc + '.');
    if (!(it.price >= 0.01)) p.push('The price is missing.');
    if (!(parseInt(it.qty, 10) >= 1)) p.push('The quantity must be 1 or more.');
    if (!DELIVERY.includes(it.delivery)) p.push(it.delivery === 'Automated' || it.delivery === 'Instant' ? 'The seller uses automatic delivery, which cannot be copied. Choose a delivery time.' : 'Choose a delivery time.');
    if (!(it.images || []).length) p.push('There is no picture.'); else if ((it.images || []).some((u) => !fileName(u))) p.push('A picture must be one that is already on Eldorado (a picture from the seller, or uploaded with "Use my picture").');
    return p;
  }

  // ---------- CSV ----------
  const cell = (v) => { const s = str(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  // envMode: 'name' (the shown text, e.g. Weapons) or 'id' (e.g. 13). Only as many cells as the game has levels; 3 columns in all.
  function csvRow(it, envMode) {
    const e = (it.envs || []).slice(0, 3).map((x) => (envMode === 'id' ? x.id : x.value)); while (e.length < 3) e.push('');
    const a = it.attrs && Object.keys(it.attrs).length ? JSON.stringify(it.attrs) : '{}';
    const d = JSON.stringify((it.discounts || []).map((x) => ({ Quantity: x.q, Percentage: x.p })));
    return [it.game, it.title, e[0], e[1], e[2], a, JSON.stringify(it.images || []), it.desc, parseInt(it.qty, 10), cents(Math.max(0.01, it.price)).toFixed(2), d, it.delivery];
  }
  function buildCsv(items, envMode) { return [HEADER].concat(items.map((i) => csvRow(i, envMode))).map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'; }

  // Inputs of the game that this item has no value for. They never block publishing: not every input applies to every item (Eldorado answers if one is really needed).
  function warnings(it, lib) {
    const w = []; if (!lib || !Array.isArray(lib.attrs)) return w;
    lib.attrs.forEach((a) => { const has = a.type === 'Numeric' ? (it.nums || {})[a.id] >= 0 : ((it.attrs || {})[a.id] || []).length; if (!has) w.push(a.name); });
    return w;
  }

  // ---------- the create call (the site's own add-item form: POST /api/v1/item-management/me/offers) ----------
  // The bulk CSV route answers "Category CustomItem is not supported" for items (only Currency/TopUp), so each item is created like the site's form does.
  const fileName = (u) => { const s = str(u); if (!s.startsWith(BLOB)) return ''; return s.slice(BLOB.length).replace(/^\/offerimages\//, '').replace(/^\//, ''); };
  function createBody(it) {
    const names = (it.images || []).filter((u) => fileName(u));
    // The three sizes are three DIFFERENT file names (the server limits the JSON to 300 characters, so full URLs or one name x3 are too long).
    const img = (u) => { const o = fileName(u), k = (it.imgSets || {})[u], g = (n) => fileName(imgUrl(n)); return k && k.o ? { smallImage: g(k.s || k.o), largeImage: g(k.l || k.o), originalSizeImage: g(k.o) } : { smallImage: o.replace(/Original(\.\w+)$/, 'Small$1'), largeImage: o.replace(/Original(\.\w+)$/, 'Large$1'), originalSizeImage: o }; };
    const envs = it.envs || [], attrIds = [];
    // The site form sends one entry per attribute: Select = {id: attributeId, type, values: [valueIds]}, Numeric = {id, type, value: number}.
    Object.keys(it.attrs || {}).forEach((k) => { if ((it.attrs[k] || []).length) attrIds.push({ id: k, type: 'Select', values: it.attrs[k].map(str) }); });
    Object.keys(it.nums || {}).forEach((k) => attrIds.push({ id: k, type: 'Numeric', value: Number(it.nums[k]) }));
    const aug = { gameId: str(it.gameId), category: 'CustomItem' };
    if (envs.length) aug.tradeEnvironmentId = str(envs[envs.length - 1].id);
    if (attrIds.length) aug.offerAttributes = attrIds;
    const pricing = { quantity: parseInt(it.qty, 10), minQuantity: 1, pricePerUnit: { amount: cents(Math.max(0.01, it.price)), currency: 'USD' } };
    if ((it.discounts || []).length) pricing.volumeDiscounts = it.discounts.map((x) => ({ quantity: parseInt(x.q, 10), percentage: parseInt(x.p, 10) }));
    return { augmentedGame: aug, details: { offerTitle: str(it.title), mainOfferImage: img(names[0]), offerImages: names.slice(1).map(img), description: str(it.desc), guaranteedDeliveryTime: str(it.delivery), pricing } };
  }

  // ---------- the answer of the upload ----------
  function parseReply(status, text) {
    let j = null; try { j = text ? JSON.parse(text) : null; } catch (e) { /* not json */ }
    const msgs = [];
    if (j && Array.isArray(j.messages)) msgs.push(...j.messages.map(str));
    if (j && !Array.isArray(j) && typeof j === 'object') { ['message', 'title', 'detail', 'error'].forEach((k) => { if (typeof j[k] === 'string') msgs.push(j[k]); }); if (j.errors && typeof j.errors === 'object') Object.keys(j.errors).forEach((k) => msgs.push(k + ': ' + [].concat(j.errors[k]).join(' '))); }
    if (!msgs.length && text && !j) msgs.push(str(text).replace(/\s+/g, ' ').slice(0, 200));
    const ids = Array.isArray(j) ? j.map(str).filter(Boolean) : (j && Array.isArray(j.ids) ? j.ids.map(str) : (j && (j.id || (j.offer && j.offer.id) || j.offerId) ? [str(j.id || (j.offer && j.offer.id) || j.offerId)] : []));
    const ok = status >= 200 && status < 300;
    return { ok, ids, messages: msgs.map((m) => m.replace(/\s+/g, ' ').slice(0, 240)), status };
  }
  const isEnvError = (msgs) => !msgs.length || msgs.some((m) => /environment|trade|item (type|name)|category|not found|invalid/i.test(m));

  // ---------- daily cap ----------
  const dayKey = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const usedToday = (day, t) => (day && day.date === dayKey(t) ? Number(day.n) || 0 : 0);
  const midnight = (t) => { const d = new Date(t); d.setHours(24, 0, 0, 0); return d.getTime(); };
  const sameFilter = (r, f) => (f.game === 'all' || r.gameId === f.game) && (!f.q || (r.title + ' ' + r.game + ' ' + r.envs.map((e) => e.value).join(' ')).toLowerCase().includes(f.q.toLowerCase()));

  const api = { parseAttrs, warnings, GAMES, gameAllowed, BLOB, HEADER, DELIVERY, DELIVERY_LABEL, LIMITS, parseShopUrl, imgUrl, fromOffer, toRows, dupKey, ownIndex, markDuplicates, newPrice, editPrice, editQty, editDelivery, editText, editImages, cleanUrls, pathCheck, validate, createBody, fileName, csvRow, buildCsv, parseReply, isEnvError, dayKey, usedToday, midnight, sameFilter, cents };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EldoImport = api;
})(typeof self !== 'undefined' ? self : this);

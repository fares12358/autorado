// Autorado_Boost: item auto-pricing, the pure part (no network, no chrome API). Used by the service worker and by the tests.
// Prices are plain numbers in the offer's own currency. All money is rounded to cents.
(function (root) {
  const cents = (n) => Math.round(Number(n) * 100) / 100;
  const num = (v) => { if (v === '' || v === null || v === undefined) return null; const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) && n >= 0 ? n : null; };

  const DEFAULTS = {
    mode: 'off',             // off | dry | live (own switch, separate from the boosting bot)
    runSeconds: 60,          // the bot runs every N seconds (the user's setting, 30 to 300)
    gapSeconds: 4,           // pause between two seller-API calls (2 or more). One call at a time. Not shown in the UI.
    maxChanges: 20,          // most price changes in one check (the price budget below is the real limit)
    readParallel: 4,         // FIXED: items whose rivals are read at the same time
    listOn: true,            // the background sync of My items / My top-ups (its own On/Off switch, apart from the pricing bot)
    listSeconds: 5,          // how often the background sync reads the My items list (5 to 300 s; the user's setting)
    priceGapSeconds: 210,    // fixed: 3.5 minutes between two price changes of the SAME offer (measured: 3 min got a 429 on the 4th change, 3.5 min passed 9 of 9). Not a setting.
    raise: false,            // one switch for all items: raise a price when the rivals raise (off = the bot only lowers)
    stopOnError: true,       // Live: a failed write (not 429) switches item pricing off
    items: {}                // offer id -> { auto, floor, ceiling, step, raise, noCompetitor, search, title, game }
  };
  const ITEM_DEFAULTS = { auto: true, on: true, floor: null, ceiling: null, step: 0.01, raise: true, noCompetitor: 'hold', search: '' };

  function mergeConfig(saved) {
    const s = saved && typeof saved === 'object' ? saved : {};
    const c = Object.assign({}, DEFAULTS, s);
    c.mode = ['off', 'dry', 'live'].includes(c.mode) ? c.mode : 'off';
    c.runSeconds = Math.max(30, Math.min(300, Math.round(num(c.runSeconds) || DEFAULTS.runSeconds))); delete c.intervalMin;
    c.gapSeconds = Math.max(2, Math.min(120, num(c.gapSeconds) || DEFAULTS.gapSeconds));
    c.maxChanges = Math.max(1, Math.min(500, Math.round(num(c.maxChanges) || DEFAULTS.maxChanges)));
    c.listOn = c.listOn !== false;
    c.listSeconds = Math.max(5, Math.min(300, Math.round(num(c.listSeconds) || DEFAULTS.listSeconds))); delete c.listMinutes; // the old minutes setting is dropped
    delete c.cooldownMin; // removed setting: an old saved value is dropped
    // Fixed by decision (fares, 2026-12-28): 3 price changes per 10 minutes, a check every 10 minutes, 4 items read at once. Saved values are ignored.
    delete c.maxPriceChanges; delete c.priceWindowMin; c.readParallel = DEFAULTS.readParallel; 
    c.priceGapSeconds = DEFAULTS.priceGapSeconds; // fixed 3.5 min per offer, an old saved value is ignored
    c.stopOnError = c.stopOnError !== false; c.raise = c.raise === true;
    c.items = {};
    Object.keys(s.items || {}).forEach((id) => { c.items[id] = mergeItem(s.items[id]); });
    return c;
  }
  function mergeItem(it) {
    const o = Object.assign({}, ITEM_DEFAULTS, it || {});
    o.floor = num(o.floor); o.ceiling = num(o.ceiling);
    // The step is a money amount only. An old percent step is kept as stepWasPercent; the service worker converts it once using the price.
    if (o.stepType === 'percent' && num(o.step) !== null && !o.stepWasPercent) { o.stepWasPercent = num(o.step); o.step = null; }
    delete o.stepType;
    o.step = num(o.step); if (o.step === null) o.step = ITEM_DEFAULTS.step;
    if (!o.stepWasPercent) delete o.stepWasPercent;
    o.raise = o.raise !== false; o.auto = o.auto !== false; o.on = o.on !== false; // auto = listed on the Auto pricing page; on = priced (switch on that page)
    o.noCompetitor = o.noCompetitor === 'ceiling' ? 'ceiling' : 'hold';
    o.search = String(o.search || '').slice(0, 120);
    return o;
  }
  // Problems that make an item unusable for auto pricing. Empty list = fine.
  function problems(it) {
    const out = [];
    if (it.floor === null || it.floor === undefined) out.push('Set a floor price');
    else if (it.floor <= 0) out.push('The floor must be above 0');
    if (it.ceiling !== null && it.ceiling !== undefined && it.floor !== null && it.ceiling < it.floor) out.push('The ceiling is below the floor');
    if (!(it.step >= 0.01)) out.push('The step must be at least 0.01');
    return out;
  }
  const clamp = (v, lo, hi) => { let r = v; if (hi !== null && hi !== undefined && r > hi) r = hi; if (lo !== null && lo !== undefined && r < lo) r = lo; return r; };

  // The decision for one item. competitor = lowest price of another seller (number) or null when there is none.
  // Returns { action: 'change'|'hold'|'skip', target, reason }.
  function decide(item, current, competitor, complete) {
    const p = problems(item);
    if (p.length) return { action: 'skip', target: null, reason: p[0] };
    if (!(current >= 0)) return { action: 'skip', target: null, reason: 'Current price unknown' };
    // competitor: null, one price, or the prices of all rivals in our delivery group (cheapest first).
    const prices = competitor === null || competitor === undefined ? [] : (Array.isArray(competitor) ? competitor : [competitor]);
    let target, why, rival = null;
    // A price below the floor is lifted to the floor (or just under the cheapest rival if that is higher), whatever the Raise switch says. Only items with auto pricing on get here.
    const below = cents(current) < cents(item.floor);
    if (!prices.length) {
      if (!below) return { action: 'hold', target: current, reason: 'No other seller found, price kept' };
      const t = cents(clamp(item.floor, item.floor, item.ceiling));
      return Math.abs(t - current) < 0.01 ? { action: 'hold', target: current, reason: 'Already at your floor' } : { action: 'change', target: t, reason: 'Your price is below your floor, raising it to the floor', rival: null };
    }
    // fares' rule (replaces the pricing file's skip rule): always follow the CHEAPEST rival in our delivery group; if going under it
    // would pass the floor (or it is at/below the floor), the price is the floor. Never skip up to a dearer rival.
    rival = prices[0];
    const raw = cents(rival - item.step);
    target = cents(clamp(raw, item.floor, item.ceiling));
    if (raw < item.floor) why = 'Cheapest other seller is ' + rival.toFixed(2) + ', going no lower than your floor';
    else why = item.ceiling !== null && raw > item.ceiling ? 'Capped at your ceiling' : 'Cheapest other seller is ' + rival.toFixed(2);
    if (target > current && !item.raise && !below) return { action: 'hold', target: current, reason: 'Would raise the price, raising is off', rival };
    if (Math.abs(target - current) < 0.01) return { action: 'hold', target: current, reason: 'Already at ' + current.toFixed(2) + '. ' + why, rival };
    return { action: 'change', target, reason: why, rival };
  }

  // One offer from the API -> what the page needs. Unknown fields stay null.
  function normalizeOffer(d) {
    d = d || {};
    const o = d.offer || d, m = o.pricePerUnit || {};
    const img = o.mainOfferImage || {};
    const attr = (o.offerAttributeIdValues || []).map((x) => x && (x.attributeId || x.id)).filter(Boolean)[0] || (o.productImage && o.productImage.attributeId) || null;
    return {
      id: String(o.id || ''), userId: o.userId || null, title: o.offerTitle || o.gameCategoryTitle || '(no title)',
      gameId: o.gameId == null ? '' : String(o.gameId), game: o.gameSeoAlias || '', category: o.category || 'CustomItem',
      price: typeof m.amount === 'number' ? m.amount : null, currency: m.currency || 'USD',
      usd: o.pricePerUnitInUSD && typeof o.pricePerUnitInUSD.amount === 'number' ? o.pricePerUnitInUSD.amount : null,
      state: o.offerState || '', qty: o.quantity == null ? null : o.quantity, delivery: o.guaranteedDeliveryTime || '',
      image: img.smallImage || img.largeImage || '', attributeId: attr
    };
  }
  const list = (j) => Array.isArray(j) ? j : (j && (j.results || j.items || j.data)) || [];

  // Lowest price of another seller for the same currency. offers: raw list from the public endpoint.
  function cheapestOther(offers, myUserId, myId, currency) {
    let best = null;
    for (const raw of list(offers)) {
      const o = normalizeOffer(raw);
      if (!o.id || o.id === myId || (myUserId && o.userId === myUserId)) continue;
      if (o.state && o.state !== 'Active') continue;
      if (o.price === null || o.currency !== currency) continue;
      if (!best || o.price < best.price) best = o;
    }
    return best;
  }
  // The public search for the same item. Only game, category and a search text: unverified filters are not guessed.
  function competitorPath(offer, item) {
    const q = [];
    q.push('gameId=' + encodeURIComponent(offer.gameId)); q.push('category=' + encodeURIComponent(offer.category));
    const text = (item && item.search) || offer.title; if (text) q.push('searchQuery=' + encodeURIComponent(text));
    q.push('offerSortingCriterion=Price', 'isAscending=true', 'pageIndex=1', 'pageSize=20');
    return '/api/v1/item-management/offers?' + q.join('&');
  }

  // ---- price timing: Eldorado limits price changes PER OFFER. Measured on a real offer: 3 min apart -> the 4th change was refused (429); 3.5 min apart -> 9 of 9 passed.
  // So one offer is changed at most once per 3.5 min (+1 s margin), counted from its last change call. Different offers do not wait for each other (only the small
  // spacing between seller calls). A refused offer rests 10 min on its own.
  const PRICE_MARGIN_MS = 1000;
  // When may this offer's next price change be sent? The later of: its last change + 3.5 min, and the end of its own 429 rest. `calls` = times of its last change calls.
  function nextPriceAt(calls, rest, lastChangeAt, c, nowMs) {
    let at = nowMs, why = '';
    const last = (calls || []).reduce((m, t) => Math.max(m, t), 0), gapAt = last ? last + c.priceGapSeconds * 1000 + PRICE_MARGIN_MS : 0;
    if (gapAt > at) { at = gapAt; why = 'gap'; }
    if (rest && rest.until > at) { at = rest.until; why = 'rest'; }
    return { at, why };
  }

  // ---- reading other sellers by product key (public search). Never by title. ----
  // Verified on the real site: each level is { name: label of the field ("Item type"), value: the choice ("Gun"), id: "1" }.
  // The search wants the VALUE in tradeEnvironmentValue0..2 (names and ids both give 0 offers). Here `name` holds the value.
  const levelsOf = (o) => (Array.isArray(o.tradeEnvironmentValues) ? o.tradeEnvironmentValues : []).map((v) => typeof v === 'string' ? { id: v, name: v, label: '' } : { id: String(v.id || ''), name: String(v.value || v.name || ''), label: String(v.name || '') }).filter((v) => v.name);
  const attrsOf = (o) => {
    const a = Array.isArray(o.offerAttributeIdValues) && o.offerAttributeIdValues.length ? o.offerAttributeIdValues : (Array.isArray(o.attributes) ? o.attributes : []);
    return a.map((x) => typeof x === 'string' ? x : String((x && (x.attributeIdValue || x.valueId || x.value || x.id || x.attributeId || x.name)) || '')).filter(Boolean).sort();
  };
  function normalizeRival(d) {
    d = d || {}; const o = d.offer || d, user = d.user || {};
    const usd = o.pricePerUnitInUSD && typeof o.pricePerUnitInUSD.amount === 'number' ? o.pricePerUnitInUSD.amount : (o.pricePerUnit && o.pricePerUnit.currency === 'USD' && typeof o.pricePerUnit.amount === 'number' ? o.pricePerUnit.amount : null);
    const attrs = attrsOf(o), key = String(o.standardizedProductKey || '');
    const sure = /chroma/i.test(attrs.join(' ') + ' ' + key);
    return { id: String(o.id || ''), userId: o.userId || user.id || null, title: o.offerTitle || '', price: usd, qty: o.quantity == null ? null : o.quantity, state: o.offerState || '', key, isProduct: o.isProduct === true, levels: levelsOf(o), attrs, delivery: o.guaranteedDeliveryTime || '', chroma: sure, titleChroma: /chroma/i.test(o.offerTitle || '') };
  }
  // What we need to know about our own item, from the public detail read (includeProduct=true).
  function normalizeProduct(d) {
    const r = normalizeRival(d);
    return { key: r.isProduct && r.key ? r.key : '', isProduct: r.isProduct, levels: r.levels, attrs: r.attrs, chroma: r.chroma, titleChroma: r.titleChroma };
  }
  // minutes of the delivery promise; 0 = automated/instant; null = unknown
  function deliveryRank(s) {
    const t = String(s || ''); if (!t) return null; if (/instant|automat/i.test(t)) return 0;
    const m = /(minute|hour|day)s?\D*(\d+)?/i.exec(t); if (!m) return null;
    const n = m[2] ? Number(m[2]) : 1; return { minute: 1, hour: 60, day: 1440 }[m[1].toLowerCase()] * n;
  }
  function sameLevels(a, b) { return a.length === b.length && a.every((x, i) => (x.id && b[i].id ? x.id === b[i].id : x.name.toLowerCase() === b[i].name.toLowerCase())); }
  // own = { key, levels, attrs, chroma, delivery }; rivals = normalized; ownIds = Set of our offer ids.
  // Returns { rivals (cheapest first, same version), group (same or faster delivery), otherVersion }
  function matchRivals(own, rivals, ownIds) {
    const ok = []; let otherVersion = 0;
    for (const r of rivals) {
      if (!r.id || (ownIds && ownIds.has(r.id)) || r.price === null || r.price <= 0 || r.qty === 0 || /^(paused|closed)$/i.test(r.state)) continue;
      if (!r.isProduct || r.key !== own.key) continue;
      const same = sameLevels(r.levels, own.levels) && r.attrs.join('|') === own.attrs.join('|') && (r.chroma || r.titleChroma) === own.chroma;
      if (!same) { otherVersion++; continue; }
      ok.push(r);
    }
    ok.sort((a, b) => a.price - b.price);
    const mine = deliveryRank(own.delivery);
    const group = mine === null ? [] : ok.filter((r) => { const k = deliveryRank(r.delivery); return k !== null && (mine === 0 ? k === 0 : k <= mine); });
    return { rivals: ok, group, otherVersion };
  }
  // Eldorado's own list of offers for the same product, in the default "Recommended" order (the same call the product page makes).
  // A top-up offer (Eldorado "predefined offer") is one pack in one region, e.g. Genshin Impact, 8080 Genesis Crystals, EU. Its title is built from the game,
  // the pack and the region; `top` holds what the rival list needs: the game id, the category, the region values and the pack (attribute id = pack id).
  const pretty = (a) => String(a || '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b\w/g, (m) => m.toUpperCase());
  function normalizeTopup(d) {
    const base = normalizeOffer(d), o = (d && d.offer) || d || {};
    const attrs = (o.attributes || []).filter((a) => a && a.id && a.values && a.values[0] && a.values[0].id).map((a) => ({ id: String(a.id), value: String(a.values[0].id), name: String(a.values[0].name || a.values[0].id) }));
    const tev = (o.tradeEnvironmentValues || []).filter((t) => t && t.value != null).map((t) => ({ index: String(t.id), value: String(t.value) }));
    const game = pretty(o.gameSeoAlias) || base.title;
    base.title = [game].concat(attrs.map((a) => a.name), tev.map((t) => t.value)).filter(Boolean).join(' · ') || base.title;
    base.top = { gameId: base.gameId, attrs, tev };
    return base;
  }
  // The public list of every seller of THIS pack in THIS region, in the order the site shows it (Recommended).
  function topupRivalPath(offer, page) {
    const t = (offer && offer.top) || {}; if (!t.gameId || !t.attrs || !t.attrs.length) return null;
    let q = 'gameId=' + encodeURIComponent(t.gameId) + '&category=TopUp';
    (t.tev || []).slice(0, 3).forEach((x) => { q += '&tradeEnvironmentValue' + encodeURIComponent(x.index) + '=' + encodeURIComponent(x.value); });
    t.attrs.forEach((a) => { q += '&' + encodeURIComponent(a.id) + '=' + encodeURIComponent(a.value); });
    return '/api/v1/predefined-offer-management/offers?' + q + '&pageIndex=' + (page || 1) + '&pageSize=10';
  }
  const topPath = (id, page) => '/api/v1/item-management/offers/' + encodeURIComponent(id) + '/product?pageIndex=' + (page || 1) + '&pageSize=10&useAutoDeliveryScores=true';
  function rivalPath(offer, levels, page, useIds) {
    const q = ['gameId=' + encodeURIComponent(offer.gameId), 'category=CustomItem'];
    levels.slice(0, 3).forEach((v, i) => { const x = useIds ? v.id : v.name; if (x) q.push('tradeEnvironmentValue' + i + '=' + encodeURIComponent(x)); });
    q.push('offerSortingCriterion=Price', 'isAscending=true', 'includeProduct=true', 'pageIndex=' + page, 'pageSize=50');
    return '/api/v1/item-management/offers?' + q.join('&');
  }

  // Eldorado listing category -> the admin's switch name
  const TYPE_OF = { CustomItem: 'items', Account: 'accounts', Currency: 'currency', TopUp: 'topups', GiftCard: 'giftcards' };
  const typeOf = (category) => TYPE_OF[category] || 'items';
  const BACKOFF_MIN = [10]; // after a 429 on reads or tokens everything waits 10 minutes (a price 429 holds only that offer, PRICE_HOLD_MIN)
  const PRICE_HOLD_MIN = 5;
  const backoffMinutes = (step) => BACKOFF_MIN[Math.max(0, Math.min(BACKOFF_MIN.length - 1, step))];

  const api = { normalizeTopup, topupRivalPath, PRICE_HOLD_MIN, typeOf, DEFAULTS, ITEM_DEFAULTS, mergeConfig, mergeItem, problems, decide, normalizeOffer, cheapestOther, competitorPath, backoffMinutes, normalizeRival, normalizeProduct, deliveryRank, matchRivals, rivalPath, topPath, levelsOf, nextPriceAt, PRICE_MARGIN_MS, cents, num, list };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EldoItems = api;
})(typeof self !== 'undefined' ? self : this);

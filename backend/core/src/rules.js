/* Autorado_Boost - pricing + parsing engine. Pure functions, no browser APIs.
   Loaded by the content script, the options page, and node tests. */
(function (root) {
  'use strict';
  const FORMS = root.EldoForms || (typeof require === 'function' ? require('./forms.js') : null); // request forms of every game (src/forms.js)

  const TIERS = ['Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Emerald', 'Diamond', 'Master', 'Grandmaster', 'Challenger'];
  const DIVISION_TIERS = 7; // Iron..Diamond have divisions IV..I
  // Every rank step in order: Iron IV, Iron III, ... Diamond I, Master, Grandmaster, Challenger.
  const RANKS = [];
  TIERS.forEach((t, i) => { if (i < DIVISION_TIERS) ['IV', 'III', 'II', 'I'].forEach((d) => RANKS.push(t + ' ' + d)); else RANKS.push(t); });
  // Price of leaving each rank (one step up), copied from a per-tier price so the defaults stay in sync.
  const divPrices = (tier) => { const o = {}; RANKS.forEach((r) => { o[r] = tier[r.split(' ')[0]] || 0; }); return o; };

  // Delivery dropdown options seen on Eldorado's Create offer modal.
  const DELIVERY_OPTIONS = [{ n: 20, unit: 'min', hours: 20 / 60 }]
    .concat([1, 2, 3, 5, 8, 12].map((n) => ({ n, unit: 'h', hours: n })))
    .concat([1, 2, 3, 5, 7, 10, 14, 28, 45, 60, 80, 100].map((n) => ({ n, unit: 'd', hours: n * 24 })));
  DELIVERY_OPTIONS.forEach((o) => {
    o.label = o.unit === 'min' ? o.n + ' min' : o.unit === 'h' ? o.n + 'h' : o.n === 1 ? '1 day' : o.n + ' days';
    o.enum = (o.unit === 'min' ? 'Minute' : o.unit === 'h' ? 'Hour' : 'Day') + o.n; // GuaranteedDeliveryTime value in the Seller API
  });

  const CHAT_DEFAULT_TEXT = 'Hi {buyer}, I just sent you an offer: ${price} and delivery in {delivery}. Write to me here if you have any question.';
  const norm = (s) => String(s == null ? '' : s).trim().toLowerCase();

  // ---------- defaults (ALL PRICES ARE PLACEHOLDERS - edit on the options page) ----------
  const DEFAULT_SETTINGS = {
    mode: 'off', // 'off' = the bot does nothing | 'dry' = detects and logs what it would do, no action on Eldorado | 'live' = real actions
    pricesReviewed: false, // false on a fresh install: the example prices below are still in place (Live shows a warning)
    pollSeconds: 5,
    notify: true,
    processExistingOnStart: false,
    chatMessage: CHAT_DEFAULT_TEXT, // the global chat text, used by every category set to "global"
    chatDelaySeconds: 3, // wait before opening the chat after an offer
    talkjsAppId: '', // optional; normally read from the chat token
    maxOffersPerHour: 0, // 0 = no limit (the user is in control; set a number to cap)
    maxOffersPerDay: 0, // 0 = no limit
    testBuyer: '', // when filled, the bot acts only on requests from this buyer (test mode)
    stopOnError: true, // Live stops by itself on a 4xx/5xx/429 from the offer POST
    skipMuted: true,
    message:
      'Hi {buyer}! I can boost {currentRank} -> {desiredRank} ({region}, {queue}, {completion}) for ${price} in about {delivery}. Starting right away, safe and professional. Message me any time!',
    games: {
      '17': {
        name: 'League of Legends',
        enabled: true,
        categories: {
          '5': {
            name: 'Rank Boost',
            type: 'rankLadder',
            enabled: true,
            pricing: {
              stepPrice: { Iron: 1.5, Bronze: 2, Silver: 2.5, Gold: 3.5, Platinum: 5, Emerald: 7, Diamond: 12, Master: 25, Grandmaster: 40, Challenger: 0 },
              divPrice: divPrices({ Iron: 1.5, Bronze: 2, Silver: 2.5, Gold: 3.5, Platinum: 5, Emerald: 7, Diamond: 12, Master: 25, Grandmaster: 40, Challenger: 0 }),
              queueMult: { 'solo/duo': 1, flex: 0.85, default: 1 },
              regionMult: { default: 1 },
              regionAdd: {},
              completionMult: { solo: 1, duo: 1.4, default: 1 },
              lpDiscount: true,
              markupPct: 0,
              minPrice: 3,
              maxPrice: 1000,
              roundTo: 0.5
            },
            delivery: {
              baseHours: 2,
              hoursPerStep: 3,
              completionMult: { solo: 1, duo: 1.2, default: 1 },
              minHours: 1,
              maxHours: 2400
            },
            filters: { regions: [], queues: [], minSteps: 1, maxSteps: 40, maxDesiredTier: '', blockedBuyers: [] },
            // Overrides: first match fields are "any of these substrings" (case-insensitive).
            // Effects: priceMult, priceAdd, hoursMult, hoursAdd, fixedPrice, fixedHours, skip, skipReason.
            overrides: [
              { name: 'Example: Diamond+ target costs 15% more (disabled)', enabled: false, match: { desiredRank: ['Diamond', 'Master'] }, priceMult: 1.15 }
            ],
            message: '',
            chat: { enabled: false, messageMode: 'global', message: CHAT_DEFAULT_TEXT, imageMode: 'none' }
          },
          '4': {
            name: 'Custom request',
            type: 'custom',
            enabled: true,
            // Custom requests: one flat price and one flat delivery time for every request. No price calculation, no text detection.
            fixedPrice: 10,
            fixedHours: 24, // always one of the Eldorado delivery times (hours)
            filters: { regions: [], blockedBuyers: [] },
            message: '',
            chat: { enabled: false, messageMode: 'global', message: CHAT_DEFAULT_TEXT, imageMode: 'none' }
          },
          // Net Wins: the buyer asks for a number of wins. The id is not known yet, so it is also found by its title (see findCategory).
          netwins: {
            name: 'Net Wins',
            type: 'netWins',
            enabled: true,
            pricing: {
              winPrice: { Iron: 1, Bronze: 1.2, Silver: 1.5, Gold: 2, Platinum: 2.7, Emerald: 3.5, Diamond: 5, Master: 8, Grandmaster: 12, Challenger: 15 },
              queueMult: { 'solo/duo': 1, flex: 0.85, default: 1 },
              regionMult: { default: 1 },
              regionAdd: {},
              completionMult: { solo: 1, duo: 1.4, default: 1 },
              markupPct: 0,
              minPrice: 3,
              maxPrice: 1000,
              roundTo: 0.5
            },
            delivery: { baseHours: 1, hoursPerWin: 2, completionMult: { solo: 1, duo: 1.2, default: 1 }, minHours: 1, maxHours: 2400 },
            filters: { regions: [], queues: [], minWins: 1, maxWins: 20, blockedBuyers: [] },
            overrides: [],
            message: '',
            chat: { enabled: false, messageMode: 'global', message: CHAT_DEFAULT_TEXT, imageMode: 'none' }
          }
        }
      }
    }
  };

  // Power leveling (levels, not ranks): every level step has its own price. Eldorado form of World of Warcraft Forever (game 479):
  // Current level 1-59, Desired level 2-60, Realm (PvP/Normal/Roleplay x EU/US), Faction (Horde/Alliance), Completion Method (Solo/Duo).
  const REALMS = ['PvP - EU', 'Normal - EU', 'Roleplay - EU', 'PvP - US', 'Normal - US', 'Roleplay - US'];
  const FACTIONS = ['Horde', 'Alliance'];
  function levelCategory(name) {
    const levelPrice = {}; for (let l = 1; l <= 59; l++) levelPrice[l] = Math.round((0.3 + l * 0.02) * 100) / 100; // examples until the user sets their own
    return {
      name: name || 'Power leveling', type: 'levelLadder', enabled: true,
      pricing: { levelPrice, factionAdd: {}, realmAdd: {}, completionMult: { solo: 1, duo: 1.4, default: 1 }, markupPct: 0, minPrice: 3, maxPrice: 1000, roundTo: 0.5 },
      delivery: { baseHours: 2, hoursPerStep: 0.5, completionMult: { solo: 1, duo: 1.2, default: 1 }, minHours: 1, maxHours: 2400 },
      filters: { factions: [], realms: [], minSteps: 1, maxSteps: 59, blockedBuyers: [] },
      overrides: [],
      message: '',
      chat: { enabled: false, messageMode: 'global', message: CHAT_DEFAULT_TEXT, imageMode: 'none' }
    };
  }
  // Saved categories of games with known forms (src/forms.js) move to the generic "form" type, decided by game id + category id, never by name.
  // A flat-price custom category keeps sending the same price and time until the user switches it to "Work out the price" (the bot may be in Live).
  // Safe to run twice: converted categories have type "form".
  function upgradeFormCats(o) {
    if (!FORMS) return;
    Object.entries((o && o.games) || {}).forEach(([gid, g]) => Object.entries((g && g.categories) || {}).forEach(([k, c]) => {
      const form = FORMS.formOf(gid, k);
      if (!c || !form || form.model === 'existing' || c.type === 'form') return;
      const keep = (n) => { // what always survives: on/off, message, chat, blocked buyers
        n.enabled = c.enabled !== false; n.message = c.message || ''; if (c.chat) n.chat = c.chat;
        if (c.filters && c.filters.blockedBuyers) n.filters.blockedBuyers = c.filters.blockedBuyers;
        return n;
      };
      if (c.type === 'custom') {
        const n = keep(formCategory(form, c.name)); n.priceMode = 'flat';
        n.fixedPrice = c.fixedPrice != null ? c.fixedPrice : ''; n.fixedHours = c.fixedHours != null ? c.fixedHours : 24;
        if (c.filters && c.filters.regions) n.filters.regions = c.filters.regions;
        g.categories[k] = n;
      } else if (c.type === 'levelLadder' && form.model === 'ladder' && !Array.isArray(form.steps)) {
        const n = keep(formCategory(form, c.name)); const p = c.pricing || {}, d = c.delivery || {};
        for (let l = form.steps.min; l < form.steps.max; l++) if (p.levelPrice && p.levelPrice[l] != null) n.pricing.step[l] = p.levelPrice[l]; // only this game's range, the rest stay empty
        const duo = p.completionMult && Number(p.completionMult.duo); if (duo > 0) n.pricing.duoPct = Math.round((duo - 1) * 1000) / 10;
        ['markupPct', 'minPrice', 'maxPrice', 'roundTo'].forEach((x) => { if (p[x] != null) n.pricing[x] = p[x]; });
        const dd = d.completionMult && Number(d.completionMult.duo);
        n.delivery = { baseHours: d.baseHours != null ? d.baseHours : 2, hoursPerUnit: d.hoursPerStep != null ? d.hoursPerStep : 0.5, duoPct: dd > 0 ? Math.round((dd - 1) * 1000) / 10 : 20, minHours: d.minHours != null ? d.minHours : 1, maxHours: d.maxHours != null ? d.maxHours : 2400 };
        const fl = c.filters || {}; n.filters.minUnits = fl.minSteps != null ? fl.minSteps : null; n.filters.maxUnits = fl.maxSteps != null ? fl.maxSteps : null;
        n.overrides = []; g.categories[k] = n;
      } else if (c.type === 'netWins' && String(gid) !== '17') {
        g.categories[k] = keep(formCategory(form, c.name)); // LoL prices must not be used for another game: prices start empty
      }
    }));
  }
  // A "Power leveling" category that an older version created as a flat-price custom one becomes a level ladder (name, message, chat and blocked buyers are kept).
  function upgradeLevelCats(o) {
    Object.entries((o && o.games) || {}).forEach(([gid, g]) => Object.entries((g && g.categories) || {}).forEach(([k, c]) => {
      if (!c || c.type !== 'custom' || !/power\s*level/i.test(c.name || '')) return;
      const fm = FORMS && FORMS.formOf(gid, k); if (fm && fm.model !== 'existing') return; // games with known forms are handled by upgradeFormCats
      const n = levelCategory(c.name); n.enabled = c.enabled !== false; n.message = c.message || ''; if (c.chat) n.chat = c.chat;
      if (c.filters && c.filters.blockedBuyers) n.filters.blockedBuyers = c.filters.blockedBuyers;
      g.categories[k] = n;
    }));
  }

  function deepMerge(base, over) {
    if (Array.isArray(base) || Array.isArray(over)) return over === undefined ? clone(base) : clone(over);
    if (base && typeof base === 'object') {
      const out = {};
      const keys = new Set(Object.keys(base).concat(over && typeof over === 'object' ? Object.keys(over) : []));
      keys.forEach((k) => { out[k] = deepMerge(base[k], over && typeof over === 'object' ? over[k] : undefined); });
      return out;
    }
    return over === undefined ? base : over;
  }
  const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  // Old settings (before 0.4.0) had "enabled" (bot on/off) and a mode of dry | preview | live.
  // Off = enabled false. Preview became Dry. Settings that were already saved count as "prices reviewed".
  const OLD_KEYS = ['chatOncePerBuyer', 'chatMemory', 'enabled', 'liveConfirmed', 'previewFillsForm', 'focusNewTab', 'closeTabAfter', 'openChatAfterOffer'];
  function migrate(saved) {
    if (!saved || typeof saved !== 'object') return {};
    const o = Object.assign({}, saved);
    delete o.__proto__; // an imported file must not change the prototype
    if (o.enabled === false) o.mode = 'off';
    else if (o.mode === 'preview') o.mode = 'dry'; // (kept for old saved data; the app itself now only uses off and live, see background migrateDry)
    if (!['off', 'dry', 'live'].includes(o.mode)) delete o.mode;
    if (o.pricesReviewed === undefined && Object.keys(saved).length) o.pricesReviewed = true;
    OLD_KEYS.forEach((k) => { delete o[k]; });
    if (o.games) { o.games = clone(o.games); upgradeFormCats(o); upgradeLevelCats(o); }
    return o;
  }
  const mergeSettings = (saved) => deepMerge(DEFAULT_SETTINGS, migrate(saved));

  // ---------- rank parsing ----------
  function parseRank(str) {
    const s = norm(str);
    if (!s) return null;
    let ti = -1;
    for (let i = TIERS.length - 1; i >= 0; i--) { if (s.includes(TIERS[i].toLowerCase())) { ti = i; break; } }
    if (ti < 0) return null;
    let index;
    let div = null;
    if (ti < DIVISION_TIERS) {
      const rest = s.replace(TIERS[ti].toLowerCase(), '');
      const m = rest.match(/\b(iv|iii|ii|i|[1-4])\b/);
      const map = { i: 1, ii: 2, iii: 3, iv: 4, '1': 1, '2': 2, '3': 3, '4': 4 };
      div = m ? map[m[1]] : 4; // no division given -> assume IV
      index = ti * 4 + (4 - div);
    } else {
      index = DIVISION_TIERS * 4 + (ti - DIVISION_TIERS);
    }
    return { tier: TIERS[ti], tierIndex: ti, division: div, index, text: String(str) };
  }
  const stepCost = (p, i) => { const n = RANKS[i]; const d = p.divPrice && p.divPrice[n]; return Number(d != null && d !== '' ? d : (p.stepPrice || {})[tierOfIndex(i)] || 0); };
  const tierOfIndex = (i) => (i < DIVISION_TIERS * 4 ? TIERS[Math.floor(i / 4)] : TIERS[DIVISION_TIERS + (i - DIVISION_TIERS * 4)]);

  // ---------- request parsing ----------
  const LABEL_KEYS = [
    ['current rank', 'currentRank'], ['current lp', 'currentLP'], ['desired rank', 'desiredRank'],
    ['current level', 'currentLevel'], ['desired level', 'desiredLevel'], ['faction', 'faction'], ['realm', 'realm'],
    ['queue', 'queue'], ['region', 'region'], ['completion', 'completion'], ['number of wins', 'wins'], ['wins', 'wins'], ['description', 'description'], ['note', 'description']
  ];
  function parseRequest(item, detail) {
    item = item || {};
    const d = detail || {};
    const vals = (d.boostingRequestDetails && d.boostingRequestDetails.descriptionValues) || [];
    const fields = { other: {} };
    const raw = {}; // every label exactly as Eldorado writes it (the form pricing reads these)
    vals.forEach((v) => {
      raw[v.label] = v.value;
      const l = norm(v.label);
      const hit = LABEL_KEYS.find(([needle]) => l.includes(needle));
      if (hit) fields[hit[1]] = v.value; else fields.other[v.label] = v.value;
    });
    const seller = d.sellerDetails || {};
    return {
      id: item.id || d.id,
      gameId: item.gameId != null ? item.gameId : d.gameId,
      categoryId: item.boostingCategoryId != null ? item.boostingCategoryId : d.boostingCategoryId,
      categoryTitle: item.boostingCategoryTitle || d.boostingCategoryTitle || '',
      buyer: item.buyerUsername || d.buyerUsername || 'there',
      buyerId: item.buyerId || d.buyerId || null,
      muted: !!item.isBuyerMuted,
      buyerStartsChat: d.boostingRequestDetails && d.boostingRequestDetails.isInBuyerStartsChatExperiment != null ? !!d.boostingRequestDetails.isInBuyerStartsChatExperiment : null,
      conversationId: seller.talkJsConversationId || null,
      createdDate: item.createdDate || d.createdDate,
      gameName: d.gameName || '',
      desiredPriceUSD: d.desiredPrice && d.desiredPrice.priceInUSD != null ? Number(d.desiredPrice.priceInUSD) : null,
      state: seller.boostingRequestSellerState || null,
      offersCount: Array.isArray(seller.offers) ? seller.offers.length : 0,
      fields, raw
    };
  }

  // ---------- helpers ----------
  function lookup(map, value) {
    // map keys are lowercase substrings; 'default' is fallback
    if (!map) return 1;
    const v = norm(value);
    const keys = Object.keys(map).filter((k) => k !== 'default').sort((a, b) => b.length - a.length);
    for (const k of keys) { if (v.includes(norm(k))) return Number(map[k]); }
    return map.default !== undefined ? Number(map.default) : 1;
  }
  // Region maps: a key that names the same region wins ("me" = "Middle East", "euw" = "Europe West"); only then the plain contains-check.
  // (A plain contains-check on short codes is wrong: "me" is inside "North America".)
  function regionKey(map, value) {
    if (!map) return null;
    const c = canonRegion(value);
    return Object.keys(map).find((k) => k !== 'default' && canonRegion(k) === c && c !== '') || null;
  }
  const regionMultOf = (map, value) => { const k = regionKey(map, value); return k !== null ? Number(map[k]) : lookup(map, regionText(value)); };
  const regionAddOf = (map, value) => { const k = regionKey(map, value); const n = k !== null ? Number(map[k]) : 0; return isFinite(n) ? n : 0; };
  const anyIncludes = (list, value) => !list || !list.length || list.some((x) => norm(value).includes(norm(x)));
  function snapDelivery(hours) {
    return DELIVERY_OPTIONS.find((o) => o.hours >= hours - 1e-9) || DELIVERY_OPTIONS[DELIVERY_OPTIONS.length - 1];
  }
  const roundTo = (x, step) => (step > 0 ? Math.round(x / step) * step : x);
  const clamp = (x, lo, hi) => Math.min(hi == null ? Infinity : hi, Math.max(lo == null ? -Infinity : lo, x));

  // ---------- regions: Eldorado writes "Europe West", players write "EUW". Both mean the same region. ----------
  const REGIONS = [
    ['EUNE', ['europe nordic & east', 'europe nordic and east', 'europe nordic', 'eu nordic', 'nordic']],
    ['EUW', ['europe west', 'eu west', 'west europe', 'western europe']],
    ['NA', ['north america']],
    ['LAN', ['latin america north', 'la north']],
    ['LAS', ['latin america south', 'la south']],
    ['BR', ['brazil', 'brasil']],
    ['TR', ['turkey', 'turkiye']],
    ['RU', ['russia']],
    ['OCE', ['oceania']],
    ['JP', ['japan']],
    ['KR', ['korea']],
    ['ME', ['middle east', 'middle-east', 'mena']],
    ['APAC', ['asia pacific', 'asia-pacific', 'apac']]
  ];
  function canonRegion(v) {
    const s = norm(v);
    if (!s) return '';
    for (const [code, names] of REGIONS) {
      if (new RegExp('(^|[^a-z])' + code.toLowerCase() + '([^a-z]|$)').test(s) || names.some((n) => s.includes(n))) return code;
    }
    return s;
  }
  // "EUW" and "Europe West" are the same; anything else falls back to a plain contains-check
  const regionMatches = (list, value) => !list || !list.length || list.some((x) => {
    const a = canonRegion(x), b = canonRegion(value);
    return a === b || (a.length > 3 && norm(value).includes(a)) || (b.length > 3 && norm(x).includes(b));
  });
  const regionText = (v) => canonRegion(v) + ' ' + norm(v); // what multiplier keys are matched against

  function overrideMatches(ov, f, steps) {
    if (ov.enabled === false) return false;
    const m = ov.match || {};
    if (!anyIncludes(m.currentRank, f.currentRank)) return false;
    if (!anyIncludes(m.desiredRank, f.desiredRank)) return false;
    if (!anyIncludes(m.queue, f.queue)) return false;
    if (!regionMatches(m.region, f.region)) return false;
    if (!anyIncludes(m.completion, f.completion)) return false;
    if (m.descriptionContains && !anyIncludes(m.descriptionContains, f.description)) return false;
    if (m.minSteps != null && steps < m.minSteps) return false;
    if (m.maxSteps != null && steps > m.maxSteps) return false;
    return true;
  }

  function renderMessage(tpl, req, out) {
    const f = req.fields || {};
    const x = out.vars || {};
    const vars = {
      buyer: req.buyer, currentRank: f.currentRank || x.from || (f.currentLevel ? 'level ' + f.currentLevel : ''), desiredRank: f.desiredRank || x.to || (f.desiredLevel ? 'level ' + f.desiredLevel : ''), region: f.region || f.realm || '',
      currentLevel: f.currentLevel || '', desiredLevel: f.desiredLevel || '', realm: f.realm || '', faction: f.faction || '',
      queue: f.queue || '', completion: f.completion || '', wins: f.wins || '', steps: out.steps != null ? out.steps : '',
      from: x.from || '', to: x.to || '', item: x.item || '', quantity: x.quantity || '', platform: x.platform || '', server: x.server || '', game: x.game || '',
      price: out.price != null ? out.price.toFixed(2).replace(/\.00$/, '') : '', delivery: out.delivery ? out.delivery.label : ''
    };
    return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)).slice(0, 500);
  }

  // What to say in the buyer chat after an offer (null = chat is off for this category).
  function chatPlan(req, offer, settings) {
    const game = settings.games && settings.games[req.gameId];
    const found = game && findCategory(game, req, true);
    const cat = found && found.cat;
    const c = cat && cat.chat;
    if (!c || !c.enabled) return null;
    const own = c.messageMode === 'own';
    const text = renderMessage(own ? c.message : (settings.chatMessage != null ? settings.chatMessage : CHAT_DEFAULT_TEXT), req, offer).trim();
    const imageMode = c.imageMode || 'none';
    if (!text && imageMode === 'none') return null;
    return {
      text, image: imageMode !== 'none', imageKey: imageMode === 'own' ? req.gameId + ':' + found.key : null,
      delaySeconds: Math.max(0, Number(settings.chatDelaySeconds) || 0),
      buyerKey: 'req:' + req.id // chat memory is per request, fixed: every request gets its message and image once
    };
  }

  // ---------- main entry ----------
  // By id first; when the id is unknown (Net Wins), by the request's title.
  function findCategory(game, req, withKey) {
    const cats = game.categories || {};
    let key = cats[req.categoryId] ? String(req.categoryId) : null;
    if (!key && FORMS && FORMS.formOf(req.gameId, req.categoryId) && FORMS.formOf(req.gameId, req.categoryId).model !== 'existing') return undefined; // a category with a known form is matched by its id only, never by its title
    if (!key) {
      const t = norm(req.categoryTitle);
      const want = /net\s*win/.test(t) ? 'netWins' : /power\s*level/.test(t) ? 'levelLadder' : /rank/.test(t) ? 'rankLadder' : null;
      key = want ? Object.keys(cats).find((k) => cats[k].type === want) : undefined;
    }
    if (!key) return undefined;
    return withKey ? { cat: cats[key], key } : cats[key];
  }

  function computeOffer(req, settings) {
    const out = { action: 'skip', reasons: [], price: null, hours: null, delivery: null, message: '', steps: null, breakdown: {} };
    const skip = (why) => { out.reasons.push(why); return out; };
    const game = settings.games && settings.games[req.gameId];
    if (!game || !game.enabled) return skip('game ' + req.gameId + ' not enabled');
    if (game.active === false) return skip('game ' + req.gameId + ' is inactive');
    const tb = norm(settings.testBuyer);
    if (tb && norm(req.buyer) !== tb) return skip('test buyer mode: skipped (buyer "' + req.buyer + '" is not "' + String(settings.testBuyer).trim() + '")');
    const cat = findCategory(game, req);
    if (!cat || !cat.enabled) return skip('category ' + req.categoryId + ' (' + req.categoryTitle + ') not enabled');
    if (settings.skipMuted && req.muted) return skip('buyer is muted');
    const blocked = cat.filters && cat.filters.blockedBuyers;
    if (blocked && blocked.length && blocked.some((b) => norm(b) === norm(req.buyer))) return skip('buyer blocked');
    if (req.state && req.state !== 'WaitingForOffer') return skip('seller state is ' + req.state);
    if (req.offersCount > 0) return skip('already has an offer from you');
    const f = req.fields || {};
    if (cat.filters && cat.filters.regions && cat.filters.regions.length && !regionMatches(cat.filters.regions, f.region)) return skip('region "' + f.region + '" not in allowed regions');

    if (cat.type === 'rankLadder') priceLadder(req, cat, out);
    else if (cat.type === 'netWins') priceNetWins(req, cat, out);
    else if (cat.type === 'levelLadder') priceLevels(req, cat, out);
    else if (cat.type === 'custom') priceCustom(req, cat, out);
    else if (cat.type === 'form') priceForm(req, cat, out);
    else return skip('unknown category type ' + cat.type);

    if (out.action === 'offer') {
      out.message = renderMessage(cat.message || settings.message, req, out);
    }
    return out;
  }

  function priceLadder(req, cat, out) {
    const f = req.fields;
    const cur = parseRank(f.currentRank);
    const des = parseRank(f.desiredRank);
    if (!cur || !des) { out.reasons.push('could not parse ranks: "' + f.currentRank + '" -> "' + f.desiredRank + '"'); return; }
    const steps = des.index - cur.index;
    out.steps = steps;
    if (steps <= 0) { out.reasons.push('desired rank is not above current rank'); return; }
    const flt = cat.filters || {};
    if (flt.minSteps != null && steps < flt.minSteps) { out.reasons.push('only ' + steps + ' steps (min ' + flt.minSteps + ')'); return; }
    if (flt.maxSteps != null && steps > flt.maxSteps) { out.reasons.push(steps + ' steps (max ' + flt.maxSteps + ')'); return; }
    if (flt.queues && flt.queues.length && !anyIncludes(flt.queues, f.queue)) { out.reasons.push('queue "' + f.queue + '" not allowed'); return; }
    if (flt.maxDesiredTier) {
      const cap = parseRank(flt.maxDesiredTier);
      const hasDiv = cap && cap.tierIndex < DIVISION_TIERS && /\b(iv|iii|ii|i|[1-4])\b/.test(norm(flt.maxDesiredTier).replace(cap.tier.toLowerCase(), ''));
      const above = cap && (hasDiv || cap.tierIndex >= DIVISION_TIERS ? des.index > cap.index : des.tierIndex > cap.tierIndex);
      if (above) { out.reasons.push('target ' + RANKS[des.index] + ' is above your highest rank (' + RANKS[cap.index] + ')'); return; }
    }

    const p = cat.pricing;
    let base = 0;
    for (let i = cur.index; i < des.index; i++) base += stepCost(p, i);
    const lp = parseInt(String(f.currentLP || '').match(/\d+/) || [0], 10);
    let lpDisc = 0;
    if (p.lpDiscount && lp > 0) lpDisc = stepCost(p, cur.index) * Math.min(lp, 100) / 100;
    const qm = lookup(p.queueMult, f.queue), rm = regionMultOf(p.regionMult, f.region), cm = lookup(p.completionMult, f.completion);
    const ra = regionAddOf(p.regionAdd, f.region);
    let price = (base - lpDisc) * qm * rm * cm * (1 + (p.markupPct || 0) / 100) + ra; // the region add-on is plain dollars on top

    const d = cat.delivery;
    let hours = (d.baseHours + steps * d.hoursPerStep) * lookup(d.completionMult, f.completion);

    const applied = [];
    (cat.overrides || []).forEach((ov) => {
      if (!overrideMatches(ov, f, steps)) return;
      applied.push(ov.name || 'override');
      if (ov.skip) { out.skipped = ov.skipReason || 'skipped by override "' + (ov.name || '') + '"'; }
      if (ov.priceMult != null) price *= ov.priceMult;
      if (ov.priceAdd != null) price += ov.priceAdd;
      if (ov.fixedPrice != null) price = ov.fixedPrice;
      if (ov.hoursMult != null) hours *= ov.hoursMult;
      if (ov.hoursAdd != null) hours += ov.hoursAdd;
      if (ov.fixedHours != null) hours = ov.fixedHours;
    });
    if (out.skipped) { out.reasons.push(out.skipped); delete out.skipped; out.breakdown = { applied }; return; }

    price = clamp(price, p.minPrice, p.maxPrice);
    price = Math.round(roundTo(price, p.roundTo) * 100) / 100;
    hours = clamp(hours, d.minHours, d.maxHours);
    out.action = 'offer';
    out.price = price;
    out.hours = hours;
    out.delivery = snapDelivery(hours);
    out.breakdown = { from: cur.text, to: des.text, steps, base: round2(base), lpDiscount: round2(lpDisc), lp, queueMult: qm, regionMult: rm, regionAdd: ra, completionMult: cm, applied };
  }

  const round2 = (x) => Math.round(x * 100) / 100;

  function priceNetWins(req, cat, out) {
    const f = req.fields;
    const cur = parseRank(f.currentRank);
    const wins = parseInt(String(f.wins || '').match(/\d+/) || [0], 10);
    if (!cur) { out.reasons.push('could not parse current rank: "' + f.currentRank + '"'); return; }
    if (!wins) { out.reasons.push('could not read the number of wins: "' + f.wins + '"'); return; }
    out.steps = wins;
    const flt = cat.filters || {};
    if (flt.minWins != null && wins < flt.minWins) { out.reasons.push('only ' + wins + ' wins (min ' + flt.minWins + ')'); return; }
    if (flt.maxWins != null && wins > flt.maxWins) { out.reasons.push(wins + ' wins (max ' + flt.maxWins + ')'); return; }
    if (flt.queues && flt.queues.length && !anyIncludes(flt.queues, f.queue)) { out.reasons.push('queue "' + f.queue + '" not allowed'); return; }
    const p = cat.pricing, d = cat.delivery;
    const perWin = Number(p.winPrice[cur.tier] || 0);
    const qm = lookup(p.queueMult, f.queue), rm = regionMultOf(p.regionMult, f.region), cm = lookup(p.completionMult, f.completion);
    const ra = regionAddOf(p.regionAdd, f.region);
    let price = wins * perWin * qm * rm * cm * (1 + (p.markupPct || 0) / 100) + ra;
    let hours = (d.baseHours + wins * d.hoursPerWin) * lookup(d.completionMult, f.completion);
    const applied = [];
    (cat.overrides || []).forEach((ov) => {
      if (!overrideMatches(ov, f, wins)) return;
      applied.push(ov.name || 'override');
      if (ov.skip) { out.skipped = ov.skipReason || 'skipped by override'; }
      if (ov.priceMult != null) price *= ov.priceMult;
      if (ov.priceAdd != null) price += ov.priceAdd;
      if (ov.fixedPrice != null) price = ov.fixedPrice;
      if (ov.hoursMult != null) hours *= ov.hoursMult;
      if (ov.hoursAdd != null) hours += ov.hoursAdd;
      if (ov.fixedHours != null) hours = ov.fixedHours;
    });
    if (out.skipped) { out.reasons.push(out.skipped); delete out.skipped; return; }
    price = clamp(price, p.minPrice, p.maxPrice);
    price = Math.round(roundTo(price, p.roundTo) * 100) / 100;
    hours = clamp(hours, d.minHours, d.maxHours);
    out.action = 'offer'; out.price = price; out.hours = hours; out.delivery = snapDelivery(hours);
    out.breakdown = { rank: cur.text, wins, perWin, queueMult: qm, regionMult: rm, regionAdd: ra, completionMult: cm, applied };
  }

  function priceLevels(req, cat, out) {
    const f = req.fields;
    const cur = parseInt(String(f.currentLevel || '').match(/\d+/) || [0], 10), des = parseInt(String(f.desiredLevel || '').match(/\d+/) || [0], 10);
    if (!(cur >= 1) || !(des >= 1)) { out.reasons.push('could not read the levels: "' + f.currentLevel + '" to "' + f.desiredLevel + '"'); return; }
    if (des <= cur) { out.reasons.push('desired level ' + des + ' is not above current level ' + cur); return; }
    const steps = des - cur; out.steps = steps;
    const flt = cat.filters || {};
    if (flt.minSteps != null && steps < flt.minSteps) { out.reasons.push('only ' + steps + ' levels (min ' + flt.minSteps + ')'); return; }
    if (flt.maxSteps != null && steps > flt.maxSteps) { out.reasons.push(steps + ' levels (max ' + flt.maxSteps + ')'); return; }
    if (flt.factions && flt.factions.length && !anyIncludes(flt.factions, f.faction)) { out.reasons.push('faction "' + f.faction + '" not allowed'); return; }
    if (flt.realms && flt.realms.length && !anyIncludes(flt.realms, f.realm)) { out.reasons.push('realm "' + f.realm + '" not allowed'); return; }
    const p = cat.pricing, d = cat.delivery;
    let base = 0;
    for (let l = cur; l < des; l++) {
      const v = p.levelPrice ? p.levelPrice[l] : null;
      if (v === null || v === undefined || v === '' || !isFinite(Number(v))) { out.reasons.push('no price set for level ' + l + ' to ' + (l + 1)); return; }
      base += Number(v);
    }
    const key = (map, value) => Object.keys(map || {}).find((k) => norm(k) === norm(value));
    const fk = key(p.factionAdd, f.faction), rk = key(p.realmAdd, f.realm);
    const fa = fk ? Number(p.factionAdd[fk]) || 0 : 0, ra = rk ? Number(p.realmAdd[rk]) || 0 : 0;
    const cm = lookup(p.completionMult, f.completion);
    let price = base * cm * (1 + (p.markupPct || 0) / 100) + fa + ra;
    let hours = (d.baseHours + steps * d.hoursPerStep) * lookup(d.completionMult, f.completion);
    const applied = [];
    (cat.overrides || []).forEach((ov) => {
      if (ov.enabled === false) return;
      const m = ov.match || {};
      if (!anyIncludes(m.faction, f.faction) || !anyIncludes(m.realm, f.realm) || !anyIncludes(m.completion, f.completion)) return;
      if (m.minSteps != null && steps < m.minSteps) return; if (m.maxSteps != null && steps > m.maxSteps) return;
      applied.push(ov.name || 'override');
      if (ov.skip) { out.skipped = ov.skipReason || 'skipped by override'; }
      if (ov.priceMult != null) price *= ov.priceMult;
      if (ov.priceAdd != null) price += ov.priceAdd;
      if (ov.fixedPrice != null) price = ov.fixedPrice;
      if (ov.hoursMult != null) hours *= ov.hoursMult;
      if (ov.hoursAdd != null) hours += ov.hoursAdd;
      if (ov.fixedHours != null) hours = ov.fixedHours;
    });
    if (out.skipped) { out.reasons.push(out.skipped); delete out.skipped; return; }
    price = clamp(price, p.minPrice, p.maxPrice);
    price = Math.round(roundTo(price, p.roundTo) * 100) / 100;
    hours = clamp(hours, d.minHours, d.maxHours);
    out.action = 'offer'; out.price = price; out.hours = hours; out.delivery = snapDelivery(hours);
    out.breakdown = { fromLevel: cur, toLevel: des, steps, base: round2(base), completionMult: cm, factionAdd: fa, realmAdd: ra, applied };
  }

  function priceCustom(req, cat, out) {
    const price = Math.round(Number(cat.fixedPrice) * 100) / 100;
    if (!(price > 0)) { out.reasons.push('custom request: set a flat price in the Custom request settings'); return; }
    const hours = Number(cat.fixedHours) > 0 ? Number(cat.fixedHours) : 24;
    out.action = 'offer';
    out.price = price;
    out.hours = hours;
    out.delivery = snapDelivery(hours);
    out.breakdown.flat = true;
  }

  // ---------- generic form categories (type "form"): one engine for every game in src/forms.js ----------
  // Prices start empty. An empty price that a request needs means skip. A typed 0 is a real 0.
  const val = (v) => (v === '' || v == null || !isFinite(Number(v)) ? null : Number(v));
  function formCategory(form, name) {
    const fixed = form.model === 'fixed';
    return {
      name: name || form.name, type: 'form', enabled: true,
      priceMode: fixed ? 'flat' : 'calc', fixedPrice: '', fixedHours: 24, onUnknown: 'offer',
      pricing: { step: {}, item: {}, band: {}, progressOff: true, duoPct: 40, markupPct: 0, minPrice: 3, maxPrice: 1000, roundTo: 0.5 },
      extraAdd: {}, extraPct: {},
      delivery: { baseHours: 2, hoursPerUnit: 0.5, duoPct: 20, minHours: 1, maxHours: 2400 },
      filters: { extras: {}, minUnits: null, maxUnits: null, regions: [], blockedBuyers: [] },
      overrides: [], message: '',
      chat: { enabled: false, messageMode: 'global', message: CHAT_DEFAULT_TEXT, imageMode: 'none' }
    };
  }
  // Does a form price anything by itself? (the settings page shows how many price boxes are still empty)
  const formUsesPrices = (form) => form && form.model !== 'fixed' && form.model !== 'existing';

  function priceForm(req, cat, out) {
    const form = FORMS && FORMS.formOf(req.gameId, req.categoryId);
    if (!form || form.model === 'existing') { out.reasons.push('no form is known for game ' + req.gameId + ' category ' + req.categoryId); return; }
    const raw = req.raw || {};
    const get = (l) => { const k = Object.keys(raw).find((x) => norm(x) === norm(l)); return k !== undefined ? raw[k] : undefined; };
    const skip = (why) => { out.reasons.push(why); };
    const int = (l) => { const m = String(get(l) == null ? '' : get(l)).match(/^\s*(\d+)\s*$/); return m ? Number(m[1]) : null; };
    const opt = (list, v) => list.find((o) => norm(o) === norm(v));
    const P = cat.pricing || {}, flt = cat.filters || {};
    const notes = [];
    // extras: filters first, then the dollar and percent add-ons
    let add = 0, pct = 0;
    for (const e of form.extras || []) {
      const rawVal = String(get(e.label) == null ? '' : get(e.label));
      const parts = e.multi ? rawVal.split(',').map((x) => x.trim()).filter(Boolean) : [rawVal];
      const known = parts.map((pt) => (e.match === 'suffix' ? e.options.find((o) => norm(pt).endsWith('- ' + norm(o))) : opt(e.options, pt)));
      const want = ((flt.extras || {})[e.label]) || [];
      const bad = !known.length || known.some((k) => !k);
      if (want.length && (bad || known.some((k) => !want.some((w) => norm(w) === norm(k))))) return skip(e.label + ' "' + rawVal + '" is not one you accept');
      if (bad && cat.onUnknown === 'skip') return skip(e.label + ' "' + rawVal + '" is not a known value');
      const a = (cat.extraAdd || {})[e.label] || {}, pc = (cat.extraPct || {})[e.label] || {};
      const use = bad ? e.options : known;
      const hi = (m, l) => Math.max(0, ...l.map((o) => val(m[o]) || 0)), sum = (m, l) => l.reduce((t, o) => t + (val(m[o]) || 0), 0);
      add += bad ? hi(a, use) : sum(a, use); pct += bad ? hi(pc, use) : sum(pc, use);
      if (bad) notes.push(e.label + ' "' + rawVal + '" is not a known value, priced with the highest add-on');
    }
    const compRaw = get('Completion Method'), comp = norm(compRaw);
    const dp = val(P.duoPct) || 0, dt = val((cat.delivery || {}).duoPct) || 0;
    const isSolo = /^solo\b/.test(comp), isDuo = /^duo\b/.test(comp), noC = !!form.noCompletion;
    if (!noC && !isSolo && !isDuo) {
      if (cat.onUnknown === 'skip') return skip('Completion Method "' + (compRaw == null ? '' : compRaw) + '" is not a known value');
      if (compRaw != null) notes.push('Completion Method "' + compRaw + '" is not Solo or Duo, priced as Duo');
    }
    const duo = noC || isSolo ? 1 : isDuo ? 1 + dp / 100 : Math.max(1, 1 + dp / 100);
    const duoT = noC || isSolo ? 1 : isDuo ? 1 + dt / 100 : Math.max(1, 1 + dt / 100);
    const vars = out.vars = {};
    const finish = (price, hours, units, base) => {
      out.action = 'offer'; out.price = price; out.hours = round2(hours); out.delivery = snapDelivery(hours); out.steps = units;
      out.breakdown = { form: form.name, base: base != null ? round2(base) : null, units: round2(units), extraAdd: round2(add), extraPct: pct, duo, notes };
      const px = (l) => { const v = get(l); return v == null ? '' : String(v); };
      vars.platform = px('Platform'); vars.server = px('Server'); vars.game = px('Game');
    };
    if (cat.priceMode === 'flat' || form.model === 'fixed') {
      const fx = val(cat.fixedPrice); if (!(fx > 0)) return skip('no fixed price set');
      if (flt.regions && flt.regions.length && form.model === 'fixed' && !regionMatches(flt.regions, get('Region'))) return skip('region "' + get('Region') + '" not in allowed regions');
      const price = round2(fx + (form.model === 'fixed' ? add : 0)); const h = val(cat.fixedHours) || 24;
      return finish(price, h, 1, fx);
    }
    let base = 0, units = 0, qty = 1;
    const seg = (tbl, k, what) => { const v = val((tbl || {})[k]); if (v === null) throw 'no price set for ' + what; return v; };
    const L = Array.isArray(form.steps) ? form.steps : null;
    try {
      if (form.model === 'ladder') {
        const pos = (l) => (L ? L.findIndex((o) => norm(o) === norm(get(l))) : int(l));
        const a = pos(form.from), b = pos(form.to);
        const lo = L ? 0 : form.steps.min, hi = L ? L.length - 1 : form.steps.max;
        if (a === null || b === null || a < lo || b < lo || a > hi || b > hi) return skip('could not read "' + get(form.from) + '" to "' + get(form.to) + '"');
        if (b <= a) return skip('desired is not above current');
        let t = P.step;
        if (form.key) { const k = opt(form.items, get(form.key)); if (!k) return skip(form.key + ' "' + get(form.key) + '" is not a known value'); t = (P.step || {})[k]; vars.item = k; }
        for (let i = a; i < b; i++) base += seg(t, L ? L[i] : i, L ? L[i] + ' to ' + L[i + 1] : i + ' to ' + (i + 1));
        units = b - a;
        if (form.progress && P.progressOff !== false && a < L.indexOf(form.progress.notFrom)) { const g = Math.min(int(form.progress.label) || 0, 99); base -= seg(t, L[a], '') * g / form.progress.per; }
        vars.from = L ? L[a] : String(a); vars.to = L ? L[b] : String(b);
      } else if (form.model === 'table') {
        const rawKey = String(get(form.key) == null ? '' : get(form.key)).trim();
        const parts = form.multi ? rawKey.split(',').map((x) => x.trim()).filter(Boolean) : rawKey ? [rawKey] : [];
        let t = P.item;
        if (form.key2) { const k = opt(form.items2, get(form.key2)); if (!k) return skip(form.key2 + ' is not a known value'); t = (P.item || {})[k]; }
        if (!parts.length) {
          if (form.missingKey === 'highest') { base = Math.max(...form.items.map((i) => seg(t, i, i))); units = 1; } else return skip(form.key + ' is empty');
        }
        for (const pt of parts) { const k = opt(form.items, pt); if (!k) return skip(form.key + ' "' + pt + '" is not a known value'); base += seg(t, k, k); units++; }
        vars.item = parts.join(', ');
        if (form.qty) { qty = int(form.qty.label); if (!(qty >= 1)) return skip('could not read ' + form.qty.label); base *= qty; units *= qty; vars.quantity = String(qty); }
      } else if (form.model === 'skills' || form.model === 'rating') {
        const per = form.per || 1, jobs = [];
        if (form.model === 'skills') {
          for (const it of form.items) {
            const v = get(it); if (v === undefined) continue;
            const m = String(v).match(/^\s*(\d+)\s*-\s*(\d+)\s*$/); if (!m) return skip('could not read ' + it + ' "' + v + '"');
            jobs.push([it, +m[1], +m[2]]);
          }
        } else {
          const k = opt(form.items, get(form.key)); if (!k) return skip(form.key + ' is not a known value');
          jobs.push([k, int(form.from), int(form.to)]);
        }
        if (!jobs.length) return skip('no profession found');
        for (const [it, a, b] of jobs) {
          if (a === null || b === null || b <= a) return skip(it + ': desired is not above current');
          if (b > form.bands[form.bands.length - 1][1]) return skip(it + ' ' + b + ' is above the highest band');
          for (const [x, y] of form.bands) { const n = Math.min(b, y) - Math.max(a, x); if (n > 0) base += n / per * seg((P.band || {})[it], x + '-' + y, it + ' ' + x + ' to ' + y); }
          units += (b - a) / per;
        }
        vars.item = jobs.map((j) => j[0]).join(', '); vars.from = String(jobs[0][1]); vars.to = String(jobs[0][2]);
      }
    } catch (e) { if (typeof e === 'string') return skip(e); throw e; }
    if (val(flt.minUnits) !== null && units < flt.minUnits) return skip('job is too small');
    if (val(flt.maxUnits) !== null && units > flt.maxUnits) return skip('job is too big');
    let price = base * duo * (1 + pct / 100) * (1 + (val(P.markupPct) || 0) / 100) + add;
    const d = cat.delivery || {};
    let hours = ((val(d.baseHours) || 0) + units * (val(d.hoursPerUnit) || 0)) * duoT;
    const applied = [];
    for (const ov of cat.overrides || []) { // special cases: match on Completion Method and job size, then change price or time
      const m = ov.match || {};
      if (ov.enabled === false || (m.completion && m.completion.length && !anyIncludes(m.completion, compRaw)) || (m.minUnits != null && units < m.minUnits) || (m.maxUnits != null && units > m.maxUnits)) continue;
      applied.push(ov.name || 'override');
      if (ov.skip) return skip(ov.skipReason || 'skipped by override "' + (ov.name || '') + '"');
      if (ov.priceMult != null) price *= ov.priceMult; if (ov.priceAdd != null) price += ov.priceAdd; if (ov.fixedPrice != null) price = ov.fixedPrice;
      if (ov.hoursMult != null) hours *= ov.hoursMult; if (ov.hoursAdd != null) hours += ov.hoursAdd; if (ov.fixedHours != null) hours = ov.fixedHours;
    }
    if (!(price > 0)) return skip('the price comes out as 0');
    price = clamp(price, P.minPrice, P.maxPrice); const st = val(P.roundTo) || 0; if (st > 0) price = Math.round(price / st) * st; price = round2(price);
    hours = clamp(hours, d.minHours, d.maxHours);
    finish(price, hours, units, base);
    out.breakdown.applied = applied;
  }

  // The exact request the bot would send (Seller API: POST /api/boostingOffers). Dry only displays it.
  function buildOfferPayload(req, offer) {
    const details = {
      boostingRequestId: req.id,
      guaranteedDeliveryTime: offer.delivery.enum,
      pricing: { quantity: 1, minQuantity: 1, pricePerUnit: { amount: offer.price, currency: 'USD' } }
    };
    if (offer.message) details.message = offer.message;
    return { method: 'POST', url: '/api/boostingOffers', body: { details } };
  }

  // Add (or extend) a game in settings. cats = [{id, name}]. LoL rank boost gets the rank ladder; everything else the custom/fixed style.
  function addGame(settings, gameId, name, cats) {
    const id = String(gameId);
    settings.games = settings.games || {};
    const g = settings.games[id] || (settings.games[id] = { name: name || 'Game ' + id, enabled: true, categories: {} });
    g.enabled = true; if (g.active === undefined) g.active = true;
    if (name && (!g.name || /^Game \d+$/.test(g.name))) g.name = name;
    (cats && cats.length ? cats : []).forEach((c) => {
      const cid = String(c.id);
      if (g.categories[cid]) return;
      const dc = DEFAULT_SETTINGS.games['17'].categories;
      const fm = FORMS && FORMS.formOf(id, cid);
      if (fm && fm.model !== 'existing') { g.categories[cid] = formCategory(fm, c.name || fm.name); return; }
      if (FORMS && FORMS.hasGame(id) && !fm) { g.categories[cid] = Object.assign(clone(dc['4']), { name: c.name || 'Category ' + cid }); return; } // a new category of a known game: flat price
      if (/net\s*win/i.test(c.name || '')) { // the real id of Net Wins: move the placeholder settings there, so nothing the user typed is lost
        const ph = g.categories.netwins;
        if (ph) { g.categories[cid] = ph; delete g.categories.netwins; return; }
      }
      if (/power\s*level/i.test(c.name || '')) { g.categories[cid] = levelCategory(c.name); return; }
      const base = /net\s*win/i.test(c.name || '') ? dc.netwins : id === '17' && /rank/i.test(c.name || '') ? dc['5'] : dc['4'];
      g.categories[cid] = Object.assign(clone(base), { name: c.name || 'Category ' + cid });
    });
    return g;
  }

  const api = { formCategory, formUsesPrices, priceForm, FORMS, levelCategory, REALMS, FACTIONS, canonRegion, regionMatches, buildOfferPayload, addGame, TIERS, RANKS, DELIVERY_OPTIONS, DEFAULT_SETTINGS, mergeSettings, migrate, testBuyerName: (st) => String((st && st.testBuyer) || '').trim(), chatPlan, findCategory, CHAT_DEFAULT_TEXT, parseRank, parseRequest, computeOffer, snapDelivery, renderMessage, tierOfIndex };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.EldoRules = api;
})(typeof self !== 'undefined' ? self : this);

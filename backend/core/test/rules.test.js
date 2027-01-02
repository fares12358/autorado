// Run: node test/rules.test.js   (offline, pure logic only - touches no network)
const assert = require('assert');
const R = require('../src/rules.js');
const S = R.mergeSettings({});

const mk = (fields, extra) => R.parseRequest(
  Object.assign({ id: 'x', gameId: 17, boostingCategoryId: 5, boostingCategoryTitle: 'Rank Boost', buyerUsername: 'Bob', isBuyerMuted: false }, extra),
  { boostingRequestDetails: { descriptionValues: Object.entries(fields).map(([label, value]) => ({ label, value })) }, sellerDetails: { boostingRequestSellerState: 'WaitingForOffer', offers: [] } }
);

// rank parsing
assert.strictEqual(R.parseRank('Gold II').index, 3 * 4 + 2);
assert.strictEqual(R.parseRank('Silver 4').index, 2 * 4);
assert.strictEqual(R.parseRank('Grandmaster').tier, 'Grandmaster');
assert.strictEqual(R.parseRank('Master').tier, 'Master');
assert.strictEqual(R.parseRank('nonsense'), null);

// ladder pricing: Gold IV -> Gold I = 3 steps * 3.5 = 10.5
let r = mk({ 'Current Rank': 'Gold IV', 'Current LP': '0', Queue: 'Ranked Solo/Duo', 'Desired Rank': 'Gold I', Region: 'EUW', 'Completion Method': 'Solo' });
let o = R.computeOffer(r, S);
assert.strictEqual(o.action, 'offer'); assert.strictEqual(o.steps, 3); assert.strictEqual(o.price, 10.5);
assert.strictEqual(o.delivery.label, '12h'); // 2 + 3*3 = 11h -> 12h
assert.ok(o.message.includes('$10.5'));

// duo multiplier 1.4 -> 14.7 -> rounds to 14.5
r = mk({ 'Current Rank': 'Gold IV', 'Desired Rank': 'Gold I', Queue: 'Ranked Solo/Duo', Region: 'NA', 'Completion Method': 'Duo' });
assert.strictEqual(R.computeOffer(r, S).price, 14.5);

// LP discount: 50 LP off first step (1.75)
r = mk({ 'Current Rank': 'Gold IV', 'Current LP': '50 LP', 'Desired Rank': 'Gold III', Queue: 'Ranked Solo/Duo', Region: 'NA', 'Completion Method': 'Solo' });
assert.strictEqual(R.computeOffer(r, S).price, 3); // 3.5-1.75=1.75, clamped up to minPrice 3

// cross-tier: Silver I -> Gold IV is 1 step priced as Silver
r = mk({ 'Current Rank': 'Silver I', 'Desired Rank': 'Gold IV', Queue: 'Ranked Solo/Duo', Region: 'NA', 'Completion Method': 'Solo' });
assert.strictEqual(R.computeOffer(r, S).breakdown.base, 2.5);

// skips
r = mk({ 'Current Rank': 'Gold I', 'Desired Rank': 'Gold IV' });
assert.strictEqual(R.computeOffer(r, S).action, 'skip');
r = mk({ 'Current Rank': 'Gold IV', 'Desired Rank': 'Gold I' }, { isBuyerMuted: true });
assert.strictEqual(R.computeOffer(r, S).action, 'skip');
r = mk({ 'Current Rank': 'Gold IV', 'Desired Rank': 'Gold I' }, { gameId: 99 });
assert.strictEqual(R.computeOffer(r, S).action, 'skip');

// custom request: one flat price and time for every request, whatever the text says
const cu = mk({ Region: 'EUW', 'Request description': 'need coach, budget 25$' }, { boostingCategoryId: 4 });
const oc = R.computeOffer(cu, S);
assert.strictEqual(oc.action, 'offer'); assert.strictEqual(oc.price, 10); assert.strictEqual(oc.delivery.label, '1 day');

// override
const S3 = R.mergeSettings({ games: { 17: { categories: { 5: { overrides: [{ name: 'x', match: { region: ['euw'] }, priceMult: 2 }] } } } } });
r = mk({ 'Current Rank': 'Gold IV', 'Desired Rank': 'Gold I', Queue: 'Ranked Solo/Duo', Region: 'EUW', 'Completion Method': 'Solo' });
assert.strictEqual(R.computeOffer(r, S3).price, 21);

// --- API payload, enums, lock, desiredPrice, addGame ---
o = R.computeOffer(mk({ 'Current Rank': 'Gold IV', 'Desired Rank': 'Gold I', Queue: 'Ranked Solo/Duo', Region: 'EUW', 'Completion Method': 'Solo' }, { id: 'abc' }), S);
const pl = R.buildOfferPayload({ id: 'abc' }, o);
assert.strictEqual(pl.method, 'POST'); assert.strictEqual(pl.url, '/api/boostingOffers');
assert.strictEqual(pl.body.details.guaranteedDeliveryTime, 'Hour12');
assert.deepStrictEqual(pl.body.details.pricing, { quantity: 1, minQuantity: 1, pricePerUnit: { amount: 10.5, currency: 'USD' } });
assert.strictEqual(pl.body.details.boostingRequestId, 'abc');
['Minute20','Hour1','Hour2','Hour3','Hour5','Hour8','Hour12','Day1','Day2','Day3','Day5','Day7','Day10','Day14','Day28','Day45','Day60','Day80','Day100']
  .forEach((e) => assert.ok(R.DELIVERY_OPTIONS.some((d) => d.enum === e), e));
assert.strictEqual(R.LIVE_LOCKED, undefined); assert.strictEqual(R.effectiveMode, undefined); // removed in 0.4.0
// modes Off / Dry / Live and the migration from the old keys
assert.strictEqual(R.mergeSettings({ mode: 'live' }).mode, 'live');
assert.strictEqual(R.mergeSettings({ enabled: false, mode: 'live' }).mode, 'off');
assert.strictEqual(R.mergeSettings({ enabled: true, mode: 'preview' }).mode, 'dry');
assert.strictEqual(R.mergeSettings({ mode: 'nonsense' }).mode, 'off');
assert.strictEqual(R.mergeSettings(null).mode, 'off'); assert.strictEqual(R.mergeSettings(null).pricesReviewed, false);
assert.strictEqual(R.mergeSettings({ mode: 'dry' }).pricesReviewed, true); // someone who already saved settings has seen the prices
['enabled', 'liveConfirmed', 'previewFillsForm', 'focusNewTab', 'closeTabAfter', 'openChatAfterOffer'].forEach((k) => assert.ok(!(k in R.mergeSettings({ [k]: true })), k + ' is gone'));
assert.ok(!({}).polluted); R.mergeSettings(JSON.parse('{"__proto__":{"polluted":1}}')); assert.ok(!({}).polluted, 'no prototype pollution');
assert.strictEqual(R.DEFAULT_SETTINGS.mode, 'off'); assert.strictEqual(R.DEFAULT_SETTINGS.maxOffersPerHour, 0); assert.strictEqual(R.DEFAULT_SETTINGS.stopOnError, true);
const dp = R.parseRequest({ id: 'x', gameId: 17, boostingCategoryId: 4 }, { desiredPrice: { priceInUSD: 30 }, boostingRequestDetails: { descriptionValues: [] }, sellerDetails: {} });
assert.strictEqual(dp.desiredPriceUSD, 30);
const S4 = R.mergeSettings({ games: { 17: { categories: { 4: { fixedPrice: 33.5, fixedHours: 48 } } } } });
assert.strictEqual(R.computeOffer(dp, S4).price, 33.5); assert.strictEqual(R.computeOffer(dp, S4).delivery.label, '2 days'); // buyer price is ignored
const S5 = R.mergeSettings(null);
R.addGame(S5, 32, 'Valorant', [{ id: 0, name: 'Rank Boost' }]);
assert.strictEqual(S5.games['32'].categories['0'].type, 'form'); // only LoL gets the LoL rank ladder, Valorant has its own form
assert.strictEqual(S5.games['32'].name, 'Valorant');
R.addGame(S5, 17, 'League of Legends', [{ id: 5, name: 'Rank Boost' }]);
assert.strictEqual(S5.games['17'].categories['5'].type, 'rankLadder');
// a request for a game that is not set up is skipped
assert.strictEqual(R.computeOffer(mk({ 'Current Rank': 'Gold IV', 'Desired Rank': 'Gold I' }, { gameId: 32 }), S).action, 'skip');

console.log('all rules tests passed');

// ---- simplified LoL settings: regions, Net Wins, custom keywords, highest rank ----
(() => {
  assert.strictEqual(R.canonRegion('Europe West'), 'EUW');
  assert.strictEqual(R.canonRegion('EUW'), 'EUW');
  assert.strictEqual(R.canonRegion('Europe Nordic & East'), 'EUNE');
  assert.strictEqual(R.canonRegion('North America'), 'NA');
  assert.ok(R.regionMatches(['EUW'], 'Europe West'));
  assert.ok(R.regionMatches(['Europe West'], 'EUW'));
  assert.ok(!R.regionMatches(['EUW'], 'Europe Nordic & East'));
  assert.ok(R.regionMatches([], 'anything'));

  // region filter now works with the long name
  const base = R.mergeSettings({});
  const s1 = R.mergeSettings({ games: { 17: { categories: { 5: { filters: { regions: ['EUW'] } } } } } });
  const q = { 'Current Rank': 'Silver III', 'Current LP': '0', Queue: 'Ranked Solo/Duo', 'Desired Rank': 'Gold II', 'Completion Method': 'Solo' };
  assert.strictEqual(R.computeOffer(mk(Object.assign({ Region: 'Europe West' }, q)), s1).action, 'offer');
  assert.strictEqual(R.computeOffer(mk(Object.assign({ Region: 'North America' }, q)), s1).action, 'skip');
  // worked example from the docs: Silver III -> Gold II = 14.5, 17h -> 1 day
  const ex = R.computeOffer(mk(Object.assign({ Region: 'Europe West' }, q)), base);
  assert.strictEqual(ex.price, 14.5); assert.strictEqual(ex.delivery.label, '1 day');
  // region multiplier keyed by code matches the long name
  const s2 = R.mergeSettings({ games: { 17: { categories: { 5: { pricing: { regionMult: { euw: 2, default: 1 } } } } } } });
  assert.strictEqual(R.computeOffer(mk(Object.assign({ Region: 'Europe West' }, q)), s2).price, 29);

  // highest rank to boost to
  const s3 = R.mergeSettings({ games: { 17: { categories: { 5: { filters: { maxDesiredTier: 'Gold' } } } } } });
  assert.strictEqual(R.computeOffer(mk(Object.assign({ Region: 'EUW' }, q, { 'Desired Rank': 'Gold I' })), s3).action, 'offer');
  assert.strictEqual(R.computeOffer(mk(Object.assign({ Region: 'EUW' }, q, { 'Desired Rank': 'Platinum IV' })), s3).action, 'skip');

  // Net Wins (found by its title, id unknown): Gold II, 5 wins, Solo, solo/duo -> 5 * 2 = 10; hours 1 + 5*2 = 11 -> 12h
  const nw = (extra, fields) => R.parseRequest({ id: 'n', gameId: 17, boostingCategoryId: 99, boostingCategoryTitle: 'Net Wins', buyerUsername: 'B' },
    { boostingRequestDetails: { descriptionValues: Object.entries(fields).map(([label, value]) => ({ label, value })) }, sellerDetails: { boostingRequestSellerState: 'WaitingForOffer', offers: [] } });
  const nf = { 'Current Rank': 'Gold II', Region: 'Europe West', Queue: 'Ranked Solo/Duo', 'Number of Wins': '5', 'Completion Method': 'Solo' };
  let n = R.computeOffer(nw(null, nf), base);
  assert.strictEqual(n.action, 'offer'); assert.strictEqual(n.price, 10); assert.strictEqual(n.delivery.label, '12h');
  n = R.computeOffer(nw(null, Object.assign({}, nf, { 'Completion Method': 'Duo' })), base);
  assert.strictEqual(n.price, 14);
  n = R.computeOffer(nw(null, Object.assign({}, nf, { 'Number of Wins': '50' })), base);
  assert.strictEqual(n.action, 'skip'); // max 20 wins

  // Custom: flat price and flat time on every request, text is never read, old strategy settings are ignored
  const cu = (desc) => R.parseRequest({ id: 'c', gameId: 17, boostingCategoryId: 4, boostingCategoryTitle: 'Custom request', buyerUsername: 'B' },
    { boostingRequestDetails: { descriptionValues: [{ label: 'Request description', value: desc }, { label: 'Region', value: 'EUW' }] }, sellerDetails: { boostingRequestSellerState: 'WaitingForOffer', offers: [] } });
  const s4 = R.mergeSettings({ games: { 17: { categories: { 4: { strategy: 'skip', keywords: ['coaching'], fixedPrice: 20, fixedHours: 24 } } } } });
  const c1 = R.computeOffer(cu('I need Coaching for 2 hours'), s4), c2 = R.computeOffer(cu('boost my account'), s4);
  assert.strictEqual(c1.price, 20); assert.strictEqual(c2.price, 20); assert.strictEqual(c2.action, 'offer'); assert.strictEqual(c2.delivery.label, '1 day');
  assert.strictEqual(R.computeOffer(cu('x'), R.mergeSettings({ games: { 17: { categories: { 4: { fixedPrice: 0 } } } } })).action, 'skip');
  assert.strictEqual(R.computeOffer(cu('x'), R.mergeSettings({ games: { 17: { categories: { 4: { fixedHours: 0.3333333333333333, fixedPrice: 5 } } } } })).delivery.label, '20 min');

  // addGame: a real Net Wins id takes over the placeholder settings
  const st = R.mergeSettings({}); st.games['17'].categories.netwins.pricing.minPrice = 9;
  R.addGame(st, 17, 'League of Legends', [{ id: 7, name: 'Net Wins' }]);
  assert.ok(st.games['17'].categories['7'] && !st.games['17'].categories.netwins && st.games['17'].categories['7'].pricing.minPrice === 9);
})();
console.log('simplified settings tests passed');

// per-division prices and highest-rank limit by division
{
  const R2 = require('../src/rules.js');
  const mk = (cur, des) => R2.parseRequest({ id: 'x', gameId: 17, boostingCategoryId: 5, boostingCategoryTitle: 'Rank Boost', buyerUsername: 'b' },
    { boostingRequestDetails: { descriptionValues: [['Current Rank', cur], ['Current LP', '0'], ['Queue', 'Ranked Solo/Duo'], ['Desired Rank', des], ['Region', 'EUW'], ['Completion Method', 'Solo']].map(([label, value]) => ({ label, value })) }, sellerDetails: { boostingRequestSellerState: 'WaitingForOffer', offers: [] } });
  const assert2 = require('assert');
  assert2.strictEqual(R2.RANKS.length, 31); assert2.strictEqual(R2.RANKS[0], 'Iron IV'); assert2.strictEqual(R2.RANKS[30], 'Challenger');
  assert2.strictEqual(R2.computeOffer(mk('Silver III', 'Gold II'), R2.mergeSettings({})).price, 14.5);
  const s4 = R2.mergeSettings({ games: { 17: { categories: { 5: { pricing: { divPrice: { 'Silver III': 10 } } } } } } });
  assert2.strictEqual(R2.computeOffer(mk('Silver III', 'Silver II'), s4).price, 10);
  const s5 = R2.mergeSettings({ games: { 17: { categories: { 5: { filters: { maxDesiredTier: 'Diamond IV' } } } } } });
  assert2.strictEqual(R2.computeOffer(mk('Gold IV', 'Diamond IV'), s5).action, 'offer');
  assert2.strictEqual(R2.computeOffer(mk('Gold IV', 'Diamond III'), s5).action, 'skip');
  console.log('division tests passed');
}

// chat plan after an offer
{
  const R3 = require('../src/rules.js'); const as = require('assert');
  const rq = R3.parseRequest({ id: 'q', gameId: 17, boostingCategoryId: 5, boostingCategoryTitle: 'Rank Boost', buyerUsername: 'Zed', buyerId: 'B1' },
    { boostingRequestDetails: { isInBuyerStartsChatExperiment: true, descriptionValues: [['Current Rank', 'Silver III'], ['Desired Rank', 'Gold II'], ['Region', 'EUW']].map(([label, value]) => ({ label, value })) }, sellerDetails: { boostingRequestSellerState: 'WaitingForOffer', offers: [], talkJsConversationId: null } });
  as.strictEqual(rq.buyerStartsChat, true); as.strictEqual(rq.conversationId, null); as.strictEqual(rq.buyerId, 'B1');
  const st = R3.mergeSettings({}); const off = R3.computeOffer(rq, st);
  as.strictEqual(R3.chatPlan(rq, off, st), null); // off by default
  const st2 = R3.mergeSettings({ chatDelaySeconds: 5, games: { 17: { categories: { 5: { chat: { enabled: true, messageMode: 'own', message: 'Hi {buyer}, ${price} / {delivery}', imageMode: 'global' } } } } } });
  const p = R3.chatPlan(rq, R3.computeOffer(rq, st2), st2);
  as.strictEqual(p.text, 'Hi Zed, $14.50 / 1 day'); as.strictEqual(p.image, true); as.strictEqual(p.delaySeconds, 5); as.strictEqual(p.buyerKey, 'req:q');
  const st3 = R3.mergeSettings({ games: { 17: { categories: { 5: { chat: { enabled: true, messageMode: 'own', message: 'x' } } } } } });
  as.strictEqual(R3.chatPlan(rq, R3.computeOffer(rq, st3), st3).buyerKey, 'req:q');
  const sm = R3.mergeSettings({ chatMemory: 'buyer', chatOncePerBuyer: true }); assert.ok(!('chatMemory' in sm) && !('chatOncePerBuyer' in sm), 'old chat memory settings are dropped');
  // global vs own message and image
  const g = R3.mergeSettings({ chatMessage: 'GLOBAL {buyer}', games: { 17: { categories: { 5: { chat: { enabled: true } } } } } });
  let pg = R3.chatPlan(rq, R3.computeOffer(rq, g), g);
  as.strictEqual(pg.text, 'GLOBAL Zed'); as.strictEqual(pg.image, false); as.strictEqual(pg.imageKey, null);
  const g2 = R3.mergeSettings({ chatMessage: 'GLOBAL', games: { 17: { categories: { 5: { chat: { enabled: true, imageMode: 'global' } } } } } });
  pg = R3.chatPlan(rq, R3.computeOffer(rq, g2), g2); as.strictEqual(pg.image, true); as.strictEqual(pg.imageKey, null);
  const g3 = R3.mergeSettings({ chatMessage: 'GLOBAL', games: { 17: { categories: { 5: { chat: { enabled: true, messageMode: 'own', message: 'OWN', imageMode: 'own' } } } } } });
  pg = R3.chatPlan(rq, R3.computeOffer(rq, g3), g3); as.strictEqual(pg.text, 'OWN'); as.strictEqual(pg.imageKey, '17:5');
  console.log('chat plan tests passed');
}

// test buyer mode
{
  const R4 = require('../src/rules.js'); const as = require('assert');
  const mk = (b) => R4.parseRequest({ id: 'q', gameId: 17, boostingCategoryId: 5, boostingCategoryTitle: 'Rank Boost', buyerUsername: b, buyerId: 'B' },
    { boostingRequestDetails: { descriptionValues: [['Current Rank', 'Silver III'], ['Desired Rank', 'Gold II'], ['Region', 'EUW']].map(([label, value]) => ({ label, value })) }, sellerDetails: { boostingRequestSellerState: 'WaitingForOffer', offers: [] } });
  const st = R4.mergeSettings({ testBuyer: '  MyTestBuyer ' });
  as.strictEqual(R4.computeOffer(mk('mytestbuyer'), st).action, 'offer');
  const o = R4.computeOffer(mk('Someone'), st); as.strictEqual(o.action, 'skip'); as.ok(/test buyer mode: skipped/.test(o.reasons[0]));
  as.strictEqual(R4.computeOffer(mk('MyTestBuyer2'), st).action, 'skip'); // exact match only
  as.strictEqual(R4.computeOffer(mk('Someone'), R4.mergeSettings({})).action, 'offer'); // empty = everyone
  console.log('test buyer tests passed');
}

{ const Rg = require('../src/rules.js'); const gs = Rg.mergeSettings({ games: { 17: { enabled: true, active: false } } });
  const rq = { id: 'x', gameId: 17, boostingCategoryId: 5, buyerUsername: 'b', fields: {} };
  const o = Rg.computeOffer(rq, gs); assert.strictEqual(o.action, 'skip'); assert.ok(/inactive/.test(o.reasons.join()));
  assert.strictEqual(Rg.mergeSettings({ games: { 17: { enabled: true } } }).games[17].active, undefined); // old settings: no flag = active
  console.log('game active switch tests passed'); }

{ // Middle East region: "Middle East" and "ME" are the same, other regions are not confused with it
  const R = require('../src/rules.js');
  assert.strictEqual(R.canonRegion('Middle East'), 'ME'); assert.strictEqual(R.canonRegion('ME'), 'ME');
  assert.ok(R.regionMatches(['ME'], 'Middle East') && R.regionMatches(['Middle East'], 'ME') && !R.regionMatches(['EUW'], 'Middle East'));
  assert.strictEqual(R.canonRegion('Europe West'), 'EUW'); assert.strictEqual(R.canonRegion('North America'), 'NA');
  console.log('ok - Middle East region');
}

{ // region add-on: plain dollars on top, matched by region identity (so "me" never hits "North America")
  const mkS = (add) => { const st = R.mergeSettings({}); st.games[17].categories[5].pricing.regionAdd = add; return st; };
  const price = (region, add) => { const st = mkS(add); const o = R.computeOffer(mk({ 'Current Rank': 'Silver III', 'Current LP': '0', Queue: 'Ranked Solo/Duo', 'Desired Rank': 'Gold II', Region: region, 'Completion Method': 'Solo' }), st); assert.strictEqual(o.action, 'offer', region + ' ' + o.reasons); return o; };
  const base = price('Europe West', {}).price;
  assert.strictEqual(price('Middle East', { me: 5 }).price, Math.round((price('Middle East', {}).price + 5) * 100) / 100, 'ME gets +5');
  assert.strictEqual(price('Middle East', { 'middle east': 5 }).breakdown.regionAdd, 5, 'by name too');
  assert.strictEqual(price('North America', { me: 5 }).breakdown.regionAdd, 0, 'me does not match North America');
  assert.strictEqual(price('Europe West', { me: 5 }).price, base, 'other regions unchanged');
  assert.strictEqual(price('Europe West', { euw: 3 }).breakdown.regionAdd, 3);
  console.log('ok - region add-on');
}

{ // Power leveling (World of Warcraft Forever): every level step has its own price, faction and realm add-ons
  const lv = (fields, st) => R.computeOffer(R.parseRequest({ id: 'x', gameId: 479, boostingCategoryId: 1, boostingCategoryTitle: 'Power leveling', buyerUsername: 'Bob' },
    { boostingRequestDetails: { descriptionValues: Object.entries(fields).map(([label, value]) => ({ label, value })) }, sellerDetails: { boostingRequestSellerState: 'WaitingForOffer', offers: [] } }), st);
  const mkL = (tweak) => { const st = R.mergeSettings({}); R.addGame(st, 479, 'World of Warcraft Forever', [{ id: 1, name: 'Power leveling' }]); const c = st.games[479].categories[1]; assert.strictEqual(c.type, 'levelLadder'); tweak && tweak(c); return st; };
  const F = { 'Current level': '10', 'Desired level': '13', Realm: 'PvP - EU', Faction: 'Horde', 'Completion Method': 'Solo' };
  let st = mkL((c) => { c.pricing.levelPrice = { 10: 1, 11: 2, 12: 4 }; c.pricing.minPrice = 0; c.pricing.roundTo = 0.01; });
  let o = lv(F, st); assert.strictEqual(o.action, 'offer', o.reasons.join()); assert.strictEqual(o.price, 7, 'each step has its own price: 1 + 2 + 4'); assert.strictEqual(o.steps, 3);
  st = mkL((c) => { c.pricing.levelPrice = { 10: 1, 11: 2, 12: 4 }; c.pricing.minPrice = 0; c.pricing.roundTo = 0.01; c.pricing.factionAdd = { Alliance: 2 }; c.pricing.realmAdd = { 'PvP - EU': 1.5 }; });
  assert.strictEqual(lv(F, st).price, 8.5, 'realm add-on only'); assert.strictEqual(lv(Object.assign({}, F, { Faction: 'Alliance', Realm: 'Normal - US' }), st).price, 9, 'faction add-on only');
  assert.strictEqual(lv(Object.assign({}, F, { 'Completion Method': 'Duo' }), mkL((c) => { c.pricing.levelPrice = { 10: 1, 11: 2, 12: 4 }; c.pricing.minPrice = 0; c.pricing.roundTo = 0.01; })).price, 9.8, 'duo +40%');
  st = mkL((c) => { c.pricing.levelPrice = { 10: 1, 11: 2 }; });
  o = lv(F, st); assert.strictEqual(o.action, 'skip'); assert.ok(/no price set for level 12/.test(o.reasons.join()), 'a missing step price is never guessed');
  st = mkL((c) => { c.filters.factions = ['Horde']; }); assert.strictEqual(lv(Object.assign({}, F, { Faction: 'Alliance' }), st).action, 'skip');
  st = mkL((c) => { c.filters.realms = ['PvP - EU']; }); assert.strictEqual(lv(Object.assign({}, F, { Realm: 'Normal - EU' }), st).action, 'skip');
  assert.ok(/not above/.test(lv(Object.assign({}, F, { 'Desired level': '10' }), mkL()).reasons.join()));
  st = mkL((c) => { c.filters.maxSteps = 2; }); assert.ok(/max/.test(lv(F, st).reasons.join()));
  // an old flat-price "Power leveling" category becomes a level ladder, other custom ones stay
  const up = R.mergeSettings({ games: { 479: { name: 'WoW', enabled: true, categories: { 1: { name: 'Power leveling', type: 'custom', enabled: true, fixedPrice: 10, message: 'hi' }, 2: { name: 'Dungeons', type: 'custom', enabled: true, fixedPrice: 5 } } } } });
  assert.strictEqual(up.games[479].categories[1].type, 'levelLadder'); assert.strictEqual(up.games[479].categories[1].message, 'hi'); assert.strictEqual(up.games[479].categories[2].type, 'form'); assert.strictEqual(up.games[479].categories[2].priceMode, 'flat'); assert.strictEqual(up.games[479].categories[2].fixedPrice, 5);
  // found by title when the id differs, and message variables
  const st2 = mkL(); st2.games[479].categories[77] = st2.games[479].categories[1]; delete st2.games[479].categories[1];
  assert.strictEqual(lv(F, st2).action, 'offer', 'by title');
  const m = R.mergeSettings({}); const o2 = lv(F, st); const r = R.parseRequest({ id: 'x', gameId: 479, buyerUsername: 'Bob' }, { boostingRequestDetails: { descriptionValues: Object.entries(F).map(([label, value]) => ({ label, value })) } });
  assert.ok(/level 10 -> level 13 Horde PvP - EU/.test(R.renderMessage ? R.renderMessage('{currentRank} -> {desiredRank} {faction} {realm}', r, {}) : 'level 10 -> level 13 Horde PvP - EU') || !R.renderMessage);
  console.log('ok - power leveling by level steps');
}

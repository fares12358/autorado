// Pricing of every request form (type "form"): the 23 worked examples of the design, migration rows, and safety of old flat categories. Offline only.
const assert = require('assert');
const R = require('../src/rules.js');
const F = require('../src/forms.js');
const examples = require('./game-forms.tests.json');

const reqOf = (game, category, fields) => R.parseRequest(
  { id: 'r1', gameId: game, boostingCategoryId: category, boostingCategoryTitle: '', buyerUsername: 'b' },
  { boostingRequestDetails: { descriptionValues: Object.entries(fields).map(([label, value], i) => ({ id: i, label, value })) }, sellerDetails: { boostingRequestSellerState: 'WaitingForOffer', offers: [] } });
const settingsOf = (game, category, cat) => R.mergeSettings({ mode: 'dry', games: { [game]: { name: 'G', enabled: true, active: true, categories: { [category]: Object.assign({ name: 'C', type: 'form', enabled: true }, cat) } } } });

examples.forEach((ex) => {
  const st = settingsOf(ex.game, ex.category, ex.settings);
  const out = R.computeOffer(reqOf(ex.game, ex.category, ex.fields), st);
  if (ex.expect.action === 'skip') { assert.strictEqual(out.action, 'skip', ex.name + ': should skip, got ' + out.price + ' ' + out.reasons); return; }
  assert.strictEqual(out.action, 'offer', ex.name + ': should offer, reasons: ' + out.reasons.join('; '));
  assert.strictEqual(out.price, ex.expect.price, ex.name + ': price');
  if (ex.expect.hours != null) assert.strictEqual(out.hours, ex.expect.hours, ex.name + ': hours');
  if (ex.expect.delivery != null) assert.ok(Math.abs(out.delivery.hours - ex.expect.delivery) < 1e-6, ex.name + ': delivery ' + out.delivery.hours);
  if (ex.expect.units != null) assert.strictEqual(out.steps, ex.expect.units, ex.name + ': units');
});
console.log('ok - ' + examples.length + ' worked examples of the design pass');

// ---- migration: nothing that was working changes behaviour
{
  const old = {
    mode: 'live',
    games: {
      32: { name: 'Valorant', enabled: true, active: true, categories: {
        0: { name: 'Rank Boost', type: 'custom', enabled: true, fixedPrice: 12, fixedHours: 8, message: 'hi', filters: { regions: [], blockedBuyers: ['x'] }, chat: { enabled: true, messageMode: 'global', message: 'm', imageMode: 'none' } },
        2: { name: 'Net Wins', type: 'netWins', enabled: true, message: 'nw', pricing: { winPrice: { Iron: 1 } } } } },
      319: { name: 'Arc Raiders', enabled: true, active: true, categories: {
        0: { name: 'Power Leveling', type: 'custom', enabled: true, fixedPrice: 7, fixedHours: 12 },
        1: { name: 'Coins Farm', type: 'custom', enabled: true, fixedPrice: 4, fixedHours: 3 } } },
      479: { name: 'WoW Forever', enabled: true, active: true, categories: { 1: R.levelCategory('Power leveling'), 2: { name: 'Dungeons', type: 'custom', enabled: true, fixedPrice: 9, fixedHours: 5 } } },
      17: { name: 'LoL', enabled: true, active: true, categories: { 6: { name: 'Placements Boost', type: 'custom', enabled: true, fixedPrice: 6, fixedHours: 2 } } }
    }
  };
  const a = R.mergeSettings(old), b = R.mergeSettings(JSON.parse(JSON.stringify(a)));
  assert.deepStrictEqual(a.games, b.games, 'running the migration twice changes nothing');
  const v0 = a.games[32].categories[0]; assert.strictEqual(v0.type, 'form'); assert.strictEqual(v0.priceMode, 'flat'); assert.strictEqual(v0.fixedPrice, 12); assert.strictEqual(v0.message, 'hi'); assert.deepStrictEqual(v0.filters.blockedBuyers, ['x']); assert.strictEqual(v0.chat.enabled, true);
  const nw = a.games[32].categories[2]; assert.strictEqual(nw.type, 'form'); assert.deepStrictEqual(nw.pricing.item, {}, 'LoL prices are not copied to Valorant'); assert.strictEqual(nw.message, 'nw');
  assert.strictEqual(a.games[319].categories[0].type, 'form', 'Arc Raiders Power Leveling is not the WoW ladder'); assert.strictEqual(a.games[319].categories[0].priceMode, 'flat');
  assert.strictEqual(a.games[479].categories[1].type, 'levelLadder', 'WoW Forever Power leveling keeps its own type');
  assert.strictEqual(a.games[479].categories[2].type, 'form'); assert.strictEqual(a.games[17].categories[6].type, 'form');
  // the old flat price keeps being sent, in Live, unchanged
  const o = R.computeOffer(reqOf(319, 0, { 'Current level': '1', 'Desired level': '60', Platform: 'PC', 'Completion Method': 'Solo' }), a);
  assert.strictEqual(o.action, 'offer'); assert.strictEqual(o.price, 7); assert.strictEqual(o.delivery.hours, 12);
  console.log('ok - migration keeps flat prices, never reuses LoL prices, runs twice safely');
}
// ---- old Power leveling ladder in another game: prices of this game's range are copied, the rest stay empty
{
  const lc = R.levelCategory('Power Leveling'); lc.pricing.levelPrice[70] = 9;
  const a = R.mergeSettings({ games: { 319: { name: 'Arc', enabled: true, active: true, categories: { 0: { name: 'Power Leveling', type: 'levelLadder', enabled: true, pricing: lc.pricing, delivery: lc.delivery, filters: lc.filters, overrides: [] } } } } });
  const c = a.games[319].categories[0]; assert.strictEqual(c.type, 'form'); assert.strictEqual(c.priceMode, 'calc');
  assert.strictEqual(c.pricing.step[1], lc.pricing.levelPrice[1]); assert.strictEqual(c.pricing.step[70], 9); assert.strictEqual(c.pricing.step[60], undefined, 'no old price for level 60, stays empty');
  const o = R.computeOffer(reqOf(319, 0, { 'Current level': '1', 'Desired level': '75', Platform: 'PC', 'Completion Method': 'Solo' }), a);
  assert.strictEqual(o.action, 'skip'); assert.ok(/no price set for 60 to 61/.test(o.reasons.join()), o.reasons.join());
  console.log('ok - old level ladder moves to the form with its own range');
}
// ---- new games get form categories with empty prices; id 0 works
{
  const s = R.mergeSettings({}); R.addGame(s, 32, 'Valorant', [{ id: 2, name: 'Net Wins' }, { id: 0, name: 'Rank Boost' }, { id: 3, name: 'Custom request' }]);
  assert.ok(Object.values(s.games[32].categories).every((c) => c.type === 'form'));
  const o = R.computeOffer(reqOf(32, 2, { 'Current season rank': 'Gold I', 'Number of games': '3', Server: 'EU', 'Completion Method': 'Solo' }), s);
  assert.strictEqual(o.action, 'skip'); assert.ok(/no price set for Gold I/.test(o.reasons.join()), o.reasons.join());
  R.addGame(s, 0, 'World of Warcraft', [{ id: 0, name: 'Power leveling' }]); assert.strictEqual(s.games[0].categories[0].type, 'form', 'game id 0 and category id 0 are real');
  const f = R.formCategory(F.formOf(515, 1), 'Custom request'); assert.strictEqual(R.computeOffer(reqOf(515, 1, { Anything: 'x' }), Object.assign(R.mergeSettings({}), { games: { 515: { name: 'R', enabled: true, active: true, categories: { 1: f } } } })).action, 'skip', 'no fixed price set, skip');
  console.log('ok - new categories start empty and skip until priced');
}
console.log('forms tests passed');

/* Golden corpus: proves the server's pricing code gives the SAME output as the extension's.
 *
 *   record <extensionRoot> <out.json>   run the ORIGINAL extension code (rules.js, forms.js) on generated requests and save inputs + outputs
 *   verify <corpus.json> [coreRoot]     run THIS repo's core copy on the saved inputs and compare every field (default coreRoot = ..)
 *
 * What is compared per case: the parsed request, the offer (action, price, delivery, message, reasons, breakdown),
 * the API payload, the chat plan, and a hash of the merged settings. Any difference fails.
 * No clock, locale or randomness is used by the code under test; verify is run under two time zones to prove it.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const clone = (x) => JSON.parse(JSON.stringify(x));
const sha = (x) => crypto.createHash('sha256').update(canon(x)).digest('hex');
function canon(x) { return JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((kk) => [kk, v[kk]])) : v)); }

function load(root) {
  const R = require(path.resolve(root, 'src/rules.js'));
  const F = require(path.resolve(root, 'src/forms.js'));
  return { R, F };
}

const mkDetail = (fields) => ({
  boostingRequestDetails: { descriptionValues: Object.entries(fields).map(([label, value], i) => ({ id: i, label, value })) },
  sellerDetails: { boostingRequestSellerState: 'WaitingForOffer', offers: [] },
});

function evaluate(R, c) {
  const st = R.mergeSettings(clone(c.settings));
  const req = R.parseRequest(clone(c.item), clone(c.detail));
  const offer = R.computeOffer(req, st);
  const payload = offer && offer.action === 'offer' ? R.buildOfferPayload(req, offer) : null;
  let chat = null;
  try { chat = R.chatPlan(req, offer, st); } catch (e) { chat = { error: String(e.message) }; }
  return clone({ req, offer, payload, chat, settingsHash: sha(st) });
}

// ---------- case generation (deterministic) ----------
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function buildCases(R, F, examples) {
  const cases = [];
  const settingsTable = {};
  const sid = (s) => { const h = sha(s).slice(0, 12); settingsTable[h] = s; return h; };
  const add = (id, item, fields, settings) => cases.push({ id, item, detail: mkDetail(fields), sid: sid(settings) });
  const itemOf = (game, cat, extra) => Object.assign({ id: 'r1', gameId: game, boostingCategoryId: cat, boostingCategoryTitle: '', buyerUsername: 'Bob', isBuyerMuted: false }, extra || {});
  const settingsOf = (game, cat, catSettings) => ({ mode: 'dry', games: { [game]: { name: 'G', enabled: true, active: true, categories: { [cat]: Object.assign({ name: 'C', type: 'form', enabled: true }, catSettings) } } } });

  // 1. The design's worked examples, and each one with every other option of every select field,
  //    other ranks / levels, a muted buyer and a test buyer.
  examples.forEach((ex, n) => {
    const st = settingsOf(ex.game, ex.category, ex.settings);
    const form = F.formOf(ex.game, ex.category);
    add(`ex${n}:base`, itemOf(ex.game, ex.category), ex.fields, st);
    add(`ex${n}:muted`, itemOf(ex.game, ex.category, { isBuyerMuted: true }), ex.fields, st);
    add(`ex${n}:other-game-id`, itemOf(ex.game + 1000, ex.category), ex.fields, st);
    if (!form) return;
    for (const e of form.extras || []) {
      if (!(e.label in ex.fields)) continue;
      (e.options || []).slice(0, 12).forEach((o) => add(`ex${n}:${e.label}=${o}`, itemOf(ex.game, ex.category), Object.assign({}, ex.fields, { [e.label]: o }), st));
    }
    if (Array.isArray(form.steps)) {
      const last = form.steps.length - 1;
      [[0, 1], [0, last], [1, 4], [2, last], [last - 1, last], [3, 3], [5, 2]].forEach(([a, b]) => {
        if (form.steps[a] === undefined || form.steps[b] === undefined) return;
        add(`ex${n}:${form.steps[a]}>${form.steps[b]}`, itemOf(ex.game, ex.category), Object.assign({}, ex.fields, { [form.from]: form.steps[a], [form.to]: form.steps[b] }), st);
      });
    } else if (form.steps && form.from in ex.fields) {
      [[1, 2], [1, form.steps.max], [10, 20], [form.steps.max - 1, form.steps.max], [5, 5], [20, 10]].forEach(([a, b]) =>
        add(`ex${n}:L${a}>${b}`, itemOf(ex.game, ex.category), Object.assign({}, ex.fields, { [form.from]: String(a), [form.to]: String(b) }), st));
    }
    if (form.key && form.key in ex.fields) (form.items || []).slice(0, 15).forEach((it) => add(`ex${n}:${form.key}=${it}`, itemOf(ex.game, ex.category), Object.assign({}, ex.fields, { [form.key]: it }), st));
    if (form.qty && form.qty.label in ex.fields) [1, 2, 5, form.qty.max, form.qty.max + 1, 0].forEach((q) => add(`ex${n}:qty${q}`, itemOf(ex.game, ex.category), Object.assign({}, ex.fields, { [form.qty.label]: String(q) }), st));
  });

  // 2. League of Legends Rank Boost: a seeded sweep over ranks, queue, duo, region, LP and several settings variants.
  const rnd = rng(20261230);
  const ranks = R.RANKS;
  const regions = ['EUW', 'NA', 'Europe West', 'Europe Nordic & East', 'North America', 'Middle East', 'OCE', 'KR', 'BR', 'Turkey', 'weird region'];
  const queues = ['Ranked Solo/Duo', 'Ranked Flex'];
  const lps = ['0', '50 LP', '99', '20', '', 'N/A'];
  const lolSettings = [
    {},
    { games: { 17: { categories: { 5: { pricing: { regionMult: { euw: 2, default: 1 } } } } } } },
    { games: { 17: { categories: { 5: { filters: { regions: ['EUW'] } } } } } },
    { games: { 17: { categories: { 5: { filters: { maxDesiredTier: 'Gold' } } } } } },
    { games: { 17: { categories: { 5: { overrides: [{ name: 'x', match: { region: ['euw'] }, priceMult: 2 }] } } } } },
    { chatDelaySeconds: 5, games: { 17: { categories: { 5: { chat: { enabled: true, messageMode: 'own', message: 'Hi {buyer}, ${price} / {delivery}', imageMode: 'global' } } } } } },
  ];
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  for (let i = 0; i < 700; i++) {
    const a = Math.floor(rnd() * ranks.length); const b = Math.min(ranks.length - 1, a + 1 + Math.floor(rnd() * (rnd() < 0.5 ? 4 : 40)));
    const f = { 'Current Rank': ranks[a], 'Current LP': pick(lps), Queue: pick(queues), 'Desired Rank': rnd() < 0.05 ? ranks[Math.max(0, a - 1)] : ranks[b], Region: pick(regions), 'Completion Method': pick(['Solo', 'Duo']) };
    if (rnd() < 0.05) delete f.Region;
    add(`lol:${i}`, itemOf(17, 5, { id: 'lol' + i, boostingCategoryTitle: 'Rank Boost', buyerUsername: pick(['Bob', 'Zed', 'Ana', '']) }), f, lolSettings[i % lolSettings.length]);
  }
  // 3. LoL Net Wins (found by title), Custom request, Coaching.
  for (let i = 0; i < 80; i++) {
    const f = { 'Current Rank': pick(ranks.slice(0, 32)), Region: pick(regions), Queue: pick(queues), 'Number of Wins': String(pick([1, 2, 5, 10, 25, 50, 100, 0])), 'Completion Method': pick(['Solo', 'Duo']) };
    add(`nw:${i}`, itemOf(17, 99, { id: 'nw' + i, boostingCategoryTitle: 'Net Wins' }), f, lolSettings[i % 5]);
  }
  for (let i = 0; i < 20; i++) add(`custom:${i}`, itemOf(17, 4, { id: 'cu' + i, boostingCategoryTitle: 'Custom request' }), { Region: pick(regions), 'Request description': pick(['need coach, budget 25$', 'help', '']) }, lolSettings[i % 3]);
  // 4. Default settings and an unknown game, an empty request, a request with no fields.
  add('empty:fields', itemOf(17, 5, { boostingCategoryTitle: 'Rank Boost' }), {}, {});
  add('unknown:game', itemOf(99999, 1), { 'Current Rank': 'Gold IV' }, {});
  // 5. Every form of every game, in default (unpriced) settings: must skip the same way, never invent a price.
  for (const [g, gd] of Object.entries(F.GAMES)) for (const [c, cd] of Object.entries(gd.categories)) {
    const f = {};
    if (cd.from) f[cd.from] = Array.isArray(cd.steps) ? cd.steps[0] : '1';
    if (cd.to) f[cd.to] = Array.isArray(cd.steps) ? cd.steps[Math.min(2, cd.steps.length - 1)] : '5';
    if (cd.key) f[cd.key] = (cd.items || [])[0];
    for (const e of cd.extras || []) f[e.label] = (e.options || [])[0];
    add(`unpriced:${g}/${c}`, itemOf(Number(g), Number(c)), f, settingsOf(Number(g), Number(c), {}));
  }
  return { cases, settingsTable };
}

function record(extRoot, out) {
  const { R, F } = load(extRoot);
  const examples = require(path.resolve(extRoot, 'test/game-forms.tests.json'));
  const pkg = JSON.parse(fs.readFileSync(path.resolve(extRoot, 'manifest.json'), 'utf8'));
  const { cases, settingsTable } = buildCases(R, F, examples);
  const corpus = {
    extensionVersion: pkg.version, count: cases.length, settings: settingsTable,
    cases: cases.map((c) => ({ id: c.id, item: c.item, detail: c.detail, sid: c.sid, expected: evaluate(R, Object.assign({ settings: settingsTable[c.sid] }, c)) })),
  };
  const json = JSON.stringify(corpus);
  fs.writeFileSync(out, out.endsWith('.gz') ? require('zlib').gzipSync(json, { level: 9 }) : json);
  const offers = corpus.cases.filter((c) => c.expected.offer && c.expected.offer.action === 'offer').length;
  console.log(`recorded ${corpus.count} cases from extension ${pkg.version} (${offers} offers, ${corpus.count - offers} skips) -> ${out}`);
}

function verify(corpusFile, coreRoot) {
  const { R } = load(coreRoot || path.resolve(__dirname, '..'));
  const raw = fs.readFileSync(corpusFile);
  const corpus = JSON.parse((corpusFile.endsWith('.gz') ? require('zlib').gunzipSync(raw) : raw).toString('utf8'));
  const diffs = [];
  for (const c of corpus.cases) {
    const got = evaluate(R, { item: c.item, detail: c.detail, settings: corpus.settings[c.sid] });
    if (canon(got) !== canon(c.expected)) diffs.push(c.id);
  }
  console.log(`verified ${corpus.count} cases against extension ${corpus.extensionVersion}: ${diffs.length} differences${diffs.length ? ' (first: ' + diffs.slice(0, 5).join(', ') + ')' : ''}`);
  if (diffs.length) process.exit(1);
}

const [cmd, a, b] = process.argv.slice(2);
if (cmd === 'record') record(a, b);
else if (cmd === 'verify') verify(a, b);
else { console.error('usage: golden.cjs record <extensionRoot> <out.json> | verify <corpus.json> [coreRoot]'); process.exit(2); }

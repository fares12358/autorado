// Offline test of the top-ups bot: the same code as the items bot (src/items-bg.js, kind 'topups') against a fake Eldorado.
const assert = require('assert'), path = require('path');
const E = require(path.join(__dirname, '..', 'src', 'items-engine.js'));
global.self = global; global.EldoItems = E;
require(path.join(__dirname, '..', 'src', 'items-bg.js'));
const B = global.EldoItemsBg;
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok - ' + name); };

const TID = 'bbbbbbbb-0000-0000-0000-000000000001', IID = 'aaaaaaaa-0000-0000-0000-000000000001';
const topup = (id, price, extra) => Object.assign({ id, userId: 'me', gameId: '39', category: 'TopUp', gameSeoAlias: 'genshin-impact', gameCategoryTitle: 'Top Ups', quantity: 5, pricePerUnit: { amount: price, currency: 'USD' }, offerState: 'Active', guaranteedDeliveryTime: 'Minute20',
  tradeEnvironmentValues: [{ attributeId: null, id: '0', name: 'Region', value: 'EU' }], attributes: [{ id: 'genshin-impact-genesis-crystals', name: 'Genesis Crystals', type: 'Select', values: [{ id: '8080-genesis-crystals', name: '8080 Genesis Crystals' }] }] }, extra);
const row = (id, price, extra) => ({ offer: Object.assign({ id, userId: 'other', pricePerUnit: { amount: price, currency: 'USD' }, pricePerUnitInUSD: { amount: price }, quantity: 3, offerState: 'Active' }, extra), user: { username: 'SELLER' } });

function world(opts) {
  opts = opts || {};
  const store = { creds: { clientId: 'CID-1234567', clientSecret: 'SECRET-abcdef' }, topupPricing: opts.cfg || {}, itemPricing: opts.itemCfg || {} };
  let clock = 1e6; const calls = []; let puts = 0, tokens = 0;
  const respond = (status, json) => ({ status, ok: status >= 200 && status < 300, text: async () => (json === undefined ? '' : JSON.stringify(json)) });
  const my = opts.offers || [topup(TID, 120)];
  const fetchFn = async (url, init) => {
    const p = url.replace('https://www.eldorado.gg', ''), m = init.method; calls.push({ m, p, at: clock });
    if (p === '/api/authentication/seller/token') { tokens++; return respond(200, { accessToken: 'TOK' + tokens, expiresIn: 900 }); }
    if (opts.limitOn && opts.limitOn(m, p)) return respond(429, {});
    if (m === 'GET' && p.startsWith('/api/v1/predefined-offer-management/me/offers?')) return respond(200, { results: my, totalPages: 1, pageIndex: 1 });
    if (m === 'GET' && p.startsWith('/api/v1/item-management/me/offers?')) return respond(200, { results: opts.itemOffers || [], totalPages: 1, pageIndex: 1 });
    if (m === 'GET' && p.startsWith('/api/v1/predefined-offer-management/offers?')) return respond(200, { results: opts.rows ? opts.rows(p) : [row('r1', 90)], totalPages: 1 });
    if (m === 'GET' && /\/item-management\/offers\/[^/]+\/product\?/.test(p)) return respond(200, { results: [row('ri', 40)] });
    if (m === 'PUT' && /\/price$/.test(p)) { puts++; return respond(200, JSON.parse(init.body)); }
    if (/\/(pause|resume)$/.test(p)) return respond(200);
    return respond(404, {});
  };
  const mk = (kind, alarms) => { const store2 = store; return { get: async (k) => { const o = {}; (Array.isArray(k) ? k : [k]).forEach((x) => { if (x in store2) o[x] = JSON.parse(JSON.stringify(store2[x])); }); return o; }, set: async (o) => { Object.entries(o).forEach(([k, v]) => { store2[k] = JSON.parse(JSON.stringify(v)); }); } }; };
  const shared = {}, alarmLog = [];
  const base = () => ({ gameAllowed: opts.gameAllowed, storage: mk(), fetch: fetchFn, now: () => clock, sleep: async (ms) => { clock += ms; }, getSettings: async () => ({}), notify: () => {}, shared, alarms: { create: (nm, i) => alarmLog.push(['create', nm, i]), clear: (nm) => alarmLog.push(['clear', nm]), get: async () => null }, allowed: async (type) => !(opts.denied && opts.denied.includes(type)) });
  const bg = B.make(Object.assign(base(), { kind: 'topups' })), items = B.make(base());
  return { bg, items, store, calls, alarmLog, now: () => clock, advance: (ms) => { clock += ms; }, puts: () => puts };
}
const cfg = (mode, extra) => ({ mode, items: { [TID]: { auto: true, floor: 50, ceiling: 200, step: 0.01 } }, ...(extra || {}) });
const reads = (w) => w.calls.filter((c) => c.m === 'GET' && c.p.startsWith('/api/v1/predefined-offer-management/offers?')).length;

(async () => {
  await t('only the games the admin allowed in this section are listed', async () => {
  const w = world({ cfg: cfg('dry'), offers: [topup(TID, 120), topup('bbbbbbbb-0000-0000-0000-000000000002', 50, { gameId: '99' })], gameAllowed: async () => (id) => String(id) === '39' });
  const l = await w.bg.listItems(); assert.strictEqual(l.length, 1); assert.strictEqual(l[0].gameId, '39');
});
await t('the top-up offer gets a readable title and the pack, region and game for the rival list', () => {
    const o = E.normalizeTopup(topup(TID, 80));
    assert.strictEqual(o.title, 'Genshin Impact · 8080 Genesis Crystals · EU');
    assert.strictEqual(E.topupRivalPath(o, 1), '/api/v1/predefined-offer-management/offers?gameId=39&category=TopUp&tradeEnvironmentValue0=EU&genshin-impact-genesis-crystals=8080-genesis-crystals&pageIndex=1&pageSize=10');
    assert.strictEqual(E.topupRivalPath({ top: { gameId: '39', attrs: [], tev: [] } }, 1), null);
  });
  await t('the top-ups bot lists its offers from the predefined path and keeps them under its own keys', async () => {
    const w = world({ cfg: cfg('dry') }); const l = await w.bg.listItems();
    assert.strictEqual(l.length, 1); assert.ok(w.calls.some((c) => c.p.startsWith('/api/v1/predefined-offer-management/me/offers?category=TopUp')));
    assert.ok(w.store.topupCache && w.store.topupCache.items.length === 1 && !w.store.itemsCache, 'topupCache, not itemsCache'); assert.ok(w.store.topupRead && w.store.topupRead.ok);
  });
  await t('a rival under the floor is skipped, the first at or above it is followed, the price goes to the predefined price path', async () => {
    const w = world({ cfg: cfg('live'), rows: () => [row('u', 20), row('ok', 90)] }); const r = await w.bg.cycle(true); assert.ok(r.ok, JSON.stringify(r));
    const put = w.calls.filter((c) => c.m === 'PUT'); assert.strictEqual(put.length, 1); assert.strictEqual(put[0].p, '/api/v1/predefined-offer-management/me/offers/' + TID + '/price');
    assert.strictEqual(w.store.topupRuntime[TID].current, 89.99); assert.ok(w.store.topupLog.some((l) => l.kind === 'change') && !w.store.itemLog, 'own log');
  });
  await t('when every seller listed above is under the floor the price stays and the row shows the top seller of the list', async () => {
    const w = world({ cfg: cfg('live'), rows: () => [row('a', 5), row('b', 6), row(TID, 120), row('late', 130)] }); await w.bg.cycle(true);
    assert.strictEqual(w.puts(), 0); const r = w.store.topupRuntime[TID]; assert.strictEqual(r.action, 'hold'); assert.ok(/under your floor, price kept/.test(r.reason), r.reason); assert.strictEqual(r.competitor.price, 5, 'the top seller of the list');
    const w2 = world({ cfg: cfg('live'), rows: () => [] }); await w2.bg.cycle(true); assert.strictEqual(w2.puts(), 0); assert.ok(/No sellers could be read/.test(w2.store.topupRuntime[TID].reason));
  });
  await t('3.5 minutes per offer and a 5-minute hold after a 429; nothing is read while it waits or holds', async () => {
    let k = 0; const w = world({ cfg: cfg('live'), limitOn: (m) => m === 'PUT' && ++k === 2, rows: (p) => [row('ok', 90)] });
    await w.bg.cycle(true); assert.strictEqual(w.puts(), 1); const r0 = reads(w);
    w.advance(60e3); await w.bg.cycle(true); assert.strictEqual(reads(w), r0, 'no read inside the 3.5 minutes'); assert.strictEqual(w.puts(), 1);
    w.advance(152e3); await w.bg.cycle(true); const hold = w.store.topupPriceLog.rest[TID]; assert.ok(hold, 'the refused change holds this offer'); assert.strictEqual(hold.until - w.now(), 300e3);
    const r1 = reads(w); w.advance(200e3); await w.bg.cycle(true); assert.strictEqual(reads(w), r1, 'no read while holding');
    w.advance(101e3); await w.bg.cycle(true); assert.strictEqual(reads(w), r1 + 1, 'read again when the hold is over');
  });
  await t('the two bots are apart (own settings, mode, list, runtime) but share ONE call queue and its spacing', async () => {
    const io = { id: IID, userId: 'me', offerTitle: 'Gold pack', gameId: '9', category: 'CustomItem', pricePerUnit: { amount: 60, currency: 'USD' }, offerState: 'Active', guaranteedDeliveryTime: 'Minute20' };
    const w = world({ cfg: cfg('live'), itemCfg: { mode: 'live', items: { [IID]: { auto: true, floor: 5, ceiling: 100, step: 0.01 } } }, itemOffers: [io], rows: () => [row('ok', 90)] });
    const [a, b] = await Promise.all([w.bg.cycle(true), w.items.cycle(true)]); assert.ok(a.ok && b.ok, JSON.stringify([a, b]));
    assert.ok(w.store.topupRuntime[TID] && !w.store.topupRuntime[IID] && w.store.itemRuntime[IID] && !w.store.itemRuntime[TID], 'runtime apart');
    assert.strictEqual(w.calls.filter((c) => c.p === '/api/authentication/seller/token').length, 1, 'one shared token');
    const seller = w.calls.filter((c) => c.m !== 'GET' && c.p.startsWith('/api/v1/') && /\/me\/offers/.test(c.p)).map((c) => c.at); // list reads (sync) have no pause; the writes keep it
    for (let i = 1; i < seller.length; i++) assert.ok(seller[i] - seller[i - 1] >= 4000, 'seller calls are at least 4 s apart: ' + seller.join(','));
  });
  await t('the admin switch "topups" decides for the top-ups bot only', async () => {
    const w = world({ cfg: cfg('live'), denied: ['topups'] }); const r = await w.bg.cycle(true); assert.ok(!r.ok && /not enabled/i.test(r.message), JSON.stringify(r)); assert.strictEqual(w.puts(), 0);
  });
  await t('its alarms and messages have their own names; pause is a PUT on the predefined path', async () => {
    const w = world({ cfg: cfg('dry') }); await w.bg.reschedule(true);
    const names = w.alarmLog.filter((x) => x[0] === 'create').map((x) => x[1]); assert.ok(names.includes('topup-list') && names.includes('topup-cycle') && !names.some((x) => /^item-/.test(x)), names.join());
    const r = await w.bg.handle({ type: 'topups:op', kind: 'pause', ids: [TID] }); assert.ok(r.ok, JSON.stringify(r));
    assert.ok(w.calls.some((c) => c.m === 'PUT' && c.p === '/api/v1/predefined-offer-management/me/offers/' + TID + '/pause'));
    assert.deepStrictEqual(await w.bg.handle({ type: 'items:list' }), { ok: false, message: 'Unknown request' });
  });
  await t('the global switch forces the bot Off without touching the saved mode; switching it on brings the mode back', async () => {
    const w = world({ cfg: cfg('live') }); w.store.master = { on: false };
    const r = await w.bg.cycle(true); assert.ok(!r.ok && /off/i.test(r.message), JSON.stringify(r)); assert.strictEqual(w.puts(), 0); assert.strictEqual(w.calls.filter((c) => c.m === 'PUT').length, 0);
    await w.bg.reschedule(true); assert.ok(!w.alarmLog.some((x) => x[0] === 'create' && x[1] === 'topup-cycle'), 'no price alarm while the switch is off');
    assert.strictEqual(w.store.topupPricing.mode, 'live', 'saved mode untouched');
    w.store.master = { on: true }; const r2 = await w.bg.cycle(true); assert.ok(r2.ok, JSON.stringify(r2)); assert.strictEqual(w.puts(), 1);
    const wi = world({ cfg: cfg('live'), itemCfg: { mode: 'live' } }); wi.store.master = { on: false };
    const ri = await wi.items.cycle(true); assert.ok(!ri.ok && /off/i.test(ri.message), 'the items bot follows it too: ' + JSON.stringify(ri)); assert.strictEqual(wi.store.itemPricing.mode, 'live');
  });
  await t('the My top-ups sync has its own On/Off switch (listOn), apart from pricing', async () => {
    const w = world({ cfg: cfg('live', { listOn: false }) }); await w.bg.reschedule(true);
    assert.ok(!w.alarmLog.some((x) => x[0] === 'create' && x[1] === 'topup-list'), 'no list alarm while the sync is Off');
    assert.ok(w.alarmLog.some((x) => x[0] === 'create' && x[1] === 'topup-cycle'), 'pricing keeps its own alarm');
    const before = w.calls.length; await w.bg.onAlarm('topup-list'); assert.strictEqual(w.calls.length, before, 'the alarm reads nothing');
    const w2 = world({ cfg: cfg('live') }); await w2.bg.reschedule(true); assert.ok(w2.alarmLog.some((x) => x[0] === 'create' && x[1] === 'topup-list'), 'On (default): the list alarm exists');
  });
  console.log('top-up tests passed (' + n + ')');
})().catch((e) => { console.log('FAIL', e); process.exit(1); });

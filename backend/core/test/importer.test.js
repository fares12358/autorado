// Offline test of the item importer: the pure part (importer-engine.js) and the service-worker queue (importer-bg.js) against a fake Eldorado page.
// Nothing here touches the network. A virtual clock makes the fixed 20 s between uploads measurable.
const assert = require('assert'), path = require('path');
const I = require(path.join(__dirname, '..', 'src', 'importer-engine.js'));
global.self = global; global.EldoImport = I;
require(path.join(__dirname, '..', 'src', 'importer-bg.js'));
const B = global.EldoImportBg;
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok - ' + name); };

const pub = (id, extra) => ({ offer: Object.assign({ id, gameId: '319', gameCategoryTitle: 'Items', offerTitle: 'GodCat ' + id, description: 'most of my "godcats", fast', quantity: 30, pricePerUnit: { amount: 3, currency: 'USD' }, pricePerUnitInUSD: { amount: 3, currency: 'USD' }, guaranteedDeliveryTime: 'Hour1', offerState: 'Active', volumeDiscounts: [], attributes: [], offerImages: [],
  mainOfferImage: { smallImage: 'u_Small.png', largeImage: 'u_Large.png', originalSizeImage: 'u_Original.png' },
  tradeEnvironmentValues: [{ name: 'Item type', value: 'Weapons', id: '13' }, { name: 'Item name', value: 'Bobcat IV', id: '13-60' }] }, extra), user: {}, userOrderInfo: null, deliveryTime: {} });
const TREE = [{ id: '13', value: 'Weapons', name: 'Item type', children: [{ id: '13-60', value: 'Bobcat IV', name: 'Item name', children: [] }] }, { id: '9', value: 'Coins', name: 'Item type', children: [{ id: '9-0', value: 'Coins', name: 'Item name', children: [] }] }];

(async () => {
  await t('parseShopUrl: with and without gameId, name only, and refusals', () => {
    assert.deepStrictEqual(I.parseShopUrl('https://www.eldorado.gg/users/63JER/shop/CustomItem?gameId=319'), { username: '63JER', gameId: '319' });
    assert.deepStrictEqual(I.parseShopUrl('https://www.eldorado.gg/users/63JER/shop/CustomItem'), { username: '63JER', gameId: null });
    assert.deepStrictEqual(I.parseShopUrl('63JER'), { username: '63JER', gameId: null });
    assert.strictEqual(I.parseShopUrl('https://evil.example/users/x/shop/CustomItem'), null);
    assert.strictEqual(I.parseShopUrl('https://www.eldorado.gg/users/x/shop/Currency'), null);
    assert.strictEqual(I.parseShopUrl(''), null);
  });
  await t('fromOffer: public row becomes a plain row (USD price, image urls, ids)', () => {
    const r = I.toRows([pub('a1')], { 319: 'Arc Raiders' })[0];
    assert.deepStrictEqual([r.gameId, r.game, r.title, r.price, r.qty, r.delivery], ['319', 'Arc Raiders', 'GodCat a1', 3, 30, 'Hour1']);
    assert.deepStrictEqual(r.envs.map((e) => e.id), ['13', '13-60']);
    assert.strictEqual(r.images[0], 'https://fileserviceusprod.blob.core.windows.net/offerimages/u_Original.png');
  });
  await t('toRows: the same offer twice is read once; attributes keep their value ids', () => {
    const rows = I.toRows([pub('a1'), pub('a1'), pub('a2', { attributes: [{ id: 'mm2-properties', values: [{ id: 'common', name: 'Common' }] }] })]);
    assert.strictEqual(rows.length, 2); assert.deepStrictEqual(rows[1].attrs, { 'mm2-properties': ['common'] });
  });
  await t('duplicates: product path + attributes; games without products use the title; own store and the same product twice', () => {
    const rows = I.toRows([pub('a1'), pub('a2', { offerTitle: 'other' }), pub('a3', { tradeEnvironmentValues: [], offerTitle: 'Dream  Car', gameId: '204' })]);
    const idx = I.ownIndex([{ id: 'mine1', gameId: '319', offerTitle: 'x', tradeEnvironmentValues: [{ id: '13' }, { id: '13-60' }], offerState: 'Paused' }, { id: 'mine2', gameId: '204', offerTitle: 'dream car', tradeEnvironmentValues: [], offerState: 'Active' }]);
    assert.strictEqual(I.markDuplicates(rows, idx, { same: true }), 3);
    assert.deepStrictEqual([rows[0].dup.kind, rows[0].dup.id, rows[1].dup.kind, rows[2].dup.id], ['store', 'mine1', 'store', 'mine2']);
    const r2 = I.toRows([pub('b1'), pub('b2')]); assert.strictEqual(I.markDuplicates(r2, {}, { same: true }), 1); assert.strictEqual(r2[1].dup.kind, 'same');
    const r3 = I.toRows([pub('c1', { attributes: [{ id: 'k', values: [{ id: 'x' }] }] })]); assert.strictEqual(I.markDuplicates(r3, I.ownIndex([{ id: 'm', gameId: '319', tradeEnvironmentValues: [{ id: '13' }, { id: '13-60' }] }])), 0, 'different attributes = not the same');
  });
  await t('bulk price: set, add, percent, multiply, rounding; never below 0.01', () => {
    const rows = I.toRows([pub('p1', { pricePerUnitInUSD: { amount: 10 } }), pub('p2', { pricePerUnitInUSD: { amount: 2.5 } })]);
    assert.strictEqual(I.editPrice(rows, { mode: 'pct', value: '10', round: 'none' }), 2); assert.deepStrictEqual(rows.map((r) => r.price), [11, 2.75]);
    I.editPrice(rows, { mode: 'add', value: '-0.5', round: '.99' }); assert.deepStrictEqual(rows.map((r) => r.price), [10.99, 2.99]);
    I.editPrice(rows, { mode: 'set', value: '1,5', round: 'none' }); assert.deepStrictEqual(rows.map((r) => r.price), [1.5, 1.5]);
    assert.strictEqual(I.editPrice(rows, { mode: 'add', value: '-5', round: 'none' }), 0, 'would be negative: unchanged'); assert.strictEqual(I.editPrice(rows, { mode: 'set', value: 'abc' }), 0);
  });
  await t('bulk quantity, delivery, text, images', () => {
    const rows = I.toRows([pub('q1'), pub('q2')]);
    assert.strictEqual(I.editQty(rows, '5'), 2); assert.strictEqual(I.editQty(rows, '0'), 0); assert.strictEqual(I.editDelivery(rows, 'Day1'), 2); assert.strictEqual(I.editDelivery(rows, 'Whenever'), 0);
    I.editText(rows, 'desc', { mode: 'suffix', text: ' | {game}' }); assert.ok(rows[0].desc.endsWith(' | Items'));
    I.editText(rows, 'title', { mode: 'find', find: 'GodCat', text: 'Cat' }); assert.strictEqual(rows[0].title, 'Cat q1');
    I.editText(rows, 'title', { mode: 'replace', text: 'x'.repeat(300) }); assert.strictEqual(rows[0].title.length, 160);
    assert.strictEqual(I.editImages(rows, ['https://a.example/1.png', 'http://bad', ' ']), 2); assert.deepStrictEqual(rows[0].images, ['https://a.example/1.png']); assert.strictEqual(I.editImages(rows, []), 0);
    assert.deepStrictEqual(I.cleanUrls('https://a/1.png, https://a/2.png\nhttps://a/3.png'), ['https://a/1.png', 'https://a/2.png', 'https://a/3.png']);
  });
  await t('validate: ready row, wrong path, missing parts', () => {
    const lib = { name: 'Items', tree: TREE }, r = I.toRows([pub('v1')])[0];
    assert.deepStrictEqual(I.validate(r, lib), []);
    r.envs = [{ id: '13', value: 'Weapons' }]; assert.ok(I.validate(r, lib)[0].includes('Pick the next choice'));
    r.envs = [{ id: '99', value: 'Gone' }]; assert.ok(I.validate(r, lib)[0].includes('not a choice'));
    r.envs = []; assert.ok(I.validate(r, lib)[0].includes('Choose the'));
    assert.deepStrictEqual(I.validate(Object.assign(I.toRows([pub('v2', { tradeEnvironmentValues: [] })])[0]), { name: 'Roblox', tree: [] }), [], 'a game without environments needs none');
    const bad = Object.assign(I.toRows([pub('v3')])[0], { title: '', price: null, qty: 0, delivery: 'Automated', images: [] });
    assert.strictEqual(I.validate(bad, lib).length, 5); assert.ok(I.validate(r, null).some((x) => x.includes('could not be read')));
  });
  await t('csv: header, 3 environment cells, JSON cells, quoting, name or id mode', () => {
    const r = I.toRows([pub('c1', { discounts: 0, volumeDiscounts: [{ quantity: 5, percentage: 10 }] })], { 319: 'Arc Raiders' })[0];
    const csv = I.buildCsv([r], 'name').split('\r\n');
    assert.strictEqual(csv[0], 'Game,Offer Title,Environment 1,Environment 2,Environment 3,Attributes,Image Links,Description,Quantity,Price per Item (USD),Discounts,Guaranteed Delivery Time');
    assert.ok(csv[1].startsWith('Arc Raiders,GodCat c1,Weapons,Bobcat IV,,{}'), csv[1]);
    assert.ok(csv[1].includes('"[""https://fileserviceusprod.blob.core.windows.net/offerimages/u_Original.png""]"'));
    assert.ok(csv[1].includes('"most of my ""godcats"", fast"') && csv[1].includes(',30,3.00,"[{""Quantity"":5,""Percentage"":10}]",Hour1'));
    assert.ok(I.buildCsv([r], 'id').split('\r\n')[1].startsWith('Arc Raiders,GodCat c1,13,13-60,,{}'));
    assert.strictEqual(I.buildCsv([r, r]).trim().split('\r\n').length, 3);
  });
  await t('parseReply: ids on success, messages on errors, plain text, problem details', () => {
    assert.deepStrictEqual(I.parseReply(201, '["u-1"]'), { ok: true, ids: ['u-1'], messages: [], status: 201 });
    assert.deepStrictEqual(I.parseReply(400, '{"code":400,"messages":["Row 1: Environment 1 is invalid"],"correlationId":"x"}').messages, ['Row 1: Environment 1 is invalid']);
    assert.strictEqual(I.parseReply(500, '<html>oops</html>').ok, false);
    assert.ok(I.parseReply(400, '{"title":"Bad","errors":{"csvFile":["too big"]}}').messages.join().includes('csvFile: too big'));
    assert.ok(I.isEnvError(['Environment 2 is invalid'])); assert.ok(!I.isEnvError(['Price must be positive']));
  });
  await t('daily key and midnight', () => { const a = new Date(2026, 11, 29, 23, 30).getTime(); assert.strictEqual(I.dayKey(a), '2026-12-29'); assert.strictEqual(I.dayKey(I.midnight(a)), '2026-12-30'); assert.strictEqual(I.usedToday({ date: '2026-12-28', n: 9 }, a), 0); });

  // ---------- the service-worker part ----------
  const mem = () => { const d = {}; return { d, get: async (k) => { const arr = Array.isArray(k) ? k : [k], o = {}; arr.forEach((x) => { if (x in d) o[x] = JSON.parse(JSON.stringify(d[x])); }); return o; }, set: async (o) => { Object.keys(o).forEach((k) => { d[k] = o[k] === undefined ? undefined : JSON.parse(JSON.stringify(o[k])); }); } }; };
  function world(opt) {
    opt = opt || {}; const clock = { t: Date.UTC(2026, 11, 29, 12, 0, 0) }, store = mem(), calls = [], uploads = [], details = [];
    const eld = { pages: [[pub('s1'), pub('s2', { gameId: '204', tradeEnvironmentValues: [] })], [pub('s3')]], reply: opt.reply || ((csv, k) => ({ status: 201, text: JSON.stringify(['offer-' + k]) })) };
    const send = async (m) => {
      calls.push({ at: clock.t, type: m.type, path: m.path });
      if (opt.noTab && opt.noTab()) throw Object.assign(new Error('No tab'), { code: 'NO_TAB' });
      if (m.type === 'itemsFetch' && m.method === 'POST' && m.path === '/api/v1/item-management/me/offers') { uploads.push({ at: clock.t, csv: m.body }); return eld.reply(m.body, uploads.length); }
      if (m.type === 'importImage') return { status: 201, text: JSON.stringify({ localPaths: ['/offerimages/a_Small.png', '/offerimages/a_Large.png', '/offerimages/a_Original.png'] }) };
      const p = m.path;
      if (p.startsWith('/api/users/')) return { status: 200, text: JSON.stringify({ id: 'uid-1', username: '63JER' }) };
      if (p.startsWith('/api/library?')) return { status: 200, text: JSON.stringify([{ category: 'CustomItem', gameId: 319, gameName: 'Arc Raiders' }, { category: 'CustomItem', gameId: 204, gameName: 'Murder Mystery 2' }, { category: 'Currency', gameId: 1, gameName: 'X' }]) };
      if (p.includes('/CustomItem/attributes')) return { status: 200, text: JSON.stringify({ attributes: [{ id: 'ms-numeric', name: 'M/s', type: 'Numeric', isRequired: true }, { id: 'mutations', name: 'Mutations', type: 'Select', isRequired: true, isMultiselect: false, selectValues: [{ id: 'none', name: 'None' }, { id: 'arctic', name: 'Arctic' }] }] }) };
      if (p.startsWith('/api/library/')) return { status: 200, text: JSON.stringify({ gameName: 'Arc Raiders', tradeEnvironments: [{ id: '13', value: 'Weapons', name: 'Item type', childTradeEnvironments: [{ id: '13-60', value: 'Bobcat IV', name: 'Item name', childTradeEnvironments: [] }, { id: 'h', value: 'Hidden', isHidden: true, childTradeEnvironments: [] }] }] }) };
      if (/\/item-management\/offers\/[^/?]+\?includeProduct/.test(p)) { details.push(p); return { status: opt.noDetail ? 404 : 200, text: JSON.stringify({ offer: { attributes: [{ id: 'mutations', type: 'Select', values: [{ id: 'arctic', name: 'Arctic' }] }, { id: 'ms-numeric', type: 'Numeric', value: 7 }] } }) }; }
      if (p.includes('/me/offers')) { const pg = Number(/pageIndex=(\d+)/.exec(p)[1]); return { status: 200, text: JSON.stringify({ pageIndex: pg, totalPages: 2, recordCount: 3, results: eld.pages[pg - 1] }) }; }
      if (p.includes('/item-management/offers')) { const pg = Number(/pageIndex=(\d+)/.exec(p)[1]), gid = /gameId=(\d+)/.exec(p)[1]; return { status: 200, text: JSON.stringify({ pageIndex: pg, totalPages: 2, recordCount: 3, results: eld.pages[pg - 1].filter((x) => x.offer.gameId === gid) }) }; }
      return { status: 404, text: '' };
    };
    const perm = opt.perm || { enabled: true, perDay: 100, games: () => true };
    const bg = B.make({ storage: store, getSettings: async () => ({}), send, now: () => clock.t, sleep: async (ms) => { clock.t += ms; }, readGapMs: 0, permission: async () => perm, notify: (a, b) => { world.notes.push(a + ': ' + b); }, alarms: { create() {}, clear() {} } });
    return { bg, store, clock, calls, uploads, eld, details };
  }
  world.notes = [];
  const rowOf = (id, extra) => { const r = I.toRows([pub(id, extra)], { 319: 'Arc Raiders' })[0]; r.id = id; r.qty = 1; return { id, item: r }; };
  const q = async (w) => (await w.bg._q()).rows.map((r) => r.status);

  await t('read shop: both pages, game names, one 20 s free read path; games the account may not import are not read', async () => {
    const w = world({ perm: { enabled: true, perDay: 100, games: (id) => id !== '204' } });
    const r = await w.bg.handle({ type: 'import:read', url: 'https://www.eldorado.gg/users/63JER/shop/CustomItem' });
    assert.ok(r.ok, r.message); assert.strictEqual(r.rows.length, 2); assert.strictEqual(r.seller.id, 'uid-1');
    assert.deepStrictEqual(r.games.map((g) => g.name + ':' + g.count), ['Arc Raiders:2']);
    assert.ok(r.rows.every((x) => !x.blocked));
    assert.ok(!w.calls.some((c) => c.type !== 'itemsFetch'), 'reading never uploads');
    assert.strictEqual((await w.bg.handle({ type: 'import:read', url: 'https://example.com/x' })).ok, false);
    const all = await world().bg.handle({ type: 'import:read', url: 'https://www.eldorado.gg/users/63JER/shop/CustomItem' }); assert.strictEqual(all.rows.length, 3);
  });
  await t('only the 8 games: other games and links are refused, a game link reads only that game', async () => {
    const w = world(); assert.strictEqual(I.gameAllowed('319'), true); assert.strictEqual(I.gameAllowed(538), false); assert.strictEqual(Object.keys(I.GAMES).length, 8);
    const bad = await w.bg.handle({ type: 'import:read', url: 'https://www.eldorado.gg/users/63JER/shop/CustomItem?gameId=538' }); assert.strictEqual(bad.ok, false); assert.ok(/Arc Raiders/.test(bad.message));
    const one = await w.bg.handle({ type: 'import:read', url: 'https://www.eldorado.gg/users/63JER/shop/CustomItem?gameId=319' }); assert.ok(one.ok); assert.ok(one.rows.every((x) => x.gameId === '319'));
    const off = rowOf('z'); off.item.gameId = '538'; off.item.game = 'Other'; assert.strictEqual((await w.bg.handle({ type: 'import:publish', rows: [off], confirmedFirst: true })).ok, false);
    const num = I.toRows([pub('n1', { attributes: [{ id: 'ms-numeric', values: 5 }, { id: 'mutations', values: [{ id: 'none', name: 'None' }] }] })])[0]; assert.deepStrictEqual(num.attrs, { mutations: ['none'] });
  });
  await t('account games: a link of a game the account may not import is refused; no allowed game = nothing is read', async () => {
    const w = world({ perm: { enabled: true, perDay: 100, games: (id) => String(id) === '319' } });
    const no = await w.bg.handle({ type: 'import:read', url: 'https://www.eldorado.gg/users/63JER/shop/CustomItem?gameId=204' }); assert.strictEqual(no.ok, false); assert.ok(/may not import/.test(no.message) && /Arc Raiders/.test(no.message));
    const all = await w.bg.handle({ type: 'import:read', url: 'https://www.eldorado.gg/users/63JER/shop/CustomItem' }); assert.ok(all.ok); assert.ok(all.rows.every((x) => x.gameId === '319'), 'only the allowed games are read');
    const z = world({ perm: { enabled: true, perDay: 100, games: () => false } }); const none = await z.bg.handle({ type: 'import:read', url: 'https://www.eldorado.gg/users/63JER/shop/CustomItem' }); assert.strictEqual(none.ok, false); assert.ok(/no games/.test(none.message));
  });
  await t('attributes: the site shape (Select = values list, Numeric = number), required ones are checked before publishing', () => {
    const r = I.toRows([pub('at1', { attributes: [{ id: 'ms-numeric', type: 'Numeric', value: 5 }, { id: 'mutations', type: 'Select', values: [{ id: 'arctic', name: 'Arctic' }] }] })])[0];
    assert.deepStrictEqual(r.nums, { 'ms-numeric': 5 }); r.envs = [{ id: '13', value: 'W', name: 'T' }, { id: '13-60', value: 'B', name: 'N' }];
    const b = I.createBody(r).augmentedGame.offerAttributes; assert.deepStrictEqual(b, [{ id: 'mutations', type: 'Select', values: ['arctic'] }, { id: 'ms-numeric', type: 'Numeric', value: 5 }]);
    const lib = { name: 'x', tree: [{ id: '13', value: 'W', name: 'T', children: [{ id: '13-60', value: 'B', name: 'N', children: [] }] }], attrs: [{ id: 'ms-numeric', name: 'M/s', type: 'Numeric', required: true, values: [] }, { id: 'mutations', name: 'Mutations', type: 'Select', required: true, values: ['none', 'arctic'] }] };
    assert.deepStrictEqual(I.validate(r, lib), []);
    const miss = Object.assign({}, r, { attrs: {}, nums: {} }); assert.deepStrictEqual(I.validate(miss, lib), [], 'a missing input never blocks'); assert.deepStrictEqual(I.warnings(miss, lib), ['M/s', 'Mutations']); assert.deepStrictEqual(I.warnings(r, lib), []);
    assert.ok(I.validate(Object.assign({}, r, { attrs: { mutations: ['zzz'] } }), lib).some((x) => /does not offer/.test(x)));
    assert.notStrictEqual(I.dupKey(r), I.dupKey(Object.assign({}, r, { nums: { 'ms-numeric': 9 } })));
  });
  await t('rows that lack an input of the game get the full offer read (the list hides some attributes); a failed detail never blocks the read', async () => {
    const w = world(); const r = await w.bg.handle({ type: 'import:read', url: 'https://www.eldorado.gg/users/63JER/shop/CustomItem?gameId=319' });
    assert.ok(r.ok); assert.strictEqual(w.details.length, r.rows.length); assert.deepStrictEqual(r.rows[0].attrs, { mutations: ['arctic'] }); assert.deepStrictEqual(r.rows[0].nums, { 'ms-numeric': 7 });
    const w2 = world({ noDetail: true }); const r2 = await w2.bg.handle({ type: 'import:read', url: 'https://www.eldorado.gg/users/63JER/shop/CustomItem?gameId=319' }); assert.ok(r2.ok); assert.ok(r2.rows.length > 0);
  });
  await t('not allowed (admin) = nothing is read or sent', async () => {
    const w = world({ perm: { enabled: false } });
    const r = await w.bg.handle({ type: 'import:read', url: '63JER' }); assert.strictEqual(r.ok, false); assert.strictEqual(r.code, 'NOT_ALLOWED'); assert.strictEqual(w.calls.length, 0);
    assert.strictEqual((await w.bg.handle({ type: 'import:publish', rows: [rowOf('a')], confirmedFirst: true })).ok, false);
  });
  await t('libraries: tree of choices without hidden ones; own store index', async () => {
    const w = world(); const l = await w.bg.handle({ type: 'import:libraries', gameIds: ['319', '319'] });
    assert.deepStrictEqual(l.forms['319'].tree[0].children.map((c) => c.id), ['13-60']); assert.strictEqual(w.calls.filter((c) => c.path && c.path.startsWith('/api/library/')).length, 2); assert.deepStrictEqual(l.forms['319'].attrs.map((a) => a.id + ':' + a.required), ['ms-numeric:true', 'mutations:true']); assert.deepStrictEqual(l.forms['319'].attrs[1].opts.map((o) => o.id), ['none', 'arctic']); assert.strictEqual(l.forms['319'].attrs[1].multi, false);
    const o = await w.bg.handle({ type: 'import:own' }); assert.ok(o.ok); assert.strictEqual(o.count, 3); assert.ok(Object.keys(o.index).length >= 1);
  });
  await t('first real upload: exactly one item and the user must confirm; all later ones need no confirmation', async () => {
    const w = world();
    assert.strictEqual((await w.bg.handle({ type: 'import:publish', rows: [rowOf('a'), rowOf('b')], confirmedFirst: true })).ok, false);
    assert.strictEqual((await w.bg.handle({ type: 'import:publish', rows: [rowOf('a')], confirmedFirst: false })).ok, false);
    assert.strictEqual(w.uploads.length, 0);
    const big = rowOf('a'); big.item.qty = 30; assert.strictEqual((await w.bg.handle({ type: 'import:publish', rows: [big], confirmedFirst: true })).ok, false, 'first upload needs quantity 1'); assert.strictEqual(w.uploads.length, 0);
    const one = rowOf('a'); one.item.qty = 1; const ok = await w.bg.handle({ type: 'import:publish', rows: [one], confirmedFirst: true }); assert.ok(ok.ok); await w.bg.loop();
    assert.deepStrictEqual(await q(w), ['done']); assert.strictEqual(w.uploads.length, 1);
    const more = await w.bg.handle({ type: 'import:publish', rows: [rowOf('b'), rowOf('c'), rowOf('d')], confirmedFirst: false }); assert.ok(more.ok, more.message); await w.bg.loop();
    assert.deepStrictEqual(await q(w), ['done', 'done', 'done']);
  });
  await t('one CSV per item, 20 s apart (fixed), progress and offer ids kept', async () => {
    const w = world(); await w.bg.handle({ type: 'import:publish', rows: [rowOf('a')], confirmedFirst: true }); await w.bg.loop();
    await w.bg.handle({ type: 'import:publish', rows: [rowOf('b'), rowOf('c'), rowOf('d')] }); await w.bg.loop();
    assert.strictEqual(w.uploads.length, 4); for (let i = 1; i < 4; i++) assert.ok(w.uploads[i].at - w.uploads[i - 1].at >= 20000, 'gap ' + (w.uploads[i].at - w.uploads[i - 1].at));
    w.uploads.forEach((u) => assert.ok(JSON.parse(u.csv).details.offerTitle, 'one offer per call'));
    const rows = (await w.bg._q()).rows; assert.ok(rows.every((r) => r.offerId.startsWith('offer-')));
  });
  await t('daily cap from the admin: stops at the cap and waits for midnight', async () => {
    const w = world({ perm: { enabled: true, perDay: 2, games: () => true } }); await w.store.set({ importFirst: { done: true } });
    await w.bg.handle({ type: 'import:publish', rows: [rowOf('a'), rowOf('b'), rowOf('c')] }); await w.bg.loop();
    assert.deepStrictEqual(await q(w), ['done', 'done', 'queued']); assert.strictEqual(w.uploads.length, 2);
    const rest = w.store.d.importRest; assert.strictEqual(rest.until, I.midnight(w.clock.t)); await w.bg.loop(); assert.strictEqual(w.uploads.length, 2, 'still resting');
    w.clock.t = rest.until + 1000; await w.bg.loop(); assert.deepStrictEqual(await q(w), ['done', 'done', 'done']);
  });
  await t('429: rests 10 min, the same item goes again; a second 429 in a row stops the queue', async () => {
    let k = 0; const w = world({ reply: () => (++k <= 1 ? { status: 429, text: '' } : { status: 201, text: '["ok"]' }) }); await w.store.set({ importFirst: { done: true } });
    await w.bg.handle({ type: 'import:publish', rows: [rowOf('a'), rowOf('b')] }); await w.bg.loop();
    assert.deepStrictEqual(await q(w), ['queued', 'queued']); const until = w.store.d.importRest.until; assert.strictEqual(until - w.clock.t >= 9 * 60e3, true);
    await w.bg.loop(); assert.strictEqual(w.uploads.length, 1, 'no try before the rest ends');
    w.clock.t = until + 1; await w.bg.loop(); assert.deepStrictEqual(await q(w), ['done', 'done']);
    const w2 = world({ reply: () => ({ status: 403, text: '' }) }); await w2.store.set({ importFirst: { done: true } });
    await w2.bg.handle({ type: 'import:publish', rows: [rowOf('a'), rowOf('b')] }); await w2.bg.loop(); w2.clock.t = w2.store.d.importRest.until + 1; await w2.bg.loop();
    const qq = await w2.bg._q(); assert.ok(qq.paused && /twice in a row/.test(qq.stopped)); assert.strictEqual(w2.uploads.length, 2); assert.ok(world.notes.length >= 1);
  });
  await t('a row error fails only that row; the create body matches the site form', async () => {
    const w = world({ reply: (body) => (body.includes('badrow') ? { status: 400, text: '{"messages":["Price must be positive"]}' } : { status: 201, text: '{"id":"id-ok"}' }) }); await w.store.set({ importFirst: { done: true } });
    const ok = rowOf('good'), bad = rowOf('badrow'); await w.bg.handle({ type: 'import:publish', rows: [ok, bad] }); await w.bg.loop();
    const rows = (await w.bg._q()).rows; assert.deepStrictEqual(rows.map((r) => r.status), ['done', 'failed']); assert.strictEqual(rows[0].offerId, 'id-ok'); assert.ok(rows[1].error.includes('Price must be positive'));
    const b = JSON.parse(w.uploads[0].csv); assert.strictEqual(b.augmentedGame.category, 'CustomItem'); assert.ok(b.augmentedGame.gameId && b.augmentedGame.tradeEnvironmentId); assert.strictEqual(b.details.pricing.minQuantity, 1); assert.strictEqual(b.details.pricing.pricePerUnit.currency, 'USD'); assert.ok(b.details.mainOfferImage.originalSizeImage); const mi = b.details.mainOfferImage; assert.ok(mi.smallImage !== mi.originalSizeImage && mi.largeImage !== mi.originalSizeImage && !/^https?:/.test(mi.smallImage)); assert.ok(JSON.stringify(mi).length < 300, 'image JSON under 300 characters');
    assert.strictEqual((await w.bg.handle({ type: 'import:control', action: 'requeue', id: 'badrow' })).ok, true);
  });
  await t('no answer after the send: marked unsure, queue stops, never repeated by itself', async () => {
    const w = world({ reply: () => ({ status: 0, text: '', error: 'The user aborted a request' }) }); await w.store.set({ importFirst: { done: true } });
    await w.bg.handle({ type: 'import:publish', rows: [rowOf('a'), rowOf('b')] }); await w.bg.loop();
    assert.deepStrictEqual(await q(w), ['unsure', 'queued']); assert.strictEqual(w.uploads.length, 1); await w.bg.loop(); assert.strictEqual(w.uploads.length, 1);
    await w.bg.handle({ type: 'import:control', action: 'resume' }); assert.strictEqual((await q(w))[0], 'unsure', 'resume does not resend an unsure item');
  });
  await t('no eldorado.gg page: nothing is sent, the item waits and goes later', async () => {
    let off = true; const w = world({ noTab: () => off }); await w.store.set({ importFirst: { done: true } });
    await w.bg.handle({ type: 'import:publish', rows: [rowOf('a')] }); await w.bg.loop();
    assert.deepStrictEqual(await q(w), ['queued']); assert.strictEqual(w.uploads.length, 0); off = false; w.clock.t += 61e3; await w.bg.loop(); assert.deepStrictEqual(await q(w), ['done']);
  });
  await t('stop, resume, retry and the master switch', async () => {
    let w; w = world({ reply: (csv, k) => { if (k === 1) w.bg.handle({ type: 'import:control', action: 'stop' }); return { status: 201, text: '["id' + k + '"]' }; } }); await w.store.set({ importFirst: { done: true } });
    await w.bg.handle({ type: 'import:publish', rows: [rowOf('a'), rowOf('b')] }); await w.bg.loop(); await new Promise((r) => setTimeout(r, 5)); await w.bg.loop();
    assert.strictEqual(w.uploads.length, 1, 'stopped after the first'); assert.deepStrictEqual(await q(w), ['done', 'queued']);
    assert.strictEqual((await w.bg.handle({ type: 'import:publish', rows: [rowOf('x')] })).ok, false, 'a publish in progress blocks a new one');
    await w.store.set({ master: { on: false } }); await w.bg.handle({ type: 'import:control', action: 'resume' }); await w.bg.loop(); assert.strictEqual(w.uploads.length, 1, 'master Off blocks');
    await w.store.set({ master: { on: true } }); await w.bg.handle({ type: 'import:control', action: 'resume' }); await w.bg.loop(); assert.deepStrictEqual(await q(w), ['done', 'done']);
    assert.ok((await w.bg.handle({ type: 'import:control', action: 'clear' })).ok); assert.strictEqual((await w.bg._q()).rows.length, 0);
  });
  await t('a game the account may not sell is refused; a row without a picture is refused', async () => {
    const w = world({ perm: { enabled: true, perDay: 100, games: (id) => id !== '204' } }); await w.store.set({ importFirst: { done: true } });
    assert.strictEqual((await w.bg.handle({ type: 'import:publish', rows: [rowOf('a', { gameId: '204' })] })).ok, false);
    const noPic = rowOf('b'); noPic.item.images = []; assert.strictEqual((await w.bg.handle({ type: 'import:publish', rows: [noPic] })).ok, false);
  });
  await t('own picture: uploaded once, url from the returned path, counts after the 20 s gap', async () => {
    const w = world(); const r = await w.bg.handle({ type: 'import:image', dataUrl: 'data:image/png;base64,AAAA', name: 'a.png' });
    assert.ok(r.ok); assert.strictEqual(r.url, 'https://fileserviceusprod.blob.core.windows.net/offerimages/a_Original.png'); assert.strictEqual(r.urls.length, 3);
  });
  console.log('\n' + n + ' importer tests passed');
})().catch((e) => { console.error(e); process.exit(1); });

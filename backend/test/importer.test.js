// Item importer on the server, with a FAKE Eldorado (nothing real is called).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, registerUser } from './helpers.js';
import { createImporterService } from '../src/importer/service.js';

const app = await startApp();
after(() => app.close());
const ok = (json, status = 200) => ({ status, ok: status < 300, text: async () => (json === undefined ? '' : JSON.stringify(json)) });
const src = (id, price) => ({ id, gameId: '319', gameCategoryTitle: 'Items', offerTitle: `GodCat ${id}`, description: 'nice', quantity: 30, pricePerUnit: { amount: price, currency: 'USD' }, pricePerUnitInUSD: { amount: price },
  guaranteedDeliveryTime: 'Hour1', offerState: 'Active', volumeDiscounts: [], attributes: [], offerImages: [],
  mainOfferImage: { smallImage: 'u_Small.png', largeImage: 'u_Large.png', originalSizeImage: 'u_Original.png' },
  tradeEnvironmentValues: [{ name: 'Item type', value: 'Weapons', id: '13' }, { name: 'Item name', value: 'Bobcat IV', id: '13-60' }] });

function world() {
  const w = { calls: [], created: [], fail: null };
  w.fetch = async (url, init = {}) => {
    const p = url.replace('https://www.eldorado.gg', ''), m = init.method || 'GET';
    w.calls.push([m, p, init.headers?.Authorization || '']);
    if (p === '/api/authentication/seller/token') return ok({ accessToken: 'TOK', expiresIn: 900 });
    if (p.startsWith('/api/users/') && p.endsWith('/publicByUsername')) return ok({ id: 'seller-1', username: 'SOMEONE' });
    if (p.startsWith('/api/library?')) return ok([{ gameId: 319, gameName: 'Arc Raiders', category: 'CustomItem' }]);
    if (/^\/api\/library\/319\/CustomItem\/attributes/.test(p)) return ok({ attributes: [] });
    if (/^\/api\/library\/319\/CustomItem\?/.test(p)) return ok({ gameName: 'Arc Raiders', tradeEnvironments: [{ id: '13', value: 'Weapons', name: 'Item type', childTradeEnvironments: [{ id: '13-60', value: 'Bobcat IV', name: 'Item name', childTradeEnvironments: [] }] }] });
    if (p.startsWith('/api/v1/item-management/offers?')) return ok({ results: [{ offer: src('s1', 3), user: {} }, { offer: src('s2', 4), user: {} }], totalPages: 1 });
    if (p.startsWith('/api/v1/item-management/me/offers?')) return ok({ results: [], totalPages: 1 });
    if (m === 'POST' && p === '/api/files/me/Offer') { w.uploads = (w.uploads || 0) + 1; assert.ok(init.body instanceof FormData && init.body.get('image')); return ok({ localPaths: ['a_Small.png', 'a_Large.png', 'a_Original.png'] }, 200); }
    if (m === 'POST' && p === '/api/v1/item-management/me/offers') { if (w.fail) return ok({ messages: ['bad'] }, w.fail); w.created.push(JSON.parse(init.body)); return ok([`new-${w.created.length}`], 201); }
    return ok({}, 404);
  };
  return w;
}
async function setup(email, { perm = true, perDay } = {}) {
  const { c, user } = await registerUser(app, email);
  await c.post('/api/me/credentials', { clientId: `id-${email}`, clientSecret: 'shh-secret-value' });
  if (perm) await app.store.update('users', { id: user.id }, { permissions: { ...user.permissions, importer: true, games: ['*'], ...(perDay ? { importerPerDay: perDay } : {}) } });
  const w = world();
  app.ctx.importer = createImporterService(app.ctx, { fetchImpl: w.fetch, sleep: async () => {}, gapMs: 0, readGapMs: 0 });
  return { c, user, w };
}
const waitDone = async (c, n) => { for (let i = 0; i < 300; i++) { const q = (await c.get('/api/me/importer/queue')).body.queue; if (q.rows.length >= n && q.rows.every((r) => !['queued', 'sending'].includes(r.status))) return q; await new Promise((r) => setTimeout(r, 10)); } throw new Error('queue did not finish'); };

test('closed without the admin permission', async () => {
  const { c } = await setup('m1@example.com', { perm: false });
  assert.equal((await c.get('/api/me/importer')).body.error, 'section_not_allowed');
  assert.equal((await c.post('/api/me/importer/read', { url: 'SOMEONE' })).status, 403);
});

test('read a shop, then publish: first upload is one confirmed item, token only, copied picture names', async () => {
  const { c, w } = await setup('m2@example.com');
  const r = (await c.post('/api/me/importer/read', { url: 'https://www.eldorado.gg/users/SOMEONE/shop/CustomItem?gameId=319' })).body;
  assert.equal(r.ok, true, r.message);
  assert.equal(r.rows.length, 2);
  assert.ok(w.calls.every(([, , a]) => a === 'Bearer TOK' || a === ''), 'seller token only');
  const rows = r.rows.map((x) => ({ id: x.id, item: x.item || x }));
  const prep = (await c.post('/api/me/importer/prepare', { rows: r.rows, edit: { price: { mode: 'pct', value: 10 } } })).body;
  assert.equal(prep.ok, true, prep.message);
  assert.equal(prep.rows[0].price, 3.3);
  assert.ok(Array.isArray(prep.rows[0].errors) && Array.isArray(prep.rows[0].warns));
  const first = rows[0]; first.item.qty = 1;
  assert.equal((await c.post('/api/me/importer/publish', { rows, confirmedFirst: true })).body.ok, false); // two rows, first must be one
  assert.equal((await c.post('/api/me/importer/publish', { rows: [first], confirmedFirst: false })).body.ok, false);
  assert.equal((await c.post('/api/me/importer/publish', { rows: [first], confirmedFirst: true })).body.ok, true);
  await waitDone(c, 1);
  assert.equal(w.created.length, 1);
  const body = w.created[0];
  assert.equal(body.augmentedGame.gameId, '319');
  assert.match(JSON.stringify(body), /u_Original\.png/);
  assert.equal((await c.post('/api/me/importer/publish', { rows: [rows[1]], confirmedFirst: false })).body.ok, true);
  const q = await waitDone(c, 1);
  assert.equal(q.rows[0].status, 'done');
  assert.equal(w.created.length, 2);
  const state = (await c.get('/api/me/importer')).body;
  assert.equal(state.used, 2);
  assert.ok(!JSON.stringify((await c.get('/api/me/importer/queue')).body).includes('shh-secret-value'));
});

test('the daily limit set by the admin stops the queue', async () => {
  const { c, w } = await setup('m3@example.com', { perDay: 1 });
  const r = (await c.post('/api/me/importer/read', { url: 'SOMEONE' })).body;
  const rows = r.rows.map((x) => ({ id: x.id, item: x.item || x }));
  rows[0].item.qty = 1;
  await c.post('/api/me/importer/publish', { rows: [rows[0]], confirmedFirst: true });
  await waitDone(c, 1);
  await c.post('/api/me/importer/publish', { rows: [rows[1]] });
  await new Promise((x) => setTimeout(x, 150));
  assert.equal(w.created.length, 1, 'cap of 1 reached');
  assert.equal((await c.get('/api/me/importer/queue')).body.queue.rows[0].status, 'queued');
});

test('a server not in real mode never calls Eldorado for the importer', async () => {
  const { c } = await registerUser(app, 'm4@example.com');
  await c.post('/api/me/credentials', { clientId: 'id-m4', clientSecret: 'shh-secret-value' });
  const row = await app.store.findOne('users', { email: 'm4@example.com' });
  await app.store.update('users', { id: row.id }, { permissions: { ...row.permissions, importer: true } });
  app.ctx.importer = undefined;
  assert.equal((await c.post('/api/me/importer/read', { url: 'SOMEONE' })).body.error, 'eldorado_off');
});

test('own picture: uploaded once to Eldorado with the token and returned as file names', async () => {
  const { c, w } = await setup('m5@example.com');
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const r = (await c.post('/api/me/importer/image', { dataUrl: png, name: 'my pic.png', mime: 'image/png' })).body;
  assert.equal(r.ok, true, r.message);
  assert.match(r.url, /a_Original\.png$/);
  assert.deepEqual(Object.values(r.sets)[0], { s: 'a_Small.png', l: 'a_Large.png', o: 'a_Original.png' });
  assert.equal(w.uploads, 1);
  assert.equal((await c.post('/api/me/importer/image', { dataUrl: png, name: 'x.gif', mime: 'image/gif' })).body.ok, false);
});

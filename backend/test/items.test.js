// Items and top-ups auto pricing on the server, with a FAKE Eldorado (nothing real is called).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, registerUser } from './helpers.js';
import { createItemsService } from '../src/items/service.js';

const app = await startApp();
after(() => app.close());

const IID = 'aaaaaaaa-0000-0000-0000-000000000001';
const ok = (json) => ({ status: 200, ok: true, text: async () => (json === undefined ? '' : JSON.stringify(json)) });
const mine = (price, extra) => ({ id: IID, userId: 'me', gameId: '319', gameSeoAlias: 'arc-raiders', category: 'CustomItem', offerTitle: 'Gold pack', quantity: 5, offerState: 'Active', guaranteedDeliveryTime: 'Minute20',
  pricePerUnit: { amount: price, currency: 'USD' }, pricePerUnitInUSD: { amount: price }, ...extra });
const rival = (id, price) => ({ offer: { id, userId: 'other', pricePerUnit: { amount: price, currency: 'USD' }, pricePerUnitInUSD: { amount: price }, quantity: 3, offerState: 'Active' }, user: { username: 'SELLER' } });

function world() {
  const w = { clock: 5_000_000, calls: [], puts: [], rows: [rival('r1', 30)], price: 50, state: 'Active', limit: null };
  w.fetch = async (url, init) => {
    const p = url.replace('https://www.eldorado.gg', ''), m = init.method;
    w.calls.push([m, p, init.headers.Authorization || '']);
    if (p === '/api/authentication/seller/token') return ok({ accessToken: 'TOK', expiresIn: 900 });
    if (w.limit && w.limit(m, p)) return { status: 429, ok: false, text: async () => '{}' };
    if (m === 'GET' && p.startsWith('/api/v1/item-management/me/offers?')) return ok({ results: [mine(w.price, { offerState: w.state })], totalPages: 1 });
    if (m === 'GET' && /\/item-management\/offers\/[^/]+\/product\?/.test(p)) return ok({ results: w.rows });
    if (m === 'PUT' && /\/price$/.test(p)) { const b = JSON.parse(init.body); w.puts.push(b.amount); w.price = b.amount; return ok(b); }
    if (m === 'POST' && /\/(pause|resume)$/.test(p)) { w.state = /pause$/.test(p) ? 'Paused' : 'Active'; return ok(); }
    return { status: 404, ok: false, text: async () => '{}' };
  };
  return w;
}

async function setup(email, { items = true } = {}) {
  const { c, user } = await registerUser(app, email);
  assert.equal((await c.post('/api/me/credentials', { clientId: `id-${email}`, clientSecret: 'shh-secret-value' })).status, 200);
  if (items) await app.store.update('users', { id: user.id }, { permissions: { ...user.permissions, items: true, topups: true, games: ['*'] } });
  const w = world();
  app.ctx.items = createItemsService(app.ctx, { fetchImpl: w.fetch, now: () => w.clock, sleep: async (ms) => { w.clock += ms; } });
  return { c, user, w };
}
const cfg = (c, extra) => ({ items: { [IID]: { auto: true, floor: 20, ceiling: 100, step: 0.01 } }, ...extra });

test('without the admin permission the pages are closed', async () => {
  const { c } = await setup('i1@example.com', { items: false });
  assert.equal((await c.get('/api/me/pricing/items')).body.error, 'section_not_allowed');
  assert.equal((await c.get('/api/me/pricing/nope')).status, 404);
});

test('list my items, set auto pricing, go Live: the price follows the first rival and the key never leaks', async () => {
  const { c, w } = await setup('i2@example.com');
  const l = await c.post('/api/me/pricing/items/refresh');
  assert.equal(l.status, 200);
  assert.equal(l.body.items.length, 1);
  assert.equal(l.body.items[0].title, 'Gold pack');
  assert.equal((await c.put('/api/me/pricing/items/config', { config: cfg(c) })).status, 200);
  assert.equal((await c.put('/api/me/pricing/items/mode', { mode: 'live' })).body.config.mode, 'live');
  await app.ctx.items.runDue();
  await new Promise((r) => setTimeout(r, 50));
  for (let i = 0; i < 200 && !w.puts.length; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(w.puts, [29.99]); // rival 30, step 0.01, floor 20
  const v = await c.get('/api/me/pricing/items');
  assert.equal(v.body.runtime[IID].current, 29.99);
  assert.ok(v.body.log.some((x) => x.kind === 'change'));
  const all = JSON.stringify(v.body);
  assert.ok(!all.includes('shh-secret-value') && !all.includes('TOK') && !all.includes('id-i2@example.com'));
  // the same offer is not changed again within 3.5 minutes (Eldorado's per-offer limit)
  w.rows = [rival('r1', 25)];
  w.clock += 60_000; await app.ctx.items.runDue();
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(w.puts, [29.99]);
});

test('Save never changes the mode; Live needs the permission and valid access', async () => {
  const { c, user } = await setup('i3@example.com');
  assert.equal((await c.put('/api/me/pricing/items/config', { config: { ...cfg(c), mode: 'live' } })).body.config.mode, 'off');
  await app.store.update('users', { id: user.id }, { trialEndsAt: new Date(Date.now() - 1000) });
  assert.equal((await c.put('/api/me/pricing/items/mode', { mode: 'live' })).body.error, 'access_expired');
  assert.equal((await c.put('/api/me/pricing/items/mode', { mode: 'dry' })).status, 400);
});

test('pause and resume from My items go through the engine; Paused turns auto pricing off for it', async () => {
  const { c, w } = await setup('i4@example.com');
  await c.post('/api/me/pricing/items/refresh');
  await c.put('/api/me/pricing/items/config', { config: cfg(c) });
  const p = await c.post('/api/me/pricing/items/op', { action: 'pause', ids: [IID] });
  assert.equal(p.body.result.ok, true);
  assert.equal(p.body.items[0].state, 'Paused');
  assert.equal(p.body.config.items[IID].auto, false);
  assert.ok(w.calls.some(([m, path]) => m === 'POST' && path.endsWith(`/${IID}/pause`)));
  assert.equal((await c.post('/api/me/pricing/items/op', { action: 'explode', ids: [IID] })).status, 400);
});

test('access that ends switches a Live pricing bot Off', async () => {
  const { c, user, w } = await setup('i5@example.com');
  await c.put('/api/me/pricing/items/config', { config: cfg(c) });
  await c.put('/api/me/pricing/items/mode', { mode: 'live' });
  await app.store.update('users', { id: user.id }, { trialEndsAt: new Date(Date.now() - 1000) });
  await app.ctx.items.runDue();
  const v = await c.get('/api/me/pricing/items');
  assert.equal(v.body.config.mode, 'off');
  assert.match(v.body.status.halt.why, /ended/);
  assert.equal(w.puts.length, 0);
});

test('a server that is not in real mode never calls Eldorado for items', async () => {
  const { c } = await registerUser(app, 'i6@example.com');
  await c.post('/api/me/credentials', { clientId: 'id-i6', clientSecret: 'shh-secret-value' });
  const row = await app.store.findOne('users', { email: 'i6@example.com' });
  await app.store.update('users', { id: row.id }, { permissions: { ...row.permissions, items: true } });
  app.ctx.items = undefined; // the normal service: fake mode, no fetch given
  assert.equal((await c.post('/api/me/pricing/items/refresh')).body.error, 'eldorado_off');
});

test('My items reads every page (12 pages of 50 = 600 items), not only the first 10', async () => {
  const { c, w } = await setup('it-pages@example.com');
  const wide = (n) => ({ ...mine(10 + n), id: `bbbbbbbb-0000-0000-0000-${String(n).padStart(12, '0')}` });
  const asked = [];
  const base = w.fetch;
  w.fetch = async (url, init) => {
    const m = String(url).match(/me\/offers\?.*pageIndex=(\d+)/);
    if (init.method === 'GET' && m) {
      const page = Number(m[1]); asked.push(page);
      return ok({ results: Array.from({ length: page === 12 ? 0 + 50 : 50 }, (_, i) => wide(page * 100 + i)), totalPages: 12 });
    }
    return base(url, init);
  };
  app.ctx.items = createItemsService(app.ctx, { fetchImpl: w.fetch, now: () => w.clock, sleep: async (ms) => { w.clock += ms; } });
  const r = await c.post('/api/me/pricing/items/refresh');
  assert.equal(r.status, 200);
  assert.equal(r.body.items.length, 600);
  assert.deepEqual(asked, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
});

test('Cheapest pricing follows the lowest price; Recommended follows the first listed seller', async () => {
  const { c, w } = await setup('it-cheap@example.com');
  const asked = [];
  const base = w.fetch;
  // the product list in the site's own order puts a dearer seller first; sorted by price the cheapest comes first
  w.fetch = async (url, init) => {
    if (/\/product\?/.test(url)) { asked.push(url); return ok({ results: /isAscending=true/.test(url) ? [rival('r2', 25), rival('r1', 30)] : [rival('r1', 30), rival('r2', 25)] }); }
    return base(url, init);
  };
  app.ctx.items = createItemsService(app.ctx, { fetchImpl: w.fetch, now: () => w.clock, sleep: async (ms) => { w.clock += ms; } });
  assert.equal((await c.get('/api/me/pricing/items')).body.priceBy, 'recommended');
  assert.equal((await c.put('/api/me/pricing/items/price-by', { by: 'nonsense' })).status, 400);
  assert.equal((await c.put('/api/me/pricing/items/price-by', { by: 'cheapest' })).body.priceBy, 'cheapest');
  await c.post('/api/me/pricing/items/refresh');
  assert.equal((await c.put('/api/me/pricing/items/config', { config: cfg(c) })).status, 200);
  await c.put('/api/me/pricing/items/mode', { mode: 'live' });
  await app.ctx.items.runDue();
  for (let i = 0; i < 200 && !w.puts.length; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(w.puts, [24.99]); // 25 (the cheapest) minus the step
  assert.ok(asked.every((u) => /offerSortingCriterion=Price&isAscending=true/.test(u)));
});

test('top-up pictures: the pack picture link is put where the page looks for the offer picture', async () => {
  const { c, w } = await setup('it-topic@example.com');
  const base = w.fetch;
  const top = { id: 'tttttttt-0000-0000-0000-000000000001', gameId: 16, gameSeoAlias: 'fortnite-vbucks', category: 'TopUp', offerState: 'Active', quantity: 1, pricePerUnit: { amount: 10, currency: 'USD' }, pricePerUnitInUSD: { amount: 10 },
    attributes: [{ id: 'fortnite-v-bucks', values: [{ id: '800vbucks', name: '800 V-Bucks', imageLocation: 'Fortnite-1K.png' }] }], tradeEnvironmentValues: [] };
  w.fetch = async (url, init) => (init.method === 'GET' && url.includes('/predefined-offer-management/me/offers?') ? ok({ results: [top], totalPages: 1 }) : base(url, init));
  app.ctx.items = createItemsService(app.ctx, { fetchImpl: w.fetch, now: () => w.clock, sleep: async (ms) => { w.clock += ms; } });
  const r = await c.post('/api/me/pricing/topups/refresh');
  assert.equal(r.status, 200);
  assert.equal(r.body.items[0].image, 'https://assetsdelivery.eldorado.gg/v7/_assets_/attributes/v2/fortnite-v-bucks/Fortnite-1K.png?w=150&h=150');
});

test('sync reads the list on its own with pricing Off, with no pause, and pricing Live is not held up by it', async () => {
  const { c, w, user } = await setup('i-sync@example.com');
  await app.store.delete('itemData', {}); // only this account may sync in this test
  assert.equal((await c.post('/api/me/pricing/items/refresh')).status, 200); // creates the account's data row
  const before = w.calls.length;
  await app.ctx.items.syncDue();
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(w.calls.length > before, 'the list was read in the background although pricing is Off');
  assert.equal((await c.get('/api/me/pricing/items')).body.config.mode, 'off');
  assert.equal(w.puts.length, 0); // sync never writes
  // the switch Off stops it
  const v = (await c.get('/api/me/pricing/items')).body;
  assert.equal(v.config.listSeconds, 5);
  await c.put('/api/me/pricing/items/config', { config: { ...v.config, listOn: false } });
  w.clock += 60_000;
  const itemReads = () => w.calls.filter((x) => x[1].startsWith('/api/v1/item-management/me/offers')).length; // top-ups have their own switch
  const n = itemReads();
  await app.ctx.items.syncDue();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(itemReads(), n, 'sync switched Off reads nothing');
  void user;
});

test('a 429 on a sync read rests reading for 60 s and pricing is not blocked', async () => {
  const { c, w } = await setup('i-sync429@example.com');
  await app.store.delete('itemData', {});
  await c.post('/api/me/pricing/items/refresh');
  w.limit = (m, p) => m === 'GET' && p.startsWith('/api/v1/item-management/me/offers?');
  w.clock += 60_000; await app.ctx.items.syncDue(); await new Promise((r) => setTimeout(r, 50));
  const v = (await c.get('/api/me/pricing/items')).body;
  assert.ok(v.status.readRest && v.status.readRest.until - w.clock <= 60_000 && v.status.readRest.until > w.clock);
  assert.equal(v.status.backoff, null); // the write side has no rest
});

test('the sync can run every second (1 is the lowest, 0 or less falls back to 5)', async () => {
  const { E } = app.ctx.items;
  assert.equal(E.mergeConfig({ listSeconds: 1 }).listSeconds, 1);
  assert.equal(E.mergeConfig({ listSeconds: 0.2 }).listSeconds, 1);
  assert.equal(E.mergeConfig({ listSeconds: 0 }).listSeconds, 5);
  assert.equal(E.mergeConfig({}).listSeconds, 5);
});

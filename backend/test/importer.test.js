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

test('prepare after a single row edit: no store read, forms come back, the store index is kept', async () => {
  const { c } = await setup('m9@example.com');
  const r = (await c.post('/api/me/importer/read', { url: 'https://www.eldorado.gg/users/SOMEONE/shop/CustomItem?gameId=319' })).body;
  const first = (await c.post('/api/me/importer/prepare', { rows: r.rows })).body;
  assert.equal(first.ok, true);
  assert.ok(first.index && typeof first.index === 'object', 'index returned after a store read');
  assert.ok(first.forms['319'] && 'tree' in first.forms['319'], 'full game form returned');
  const edited = first.rows.map((x, i) => (i === 0 ? { ...x, title: '', price: 12.5 } : x));
  const next = (await c.post('/api/me/importer/prepare', { rows: edited, checkStore: false, index: first.index })).body;
  assert.equal(next.ok, true);
  assert.equal(next.index, undefined);
  assert.equal(next.rows[0].blocked, true);
  assert.ok(next.rows[0].errors.some((e) => /title is empty/.test(e)));
  assert.equal(next.rows[0].price, 12.5);
});

test('read progress: real page numbers while reading, nothing after', async () => {
  const { c, user, w } = await setup('m10@example.com');
  assert.equal((await c.get('/api/me/importer/progress')).body.reading, false);
  const inner = w.fetch, seen = [];
  let svc;
  const wrapped = async (url, init = {}) => {
    const p = url.replace('https://www.eldorado.gg', '');
    if (p.startsWith('/api/v1/item-management/offers?')) {
      seen.push(await svc.progress(user.id)); // what the page would see between two pages
      const res = await inner(url, init), j = JSON.parse(await res.text());
      return { status: 200, ok: true, text: async () => JSON.stringify({ ...j, totalPages: 2 }) };
    }
    return inner(url, init);
  };
  svc = app.ctx.importer = createImporterService(app.ctx, { fetchImpl: wrapped, sleep: async () => {}, gapMs: 0, readGapMs: 0 });
  const r = (await c.post('/api/me/importer/read', { url: 'https://www.eldorado.gg/users/SOMEONE/shop/CustomItem?gameId=319' })).body;
  assert.equal(r.ok, true, r.message);
  assert.equal(seen.length, 2);
  assert.equal(seen[0].reading, true);
  assert.equal(seen[0].pct, 0);
  assert.equal(seen[1].pct, 35);                       // page 1 of 2 of the only game = half of the 70 percent
  assert.match(seen[1].text, /page 1 of 2/);
  assert.equal((await app.ctx.importer.progress(user.id)).reading, false);
});

test('the importer works for any game the admin allows, not only the first 8', async () => {
  const { c, w, user } = await setup('m-any@example.com');
  const base = w.fetch; // the fake shop only knows game 319: show it to the importer as game 429 (a game outside the old list)
  const asGame = (p) => p.replace('library/429/', 'library/319/').replace('gameId=429', 'gameId=319');
  const rename = (t) => t.replaceAll('"319"', '"429"').replaceAll(':319,', ':429,');
  w.fetch = async (url, init) => { const res = await base(asGame(String(url)), init); const t = rename(await res.text()); return { status: res.status, ok: res.ok, text: async () => t }; };
  app.ctx.importer = createImporterService(app.ctx, { fetchImpl: w.fetch, sleep: async () => {}, gapMs: 0, readGapMs: 0 });
  const url = 'https://www.eldorado.gg/users/SOMEONE/shop/CustomItem?gameId=429';
  const r = (await c.post('/api/me/importer/read', { url })).body;
  assert.equal(r.ok, true, r.message);
  assert.equal(r.rows.length, 2);
  assert.equal(String(r.rows[0].gameId ?? r.rows[0].item?.gameId), '429');
  // the admin allows only other games for this account: refused
  await app.store.update('users', { id: user.id }, { permissions: { ...user.permissions, importer: true, games: ['*'], gamesImporter: ['70'] } });
  const no = (await c.post('/api/me/importer/read', { url })).body;
  assert.equal(no.ok, false);
});

test('a shop link without a game reads only the games the seller really has items in', async () => {
  const { c, w } = await setup('m-nogame@example.com');
  const r = (await c.post('/api/me/importer/read', { url: 'https://www.eldorado.gg/users/SOMEONE/shop/CustomItem' })).body;
  assert.equal(r.ok, true, r.message);
  const perGame = w.calls.filter(([, p]) => /offers\?userId=.*&gameId=/.test(p)).map(([, p]) => /gameId=(\d+)/.exec(p)[1]);
  assert.deepEqual([...new Set(perGame)], ['319']); // not 200+ games
});

test('a read runs in the background: start, ask how far it is, fetch the finished list (a refresh loses nothing)', async () => {
  const { c } = await setup('m-job@example.com');
  const url = 'https://www.eldorado.gg/users/SOMEONE/shop/CustomItem?gameId=319';
  assert.equal((await c.get('/api/me/importer/read/result')).body.ok, false); // nothing yet
  const s = await c.post('/api/me/importer/read/start', { url });
  assert.equal(s.body.ok, true);
  let p;
  for (let i = 0; i < 200; i++) { p = (await c.get('/api/me/importer/progress')).body; if (p.done || p.error) break; await new Promise((r) => setTimeout(r, 10)); }
  assert.equal(p.done, true, JSON.stringify(p));
  // the same answer again (the page was refreshed): the list is still there
  assert.equal((await c.get('/api/me/importer/progress')).body.done, true);
  const res = (await c.get('/api/me/importer/read/result')).body;
  assert.equal(res.ok, true);
  assert.equal(res.rows.length, 2);
  assert.ok(res.forms && res.rows[0].errors); // already checked against the store and the game forms
  await c.del('/api/me/importer/read');
  assert.equal((await c.get('/api/me/importer/progress')).body.reading, false);
});

test('a read that fails in the background reports the reason', async () => {
  const { c } = await setup('m-job2@example.com');
  await c.post('/api/me/importer/read/start', { url: 'not a link at all !!' });
  let p;
  for (let i = 0; i < 200; i++) { p = (await c.get('/api/me/importer/progress')).body; if (p.done || p.error) break; await new Promise((r) => setTimeout(r, 10)); }
  assert.ok(p.error, JSON.stringify(p));
});

test('cancel publishing: waiting items leave the queue, sent items stay, and it is written in the logs', async () => {
  const { c, w } = await setup('m-cancel@example.com', { perDay: 1 });
  const r = (await c.post('/api/me/importer/read', { url: 'SOMEONE' })).body;
  const rows = r.rows.map((x) => ({ id: x.id, item: x.item || x }));
  rows[0].item.qty = 1;
  await c.post('/api/me/importer/publish', { rows: [rows[0]], confirmedFirst: true });
  await waitDone(c, 1);
  await c.post('/api/me/importer/publish', { rows: [rows[1]] }); // waits: the daily cap of 1 is used
  await new Promise((x) => setTimeout(x, 100));
  assert.equal((await c.get('/api/me/importer/queue')).body.queue.rows[0].status, 'queued');
  const out = (await c.post('/api/me/importer/control', { action: 'cancel' })).body;
  assert.equal(out.ok, true); assert.equal(out.count, 1);
  const q = (await c.get('/api/me/importer/queue')).body;
  assert.equal(q.queue.rows.length, 0); assert.equal(q.queue.paused, false); // the waiting item is gone
  assert.ok(q.log.some((x) => x.kind === 'cancel' && /Publishing cancelled/.test(x.msg)));
  assert.equal(w.created.length, 1);
});

test('cancel reading: no more Eldorado calls, nothing is returned, the logs say so', async () => {
  const { c, w } = await setup('m-cancelread@example.com');
  let release; const gate = new Promise((x) => { release = x; });
  const base = w.fetch;
  w.fetch = async (url, init) => { if (String(url).includes('/item-management/offers?userId')) await gate; return base(url, init); };
  app.ctx.importer = createImporterService(app.ctx, { fetchImpl: w.fetch, sleep: async () => {}, gapMs: 0, readGapMs: 0 });
  await c.post('/api/me/importer/read/start', { url: 'https://www.eldorado.gg/users/SOMEONE/shop/CustomItem?gameId=319' });
  await new Promise((x) => setTimeout(x, 50));
  assert.equal((await c.post('/api/me/importer/read/cancel')).body.ok, true);
  release();
  let p;
  for (let i = 0; i < 200; i++) { p = (await c.get('/api/me/importer/progress')).body; if (p.cancelled || p.done || p.error) break; await new Promise((x) => setTimeout(x, 10)); }
  assert.equal(p.cancelled, true, JSON.stringify(p));
  assert.equal((await c.get('/api/me/importer/read/result')).body.ok, false);
  assert.ok((await c.get('/api/me/importer/queue')).body.log.some((x) => x.kind === 'cancel' && /Read cancelled/.test(x.msg)));
  await c.del('/api/me/importer/read');
  assert.equal((await c.get('/api/me/importer/progress')).body.reading, false);
});

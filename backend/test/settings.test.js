import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, registerUser } from './helpers.js';

const app = await startApp();
after(() => app.close());

test('settings need a login and start from the extension defaults', async () => {
  assert.equal((await app.client().get('/api/me/settings')).status, 401);
  const { c } = await registerUser(app, 's1@example.com');
  const r = await c.get('/api/me/settings');
  assert.equal(r.status, 200);
  assert.equal(r.body.settings.mode, 'off');
  assert.equal(r.body.settings.pollSeconds, 5);
  assert.equal(r.body.settings.games['17'].name, 'League of Legends');
});

test('save keeps mode and pricesReviewed; mode has its own call', async () => {
  const { c } = await registerUser(app, 's2@example.com');
  const { body } = await c.get('/api/me/settings');
  const s = body.settings;
  s.pollSeconds = 9; s.testBuyer = 'nova'; s.mode = 'live'; s.pricesReviewed = true; s.message = 'x'.repeat(600);
  const saved = await c.put('/api/me/settings', { settings: s });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.settings.pollSeconds, 9);
  assert.equal(saved.body.settings.testBuyer, 'nova');
  assert.equal(saved.body.settings.mode, 'off'); // the Save call cannot switch it on
  assert.equal(saved.body.settings.pricesReviewed, false);
  assert.equal(saved.body.settings.message.length, 500);
  const m = await c.put('/api/me/mode', { mode: 'live' });
  assert.equal(m.body.settings.mode, 'live');
  assert.equal(m.body.settings.pollSeconds, 9); // saved settings stay
  assert.equal((await c.put('/api/me/mode', { mode: 'dry' })).status, 400);
  assert.equal((await c.post('/api/me/settings/prices-reviewed')).body.settings.pricesReviewed, true);
  assert.equal((await c.get('/api/me/settings')).body.settings.mode, 'live');
});

test('every user has their own settings', async () => {
  const a = await registerUser(app, 's3@example.com');
  const b = await registerUser(app, 's4@example.com');
  await a.c.put('/api/me/mode', { mode: 'live' });
  assert.equal((await b.c.get('/api/me/settings')).body.settings.mode, 'off');
});

test('bad settings are refused', async () => {
  const { c } = await registerUser(app, 's5@example.com');
  assert.equal((await c.put('/api/me/settings', { settings: [] })).status, 400);
  assert.equal((await c.put('/api/me/settings', {})).status, 400);
  assert.equal((await c.put('/api/me/settings', { settings: { junk: 'x'.repeat(700000) } })).status, 400);
});

test('catalog lists games; adding a game brings its request types with empty prices', async () => {
  const { c, user } = await registerUser(app, 's6@example.com');
  await app.store.update('users', { id: user.id }, { permissions: { ...user.permissions, games: ['*'] } });
  const cat = (await c.get('/api/me/catalog')).body.games;
  assert.ok(cat.length >= 7);
  const g = cat.find((x) => x.id !== '17' && x.categories.length);
  const added = await c.post('/api/me/games', { id: g.id, name: g.name, categories: g.categories });
  assert.equal(added.status, 200);
  const row = added.body.settings.games[g.id];
  assert.equal(row.enabled, true);
  assert.equal(Object.keys(row.categories).length, g.categories.length);
  const gone = await c.del('/api/me/games/' + g.id);
  assert.equal(gone.body.settings.games[g.id].enabled, false);
  assert.equal((await c.post('/api/me/games', { id: 'x1' })).status, 400);
  assert.equal((await c.del('/api/me/games/99999')).status, 400);
});

test('services describe every request type with its price boxes', async () => {
  const { c, user } = await registerUser(app, 's7@example.com');
  await app.store.update('users', { id: user.id }, { permissions: { ...user.permissions, games: ['*'] } });
  const lol = (await c.get('/api/me/services')).body.services.filter((s) => s.g === '17');
  assert.ok(lol.length >= 2);
  const rank = lol.find((s) => s.kind === 'lanes');
  assert.ok(rank.boxes.length > 20 && rank.boxes.every((p) => p.startsWith('games.17.categories.')));
  const custom = lol.find((s) => s.kind === 'fixed');
  assert.deepEqual(custom.boxes, [custom.P + 'fixedPrice']);
  const cat = (await c.get('/api/me/catalog')).body.games.find((g) => g.id === '0');
  const added = (await c.post('/api/me/games', { id: '0', name: cat.name, categories: cat.categories })).body;
  assert.ok(added.settings.games['0']);
  const all = (await c.get('/api/me/services')).body.services;
  assert.ok(all.filter((s) => s.g === '0').length === cat.categories.length);
  assert.ok(all.every((s) => s.boxes.length > 0 && JSON.stringify(s).length < 200000));
});

test('Test a request runs the real offer code on the unsaved settings', async () => {
  const { c } = await registerUser(app, 's8@example.com');
  const S = (await c.get('/api/me/settings')).body.settings;
  const svc = (await c.get('/api/me/services')).body.services.find((s) => s.g === '17' && s.kind === 'lanes');
  const values = Object.fromEntries(svc.test.map((x) => [x[0], x[2]]));
  const a = await c.post('/api/me/test', { settings: S, g: '17', c: svc.c, values });
  assert.equal(a.status, 200);
  assert.equal(a.body.action, 'offer');
  assert.ok(a.body.price > 0 && a.body.lines.length >= 1);
  S.games['17'].categories[svc.c].pricing.markupPct = 100; // not saved, only on screen
  const b = await c.post('/api/me/test', { settings: S, g: '17', c: svc.c, values });
  assert.ok(b.body.price > a.body.price);
  assert.equal((await c.post('/api/me/test', { settings: S, g: '99999', c: '1', values })).status, 400);
  assert.equal((await c.post('/api/me/test', { settings: S, g: '17', c: svc.c })).status, 400);
});

test('GET /api/me/games lists the games per area for this account', async () => {
  const { c, user } = await registerUser(app, 'games1@example.com');
  let g = (await c.get('/api/me/games')).body;
  assert.deepEqual(g.boost.map((x) => x.id), ['17']);
  assert.ok(g.items.every((x) => x.id === '17'));
  assert.equal(g.importer.perDay, 100);
  await app.store.update('users', { id: user.id }, { permissions: { ...user.permissions, games: ['*'], items: true, importerPerDay: 40 } });
  g = (await c.get('/api/me/games')).body;
  assert.ok(g.boost.length >= 6 && g.boost.some((x) => x.name === 'Valorant'));
  assert.ok(g.items.length > 100 && g.topups.length > 50);
  assert.equal(g.importer.games.length, 8);
  assert.equal(g.importer.perDay, 40);
  assert.equal(g.all, true);
});

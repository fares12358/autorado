import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, registerUser } from './helpers.js';

const app = await startApp();
after(() => app.close());

test('change password: needs the current one, keeps this device, signs the others out', async () => {
  const { c, email, password } = await registerUser(app, 'pw1@example.com');
  const other = app.client();
  await other.post('/api/auth/login', { email, password });
  assert.equal((await c.post('/api/me/password', { currentPassword: 'nope-nope', newPassword: 'brand-new-pass' })).body.error, 'wrong_password');
  assert.equal((await c.post('/api/me/password', { currentPassword: password, newPassword: password })).body.error, 'same_password');
  assert.equal((await c.post('/api/me/password', { currentPassword: password, newPassword: 'short' })).status, 400);
  assert.equal((await c.post('/api/me/password', { currentPassword: password, newPassword: 'brand-new-pass' })).status, 200);
  assert.equal((await c.get('/api/me')).status, 200); // this device is still in
  assert.equal((await app.client().post('/api/auth/login', { email, password })).status, 401); // old password dead
  assert.equal((await app.client().post('/api/auth/login', { email, password: 'brand-new-pass' })).status, 200);
  const r = await other.post('/api/auth/refresh'); // the other device cannot renew
  assert.equal(r.status, 401);
});

test('games the admin did not allow cannot be added, and Live needs the permission and valid access', async () => {
  const { c, user } = await registerUser(app, 'pm1@example.com');
  const cat = (await c.get('/api/me/catalog')).body.games;
  assert.equal(cat.find((g) => g.id === '17').allowed, true); // default: League of Legends only
  assert.equal(cat.find((g) => g.id === '32').allowed, false);
  const valo = cat.find((g) => g.id === '32');
  assert.equal((await c.post('/api/me/games', { id: valo.id, name: valo.name, categories: valo.categories })).body.error, 'game_not_allowed');
  await app.store.update('users', { id: user.id }, { permissions: { ...user.permissions, games: ['*'] } });
  assert.equal((await c.post('/api/me/games', { id: valo.id, name: valo.name, categories: valo.categories })).status, 200);

  assert.equal((await c.put('/api/me/mode', { mode: 'live' })).status, 200);
  await app.store.update('users', { id: user.id }, { permissions: { ...user.permissions, boost: false } });
  assert.equal((await c.put('/api/me/mode', { mode: 'live' })).body.error, 'boost_not_allowed');
  assert.equal((await c.put('/api/me/mode', { mode: 'off' })).status, 200); // Off is always allowed
  await app.store.update('users', { id: user.id }, { permissions: { ...user.permissions, boost: true }, trialEndsAt: new Date(Date.now() - 1000) });
  assert.equal((await c.put('/api/me/mode', { mode: 'live' })).body.error, 'access_expired');
});

test('backup: import replaces settings and goes Off; reset gives defaults', async () => {
  const { c } = await registerUser(app, 'bk1@example.com');
  const S = (await c.get('/api/me/settings')).body.settings;
  assert.equal((await c.put('/api/me/mode', { mode: 'live' })).status, 200);
  assert.equal((await c.post('/api/me/settings/import', { settings: { hello: 1 } })).body.error, 'not_settings_file');
  const file = { ...S, message: 'Backup hello', mode: 'live', games: { ...S.games, 32: { name: 'Valorant', enabled: true, categories: {} } } };
  const r = await c.post('/api/me/settings/import', { settings: file });
  assert.equal(r.status, 200);
  assert.equal(r.body.settings.message, 'Backup hello');
  assert.equal(r.body.settings.mode, 'off');
  assert.equal(r.body.settings.pricesReviewed, false);
  assert.equal(r.body.settings.games['32'], undefined); // not allowed for this account
  const z = await c.post('/api/me/settings/reset');
  assert.notEqual(z.body.settings.message, 'Backup hello');
  assert.equal(z.body.settings.mode, 'off');
});

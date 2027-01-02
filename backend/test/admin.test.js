import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, registerUser, seedAdmin } from './helpers.js';

const app = await startApp();
after(() => app.close());

test('admin login, forgot and reset use their own realm', async () => {
  const { c, email } = await seedAdmin(app);
  assert.equal((await c.get('/api/admin/auth/me')).body.admin.permissions.includes('users.write'), true);
  await app.client().post('/api/admin/auth/forgot', { email });
  assert.match(app.mails.at(-1).subject, /reset/);
  assert.equal((await app.client().post('/api/admin/auth/reset', { email, code: app.lastCode(), password: 'new-admin-pass' })).status, 200);
  assert.equal((await c.post('/api/admin/auth/refresh')).status, 401);
  assert.equal((await app.client().post('/api/admin/auth/login', { email, password: 'new-admin-pass' })).status, 200);
});

test('a user cannot sign in as admin or use admin routes, and the reverse', async () => {
  const { c: userC, email, password } = await registerUser(app, 'normal@example.com');
  assert.equal((await app.client().post('/api/admin/auth/login', { email, password })).status, 401);
  assert.equal((await userC.get('/api/admin/users')).status, 401);
  const { c: adminC } = await seedAdmin(app, { email: 'a2@example.com' });
  assert.equal((await adminC.get('/api/me')).status, 401);
});

test('roles limit what an admin can do', async () => {
  const { c } = await seedAdmin(app, { email: 'reader@example.com', roleName: 'Reader', permissions: ['users.read'] });
  assert.equal((await c.get('/api/admin/users')).status, 200);
  assert.equal((await c.get('/api/admin/limits')).status, 403);
  const u = (await c.get('/api/admin/users')).body.users[0];
  assert.equal((await c.patch(`/api/admin/users/${u.id}`, { status: 'banned' })).status, 403);
});

test('an admin account can be limited to chosen sections', async () => {
  const { c } = await seedAdmin(app, { email: 'stores@example.com', roleName: 'Wide', permissions: ['*'], sections: ['stores'] });
  assert.equal((await c.get('/api/admin/store-claims')).status, 200);
  assert.equal((await c.get('/api/admin/users')).status, 403);
  assert.equal((await c.get('/api/admin/roles')).status, 403);
  assert.deepEqual((await c.get('/api/admin/auth/me')).body.admin.permissions.sort(), ['stores.approve', 'stores.read']);
});

test('changing the defaults changes new accounts only; per-account edits work; ban ends sessions', async () => {
  const { c } = await seedAdmin(app, { email: 'owner2@example.com', roleName: 'Owner' });
  const put = await c.put('/api/admin/defaults', { trialDays: 14, permissions: { boost: true, items: true, topups: false, importer: false, games: ['lol', 'wow'] } });
  assert.equal(put.status, 200);
  const { user } = await registerUser(app, 'newer@example.com');
  assert.equal(user.permissions.items, true);
  assert.deepEqual(user.permissions.games, ['lol', 'wow']);
  assert.ok((new Date(user.access.trialEndsAt) - Date.now()) / 86400000 > 13.9);

  const { c: uc } = await registerUser(app, 'banme@example.com');
  const row = (await c.get('/api/admin/users?q=banme')).body.users[0];
  const edit = await c.patch(`/api/admin/users/${row.id}`, { permissions: { boost: false, items: false, topups: true, importer: false, games: [] }, subscriptionEndsAt: '2030-01-01T00:00:00Z' });
  assert.equal(edit.body.user.access.state, 'subscribed');
  assert.equal(edit.body.user.permissions.topups, true);
  assert.equal((await c.patch(`/api/admin/users/${row.id}`, { trialEndsAt: 'not a date' })).status, 400);
  await c.patch(`/api/admin/users/${row.id}`, { status: 'banned' });
  assert.equal((await uc.get('/api/me')).status, 403);
  assert.equal((await uc.post('/api/auth/refresh')).status, 401);
});

test('admin accounts and roles can be managed; an admin cannot disable itself', async () => {
  const { c } = await seedAdmin(app, { email: 'boss@example.com', roleName: 'Boss' });
  const role = (await c.post('/api/admin/roles', { name: 'Support', permissions: ['users.read', 'limits.read'] })).body.role;
  assert.equal((await c.post('/api/admin/roles', { name: 'Support', permissions: [] })).status, 409);
  assert.equal((await c.post('/api/admin/roles', { name: 'X', permissions: ['nope.nope'] })).status, 400);
  const made = await c.post('/api/admin/admins', { email: 'helper@example.com', password: 'helper-pass-1', roleId: role.id, sections: ['users'] });
  assert.equal(made.status, 201);
  const helper = app.client();
  await helper.post('/api/admin/auth/login', { email: 'helper@example.com', password: 'helper-pass-1' });
  assert.deepEqual((await helper.get('/api/admin/auth/me')).body.admin.permissions, ['users.read']);
  const me = (await c.get('/api/admin/auth/me')).body.admin;
  assert.equal((await c.patch(`/api/admin/admins/${me.id}`, { status: 'disabled' })).status, 400);
  await c.patch(`/api/admin/admins/${made.body.admin.id}`, { status: 'disabled' });
  assert.equal((await helper.get('/api/admin/users')).status, 401);
});

test('admin sees the game list, a user summary, and can sign a user out everywhere', async () => {
  const { c: adminC } = await seedAdmin(app, { email: 'a9@example.com' });
  const { c: userC, user } = await registerUser(app, 'adm-u1@example.com');
  const games = (await adminC.get('/api/admin/games')).body.games;
  assert.ok(games.length >= 7 && games.some((g) => g.id === '17' && g.name === 'League of Legends'));
  const d = (await adminC.get(`/api/admin/users/${user.id}`)).body;
  assert.equal(d.bot.mode, 'off');
  assert.ok(d.bot.games.includes('League of Legends'));
  assert.equal((await adminC.post(`/api/admin/users/${user.id}/logout`)).status, 200);
  assert.equal((await userC.post('/api/auth/refresh')).status, 401);
});

test('admin overview numbers', async () => {
  const { c } = await seedAdmin(app, { email: 'a10@example.com' });
  await registerUser(app, 'stat-u1@example.com');
  const s = (await c.get('/api/admin/stats')).body;
  assert.ok(s.users >= 1 && s.trial >= 1);
  assert.equal(typeof s.live, 'number');
  assert.equal(typeof s.limits24h, 'number');
});

test('the boost engine kill switch', async () => {
  const { c } = await seedAdmin(app, { email: 'a11@example.com' });
  assert.equal((await c.get('/api/admin/worker')).body.enabled, true);
  assert.equal((await c.get('/api/admin/worker')).body.started, false); // not started in tests
  assert.equal((await c.put('/api/admin/worker', { enabled: false })).body.enabled, false);
  assert.equal((await c.put('/api/admin/worker', { enabled: 'no' })).status, 400);
  assert.equal((await c.put('/api/admin/worker', { enabled: true })).body.enabled, true);
});

test('admin can add a user by hand, who can sign in at once', async () => {
  const { c } = await seedAdmin(app, { email: 'adder@example.com', roleName: 'Adder' });
  const r = await c.post('/api/admin/users', { email: 'hand@example.com', password: 'handpass123', permissions: { boost: true, items: false, topups: false, importer: false, games: ['17'] } });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.email, 'hand@example.com');
  assert.equal((await c.post('/api/admin/users', { email: 'hand@example.com', password: 'handpass123' })).status, 409);
  assert.equal((await c.post('/api/admin/users', { email: 'bad', password: 'x' })).status, 400);
  const u = app.client();
  assert.equal((await u.post('/api/auth/login', { email: 'hand@example.com', password: 'handpass123' })).status, 200);
});

test('admin can set a note and a new password; the new password works and old sessions end', async () => {
  const { c } = await seedAdmin(app, { email: 'boss2@example.com', roleName: 'Boss2' });
  const { c: uc, email } = await registerUser(app, 'notes@example.com');
  const row = (await c.get('/api/admin/users?q=notes')).body.users[0];
  const r = await c.patch(`/api/admin/users/${row.id}`, { note: '  paid by cash  ', password: 'brand-new-pass-1' });
  assert.equal(r.status, 200); assert.equal(r.body.user.note, 'paid by cash');
  assert.equal((await c.patch(`/api/admin/users/${row.id}`, { password: 'short' })).status, 400);
  assert.equal((await c.patch(`/api/admin/users/${row.id}`, { note: 'x'.repeat(301) })).status, 400);
  assert.equal((await uc.post('/api/auth/refresh')).status, 401);
  assert.equal((await app.client().post('/api/auth/login', { email, password: 'brand-new-pass-1' })).status, 200);
});

test('account history: who did what, in words, per account and globally; expiry comes from the dates', async () => {
  const { c } = await seedAdmin(app, { email: 'hist@example.com', roleName: 'Hist' });
  const { c: uc, email } = await registerUser(app, 'histuser@example.com');
  const row = (await c.get('/api/admin/users?q=histuser')).body.users[0];
  await c.patch(`/api/admin/users/${row.id}`, { subscriptionEndsAt: '2099-12-31T00:00:00Z', note: 'vip' });
  await c.patch(`/api/admin/users/${row.id}`, { permissions: { boost: false, items: true, topups: false, importer: false, games: [] } });
  await c.patch(`/api/admin/users/${row.id}`, { trialEndsAt: '2020-01-01T00:00:00Z', status: 'banned' });
  await c.patch(`/api/admin/users/${row.id}`, { password: 'another-pass-123' });
  const h = (await c.get(`/api/admin/users/${row.id}/history`)).body.events;
  const has = (re) => h.find((e) => re.test(e.summary));
  assert.ok(has(/Registered and confirmed/), 'registered'); assert.equal(has(/Registered/).by.kind, 'user');
  assert.ok(has(/Paid time changed from cleared to permanent/)); assert.equal(has(/Paid time/).by.email, 'hist@example.com');
  assert.ok(has(/Note changed/)); assert.ok(has(/Permissions changed: Boost off/)); assert.ok(has(/Account disabled/));
  assert.ok(has(/Password set by admin/)); assert.ok(has(/Free trial ended/)); assert.equal(has(/Free trial ended/).derived, true);
  const g = (await c.get('/api/admin/activity?kind=security')).body;
  assert.ok(g.events.length >= 1 && g.events.every((e) => e.kind === 'security'));
  const q = (await c.get('/api/admin/activity?q=histuser@example.com')).body;
  assert.ok(q.total >= 6 && q.events.every((e) => e.userEmail === 'histuser@example.com'));
  assert.equal((await uc.get('/api/admin/activity')).status, 401);
  const { c: noRead } = await seedAdmin(app, { email: 'nolog@example.com', roleName: 'NoLog', permissions: ['limits.read'] });
  assert.equal((await noRead.get('/api/admin/activity')).status, 403);
  assert.equal(email, 'histuser@example.com');
});

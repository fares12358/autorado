import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, registerUser } from './helpers.js';

const app = await startApp();
after(() => app.close());

test('register sends an OTP; verify activates, gives default permissions and a 7-day trial', async () => {
  const c = app.client();
  assert.equal((await c.post('/api/auth/register', { email: 'A@Example.com', password: 'password123' })).status, 200);
  assert.match(app.mails.at(-1).text, /\d{6}/);
  assert.equal(app.mails.at(-1).to, 'a@example.com');
  assert.equal((await c.post('/api/auth/login', { email: 'a@example.com', password: 'password123' })).body.error, 'email_not_verified');
  assert.equal((await c.post('/api/auth/register/verify', { email: 'a@example.com', code: '000000' })).status, 400);
  const v = await c.post('/api/auth/register/verify', { email: 'a@example.com', code: app.lastCode() });
  assert.equal(v.status, 200);
  const u = v.body.user;
  assert.equal(u.access.state, 'trial');
  const days = (new Date(u.access.trialEndsAt) - Date.now()) / 86400000;
  assert.ok(days > 6.9 && days <= 7);
  assert.equal(u.permissions.boost, true);
  assert.equal(JSON.stringify(u).includes('passwordHash'), false);
  assert.equal((await c.get('/api/me')).body.user.email, 'a@example.com');
});

test('a code works once; five wrong tries kill it', async () => {
  const c = app.client();
  await c.post('/api/auth/register', { email: 'b@example.com', password: 'password123' });
  const code = app.lastCode();
  for (let i = 0; i < 5; i++) await c.post('/api/auth/register/verify', { email: 'b@example.com', code: code === '111111' ? '222222' : '111111' });
  assert.equal((await c.post('/api/auth/register/verify', { email: 'b@example.com', code })).status, 400);
  assert.equal((await c.post('/api/auth/register/resend', { email: 'b@example.com' })).status, 200); // cooldown: silent, no new mail
});

test('registering a taken email does not reveal it', async () => {
  await registerUser(app, 'taken@example.com');
  const before = app.mails.length;
  const r = await app.client().post('/api/auth/register', { email: 'taken@example.com', password: 'other-password' });
  assert.equal(r.status, 200);
  assert.equal(app.mails.length, before + 1);
  assert.match(app.mails.at(-1).subject, /already have an account/);
  assert.equal((await app.client().post('/api/auth/login', { email: 'taken@example.com', password: 'other-password' })).status, 401);
});

test('login, wrong password, refresh rotates, logout', async () => {
  const { email, password } = await registerUser(app, 'c@example.com');
  const c = app.client();
  assert.equal((await c.post('/api/auth/login', { email, password: 'nope-nope-nope' })).body.error, 'invalid_credentials');
  assert.equal((await c.post('/api/auth/login', { email: 'nobody@example.com', password })).status, 401);
  assert.equal((await c.post('/api/auth/login', { email, password })).status, 200);
  const old = c.jar.get('user_rt');
  assert.equal((await c.post('/api/auth/refresh')).status, 200);
  assert.notEqual(c.jar.get('user_rt'), old);
  c.jar.set('user_rt', old); // replaying the old refresh token must fail
  assert.equal((await c.post('/api/auth/refresh')).status, 401);
  assert.equal((await c.post('/api/auth/login', { email, password })).status, 200);
  assert.equal((await c.post('/api/auth/logout')).status, 200);
  assert.equal((await c.get('/api/me')).status, 401);
});

test('cookies are httpOnly and strict', async () => {
  const { email, password } = await registerUser(app, 'd@example.com');
  const r = await app.client().post('/api/auth/login', { email, password });
  const lines = r.headers.getSetCookie();
  assert.equal(lines.length, 2);
  for (const l of lines) assert.match(l, /HttpOnly/i), assert.match(l, /SameSite=Strict/i);
  assert.match(lines.find((l) => l.startsWith('user_rt')), /Path=\/api\/auth/);
});

test('forgot + reset: same answer for unknown email, reset signs everyone out', async () => {
  const { c, email } = await registerUser(app, 'e@example.com');
  const n = app.mails.length;
  assert.equal((await app.client().post('/api/auth/forgot', { email: 'ghost@example.com' })).status, 200);
  assert.equal(app.mails.length, n);
  await app.client().post('/api/auth/forgot', { email });
  assert.equal(app.mails.length, n + 1);
  assert.equal((await app.client().post('/api/auth/reset', { email, code: app.lastCode(), password: 'brand-new-pass' })).status, 200);
  assert.equal((await c.post('/api/auth/refresh')).status, 401);
  assert.equal((await app.client().post('/api/auth/login', { email, password: 'brand-new-pass' })).status, 200);
});

test('writes need the CSRF header', async () => {
  const r = await app.client().post('/api/auth/login', { email: 'x@example.com', password: 'password123' }, { csrf: false });
  assert.equal(r.status, 403);
});

test('input is validated', async () => {
  const c = app.client();
  assert.equal((await c.post('/api/auth/register', { email: 'nope', password: 'password123' })).body.error, 'invalid_email');
  assert.equal((await c.post('/api/auth/register', { email: 'z@example.com', password: 'short' })).body.error, 'invalid_password');
  assert.equal((await c.post('/api/auth/register', {})).status, 400);
});

test('auth endpoints are rate limited per IP', async () => {
  const lim = await startApp({ AUTH_RATE_MAX: '3' });
  const c = lim.client();
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await c.post('/api/auth/login', { email: 'q@example.com', password: 'password123' })).status);
  assert.deepEqual(codes, [401, 401, 401, 429, 429]);
  await lim.close();
});

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, registerUser, seedAdmin } from './helpers.js';
import { decryptJson } from '../src/lib/secrets.js';

const app = await startApp();
after(() => app.close());
const setup = (c, id, secret = 'shh-secret-value') => c.post('/api/me/credentials', { clientId: id, clientSecret: secret });

test('first store is claimed at once; keys are encrypted and never returned', async () => {
  const { c, user } = await registerUser(app, 'one@example.com');
  const r = await setup(c, 'abc1234');
  assert.equal(r.body.outcome, 'saved');
  assert.equal(r.body.store.name, 'store-abc1234');
  assert.equal(r.body.credentials.clientIdLast4, '1234');
  assert.equal(JSON.stringify(r.body).includes('shh-secret-value'), false);
  assert.equal(JSON.stringify((await c.get('/api/me')).body).includes('shh-secret-value'), false);
  const row = await app.store.findOne('credentials', { userId: user.id });
  assert.equal(JSON.stringify(row).includes('shh-secret-value'), false);
  assert.equal(JSON.stringify(row.enc).includes('abc1234'), false);
  assert.deepEqual(decryptJson(app.ctx.ring, row.enc), { clientId: 'abc1234', clientSecret: 'shh-secret-value' });
  assert.equal((await setup(c, 'abc1234', 'new-secret')).body.outcome, 'saved'); // same store again: just replaces
});

test('wrong keys and a disabled Eldorado reader fail cleanly', async () => {
  const { c } = await registerUser(app, 'two@example.com');
  assert.equal((await setup(c, 'bad-key')).status, 401);
  const off = await startApp({ ELDORADO_MODE: 'off' });
  const { c: c2 } = await registerUser(off, 'off@example.com');
  assert.equal((await setup(c2, 'abc')).status, 503);
  await off.close();
});

test('same store, another email: needs admin approval; approval moves it and the old account loses it at once', async () => {
  const { c: a, user: ua } = await registerUser(app, 'owner@example.com');
  await setup(a, 'shared1');
  const { c: b, user: ub } = await registerUser(app, 'thief@example.com');
  const pending = await setup(b, 'shared1', 'other-secret');
  assert.equal(pending.body.outcome, 'pending_approval');
  assert.equal(pending.body.kind, 'store_taken');
  assert.equal(pending.body.store, null);
  assert.equal(pending.body.credentials, null); // nothing active for b
  assert.equal(pending.body.pendingClaim.storeName, 'store-shared1');
  assert.equal((await app.store.findOne('stores', { key: 'store-shared1' })).ownerUserId, ua.id);

  const { c: admin } = await seedAdmin(app, { email: 'approver@example.com' });
  const list = (await admin.get('/api/admin/store-claims')).body.claims.find((x) => x.userEmail === 'thief@example.com');
  assert.equal(list.ownerEmail, 'owner@example.com');
  assert.equal(JSON.stringify(list).includes('enc'), false);
  assert.equal((await admin.post(`/api/admin/store-claims/${list.id}/approve`)).status, 200);

  assert.equal((await a.get('/api/me/credentials')).body.store, null);
  assert.equal((await a.get('/api/me/credentials')).body.credentials, null);
  const nb = (await b.get('/api/me/credentials')).body;
  assert.equal(nb.store.name, 'store-shared1');
  assert.equal(nb.credentials.status, 'ok');
  assert.equal(nb.pendingClaim, null);
  const row = await app.store.findOne('credentials', { userId: ub.id });
  assert.equal(decryptJson(app.ctx.ring, row.enc).clientSecret, 'other-secret');
  assert.equal((await admin.post(`/api/admin/store-claims/${list.id}/approve`)).status, 409); // already decided
});

test('same email, another store: needs approval; approval frees the old store', async () => {
  const { c } = await registerUser(app, 'mover@example.com');
  await setup(c, 'first1');
  const r = await setup(c, 'second2');
  assert.equal(r.body.outcome, 'pending_approval');
  assert.equal(r.body.kind, 'second_store');
  assert.equal(r.body.store.name, 'store-first1'); // still the old one, still working
  assert.equal(r.body.credentials.status, 'ok');
  const { c: admin } = await seedAdmin(app, { email: 'approver2@example.com' });
  const claim = (await admin.get('/api/admin/store-claims')).body.claims.find((x) => x.userEmail === 'mover@example.com');
  await admin.post(`/api/admin/store-claims/${claim.id}/approve`);
  assert.equal((await c.get('/api/me/credentials')).body.store.name, 'store-second2');
  assert.equal(await app.store.findOne('stores', { key: 'store-first1' }), null);
  // the freed store can now be taken by anyone without approval
  const { c: other } = await registerUser(app, 'later@example.com');
  assert.equal((await setup(other, 'first1')).body.outcome, 'saved');
});

test('a rejected claim changes nothing and drops the waiting keys', async () => {
  const { c: a } = await registerUser(app, 'keep@example.com');
  await setup(a, 'kept1');
  const { c: b } = await registerUser(app, 'nope@example.com');
  await setup(b, 'kept1');
  const { c: admin } = await seedAdmin(app, { email: 'approver3@example.com' });
  const claim = (await admin.get('/api/admin/store-claims')).body.claims.find((x) => x.userEmail === 'nope@example.com');
  await admin.post(`/api/admin/store-claims/${claim.id}/reject`);
  assert.equal((await a.get('/api/me/credentials')).body.store.name, 'store-kept1');
  assert.equal((await b.get('/api/me/credentials')).body.store, null);
  assert.equal((await app.store.findOne('storeClaims', { id: claim.id })).enc, null);
});

test('removing credentials keeps the store with the account', async () => {
  const { c } = await registerUser(app, 'rm@example.com');
  await setup(c, 'rm1');
  const r = await c.del('/api/me/credentials');
  assert.equal(r.body.credentials, null);
  assert.equal(r.body.store.name, 'store-rm1');
});

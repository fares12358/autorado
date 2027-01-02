import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, registerUser } from './helpers.js';
import { appendError, appendLog, appendRun } from '../src/services/activity.js';
import { recordLimitEvent } from '../src/services/limits.js';

const app = await startApp();
after(() => app.close());
const T = Date.now();
const offer = (i, extra = {}) => ({ kind: 'request', action: 'offer', ts: T - i * 1000, game: '17', gameName: 'League of Legends', category: 'Rank Boost', buyer: 'nova_' + i, price: 20, delivery: '1 day', mode: 'live', fields: { currentRank: 'Gold I', region: 'Europe West' }, outcome: 'Offer sent', ...extra });

test('boost log: filters, status counts, paging, per user', async () => {
  const { c, user } = await registerUser(app, 'ac1@example.com');
  const other = await registerUser(app, 'ac2@example.com');
  assert.equal((await c.get('/api/me/logs')).body.total, 0);
  for (let i = 0; i < 30; i++) await appendLog(app.store, user.id, offer(i));
  await appendLog(app.store, user.id, { kind: 'request', action: 'skip', ts: T - 40_000, game: '17', gameName: 'League of Legends', category: 'Net Wins', buyer: 'zed', reasons: ['no price set'] });
  await appendLog(app.store, user.id, { kind: 'error', ts: T - 50_000, text: 'Eldorado said 500' });
  await appendLog(app.store, other.user.id, offer(1));
  const r = (await c.get('/api/me/logs?size=10')).body;
  assert.equal(r.total, 32);
  assert.deepEqual(r.counts, { offer: 30, skip: 1, error: 1, other: 0 });
  assert.equal(r.entries.length, 10);
  assert.equal(r.entries[0].buyer, 'nova_0'); // newest first
  assert.equal((await c.get('/api/me/logs?size=10&page=4')).body.entries.length, 2);
  assert.equal((await c.get('/api/me/logs?status=skip')).body.matched, 1);
  assert.equal((await c.get('/api/me/logs?q=no%20price')).body.matched, 1);
  assert.equal((await c.get('/api/me/logs?q=zed&status=offer')).body.matched, 0);
  assert.equal((await c.get('/api/me/logs?cat=Net%20Wins')).body.matched, 1);
  assert.equal((await c.get('/api/me/logs?range=1h')).body.matched, 32);
  assert.deepEqual(r.games, [{ id: '17', name: 'League of Legends' }]);
  assert.equal((await other.c.get('/api/me/logs')).body.total, 1); // not mixed with the other user
  assert.equal((await c.post('/api/me/logs/reset-start')).status, 200);
  await c.del('/api/me/logs');
  assert.equal((await c.get('/api/me/logs')).body.total, 0);
  assert.equal((await other.c.get('/api/me/logs')).body.total, 1);
});

test('the log keeps the newest 500 entries only', async () => {
  const { user } = await registerUser(app, 'ac3@example.com');
  for (let i = 0; i < 505; i++) await appendLog(app.store, user.id, offer(0, { ts: T + i }));
  const n = await app.store.count('bootLogs', { userId: user.id }); // trimmed every 25th write, so a few extra rows may wait
  assert.ok(n >= 500 && n <= 525, `rows: ${n}`);
});

test('Activity: runs, errors and Eldorado limits in one list; Clear hides older ones', async () => {
  const { c, user } = await registerUser(app, 'ac4@example.com');
  await appendRun(app.store, user.id, { start: T - 600_000, end: T - 300_000, mode: 'live', checks: 60, offers: 3, skipped: 5, errors: 0 });
  await appendError(app.store, user.id, { kind: 'captcha', method: 'GET', endpoint: '/api/boostingOffers/me/boostingRequests/received', text: 'page instead of data', ts: T - 200_000 });
  await recordLimitEvent(app.store, { userId: user.id, section: 'boost', endpoint: '/api/x', status: 429, waitedS: 60 });
  const a = (await c.get('/api/me/activity')).body;
  assert.deepEqual(a.counts, { all: 3, run: 1, error: 2 });
  assert.equal(a.last24h.errors, 2);
  assert.equal(a.entries[0].kind, 'rate-limit'); // newest first
  assert.equal((await c.get('/api/me/activity?type=run')).body.entries[0].offers, 3);
  assert.equal((await c.get('/api/me/activity?q=captcha')).body.matched, 1);
  await c.del('/api/me/activity');
  assert.equal((await c.get('/api/me/activity')).body.matched, 0);
  await appendError(app.store, user.id, { kind: 'server', text: 'after clear', ts: Date.now() + 5 });
  assert.equal((await c.get('/api/me/activity')).body.matched, 1);
});

test('logs and activity need a login', async () => {
  assert.equal((await app.client().get('/api/me/logs')).status, 401);
  assert.equal((await app.client().get('/api/me/activity')).status, 401);
});

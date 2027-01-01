// The boost timing trace: it records, it never changes what the bot does.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, registerUser, seedAdmin } from './helpers.js';
import { createTrace, noopTrace, stats } from '../src/lib/trace.js';
import { createBoostWorker } from '../src/worker/boost.js';
import { createMemoryStore } from '../src/store/memory.js';

const app = await startApp();
after(() => app.close());

test('stats: count, average, p95 and max', () => {
  const s = stats([1, 2, 3, 4, 100]);
  assert.equal(s.n, 5); assert.equal(s.avg, 22); assert.equal(s.max, 100); assert.equal(s.p50, 3);
  assert.deepEqual(stats([]), { n: 0 });
});

test('off: every call does nothing and the result of the function is returned as is', async () => {
  assert.equal(noopTrace.scope('x', {}, () => 5), 5);
  assert.equal(await noopTrace.scope('x', {}, async () => 6), 6);
  noopTrace.mark('a'); noopTrace.note({}); noopTrace.every('k');
  const s = createMemoryStore();
  assert.equal(noopTrace.wrapStore(s), s);
  assert.deepEqual(noopTrace.snapshot(), { enabled: false });
});

test('on: scopes keep marks and count database reads and writes; errors pass through untouched', async () => {
  const tr = createTrace();
  const store = tr.wrapStore(createMemoryStore());
  const out = await tr.scope('cycle', { user: 'u1' }, async () => {
    await store.insert('things', { a: 1 });
    tr.mark('wrote');
    await store.find('things', {});
    await store.findOne('things', { a: 1 });
    tr.mark('read');
    return 42;
  });
  assert.equal(out, 42);
  await store.find('things', {}); // outside a scope: counted apart, as "api:"
  const snap = tr.snapshot();
  const ev = snap.recent.cycles[0];
  assert.equal(ev.reads, 2); assert.equal(ev.writes, 1);
  assert.deepEqual(ev.marks.map((m) => [m.l, m.r, m.w]), [['wrote', 0, 1], ['read', 2, 1]]);
  assert.ok(snap.db.some((d) => d.key === 'things.insert') && snap.db.some((d) => d.key === 'api:things.find'));
  assert.ok(snap.steps.some((d) => d.key === 'cycle:read'));
  await assert.rejects(tr.scope('cycle', {}, async () => { throw new Error('boom'); }), /boom/);
  assert.equal(tr.snapshot().recent.cycles[0].error, 'boom');
  assert.throws(() => tr.scope('x', {}, () => { throw new Error('sync'); }), /sync/);
  // a store call that fails still fails the same way
  const bad = createTrace().wrapStore({ kind: 'x', find: async () => { throw new Error('db down'); } });
  await assert.rejects(bad.find('c', {}), /db down/);
});

test('the boost bot does exactly the same with the trace on: same offer, same chat, and the request timeline is recorded', async () => {
  const tr = createTrace();
  app.ctx.trace = tr;
  try {
    const { c, user } = await registerUser(app, 'trace1@example.com');
    assert.equal((await c.post('/api/me/credentials', { clientId: 'id-trace1', clientSecret: 'shh-secret-value' })).status, 200);
    const S = (await c.get('/api/me/settings')).body.settings;
    S.games['17'].categories['4'].chat.enabled = true; S.chatDelaySeconds = 0;
    assert.equal((await c.put('/api/me/settings', { settings: S })).status, 200);
    assert.equal((await c.put('/api/me/mode', { mode: 'live' })).status, 200);
    const calls = []; const items = []; const details = {}; const sent = [];
    const jwt = `x.${Buffer.from(JSON.stringify({ iss: 'app1', sub: 's1' })).toString('base64url')}.y`;
    const client = {
      getToken: async () => ({ accessToken: 't', expiresInS: 900 }),
      listReceivedRequests: async () => ({ results: items }),
      getRequest: async (_t, id) => details[id],
      createOffer: async (_t, d) => { calls.push(d.boostingRequestId); return { id: 'o1' }; },
      createConversation: async (_t, id) => ({ talkJsConversationId: `c-${id}` }),
      getChatToken: async () => ({ token: jwt }),
    };
    const talk = { getTalkSession: () => ({ setToken() {}, conversation: (id) => ({ subscribe: (cb) => { cb({ access: 'ReadWrite' }); return { unsubscribe() {} }; }, send: async (m) => { sent.push([id, m]); } }) }) };
    const w = createBoostWorker(app.ctx, { createClient: () => client, talk, sleep: async () => {}, detailGapMs: 0 });
    const u = () => app.store.findOne('users', { id: user.id });
    await w.cycle(await u()); // baseline
    items.push({ id: 'r-1234567890', gameId: 17, boostingCategoryId: 4, boostingCategoryTitle: 'Custom request', buyerUsername: 'buyerZ', createdDate: new Date(Date.now() - 1500).toISOString() });
    details['r-1234567890'] = { id: 'r-1234567890', gameId: 17, boostingRequestDetails: { isInBuyerStartsChatExperiment: false, descriptionValues: [] }, sellerDetails: { offers: [], talkJsConversationId: null } };
    const sum = await w.cycle(await u()); await w.idle();
    assert.equal(sum.offers, 1); assert.deepEqual(calls, ['r-1234567890']); assert.equal(sent.length, 1);
    const snap = tr.snapshot();
    const rq = snap.recent.requests[0];
    assert.equal(rq.meta.req, 'r-123456'); assert.equal(rq.meta.outcome, 'offer');
    assert.ok(rq.meta.ageAtDetectMs >= 1500);
    const labels = rq.marks.map((m) => m.l);
    for (const l of ['detail', 'computed', 'claimed', 'offer_sent', 'settled', 'logged', 'alert_started', 'chat_started']) assert.ok(labels.includes(l), l);
    assert.ok(labels.indexOf('claimed') < labels.indexOf('offer_sent'));
    assert.ok(rq.marks.find((m) => m.l === 'offer_sent').ageMs >= 1500);
    assert.ok(snap.recent.chats[0].marks.some((m) => m.l === 'talk_sent'));
    const text = tr.text();
    assert.ok(!/buyerZ|shh-secret-value|id-trace1/.test(text), 'no buyer name, key or secret in the trace');
  } finally { delete app.ctx.trace; }
});

test('admin page data: off by default, read only, needs the settings.read permission', async () => {
  const { c } = await seedAdmin(app, { email: 'trace-admin@example.com', roleName: 'TraceAdmin' });
  const off = await c.get('/api/admin/trace');
  assert.equal(off.status, 200); assert.deepEqual(off.body, { enabled: false });
  app.ctx.trace = createTrace();
  try {
    const on = await c.get('/api/admin/trace');
    assert.equal(on.body.enabled, true);
    const dl = await c.get('/api/admin/trace/download');
    assert.equal(dl.status, 200);
  } finally { delete app.ctx.trace; }
  const { c: none } = await seedAdmin(app, { email: 'trace-none@example.com', roleName: 'TraceNone', permissions: ['limits.read'] });
  assert.equal((await none.get('/api/admin/trace')).status, 403);
});

test('Eldorado call counters: own and all calls before a 429, per endpoint', async () => {
  const { createTrace } = await import('../src/lib/trace.js');
  let t = 1000;
  const tr = createTrace({ clock: () => t });
  for (let i = 0; i < 5; i++) { tr.eldoCall('a', 'GET /x'); t += 100; }
  tr.eldoCall('b', 'GET /y');
  tr.eldoLimit('a', 'GET /x', 429);
  tr.keep('listItemFields', ['id']);
  const snap = tr.snapshot();
  assert.equal(snap.eldorado.callsLast60s, 6);
  assert.equal(snap.eldorado.limits[0].ownLast10s, 5);
  assert.equal(snap.eldorado.limits[0].allLast10s, 6);
  assert.deepEqual(snap.kept.listItemFields, ['id']);
});

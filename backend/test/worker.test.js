// The boost engine with a FAKE Eldorado and a FAKE TalkJS. Nothing here touches the network.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, registerUser } from './helpers.js';
import { createBoostWorker } from '../src/worker/boost.js';
import { EldoradoError } from '../src/eldorado/client.js';

const app = await startApp();
after(() => app.close());

const jwt = (o) => `x.${Buffer.from(JSON.stringify(o)).toString('base64url')}.y`;

function fakeEldorado() {
  const s = { items: [], details: {}, offers: [], convs: [], calls: [], offerError: null, listError: null, chatTokenError: null };
  const client = {
    async getToken() { s.calls.push('token'); return { accessToken: 'tok', expiresInS: 900 }; },
    async listReceivedRequests() { s.calls.push('list'); if (s.listError) throw s.listError; return { results: s.items }; },
    async getRequest(_t, id) { s.calls.push('detail'); return s.details[id]; },
    async createOffer(_t, details) { s.calls.push('offer'); if (s.offerError) throw s.offerError; s.offers.push(details); return { id: `offer-${s.offers.length}` }; },
    async createConversation(_t, id) { s.calls.push('conv'); s.convs.push(id); return { talkJsConversationId: `conv-${id}` }; },
    async getChatToken() { s.calls.push('chatToken'); if (s.chatTokenError) throw s.chatTokenError; return { token: jwt({ iss: 'app1', sub: 'seller1' }) }; },
  };
  s.addRequest = (id, { buyer = 'buyerA', buyerStarts = false, conv = null } = {}) => {
    s.items.push({ id, gameId: 17, boostingCategoryId: 4, boostingCategoryTitle: 'Custom request', buyerUsername: buyer, createdDate: new Date().toISOString() });
    s.details[id] = { id, gameId: 17, boostingRequestDetails: { isInBuyerStartsChatExperiment: buyerStarts, descriptionValues: [{ label: 'Details', value: 'please' }] }, sellerDetails: { boostingRequestSellerState: 'WaitingForOffer', offers: [], talkJsConversationId: conv } };
  };
  s.s = s; s.client = client;
  return s;
}

function fakeTalk() {
  const sent = [];
  return { sent, talk: { getTalkSession: () => ({ setToken() {}, uploadImage: async () => 'ft', conversation: (id) => ({ subscribe: (cb) => { cb({ access: 'ReadWrite' }); return { unsubscribe() {} }; }, send: async (m) => { sent.push([id, m]); } }) }) } };
}

async function setup(email, { chat = true, start = 1_000_000 } = {}) {
  const { c, user } = await registerUser(app, email);
  assert.equal((await c.post('/api/me/credentials', { clientId: `id-${email}`, clientSecret: 'shh-secret-value' })).status, 200);
  const S = (await c.get('/api/me/settings')).body.settings;
  S.games['17'].categories['4'].chat.enabled = chat;
  S.chatDelaySeconds = 0;
  assert.equal((await c.put('/api/me/settings', { settings: S })).status, 200);
  assert.equal((await c.put('/api/me/mode', { mode: 'live' })).status, 200);
  const el = fakeEldorado();
  const tk = fakeTalk();
  let t = start;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const w = createBoostWorker(app.ctx, { createClient: () => el.client, talk: tk.talk, sleep: async () => {}, now: clock.now, detailGapMs: 0 });
  const getUser = () => app.store.findOne('users', { id: user.id });
  const run = async () => { const r = await w.cycle(await getUser()); await w.idle(); return r; };
  const logs = async () => (await c.get('/api/me/logs')).body.entries;
  return { c, user, el, tk, w, run, clock, logs, mode: async () => (await c.get('/api/me/settings')).body.settings.mode };
}

test('first look only marks what is there; a new request gets one offer and one chat message', async () => {
  const x = await setup('w1@example.com');
  x.el.addRequest('old1');
  await x.run();
  assert.equal(x.el.s.offers.length, 0); // baseline
  x.el.addRequest('new1');
  const r = await x.run();
  assert.equal(r.offers, 1);
  const { message, ...body } = x.el.s.offers[0];
  assert.match(message, /Hi buyerA/);
  assert.deepEqual(body, { boostingRequestId: 'new1', guaranteedDeliveryTime: 'Day1', pricing: { quantity: 1, minQuantity: 1, pricePerUnit: { amount: 10, currency: 'USD' } } });
  assert.equal(x.el.s.convs.length, 1); // buyer does not have to start: the seller opens the chat
  assert.equal(x.tk.sent.length, 1);
  assert.equal(x.tk.sent[0][0], 'conv-new1');
  await x.run(); await x.run(); // nothing new: nothing more is sent
  assert.equal(x.el.s.offers.length, 1);
  assert.equal(x.tk.sent.length, 1);
});

test('claim before send: a request that already has a claim is never sent again, even after "reset starting point"', async () => {
  const x = await setup('w2@example.com', { chat: false });
  await x.run();
  x.el.addRequest('r1');
  await x.run();
  assert.equal(x.el.s.offers.length, 1);
  assert.equal((await x.c.post('/api/me/logs/reset-start')).status, 200);
  await x.run(); // baseline again (marks as seen)
  await app.store.update('botState', { userId: x.user.id }, { seen: [], needBaseline: false }); // force it to look at r1 again
  await x.run();
  assert.equal(x.el.s.offers.length, 1);
  assert.ok((await x.logs()).some((l) => /already got an offer/.test(l.outcome || '')));
});

test('a claim left by a crash during sending blocks a second send', async () => {
  const x = await setup('w3@example.com', { chat: false });
  await x.run();
  x.el.addRequest('crash1');
  await app.store.insert('offerClaims', { userId: x.user.id, requestId: 'crash1', at: x.clock.now(), status: 'sending' });
  await x.run();
  assert.equal(x.el.s.offers.length, 0);
});

test('buyer starts the chat: no chat is opened, the message goes out once the buyer opens it', async () => {
  const x = await setup('w4@example.com');
  await x.run();
  x.el.addRequest('b1', { buyerStarts: true });
  await x.run();
  assert.equal(x.el.s.offers.length, 1);
  assert.equal(x.el.s.convs.length, 0);
  assert.equal(x.tk.sent.length, 0);
  await x.run();
  assert.equal(x.tk.sent.length, 0); // still waiting
  x.el.s.details.b1.sellerDetails.talkJsConversationId = 'conv-by-buyer';
  await x.run();
  assert.deepEqual(x.tk.sent, [['conv-by-buyer', x.tk.sent[0][1]]]);
  await x.run();
  assert.equal(x.tk.sent.length, 1); // once per request
});

test('429 on the offer: nothing is lost, the bot waits 60 s and tries the request again; the bot stays Live', async () => {
  const x = await setup('w5@example.com', { chat: false });
  await x.run();
  x.el.addRequest('l1');
  x.el.s.offerError = new EldoradoError('rate_limit', 429, 'Eldorado answered 429');
  await x.run();
  assert.equal(x.el.s.offers.length, 0);
  assert.equal(await x.mode(), 'live');
  const calls = x.el.s.calls.length;
  await x.run(); // inside the 60 s: it does not even call Eldorado
  assert.equal(x.el.s.calls.length, calls);
  x.clock.advance(61_000);
  x.el.s.offerError = null;
  await x.run();
  assert.equal(x.el.s.offers.length, 1);
});

test('a real error on the offer switches the bot Off, logs it and never retries', async () => {
  const x = await setup('w6@example.com', { chat: false });
  await x.run();
  x.el.addRequest('e1');
  x.el.s.offerError = Object.assign(new EldoradoError('http', 400, 'Eldorado answered 400'), { detail: 'bad price' });
  await x.run();
  assert.equal(await x.mode(), 'off');
  const claim = await app.store.findOne('offerClaims', { userId: x.user.id, requestId: 'e1' });
  assert.equal(claim.status, 'failed');
  assert.ok((await x.logs()).some((l) => /send failed \(400\)/.test(l.outcome || '')));
  const act = (await x.c.get('/api/me/activity')).body;
  assert.ok(act.entries.some((e) => e.type === 'error' && e.status === 400));
});

test('chat failures are retried and then given up; the offer stays sent', async () => {
  const x = await setup('w7@example.com');
  await x.run();
  x.el.addRequest('c1');
  x.el.s.chatTokenError = new Error('boom');
  await x.run();
  for (let i = 0; i < 3; i++) { x.clock.advance(61_000); await x.run(); }
  assert.equal(x.el.s.offers.length, 1);
  assert.equal(x.tk.sent.length, 0);
  const st = await app.store.findOne('botState', { userId: x.user.id });
  assert.deepEqual(st.pendingChats, {});
  assert.ok((await x.logs()).some((l) => /Gave up/.test(l.text || '')));
  assert.equal((await app.store.findOne('offerClaims', { userId: x.user.id, requestId: 'chat:c1' })), null); // never counted as sent
});

test('test buyer mode skips everybody else; Off does nothing; ended access switches Off', async () => {
  const x = await setup('w8@example.com', { chat: false });
  const S = (await x.c.get('/api/me/settings')).body.settings;
  S.testBuyer = 'onlyMe';
  await x.c.put('/api/me/settings', { settings: S });
  await x.run();
  x.el.addRequest('t1', { buyer: 'someoneElse' });
  x.el.addRequest('t2', { buyer: 'ONLYME' });
  await x.run();
  assert.deepEqual(x.el.s.offers.map((o) => o.boostingRequestId), ['t2']);

  await x.c.put('/api/me/mode', { mode: 'off' });
  const n = x.el.s.calls.length;
  assert.equal((await x.run()).ran, false);
  assert.equal(x.el.s.calls.length, n);

  await x.c.put('/api/me/mode', { mode: 'live' });
  await app.store.update('users', { id: x.user.id }, { trialEndsAt: new Date(Date.now() - 1000) });
  await x.run();
  assert.equal(await x.mode(), 'off');
});

test('Eldorado refusing the keys switches the bot Off and marks the keys', async () => {
  const x = await setup('w9@example.com', { chat: false });
  x.el.s.listError = new EldoradoError('rejected', 401, 'The token was not accepted');
  await x.run();
  assert.equal(await x.mode(), 'off');
  assert.equal((await app.store.findOne('credentials', { userId: x.user.id })).status, 'rejected');
});

test('offers per hour cap is respected', async () => {
  const x = await setup('w10@example.com', { chat: false });
  const S = (await x.c.get('/api/me/settings')).body.settings;
  S.maxOffersPerHour = 1;
  await x.c.put('/api/me/settings', { settings: S });
  await x.run();
  x.el.addRequest('k1'); x.el.addRequest('k2');
  await x.run();
  assert.equal(x.el.s.offers.length, 1);
});

test('bot status for Home and the admin Bots list', async () => {
  const x = await setup('w11@example.com', { chat: false, start: Date.now() });
  await x.run();
  x.el.addRequest('s1');
  await x.run();
  const st = (await x.c.get('/api/me/bot-status')).body;
  assert.equal(st.mode, 'live');
  assert.ok(st.lastCheckAt > 0);
  assert.equal(st.today.offers, 1);
  assert.equal(st.recent[0].price, 10);
  const { seedAdmin } = await import('./helpers.js');
  const { c: adminC } = await seedAdmin(app, { email: 'a12@example.com' });
  const bots = (await adminC.get('/api/admin/bots')).body.bots;
  const me = bots.find((b) => b.email === 'w11@example.com');
  assert.equal(me.offersToday, 1);
  assert.equal(me.keys, 'ok');
  assert.deepEqual(me.bots, { boost: 'live', items: 'off', topups: 'off' });
  // the list always holds every account, with its bots off too, plus what the account may use and its access
  const off = bots.find((b) => b.email !== 'w11@example.com');
  assert.ok(off && off.bots && off.allowed && off.access.state);
  assert.equal(me.allowed.boost, true);
  const one = (await adminC.get(`/api/admin/users/${me.id}`)).body;
  assert.equal(one.bots.boost, 'live');
  // a user whose ONLY live bot is top-up pricing must be listed too
  const { registerUser } = await import('./helpers.js');
  const { user: tu } = await registerUser(app, 'w11t@example.com');
  await app.store.insert('itemData', { userId: tu.id, data: { topupPricing: { mode: 'live' } } });
  const list = (await adminC.get('/api/admin/bots')).body.bots;
  assert.equal(list.find((b) => b.email === 'w11t@example.com')?.bots.topups, 'live');
});

test('logging the same request twice never clashes and never throws (the bootLogs DuplicateKeyError)', async () => {
  const { appendLog, listLogs } = await import('../src/services/activity.js');
  const { createMemoryStore } = await import('../src/store/memory.js');
  const store = createMemoryStore();
  const a = await appendLog(store, 'u1', { kind: 'request', id: 'req-1', action: 'skip' });
  const b = await appendLog(store, 'u1', { kind: 'request', id: 'req-1', action: 'skip' });
  assert.ok(a.id && b.id && a.id !== b.id);
  assert.equal(a.requestId, 'req-1');
  assert.equal((await listLogs(store, 'u1')).total, 2);
  // a failing store is logged, not thrown
  const broken = { insert: async () => { throw new Error('db down'); }, find: async () => [], delete: async () => 0 };
  const q = console.error; console.error = () => {};
  try { assert.equal(await appendLog(broken, 'u1', { kind: 'info' }), null); } finally { console.error = q; }
});

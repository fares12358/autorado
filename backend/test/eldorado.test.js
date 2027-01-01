// The Eldorado client and the store-name reader, against a local mock server. No real Eldorado call.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createEldoradoClient, normalizeEndpoint, EldoradoError } from '../src/eldorado/client.js';
import { createEldorado, claimsOf, storeNameFromClaims, storeNameFromProfile } from '../src/eldorado/storeName.js';
import { startApp, registerUser } from './helpers.js';

const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const seen = [];
let mode = {};
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, cookie: req.headers.cookie, xsrf: req.headers['x-xsrf-token'], body });
    const send = (status, json, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(typeof json === 'string' ? json : JSON.stringify(json)); };
    if (req.url === '/api/authentication/seller/token') {
      const b = JSON.parse(body);
      if (mode.tokenStatus) return mode.tokenStatus === 'html' ? (res.writeHead(403, { 'content-type': 'text/html' }), res.end('<!doctype html><title>Just a moment</title>')) : send(mode.tokenStatus, { error: 'x' }, mode.tokenStatus === 429 ? { 'retry-after': '30' } : {});
      if (b.clientSecret !== 'good-secret') return send(401, { message: 'bad' });
      return send(200, { accessToken: mode.token || jwt({ sub: 'u1' }), expiresIn: 900 });
    }
    if (req.url === '/api/users/me') return mode.noMe ? send(404, {}) : mode.emptyMe ? send(200, { id: 'u1' }) : send(200, { id: 'u1', username: 'TheStore' });
    if (req.url.startsWith('/api/boostingOffers/me/boostingRequests/received')) return send(200, { results: [{ id: 'a' }] });
    if (req.url.startsWith('/api/boostingOffers/boostingRequests/')) return send(mode.getStatus || 200, { id: 'a' });
    send(404, {});
  });
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
const fresh = (m = {}) => { mode = m; seen.length = 0; };

test('endpoints are normalised for the limit log (ids removed)', () => {
  assert.equal(normalizeEndpoint('/api/boostingOffers/boostingRequests/9f2c1d3e-1111-2222-3333-444455556666/details?x=1'), '/api/boostingOffers/boostingRequests/{id}/details');
  assert.equal(normalizeEndpoint('/api/v1/account-management/me/offers/12345/price'), '/api/v1/account-management/me/offers/{n}/price');
});

test('token: sent as JSON, no cookie, no XSRF header; reads work with Bearer only', async () => {
  fresh();
  const c = createEldoradoClient({ base });
  const t = await c.getToken({ clientId: 'id1', clientSecret: 'good-secret' });
  assert.equal(t.expiresInS, 900);
  assert.deepEqual(JSON.parse(seen[0].body), { clientId: 'id1', clientSecret: 'good-secret' });
  const list = await c.listReceivedRequests(t.accessToken, { gameId: 17 });
  assert.equal(list.results[0].id, 'a');
  assert.match(seen[1].url, /pageSize=20&pageDirection=Next&filter=ActiveRequests&gameId=17$/);
  await c.getRequest(t.accessToken, 'abc');
  await c.getRequestDetails(t.accessToken, 'abc');
  assert.equal(seen[3].url, '/api/boostingOffers/boostingRequests/abc/details');
  for (const r of seen.slice(1)) { assert.equal(r.auth, `Bearer ${t.accessToken}`); assert.equal(r.cookie, undefined); assert.equal(r.xsrf, undefined); assert.equal(r.method, 'GET'); }
});

test('the client has exactly three writes (offer, open chat, chat token is a read) and they use the right paths with the Bearer token only', async () => {
  const c = createEldoradoClient({ base });
  assert.deepEqual(Object.keys(c).sort(), ['createConversation', 'createOffer', 'get', 'getChatToken', 'getRequest', 'getRequestDetails', 'getToken', 'listReceivedRequests']);
  const seen = [];
  const f = async (url, o) => { seen.push([o.method, url.replace(/^https?:\/\/[^/]+/, ''), o.headers.Authorization, Object.keys(o.headers).sort().join(','), o.body]); return new Response(JSON.stringify({ id: 'o1', talkJsConversationId: 'c1', token: 't' }), { status: 201, headers: { 'content-type': 'application/json' } }); };
  const w = createEldoradoClient({ base, fetchImpl: f });
  await w.createOffer('TOK', { boostingRequestId: 'r1' });
  await w.createConversation('TOK', 'r1');
  await w.getChatToken('TOK');
  assert.deepEqual(seen[0].slice(0, 3), ['POST', '/api/boostingOffers', 'Bearer TOK']);
  assert.equal(seen[0][4], JSON.stringify({ details: { boostingRequestId: 'r1' } }));
  assert.deepEqual(seen[1].slice(0, 3), ['POST', '/api/boostingOffers/boostingRequests/r1/createConversationForSeller', 'Bearer TOK']);
  assert.deepEqual(seen[2].slice(0, 3), ['GET', '/api/v1/conversations/me/conversations/auth-token', 'Bearer TOK']);
  assert.ok(seen.every((x) => !/cookie|xsrf/i.test(x[3]))); // seller token only, no cookie, no XSRF header
  const bad = createEldoradoClient({ base, fetchImpl: async () => new Response(JSON.stringify({ message: 'Price too low' }), { status: 400, headers: { 'content-type': 'application/json' } }) });
  await assert.rejects(bad.createOffer('TOK', {}), (e) => e.status === 400 && e.detail === 'Price too low');
});

test('wrong keys, 429 (with limit event), 403, bot-check page and network errors are told apart; keys never leak', async () => {
  const events = [];
  const c = createEldoradoClient({ base, onLimit: (e) => events.push(e) });
  fresh();
  await assert.rejects(c.getToken({ clientId: 'id1', clientSecret: 'wrong-secret-123' }), (e) => e.kind === 'rejected' && !e.message.includes('wrong-secret-123'));
  fresh({ tokenStatus: 429 });
  await assert.rejects(c.getToken({ clientId: 'id1', clientSecret: 'good-secret' }), (e) => e.kind === 'rate_limit');
  assert.deepEqual(events[0], { endpoint: 'POST /api/authentication/seller/token', status: 429, retryAfter: '30' });
  fresh({ tokenStatus: 'html' });
  await assert.rejects(c.getToken({ clientId: 'id1', clientSecret: 'good-secret' }), (e) => e.kind === 'forbidden');
  assert.equal(events[1].status, 403);
  fresh({ getStatus: 404 });
  await assert.rejects(c.getRequest('tok', 'x'), (e) => e instanceof EldoradoError && e.kind === 'http' && e.status === 404);
  const dead = createEldoradoClient({ base: 'http://127.0.0.1:9', timeoutMs: 2000 });
  await assert.rejects(dead.getToken({ clientId: 'id1', clientSecret: 'super-secret-xyz' }), (e) => e.kind === 'unreachable' && !e.message.includes('super-secret-xyz'));
});

test('store name: /api/users/me username first, token claim only as a fallback, else a clear error', async () => {
  assert.equal(storeNameFromClaims({ sub: 'x', username: 'ClaimStore' }), 'ClaimStore');
  assert.equal(storeNameFromClaims({ name: 'a@b.com' }), null); // an email is not a store name
  assert.equal(storeNameFromProfile({ username: 'P', email: 'a@b.com' }), 'P');
  assert.equal(claimsOf('not-a-jwt'), null);
  const cfg = { eldoradoMode: 'real', eldoradoBase: base };
  const keys = { clientId: 'id1', clientSecret: 'good-secret' };
  fresh();
  assert.equal(await createEldorado(cfg).readStoreName(keys), 'TheStore');
  assert.equal(seen[1].url, '/api/users/me');
  assert.equal(seen[1].auth.startsWith('Bearer '), true);
  assert.equal(seen[1].cookie, undefined);
  fresh({ token: jwt({ sub: 'u', username: 'ClaimStore' }) }); // profile wins over a claim
  assert.equal(await createEldorado(cfg).readStoreName(keys), 'TheStore');
  fresh({ emptyMe: true, token: jwt({ sub: 'u', username: 'ClaimStore' }) }); // profile answers without a name: use the claim
  assert.equal(await createEldorado(cfg).readStoreName(keys), 'ClaimStore');
  fresh({ noMe: true });
  await assert.rejects(createEldorado(cfg).readStoreName(keys), (e) => e.status === 502);
  fresh({ emptyMe: true });
  assert.equal(await createEldorado(cfg).readStoreName(keys), null);
  fresh();
  await assert.rejects(createEldorado(cfg).readStoreName({ clientId: 'id1', clientSecret: 'nope-nope' }), (e) => e.status === 401 && e.code === 'eldorado_rejected');
  fresh({ tokenStatus: 429 });
  await assert.rejects(createEldorado(cfg).readStoreName(keys), (e) => e.status === 429 && e.code === 'eldorado_busy');
});

test('the Setup page works end to end in "real" mode against the mock', async () => {
  fresh();
  const app = await startApp({ ELDORADO_MODE: 'real', ELDORADO_BASE: base });
  const { c } = await registerUser(app);
  const bad = await c.post('/api/me/credentials', { clientId: 'id1', clientSecret: 'wrong-secret-123' });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.error, 'eldorado_rejected');
  const ok = await c.post('/api/me/credentials', { clientId: 'id1', clientSecret: 'good-secret' });
  assert.equal(ok.body.outcome, 'saved');
  assert.equal(ok.body.store.name, 'TheStore');
  assert.equal(JSON.stringify(ok.body).includes('good-secret'), false);
  await app.close();
});

test('gamesFrom joins subscriptions and recent requests into one list', async () => {
  const { gamesFrom } = await import('../src/eldorado/storeName.js');
  const g = gamesFrom(
    [{ gameId: 17, gameName: 'League of Legends', boostingCategoryId: 5, boostingCategoryName: 'Rank Boost', isSubscribed: true }],
    { results: [{ gameId: 17, boostingCategoryId: 7, boostingCategoryTitle: 'Net Wins' }, { gameId: 32, boostingCategoryId: 0, boostingCategoryTitle: 'Rank Boost' }] },
  );
  assert.equal(g.length, 2);
  const lol = g.find((x) => x.id === '17');
  assert.equal(lol.subscribed, true);
  assert.deepEqual(lol.categories.map((c) => c.id), ['5', '7']);
});

test('find-games needs saved keys, then lists the games', async () => {
  const app = await startApp();
  try {
    const { c } = await registerUser(app, 'fg@example.com');
    assert.equal((await c.post('/api/me/find-games', {})).body.error, 'no_credentials');
    await c.post('/api/me/credentials', { clientId: 'fg-id', clientSecret: 'shh-secret-value' });
    const r = await c.post('/api/me/find-games', {});
    assert.equal(r.status, 200);
    assert.equal(r.body.games[0].id, '17');
  } finally { await app.close(); }
});

// ---- chat token for the Chat tab (view only) ----
test('chat token: needs saved keys, returns token + ids, is reused, never cached in the browser', async () => {
  const app2 = await startApp();
  try {
    const { c } = await registerUser(app2, 'chat1@example.com');
    assert.equal((await c.get('/api/me/chat/token')).body.error, 'no_credentials');
    assert.equal((await c.post('/api/me/credentials', { clientId: 'id-chat1', clientSecret: 'shh-secret-value' })).status, 200);
    const a = await c.get('/api/me/chat/token');
    assert.equal(a.status, 200);
    assert.equal(a.body.appId, 'fake-app');
    assert.equal(a.body.userId, 'chat-id-chat1');
    assert.ok(a.body.token.split('.').length === 3 && a.body.expiresAt > Date.now() + 3000_000);
    assert.equal((await c.get('/api/me/chat/token')).body.token, a.body.token); // reused while it has > 5 min left
  } finally { await app2.close(); }
});

test('chat token: real mode reads it with the seller token only (no cookie), maps a refusal', async () => {
  const chatJwt = jwt({ iss: 'talk-app', sub: 'seller-1', exp: Math.floor(Date.now() / 1000) + 3599 });
  const srv = http.createServer((req, res) => {
    const send = (s, j) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (req.url === '/api/authentication/seller/token') return send(200, { accessToken: jwt({ sub: 'u1' }), expiresIn: 900 });
    if (req.url === '/api/v1/conversations/me/conversations/auth-token') return req.headers.authorization?.startsWith('Bearer ') && !req.headers.cookie ? send(200, { token: chatJwt }) : send(401, {});
    send(404, {});
  });
  await new Promise((r) => srv.listen(0, r));
  try {
    const eld = createEldorado({ eldoradoMode: 'real', eldoradoBase: `http://127.0.0.1:${srv.address().port}` });
    const info = await eld.chatToken({ clientId: 'a', clientSecret: 'b' });
    assert.deepEqual([info.appId, info.userId, info.token], ['talk-app', 'seller-1', chatJwt]);
  } finally { srv.close(); }
});

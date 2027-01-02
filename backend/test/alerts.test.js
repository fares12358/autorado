import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { startApp, registerUser } from './helpers.js';
import { migrateChatImages } from '../src/services/chatImages.js';
import { notifyOffer } from '../src/services/alerts.js';
import { formatOffer, maskWebhook } from '../src/lib/notify.js';

const calls = [];
const fakeFetch = async (url, opts) => {
  calls.push({ url: String(url), body: JSON.parse(opts.body) });
  return { ok: true, status: 200, json: async () => ({ ok: true }) };
};
const app = await startApp({ TELEGRAM_BOT_TOKEN: '123456:SECRET-BOT-TOKEN', TELEGRAM_BOT_USERNAME: '@my_bot' }, { fetch: fakeFetch });
const off = await startApp({}, { fetch: fakeFetch });
after(async () => { await app.close(); await off.close(); });
const HOOK = 'https://discord.com/api/webhooks/123456789012345678/' + 'a'.repeat(40);

test('Telegram: chat id is validated, saved, tested and removed; the bot token never leaves the server', async () => {
  const { c } = await registerUser(app, 'al1@example.com');
  const st = await c.get('/api/me/alerts');
  assert.equal(st.body.telegram.serverOn, true);
  assert.equal(st.body.telegram.botName, 'my_bot');
  assert.equal(JSON.stringify(st.body).includes('SECRET-BOT-TOKEN'), false);
  assert.equal((await c.put('/api/me/alerts/telegram', { chatId: 'abc' })).status, 400);
  assert.equal((await c.post('/api/me/alerts/telegram/test')).status, 400); // nothing saved yet
  assert.equal((await c.put('/api/me/alerts/telegram', { chatId: '123456789' })).body.telegram.chatId, '123456789');
  calls.length = 0;
  assert.equal((await c.post('/api/me/alerts/telegram/test')).status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.chat_id, '123456789');
  assert.match(calls[0].url, /api\.telegram\.org\/bot123456:SECRET-BOT-TOKEN\/sendMessage/);
  assert.equal((await c.del('/api/me/alerts/telegram')).body.telegram.chatId, '');
});

test('Telegram off on the server: test says so and sends nothing', async () => {
  const { c } = await registerUser(off, 'al2@example.com');
  await c.put('/api/me/alerts/telegram', { chatId: '123456789' });
  calls.length = 0;
  const r = await c.post('/api/me/alerts/telegram/test');
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'telegram_off');
  assert.equal(calls.length, 0);
});

test('Discord: the link is checked, stored encrypted, shown masked only, tested and removed', async () => {
  const { c, user } = await registerUser(app, 'al3@example.com');
  assert.equal((await c.put('/api/me/alerts/discord', { webhookUrl: 'https://evil.example/hook' })).status, 400);
  const saved = await c.put('/api/me/alerts/discord', { webhookUrl: HOOK });
  assert.equal(saved.body.discord.masked, maskWebhook(HOOK));
  assert.equal(JSON.stringify(saved.body).includes('a'.repeat(40)), false);
  assert.equal(JSON.stringify(await app.store.findOne('alerts', { userId: user.id })).includes('a'.repeat(40)), false);
  assert.equal(JSON.stringify((await c.get('/api/me/alerts')).body).includes('a'.repeat(40)), false);
  calls.length = 0;
  assert.equal((await c.post('/api/me/alerts/discord/test')).status, 200);
  assert.equal(calls[0].url, HOOK);
  assert.equal((await c.del('/api/me/alerts/discord')).body.discord.masked, null);
  assert.equal((await c.post('/api/me/alerts/discord/test')).status, 400);
});

test('a failing channel gives a clear error and the other one still works (notifyOffer never throws)', async () => {
  const bad = await startApp({ TELEGRAM_BOT_TOKEN: '1:TOK' }, { fetch: async (url) => (String(url).includes('telegram') ? { ok: false, status: 403, json: async () => ({ description: 'blocked 1:TOK' }) } : { ok: true, status: 204, json: async () => ({}) }) });
  const { c, user } = await registerUser(bad, 'al4@example.com');
  await c.put('/api/me/alerts/telegram', { chatId: '123456789' });
  await c.put('/api/me/alerts/discord', { webhookUrl: HOOK });
  const t = await c.post('/api/me/alerts/telegram/test');
  assert.equal(t.status, 400);
  assert.equal(JSON.stringify(t.body).includes('1:TOK'), false);
  assert.equal((await c.post('/api/me/alerts/discord/test')).status, 200);
  await notifyOffer(bad.ctx, user.id, { game: 'LoL', price: '$10' });
  await bad.close();
});

test('offer text escapes HTML and only allows https links', () => {
  const t = formatOffer({ game: '<b>x</b>', message: 'a & b', link: 'javascript:alert(1)' });
  assert.ok(t.includes('&lt;b&gt;x&lt;/b&gt;') && t.includes('a &amp; b') && !t.includes('javascript:'));
});

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50, 1)]);
test('chat pictures: real image bytes only, size limit, per user, served back with the right type', async () => {
  const { c } = await registerUser(app, 'al5@example.com');
  const other = await registerUser(app, 'al6@example.com');
  assert.equal((await c.put('/api/me/chat-image/global', { data: Buffer.from('not an image at all').toString('base64') })).status, 400);
  assert.equal((await c.put('/api/me/chat-image/evil', { data: PNG.toString('base64') })).status, 400);
  assert.equal((await c.put('/api/me/chat-image/global', { data: Buffer.concat([PNG, Buffer.alloc(1_500_000)]).toString('base64') })).status, 400);
  // the reported one, through the real route: upload, list, download, remove
  assert.equal((await c.put('/api/me/chat-image/17%3Anetwins', { data: PNG.toString('base64') })).status, 200);
  assert.deepEqual(Object.keys((await c.get('/api/me/chat-image')).body.images), ['17:netwins']);
  assert.equal((await c.del('/api/me/chat-image/17%3Anetwins')).status, 200);
  const ok = await c.put('/api/me/chat-image/17:5', { data: PNG.toString('base64') });
  assert.equal(ok.body.mime, 'image/png');
  assert.deepEqual(Object.keys((await c.get('/api/me/chat-image')).body.images), ['17:5']);
  const file = await fetch(app.base + '/api/me/chat-image/17%3A5/file', { headers: { cookie: [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
  assert.equal(file.headers.get('content-type'), 'image/png');
  assert.equal(file.headers.get('cross-origin-resource-policy'), 'same-site'); // the website (other sub-domain) must be allowed to show it
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), PNG);
  assert.equal((await other.c.get('/api/me/chat-image/17%3A5/file')).status, 404);
  await c.del('/api/me/chat-image/17%3A5');
  assert.deepEqual((await c.get('/api/me/chat-image')).body.images, {});
});

test('chat pictures: stored as files, old database pictures are moved, unused files are removed', async () => {
  const { c, user } = await registerUser(app, 'al7@example.com'); const id = user.id;
  await c.put('/api/me/chat-image/global', { data: PNG.toString('base64') });
  const row = await app.store.findOne('chatImages', { key: 'global', userId: id });
  assert.ok(row.file && !row.data && row.size === PNG.length);
  const onDisk = path.join(process.env.UPLOAD_DIR, 'chat', row.file);
  assert.equal(readFileSync(onDisk).length, PNG.length);
  await app.store.insert('chatImages', { userId: id, key: '1:2', mime: 'image/png', data: PNG.toString('base64') }); // old style row
  mkdirSync(path.join(process.env.UPLOAD_DIR, 'chat', 'x'), { recursive: true });
  writeFileSync(path.join(process.env.UPLOAD_DIR, 'chat', 'x', 'stray.png'), PNG);
  assert.deepEqual(await migrateChatImages(app.store), { moved: 1, orphans: 1 });
  assert.ok((await app.store.findOne('chatImages', { userId: id, key: '1:2' })).file);
  await c.del('/api/me/chat-image/global');
  assert.equal(existsSync(onDisk), false); // the file goes with the record
});

test('Telegram webhook: needs the secret, answers /start with the chat id, ignores the rest', async () => {
  const sent = [];
  const hook = await startApp({ TELEGRAM_BOT_TOKEN: '1:TOK', TELEGRAM_WEBHOOK_SECRET: 's3cret' }, { fetch: async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({ ok: true }) }; } });
  const post = (body, secret) => fetch(hook.base + '/api/telegram/webhook', { method: 'POST', headers: { 'content-type': 'application/json', ...(secret ? { 'x-telegram-bot-api-secret-token': secret } : {}) }, body: JSON.stringify(body) });
  const start = { message: { chat: { id: 5551234, type: 'private' }, text: '/start' } };
  assert.equal((await post(start)).status, 403);
  assert.equal((await post(start, 'wrong')).status, 403);
  assert.equal(sent.length, 0);
  assert.equal((await post(start, 's3cret')).status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, '5551234');
  assert.ok(sent[0].text.includes('<code>5551234</code>'));
  await post({ message: { chat: { id: 1, type: 'private' }, text: 'hello' } }, 's3cret');
  await post({ message: { chat: { id: 2, type: 'group' }, text: '/start' } }, 's3cret');
  assert.equal(sent.length, 1);
  assert.equal((await fetch(off.base + '/api/telegram/webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 404); // no secret configured
  await hook.close();
});

test('chat picture slot keys: every request type of every game (and the default Net Wins) is accepted, bad keys are not', async () => {
  const { default: F } = await import('../core/src/forms.js');
  const { default: R } = await import('../core/src/rules.js');
  const { checkKey } = await import('../src/services/chatImages.js');
  let n = 0;
  const S0 = R.mergeSettings({});
  for (const [gid, g] of Object.entries(S0.games)) for (const k of Object.keys(g.categories)) { checkKey(`${gid}:${k}`); n++; }
  for (const [gid, g] of Object.entries(F.GAMES)) {
    const S = R.mergeSettings({});
    R.addGame(S, gid, g.name, Object.entries(g.categories).map(([id, c]) => ({ id, name: c.name })));
    for (const k of Object.keys(S.games[gid].categories)) { checkKey(`${gid}:${k}`); n++; }
  }
  assert.ok(n > 40);
  for (const bad of ['17:', ':5', '17:../x', '17:a b', 'x:5', '17:5:6', '1234567:5', '17:' + 'a'.repeat(40)]) assert.throws(() => checkKey(bad), undefined, bad);
});

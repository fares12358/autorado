// /api/me : the signed-in user's own account, Setup (Eldorado keys) and Limits.
import { Router } from 'express';
import { decryptJson } from '../lib/secrets.js';
import { bad, forbidden, notFound, password, str } from '../lib/http.js';
import { requireRealm, revokeAll, startSession } from '../lib/session.js';
import { changePassword } from '../services/accounts.js';
import { publicUser } from './present.js';
import { credentialStatus, submitCredentials, removeCredentials } from '../services/stores.js';
import { listLimitEvents } from '../services/limits.js';
import R from '../../core/src/rules.js';
import { createImporterService } from '../importer/service.js';
import { createItemsService, KINDS } from '../items/service.js';
import { sectionAllowed } from '../services/permissions.js';
import { botStatus, clearActivity, clearLogs, listActivity, listLogs, resetStart } from '../services/activity.js';
import { alertStatus, saveTelegram, saveDiscord, testTelegram, testDiscord } from '../services/alerts.js';
import { listImages, readImageFile, removeImage, saveImage } from '../services/chatImages.js';
import { describeAll, testRequest } from '../services/serviceInfo.js';
import { gamesOfUser } from '../services/games.js';
import { loadSettings, saveSettings, setMode, markPricesReviewed, importSettings, resetSettings, addGame, removeGame, catalog } from '../services/botSettings.js';

export function meRouter(ctx) {
  const r = Router();
  const { store } = ctx;
  r.use(requireRealm(ctx, 'user'));

  r.get('/', async (req, res) => res.json({ user: await publicUser(store, req.user) }));
  r.patch('/', async (req, res) => {
    if (req.body.language !== undefined) {
      if (!['en', 'ar'].includes(req.body.language)) throw bad('invalid_language');
      await store.update('users', { id: req.user.id }, { language: req.body.language });
    }
    res.json({ user: await publicUser(store, await store.findOne('users', { id: req.user.id })) });
  });

  // Setup page. The keys go in, only status comes out.
  r.get('/credentials', async (req, res) => res.json(await credentialStatus(store, req.user)));
  r.post('/credentials', async (req, res) => {
    const clientId = str(req.body.clientId, 'clientId', { max: 200 });
    const clientSecret = str(req.body.clientSecret, 'clientSecret', { max: 500 });
    const result = await submitCredentials(ctx, req.user, { clientId, clientSecret });
    res.json({ ...result, ...(await credentialStatus(store, req.user)) });
  });
  r.delete('/credentials', async (req, res) => {
    await removeCredentials(store, req.user);
    res.json(await credentialStatus(store, req.user));
  });

  // "Find games from my account": the games Eldorado shows for this seller (subscriptions and recent requests). Read only.
  r.post('/find-games', async (req, res) => {
    const row = await store.findOne('credentials', { userId: req.user.id });
    if (!row || row.status !== 'ok') throw bad('no_credentials');
    res.json({ games: await ctx.eldorado.findGames(decryptJson(ctx.ring, row.enc)) });
  });

  // Chat (view only): the browser opens TalkJS itself with this token. Read only, nothing is sent or marked. The token is kept in memory
  // until 5 minutes before it ends, so many tabs or page loads make one Eldorado call.
  const chatTokens = new Map();
  r.get('/chat/token', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const hit = chatTokens.get(req.user.id);
    if (hit && hit.expiresAt > Date.now() + 5 * 60_000) return res.json(hit);
    const row = await store.findOne('credentials', { userId: req.user.id });
    if (!row || row.status !== 'ok') throw bad('no_credentials');
    const info = await ctx.eldorado.chatToken(decryptJson(ctx.ring, row.enc));
    chatTokens.set(req.user.id, info);
    res.json(info);
  });

  // Boost settings: the server holds them, the website edits them.
  r.get('/settings', async (req, res) => res.json(await loadSettings(store, req.user.id)));
  r.put('/settings', async (req, res) => res.json(await saveSettings(store, req.user.id, req.body.settings)));
  r.put('/mode', async (req, res) => res.json(await setMode(store, req.user, req.body.mode)));
  r.post('/settings/prices-reviewed', async (req, res) => res.json(await markPricesReviewed(store, req.user.id)));
  r.post('/settings/import', async (req, res) => res.json(await importSettings(store, req.user, req.body.settings)));
  r.post('/settings/reset', async (req, res) => res.json(await resetSettings(store, req.user)));
  r.get('/services', async (req, res) => res.json({ services: describeAll((await loadSettings(store, req.user.id)).settings) }));
  r.post('/test', (req, res) => {
    const { g, c, values } = req.body;
    const S = R.mergeSettings(req.body.settings);
    if (!S.games[g] || !S.games[g].categories[c] || !values || typeof values !== 'object') throw bad('invalid_test');
    res.json(testRequest(S, String(g), String(c), values));
  });
  r.get('/games', (req, res) => res.json(gamesOfUser(req.user)));
  r.get('/catalog', (req, res) => res.json({ games: catalog(req.user), deliveryOptions: R.DELIVERY_OPTIONS, ranks: R.RANKS }));
  r.post('/games', async (req, res) => res.json(await addGame(store, req.user, req.body)));
  r.delete('/games/:id', async (req, res) => res.json(await removeGame(store, req.user.id, req.params.id)));

  // Alerts: Telegram chat id and Discord webhook (the webhook link is stored encrypted and never sent back whole).
  r.get('/alerts', async (req, res) => res.json(await alertStatus(ctx, req.user.id)));
  r.put('/alerts/telegram', async (req, res) => res.json(await saveTelegram(ctx, req.user.id, req.body.chatId)));
  r.delete('/alerts/telegram', async (req, res) => res.json(await saveTelegram(ctx, req.user.id, '')));
  r.post('/alerts/telegram/test', async (req, res) => res.json(await testTelegram(ctx, req.user)));
  r.put('/alerts/discord', async (req, res) => res.json(await saveDiscord(ctx, req.user.id, req.body.webhookUrl)));
  r.delete('/alerts/discord', async (req, res) => res.json(await saveDiscord(ctx, req.user.id, '')));
  r.post('/alerts/discord/test', async (req, res) => res.json(await testDiscord(ctx, req.user)));

  // Chat pictures: key is "global" or "<gameId>:<categoryId>".
  r.get('/chat-image', async (req, res) => res.json({ images: await listImages(store, req.user.id) }));
  r.put('/chat-image/:key', async (req, res) => res.json(await saveImage(store, req.user.id, req.params.key, req.body.data)));
  r.delete('/chat-image/:key', async (req, res) => { await removeImage(store, req.user.id, req.params.key); res.json({ ok: true }); });
  r.get('/chat-image/:key/file', async (req, res) => {
    const img = await readImageFile(store, req.user.id, req.params.key);
    if (!img) throw notFound();
    // same-site: the website and the API are two sub-domains of one domain; helmet's default (same-origin) would block the <img>
    res.set({ 'Content-Type': img.mime, 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-site', 'Content-Disposition': 'inline' }).send(img.bytes);
  });

  // Boost log and Activity (filled by the worker later).
  r.get('/logs', async (req, res) => res.json(await listLogs(store, req.user.id, req.query)));
  r.delete('/logs', async (req, res) => { await clearLogs(store, req.user.id); res.json({ ok: true }); });
  r.post('/logs/reset-start', async (req, res) => { await resetStart(store, req.user.id); res.json({ ok: true }); });
  r.get('/activity', async (req, res) => res.json(await listActivity(store, req.user.id, req.query)));
  r.delete('/activity', async (req, res) => { await clearActivity(store, req.user.id); res.json({ ok: true }); });

  r.post('/password', async (req, res) => {
    const current = str(req.body.currentPassword, 'password', { max: 200 });
    const next = password(req.body.newPassword);
    await changePassword(ctx, req.user, current, next);
    await revokeAll(store, 'user', req.user.id); // other devices sign in again
    await startSession(ctx, res, 'user', req.user.id); // this one stays signed in
    res.json({ ok: true });
  });

  // ---- items and top-ups auto pricing (the engine is the extension's own code, see src/items/) ----
  const items = new Proxy({}, { get: (_t, name) => (...a) => (ctx.items || (ctx.items = createItemsService(ctx)))[name](...a) }); // made on first use (tests put their own in ctx.items)
  const kindOf = (req) => {
    if (!KINDS.includes(req.params.kind)) throw notFound();
    if (!sectionAllowed(req.user, req.params.kind)) throw forbidden('section_not_allowed');
    return req.params.kind;
  };
  r.get('/pricing/:kind', async (req, res) => res.json(await items.view(req.user.id, kindOf(req))));
  r.put('/pricing/:kind/config', async (req, res) => { const k = kindOf(req); await items.saveConfig(req.user.id, k, req.body.config); res.json(await items.view(req.user.id, k)); });
  r.put('/pricing/:kind/price-by', async (req, res) => { const k = kindOf(req); await items.setPriceBy(req.user.id, k, req.body.by); res.json(await items.view(req.user.id, k)); });
  r.put('/pricing/:kind/mode', async (req, res) => { const k = kindOf(req); await items.setMode(req.user.id, k, req.body.mode); res.json(await items.view(req.user.id, k)); });
  r.post('/pricing/:kind/refresh', async (req, res) => { const k = kindOf(req); const out = await items.refresh(req.user.id, k); res.json({ result: out, ...(await items.view(req.user.id, k)) }); });
  r.post('/pricing/:kind/op', async (req, res) => { const k = kindOf(req); const out = await items.op(req.user.id, k, req.body.action, req.body.ids); res.json({ result: out, ...(await items.view(req.user.id, k)) }); });
  r.delete('/pricing/:kind/log', async (req, res) => { const k = kindOf(req); await items.clearLog(req.user.id, k); res.json(await items.view(req.user.id, k)); });

  // ---- item importer (the engine is the extension's own code, see src/importer/) ----
  const imp = new Proxy({}, { get: (_t, name) => (...a) => (ctx.importer || (ctx.importer = createImporterService(ctx)))[name](...a) });
  const impOk = (req) => { if (!sectionAllowed(req.user, 'importer')) throw forbidden('section_not_allowed'); return req.user.id; };
  r.get('/importer', async (req, res) => res.json(await imp.state(impOk(req))));
  r.get('/importer/queue', async (req, res) => { const u = impOk(req); res.json({ queue: await imp.queue(u), log: await imp.log(u), state: await imp.state(u) }); });
  r.get('/importer/progress', async (req, res) => res.json(await imp.progress(impOk(req))));
  r.post('/importer/read/start', async (req, res) => res.json(await imp.startRead(impOk(req), req.body.url)));
  r.post('/importer/read/cancel', async (req, res) => res.json(await imp.cancelRead(impOk(req))));
  r.get('/importer/read/result', async (req, res) => res.json(await imp.readResult(impOk(req))));
  r.delete('/importer/read', async (req, res) => res.json(await imp.clearRead(impOk(req))));
  r.post('/importer/read', async (req, res) => res.json(await imp.read(impOk(req), req.body.url)));
  r.post('/importer/libraries', async (req, res) => res.json(await imp.libraries(impOk(req), req.body.gameIds)));
  r.post('/importer/image', async (req, res) => res.json(await imp.image(impOk(req), req.body)));
  r.post('/importer/prepare', async (req, res) => res.json(await imp.prepare(impOk(req), req.body || {})));
  r.post('/importer/own', async (req, res) => res.json(await imp.own(impOk(req))));
  r.post('/importer/publish', async (req, res) => res.json(await imp.publish(impOk(req), req.body.rows, req.body.confirmedFirst)));
  r.post('/importer/control', async (req, res) => res.json(await imp.control(impOk(req), String(req.body.action || ''), req.body.id)));

  r.get('/bot-status', async (req, res) => res.json({ mode: (await loadSettings(store, req.user.id)).settings.mode, ...(await botStatus(store, req.user.id)) }));

  r.get('/limits', async (req, res) => res.json({ events: await listLimitEvents(store, { userId: req.user.id }, 100) }));
  return r;
}

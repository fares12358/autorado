// /api/me : the signed-in user's own account, Setup (Eldorado keys) and Limits.
import { Router } from 'express';
import { bad, str } from '../lib/http.js';
import { requireRealm } from '../lib/session.js';
import { publicUser } from './present.js';
import { credentialStatus, submitCredentials, removeCredentials } from '../services/stores.js';
import { listLimitEvents } from '../services/limits.js';
import R from '../../core/src/rules.js';
import { describeAll, testRequest } from '../services/serviceInfo.js';
import { loadSettings, saveSettings, setMode, markPricesReviewed, addGame, removeGame, catalog } from '../services/botSettings.js';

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

  // Boost settings: the server holds them, the website edits them.
  r.get('/settings', async (req, res) => res.json(await loadSettings(store, req.user.id)));
  r.put('/settings', async (req, res) => res.json(await saveSettings(store, req.user.id, req.body.settings)));
  r.put('/mode', async (req, res) => res.json(await setMode(store, req.user.id, req.body.mode)));
  r.post('/settings/prices-reviewed', async (req, res) => res.json(await markPricesReviewed(store, req.user.id)));
  r.get('/services', async (req, res) => res.json({ services: describeAll((await loadSettings(store, req.user.id)).settings) }));
  r.post('/test', (req, res) => {
    const { g, c, values } = req.body;
    const S = R.mergeSettings(req.body.settings);
    if (!S.games[g] || !S.games[g].categories[c] || !values || typeof values !== 'object') throw bad('invalid_test');
    res.json(testRequest(S, String(g), String(c), values));
  });
  r.get('/catalog', (_req, res) => res.json({ games: catalog(), deliveryOptions: R.DELIVERY_OPTIONS, ranks: R.RANKS }));
  r.post('/games', async (req, res) => res.json(await addGame(store, req.user.id, req.body)));
  r.delete('/games/:id', async (req, res) => res.json(await removeGame(store, req.user.id, req.params.id)));

  r.get('/limits', async (req, res) => res.json({ events: await listLimitEvents(store, { userId: req.user.id }, 100) }));
  return r;
}

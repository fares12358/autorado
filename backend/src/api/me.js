// /api/me : the signed-in user's own account, Setup (Eldorado keys) and Limits.
import { Router } from 'express';
import { bad, str } from '../lib/http.js';
import { requireRealm } from '../lib/session.js';
import { publicUser } from './present.js';
import { credentialStatus, submitCredentials, removeCredentials } from '../services/stores.js';
import { listLimitEvents } from '../services/limits.js';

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

  r.get('/limits', async (req, res) => res.json({ events: await listLimitEvents(store, { userId: req.user.id }, 100) }));
  return r;
}

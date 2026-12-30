// /api/auth (users) and /api/admin/auth (admins). Same shape, the user realm adds register.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { email, password, code6, str } from '../lib/http.js';
import { startSession, rotateSession, endSession, clearSession, requireRealm } from '../lib/session.js';
import * as accounts from '../services/accounts.js';
import { publicUser, publicAdmin } from './present.js';

export function authRouter(ctx, realm) {
  const r = Router();
  const { cfg, store } = ctx;
  r.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: cfg.authRateMax, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'too_many_requests' } }));
  const present = realm === 'admin' ? (a) => publicAdmin(store, a) : (u) => publicUser(store, u);
  const who = requireRealm(ctx, realm);

  if (realm === 'user') {
    const lang = (v) => (v === 'ar' ? 'ar' : 'en');
    r.post('/register', async (req, res) => {
      await accounts.register(ctx, { email: email(req.body.email), password: password(req.body.password), language: lang(req.body.language) });
      res.json({ ok: true }); // same answer whether or not the email was free
    });
    r.post('/register/resend', async (req, res) => {
      await accounts.resendRegistration(ctx, email(req.body.email));
      res.json({ ok: true });
    });
    r.post('/register/verify', async (req, res) => {
      const id = await accounts.verifyRegistration(ctx, email(req.body.email), code6(req.body.code));
      await startSession(ctx, res, realm, id);
      res.json({ user: await present(await store.findOne('users', { id })) });
    });
  }

  r.post('/login', async (req, res) => {
    const id = await accounts.login(ctx, realm, { email: email(req.body.email), password: str(req.body.password, 'password', { max: 200 }) });
    await startSession(ctx, res, realm, id);
    res.json({ [realm]: await present(await store.findOne(realm === 'admin' ? 'admins' : 'users', { id })) });
  });
  r.post('/refresh', async (req, res) => {
    await rotateSession(ctx, req, res, realm);
    res.json({ ok: true });
  });
  r.post('/logout', async (req, res) => {
    await endSession(ctx, req, realm);
    clearSession(cfg, res, realm);
    res.json({ ok: true });
  });
  r.post('/forgot', async (req, res) => {
    await accounts.forgot(ctx, realm, email(req.body.email));
    res.json({ ok: true });
  });
  r.post('/reset', async (req, res) => {
    await accounts.reset(ctx, realm, { email: email(req.body.email), code: code6(req.body.code), password: password(req.body.password) });
    res.json({ ok: true });
  });
  r.get('/me', who, async (req, res) => res.json({ [realm]: await present(req[realm]) }));
  return r;
}

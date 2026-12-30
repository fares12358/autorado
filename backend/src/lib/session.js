// Access token (JWT, 15 min) and rotating refresh token, both in httpOnly cookies.
// Two realms, "user" and "admin", with their own cookie names so both can be signed in at once.
import jwt from 'jsonwebtoken';
import { createHash, randomBytes } from 'node:crypto';
import { unauthorized, forbidden } from './http.js';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const names = (realm) => ({ at: `${realm}_at`, rt: `${realm}_rt` });
const refreshPath = (realm) => (realm === 'admin' ? '/api/admin/auth' : '/api/auth');
const coll = (realm) => (realm === 'admin' ? 'admins' : 'users');

function cookieOpts(cfg, maxAgeMs, path = '/') {
  return { httpOnly: true, secure: cfg.cookieSecure, sameSite: 'strict', domain: cfg.cookieDomain, path, maxAge: maxAgeMs };
}

export async function startSession({ store, cfg }, res, realm, subjectId) {
  const access = jwt.sign({ sub: subjectId, aud: realm }, cfg.jwtSecret, { expiresIn: `${cfg.accessMinutes}m` });
  const refresh = randomBytes(32).toString('hex');
  const ttl = cfg.refreshDays * 86400000;
  await store.insert('refreshTokens', { hash: sha(refresh), realm, subjectId, expiresAt: new Date(Date.now() + ttl) });
  const n = names(realm);
  res.cookie(n.at, access, cookieOpts(cfg, cfg.accessMinutes * 60000));
  res.cookie(n.rt, refresh, cookieOpts(cfg, ttl, refreshPath(realm)));
}

export function clearSession(cfg, res, realm) {
  const n = names(realm);
  res.clearCookie(n.at, cookieOpts(cfg, undefined));
  res.clearCookie(n.rt, cookieOpts(cfg, undefined, refreshPath(realm)));
}

// Uses the refresh cookie once and issues a new pair. Returns the subject id.
export async function rotateSession(ctx, req, res, realm) {
  const token = req.cookies?.[names(realm).rt];
  if (!token) throw unauthorized();
  const rec = await ctx.store.findOne('refreshTokens', { hash: sha(token), realm });
  if (!rec || rec.expiresAt.getTime() < Date.now()) throw unauthorized();
  await ctx.store.delete('refreshTokens', { id: rec.id });
  await startSession(ctx, res, realm, rec.subjectId);
  return rec.subjectId;
}

export async function endSession({ store }, req, realm) {
  const token = req.cookies?.[names(realm).rt];
  if (token) await store.delete('refreshTokens', { hash: sha(token) });
}

export const revokeAll = (store, realm, subjectId) => store.delete('refreshTokens', { realm, subjectId });

// Middleware: loads the signed-in account into req.user or req.admin.
export function requireRealm(ctx, realm) {
  return async (req, _res, next) => {
    const token = req.cookies?.[names(realm).at];
    if (!token) throw unauthorized();
    let payload;
    try {
      payload = jwt.verify(token, ctx.cfg.jwtSecret, { audience: realm });
    } catch {
      throw unauthorized('token_expired');
    }
    const who = await ctx.store.findOne(coll(realm), { id: payload.sub });
    if (!who || who.status !== 'active') throw (who?.status === 'banned' ? forbidden('banned') : unauthorized());
    req[realm] = who;
    next();
  };
}

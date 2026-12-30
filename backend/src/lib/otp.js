import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpError } from './http.js';

const TTL_MS = 10 * 60 * 1000;
const COOLDOWN_MS = 60 * 1000;
const MAX_TRIES = 5;

const hash = (secret, email, code) => createHmac('sha256', secret).update(`${email}:${code}`).digest('hex');

// Creates a 6-digit code for (email, purpose). Throws 429 if one was sent less than a minute ago.
export async function issueOtp({ store, cfg }, email, purpose) {
  const old = await store.findOne('otps', { email, purpose });
  if (old && Date.now() - old.sentAt < COOLDOWN_MS) throw new HttpError(429, 'otp_wait', 'Please wait a minute before asking for a new code');
  if (old) await store.delete('otps', { email, purpose });
  const code = String(randomInt(0, 1000000)).padStart(6, '0');
  await store.insert('otps', { email, purpose, hash: hash(cfg.jwtSecret, email, code), tries: 0, sentAt: Date.now(), expiresAt: new Date(Date.now() + TTL_MS) });
  return code;
}

// True once, then the code is used up. Wrong codes count; after 5 the code is dead.
export async function checkOtp({ store, cfg }, email, purpose, code) {
  const rec = await store.findOne('otps', { email, purpose });
  if (!rec || rec.expiresAt.getTime?.() < Date.now() || rec.tries >= MAX_TRIES) throw new HttpError(400, 'code_invalid_or_expired');
  const a = Buffer.from(rec.hash, 'hex');
  const b = Buffer.from(hash(cfg.jwtSecret, email, code), 'hex');
  if (!timingSafeEqual(a, b)) {
    await store.update('otps', { id: rec.id }, { tries: rec.tries + 1 });
    throw new HttpError(400, 'code_invalid_or_expired');
  }
  await store.delete('otps', { id: rec.id });
}

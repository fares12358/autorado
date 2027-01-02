// Register, login and password reset for users and admins.
import bcrypt from 'bcryptjs';
import { logEvent, userBy } from './accountLog.js';
import { issueOtp, checkOtp } from '../lib/otp.js';
import { revokeAll } from '../lib/session.js';
import { HttpError, unauthorized, forbidden } from '../lib/http.js';
import { getDefaults } from './defaults.js';

const coll = (realm) => (realm === 'admin' ? 'admins' : 'users');
const hashPw = (ctx, pw) => bcrypt.hash(pw, ctx.cfg.bcryptRounds);
const DUMMY = bcrypt.hashSync('not-a-real-password', 4); // keeps unknown-email logins as slow as real ones

export async function register(ctx, { email, password, language }) {
  const { store, mailer } = ctx;
  const existing = await store.findOne('users', { email });
  if (existing && existing.status !== 'pending') {
    // Do not reveal that the email is taken: tell the owner by mail instead.
    await mailer.send({ to: email, subject: 'Autorado: you already have an account', text: 'Someone tried to register with this email. You already have an account: sign in, or use "Forgot password".' });
    return;
  }
  const passwordHash = await hashPw(ctx, password);
  if (existing) await store.update('users', { id: existing.id }, { passwordHash, language });
  else await store.insert('users', { email, passwordHash, language, status: 'pending', createdAt: new Date() });
  const code = await issueOtp(ctx, email, 'register');
  await mailer.send({ to: email, subject: 'Your Autorado verification code', text: `Your code is ${code}. It works for 10 minutes.` });
}

export async function resendRegistration(ctx, email) {
  const user = await ctx.store.findOne('users', { email });
  if (!user || user.status !== 'pending') return; // silent
  const code = await issueOtp(ctx, email, 'register').catch((e) => {
    if (e.status === 429) return null; // too soon: stay silent (the page shows a wait timer)
    throw e;
  });
  if (code) await ctx.mailer.send({ to: email, subject: 'Your Autorado verification code', text: `Your code is ${code}. It works for 10 minutes.` });
}

// Checks the OTP, activates the account, gives the default permissions and the free trial.
export async function verifyRegistration(ctx, email, code) {
  const user = await ctx.store.findOne('users', { email });
  if (!user || user.status !== 'pending') throw new HttpError(400, 'code_invalid_or_expired');
  await checkOtp(ctx, email, 'register', code);
  const d = await getDefaults(ctx.store, ctx.cfg);
  await ctx.store.update('users', { id: user.id }, {
    status: 'active',
    verifiedAt: new Date(),
    permissions: structuredClone(d.permissions),
    trialEndsAt: new Date(Date.now() + d.trialDays * 86400000),
    subscriptionEndsAt: null,
  });
  await logEvent(ctx.store, { userId: user.id, action: 'account.registered', summary: `Registered and confirmed the email. Free trial of ${d.trialDays} days started.`, by: userBy(user) });
  return user.id;
}

export async function login(ctx, realm, { email, password }) {
  const acct = await ctx.store.findOne(coll(realm), { email });
  const ok = await bcrypt.compare(password, acct?.passwordHash || DUMMY);
  if (!acct || !ok) throw unauthorized('invalid_credentials');
  if (acct.status === 'pending') throw forbidden('email_not_verified');
  if (acct.status === 'banned') throw forbidden('banned');
  if (acct.status !== 'active') throw forbidden('disabled');
  return acct.id;
}

export async function forgot(ctx, realm, email) {
  const acct = await ctx.store.findOne(coll(realm), { email });
  if (!acct || acct.status !== 'active') return; // same answer either way
  const code = await issueOtp(ctx, email, `reset:${realm}`).catch((e) => {
    if (e.status === 429) return null;
    throw e;
  });
  if (code) await ctx.mailer.send({ to: email, subject: 'Autorado password reset code', text: `Your reset code is ${code}. It works for 10 minutes. If you did not ask for it, ignore this mail.` });
}

export async function reset(ctx, realm, { email, code, password }) {
  const acct = await ctx.store.findOne(coll(realm), { email });
  if (!acct || acct.status !== 'active') throw new HttpError(400, 'code_invalid_or_expired');
  await checkOtp(ctx, email, `reset:${realm}`, code);
  await ctx.store.update(coll(realm), { id: acct.id }, { passwordHash: await hashPw(ctx, password) });
  await revokeAll(ctx.store, realm, acct.id); // every device signs in again
}

// Signed-in user changes their own password. Other devices are signed out by the caller.
export async function changePassword(ctx, user, current, next) {
  const acct = await ctx.store.findOne('users', { id: user.id });
  if (!(await bcrypt.compare(current, acct.passwordHash))) throw new HttpError(400, 'wrong_password');
  if (current === next) throw new HttpError(400, 'same_password');
  await ctx.store.update('users', { id: user.id }, { passwordHash: await hashPw(ctx, next) });
  await logEvent(ctx.store, { userId: user.id, action: 'security.password', summary: 'Password changed by the user', by: userBy(user) });
}

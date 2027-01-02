// The account history: who did what to an account and when. One collection, `audit`:
// { at, userId (the account it is about, or null), action, kind, summary, by: {kind: admin|user|system, id, email}, adminId (old rows) }.
// Events that come from the calendar (a trial or paid time that ended) are not stored: they are worked out from the dates when read.
const KINDS = ['account', 'access', 'security', 'store', 'settings'];
const kindOf = (action) => (action.startsWith('access.') ? 'access' : action.startsWith('store.') ? 'store' : /password|logout|signin/.test(action) ? 'security' : /^(defaults|worker|role|admin)\./.test(action) ? 'settings' : 'account');
export const KIND_NAMES = { account: 'Account', access: 'Access and time', security: 'Password and sign-out', store: 'Store and keys', settings: 'Settings and admins' };
export { KINDS };

// Old rows (before summaries) get a readable line from their action code.
const OLD = { 'user.create': 'Account created', 'user.update': 'Account changed', 'user.logout': 'Signed out on every device', 'claim.approve': 'Store request approved', 'claim.reject': 'Store request rejected', 'defaults.update': 'New account defaults changed', 'worker.on': 'Engine switched on', 'worker.off': 'Engine switched off' };

export async function logEvent(store, { userId = null, action, summary, by = { kind: 'system' } }) {
  try {
    return await store.insert('audit', { at: new Date(), userId, action, kind: kindOf(action), summary, by, ...(by.kind === 'admin' ? { adminId: by.id } : {}), target: userId });
  } catch (e) {
    console.error('[accountLog] could not write:', e?.message || e); // a log write never breaks the action it records
    return null;
  }
}
export const adminBy = (req) => ({ kind: 'admin', id: req.admin.id, email: req.admin.email });
export const userBy = (u) => ({ kind: 'user', id: u.id, email: u.email });

const DAY = 86_400_000;
const permanent = (d) => d && new Date(d).getFullYear() >= 2090;
// Calendar events for one account.
export function derivedEvents(u) {
  const out = [];
  const now = Date.now();
  const sub = u.subscriptionEndsAt ? new Date(u.subscriptionEndsAt) : null;
  const trial = u.trialEndsAt ? new Date(u.trialEndsAt) : null;
  const ev = (at, action, summary) => out.push({ id: `d:${u.id}:${action}`, at, userId: u.id, userEmail: u.email, action, kind: 'access', summary, by: { kind: 'system' }, derived: true });
  if (trial && trial.getTime() < now) ev(trial, 'access.trial.ended', 'Free trial ended');
  if (sub && !permanent(sub) && sub.getTime() < now) ev(sub, 'access.paid.ended', 'Paid time ended');
  return out;
}

const shape = (e, mail) => ({
  id: e.id, at: e.at, userId: e.userId ?? null, userEmail: e.userId ? mail.get(e.userId) || null : null, action: e.action, kind: e.kind || kindOf(e.action),
  summary: e.summary || OLD[e.action] || e.action, by: e.by || (e.adminId ? { kind: 'admin', id: e.adminId } : { kind: 'system' }), derived: false,
});

async function mailMap(store, rows) {
  const ids = [...new Set(rows.map((e) => e.userId).filter(Boolean))];
  return new Map((await store.find('users', { id: { $in: ids } }, { limit: 5000 })).map((u) => [u.id, u.email]));
}
async function adminMails(store, events) {
  const ids = [...new Set(events.map((e) => e.by?.kind === 'admin' && !e.by.email ? e.by.id : null).filter(Boolean))];
  if (!ids.length) return;
  const m = new Map((await store.find('admins', { id: { $in: ids } }, { limit: 500 })).map((a) => [a.id, a.email]));
  for (const e of events) if (e.by?.kind === 'admin' && !e.by.email) e.by = { ...e.by, email: m.get(e.by.id) || null };
}

// One account's history, newest first.
export async function accountHistory(store, user) {
  const rows = (await store.find('audit', { userId: user.id }, { sort: { at: -1 }, limit: 500 }))
    .concat((await store.find('audit', { target: user.id, userId: null }, { limit: 200 }).catch(() => [])));
  const mail = new Map([[user.id, user.email]]);
  const events = [...new Map(rows.map((e) => [e.id, shape(e, mail)])).values(), ...derivedEvents(user)];
  await adminMails(store, events);
  return events.sort((a, b) => new Date(b.at) - new Date(a.at));
}

// The global log: filters q (text in summary, account, admin), kind, userId, page and size.
export async function listActivity(store, q = {}) {
  const rows = await store.find('audit', {}, { sort: { at: -1 }, limit: 3000 });
  const users = await store.find('users', {}, { limit: 5000 });
  const mail = new Map(users.map((u) => [u.id, u.email]));
  const events = rows.map((e) => shape(e, mail));
  for (const u of users) if (u.status !== 'pending') events.push(...derivedEvents(u));
  await adminMails(store, events);
  const text = String(q.q || '').trim().toLowerCase();
  const kind = KINDS.includes(q.kind) ? q.kind : null;
  const list = events
    .filter((e) => (!kind || e.kind === kind) && (!q.userId || e.userId === q.userId) && (!text || `${e.summary} ${e.userEmail || ''} ${e.by?.email || ''}`.toLowerCase().includes(text)))
    .sort((a, b) => new Date(b.at) - new Date(a.at));
  const size = Math.min(100, Math.max(5, Number(q.size) || 25));
  const page = Math.max(1, Number(q.page) || 1);
  return { total: list.length, page, size, events: list.slice((page - 1) * size, page * size) };
}

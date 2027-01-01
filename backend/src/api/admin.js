// /api/admin : the admin area. Every route needs a permission; sections can be switched off per admin account.
import { ALL_GAMES } from '../services/games.js';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { bad, email, notFound, password, str, forbidden, unauthorized, conflict } from '../lib/http.js';
import { requireRealm, revokeAll } from '../lib/session.js';
import { accountHistory, adminBy, listActivity, logEvent } from '../services/accountLog.js';
import { loadAdminAccess, PERMISSIONS, SECTIONS } from '../services/rbac.js';
import { adminUserRow, publicAdmin } from './present.js';
import { accessState, getDefaults, saveDefaults } from '../services/defaults.js';
import { approveClaim, rejectClaim, credentialStatus } from '../services/stores.js';
import { listLimitEvents } from '../services/limits.js';
import { botStatus } from '../services/activity.js';
import { getKillSwitch, setKillSwitch } from '../worker/index.js';
import { catalog, loadSettings } from '../services/botSettings.js';
import { DuplicateKeyError } from '../store/schema.js';

const date = (v) => {
  if (v === null) return null;
  const d = new Date(v);
  if (typeof v !== 'string' || Number.isNaN(d.getTime())) throw bad('invalid_date');
  return d;
};
function permissions(v) {
  if (!v || typeof v !== 'object') throw bad('invalid_permissions');
  const out = {};
  for (const k of ['boost', 'items', 'topups', 'importer']) out[k] = v[k] === true;
    if (v.importerPerDay !== undefined) { const n = Number(v.importerPerDay); if (!Number.isInteger(n) || n < 1 || n > 1000) throw bad('invalid_permissions'); out.importerPerDay = n; }
  const list = (a) => { if (!Array.isArray(a) || a.length > 400) throw bad('invalid_permissions'); return a.map((g) => str(g, 'game', { max: 40 })); };
  out.games = list(v.games);
  for (const k of ['gamesBoost', 'gamesItems', 'gamesTopups', 'gamesImporter']) if (v[k] !== undefined) out[k] = list(v[k]);
  return out;
}
const permList = (v) => {
  if (!Array.isArray(v) || !v.every((p) => p === '*' || PERMISSIONS.includes(p))) throw bad('invalid_permissions');
  return v;
};
const sectionList = (v) => {
  if (v === null || v === undefined) return null;
  if (!Array.isArray(v) || !v.every((s) => SECTIONS.includes(s))) throw bad('invalid_sections');
  return v;
};

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : 'none');
const endText = (d) => (!d ? 'cleared' : new Date(d).getFullYear() >= 2090 ? 'permanent' : day(d));
const AREA_NAMES = { boost: 'Boost', items: 'Items', topups: 'Top-ups', importer: 'Importer' };
// What an admin change did, as readable lines [action, text].
function changeLines(before, set) {
  const out = [];
  if (set.status && set.status !== before.status) out.push(set.status === 'banned' ? ['account.disabled', 'Account disabled (signed out everywhere)'] : ['account.enabled', 'Account enabled']);
  if (set.trialEndsAt !== undefined && String(set.trialEndsAt) !== String(before.trialEndsAt ?? null)) out.push(['access.trial', `Trial end changed from ${endText(before.trialEndsAt)} to ${endText(set.trialEndsAt)}`]);
  if (set.subscriptionEndsAt !== undefined && String(set.subscriptionEndsAt) !== String(before.subscriptionEndsAt ?? null)) out.push(['access.paid', `Paid time changed from ${endText(before.subscriptionEndsAt)} to ${endText(set.subscriptionEndsAt)}`]);
  if (set.permissions) {
    const a = before.permissions || {}; const b = set.permissions;
    const parts = Object.entries(AREA_NAMES).flatMap(([k, n]) => (!!a[k] !== !!b[k] ? [`${n} ${b[k] ? 'on' : 'off'}`] : []));
    if (Object.keys(b).some((k) => /^games/.test(k) && JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k]))) parts.push('game lists changed');
    if (parts.length) out.push(['access.permissions', `Permissions changed: ${parts.join(', ')}`]);
  }
  if (set.note !== undefined && set.note !== (before.note || '')) out.push(['account.note', 'Note changed']);
  if (set.passwordHash) out.push(['security.password', 'Password set by admin (signed out everywhere)']);
  if (!out.length) out.push(['account.update', 'Saved with no change']);
  return out;
}

export function adminRouter(ctx) {
  const r = Router();
  const { store, cfg } = ctx;
  const signedIn = requireRealm(ctx, 'admin');
  const need = (perm) => [signedIn, async (req, _res, next) => {
    const { permissions: p } = await loadAdminAccess(store, req.admin);
    if (!p.includes(perm)) throw forbidden('missing_permission');
    next();
  }];
  // Every admin action is written to the account log with a readable line and who did it. userId = the account it is about (or null).
  const audit = (req, action, summary, userId = null) => logEvent(store, { userId, action, summary, by: adminBy(req) });

  r.get('/meta', signedIn, (_req, res) => res.json({ permissions: PERMISSIONS, sections: SECTIONS }));

  // The boost engine: global kill switch. "started" = the server was started with WORKER=on and ELDORADO_MODE=real.
  const workerInfo = async () => ({ ...(await getKillSwitch(store)), started: !!ctx.worker, lastTickAt: ctx.worker?.status.lastTickAt ?? null, active: ctx.worker?.status.active ?? 0 });
  r.get('/worker', ...need('settings.read'), async (_req, res) => res.json(await workerInfo()));
  r.put('/worker', ...need('settings.write'), async (req, res) => {
    if (typeof req.body.enabled !== 'boolean') throw bad('invalid_value');
    await setKillSwitch(store, req.body.enabled);
    await audit(req, req.body.enabled ? 'worker.on' : 'worker.off', req.body.enabled ? 'Engine switched on (all bots may run)' : 'Engine switched off (every bot stopped)');
    res.json(await workerInfo());
  });

  // Which bots an account has on: boost (userSettings.mode), items and top-ups (their own saved mode). The importer has no on/off, it just works through its queue.
  const botModes = async (userId) => {
    const [row, items] = await Promise.all([store.findOne('userSettings', { userId }), store.findOne('itemData', { userId })]);
    const d = items?.data || {};
    return { boost: row?.value?.mode === 'live' ? 'live' : 'off', items: d.itemPricing?.mode === 'live' ? 'live' : 'off', topups: d.topupPricing?.mode === 'live' ? 'live' : 'off' };
  };
  // Every account (not pending): which bots it has on, whether it may use them, and how its bots did today. The page filters, so nothing is hidden here.
  // Accounts with every bot off skip the costly log reads.
  // Boost timing trace (BOOST_TRACE=on). Read only: numbers and short ids, nothing secret.
  r.get('/trace', ...need('settings.read'), (_req, res) => res.json(ctx.trace?.snapshot?.() || { enabled: false }));
  r.get('/trace/download', ...need('settings.read'), (_req, res) => {
    res.set('Content-Type', 'text/plain; charset=utf-8').set('Content-Disposition', 'attachment; filename="boost-trace.jsonl"').send(ctx.trace?.text?.() || '');
  });

  r.get('/bots', ...need('users.read'), async (_req, res) => {
    const users = (await store.find('users', {}, { limit: 5000 })).filter((u) => u.status !== 'pending');
    const day = new Date(Date.now() - 864e5);
    const out = [];
    for (const u of users) {
      const modes = await botModes(u.id);
      const live = Object.values(modes).includes('live');
      const [st, cred, limits] = await Promise.all([store.findOne('stores', { ownerUserId: u.id }), store.findOne('credentials', { userId: u.id }), store.count('limitEvents', { userId: u.id, at: { $gte: day } })]);
      const b = live ? await botStatus(store, u.id) : { lastCheckAt: null, backoffUntil: null, today: { offers: 0, errors: 0 }, waitingChats: 0 };
      const row = adminUserRow(u);
      out.push({ id: u.id, email: u.email, blocked: u.status === 'banned', access: row.access, allowed: { boost: !!u.permissions?.boost, items: !!u.permissions?.items, topups: !!u.permissions?.topups }, bots: modes, store: st?.name || null, keys: cred?.status || 'none', lastCheckAt: b.lastCheckAt, backoffUntil: b.backoffUntil, offersToday: b.today.offers, errorsToday: b.today.errors, limits24h: limits, waitingChats: b.waitingChats });
    }
    res.json({ bots: out.sort((a, b) => (b.limits24h - a.limits24h) || (b.errorsToday - a.errorsToday) || a.email.localeCompare(b.email)) });
  });

  // Numbers for the overview page.
  r.get('/stats', ...need('users.read'), async (_req, res) => {
    const users = (await store.find('users', {}, { limit: 5000 })).filter((u) => u.status !== 'pending');
    const by = { trial: 0, subscribed: 0, expired: 0 };
    for (const u of users) by[accessState(u)] += 1;
    const live = (await store.find('userSettings', {}, { limit: 5000 })).filter((x) => x.value?.mode === 'live').length;
    const since = new Date(Date.now() - 864e5);
    const limits = await store.count('limitEvents', { at: { $gte: since } });
    res.json({ users: users.length, banned: users.filter((u) => u.status === 'banned').length, ...by, live, limits24h: limits });
  });

  // Games the admin can allow (id + name only).
  r.get('/games', signedIn, (_req, res) => res.json({ games: ALL_GAMES }));

  // ----- users
  r.get('/users', ...need('users.read'), async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const stores = new Map((await store.find('stores', {}, { limit: 5000 })).map((s) => [s.ownerUserId, s.name]));
    const rows = (await store.find('users', {}, { sort: { createdAt: -1 }, limit: 5000 }))
      .filter((u) => !q || u.email.includes(q) || String(stores.get(u.id) || '').toLowerCase().includes(q));
    res.json({ users: rows.map((u) => ({ ...adminUserRow(u), store: stores.get(u.id) || null })) });
  });
  // Admin adds an account by hand: active at once (no email code), with the given permissions and dates.
  r.post('/users', ...need('users.write'), async (req, res) => {
    const b = req.body;
    const d = await getDefaults(store, cfg);
    const mail = email(b.email);
    if (await store.findOne('users', { email: mail })) throw conflict('user_exists');
    const user = await store.insert('users', {
      email: mail, passwordHash: await bcrypt.hash(password(b.password), cfg.bcryptRounds), language: ['ar', 'en'].includes(b.language) ? b.language : 'en',
      status: 'active', verifiedAt: new Date(), createdAt: new Date(),
      permissions: b.permissions !== undefined ? permissions(b.permissions) : structuredClone(d.permissions),
      trialEndsAt: b.trialEndsAt !== undefined ? date(b.trialEndsAt) : new Date(Date.now() + d.trialDays * 86400000),
      subscriptionEndsAt: b.subscriptionEndsAt !== undefined ? date(b.subscriptionEndsAt) : null,
    });
    await audit(req, 'account.created', `Account created by admin. ${user.trialEndsAt ? 'Trial until ' + day(user.trialEndsAt) + '.' : ''}${user.subscriptionEndsAt ? ' Paid until ' + day(user.subscriptionEndsAt) + '.' : ''}`.trim(), user.id);
    res.status(201).json({ user: adminUserRow(user) });
  });
  r.get('/users/:id', ...need('users.read'), async (req, res) => {
    const u = await store.findOne('users', { id: req.params.id });
    if (!u) throw notFound();
    const { settings } = await loadSettings(store, u.id);
    res.json({ user: adminUserRow(u), setup: await credentialStatus(store, u), bots: await botModes(u.id), bot: { mode: settings.mode, games: Object.values(settings.games || {}).filter((g) => g.enabled).map((g) => g.name) } });
  });
  r.patch('/users/:id', ...need('users.write'), async (req, res) => {
    const u = await store.findOne('users', { id: req.params.id });
    if (!u) throw notFound();
    const set = {};
    const b = req.body;
    if (b.status !== undefined) {
      if (!['active', 'banned'].includes(b.status) || u.status === 'pending') throw bad('invalid_status');
      set.status = b.status;
    }
    if (b.language !== undefined) set.language = ['ar', 'en'].includes(b.language) ? b.language : (() => { throw bad('invalid_language'); })();
    if (b.note !== undefined) set.note = typeof b.note === 'string' && b.note.length <= 300 ? b.note.trim() : (() => { throw bad('invalid_note'); })();
    if (b.password !== undefined) set.passwordHash = await bcrypt.hash(password(b.password), cfg.bcryptRounds);
    if (b.permissions !== undefined) set.permissions = permissions(b.permissions);
    if (b.trialEndsAt !== undefined) set.trialEndsAt = date(b.trialEndsAt);
    if (b.subscriptionEndsAt !== undefined) set.subscriptionEndsAt = date(b.subscriptionEndsAt);
    await store.update('users', { id: u.id }, set);
    if (set.status === 'banned' || set.passwordHash) await revokeAll(store, 'user', u.id);
    for (const [action, text] of changeLines(u, set)) await audit(req, action, text, u.id);
    res.json({ user: adminUserRow(await store.findOne('users', { id: u.id })) });
  });

  // Sign the account out on every device.
  r.post('/users/:id/logout', ...need('users.write'), async (req, res) => {
    const u = await store.findOne('users', { id: req.params.id });
    if (!u) throw notFound();
    await revokeAll(store, 'user', u.id);
    await audit(req, 'security.logout', 'Signed out on every device by admin', u.id);
    res.json({ ok: true });
  });

  // The history of one account, and the log of everything.
  r.get('/users/:id/history', ...need('users.read'), async (req, res) => {
    const u = await store.findOne('users', { id: req.params.id });
    if (!u) throw notFound();
    res.json({ events: await accountHistory(store, u) });
  });
  r.get('/activity', ...need('users.read'), async (req, res) => res.json(await listActivity(store, req.query)));

  // ----- defaults for new accounts
  r.get('/defaults', ...need('settings.read'), async (_req, res) => res.json({ defaults: await getDefaults(store, cfg) }));
  r.put('/defaults', ...need('settings.write'), async (req, res) => {
    const trialDays = Number(req.body.trialDays);
    if (!Number.isInteger(trialDays) || trialDays < 0 || trialDays > 365) throw bad('invalid_trial_days');
    await saveDefaults(store, { trialDays, permissions: permissions(req.body.permissions) });
    await audit(req, 'defaults.update', `New account defaults changed (trial ${trialDays} days)`);
    res.json({ defaults: await getDefaults(store, cfg) });
  });

  // ----- stores and approvals
  r.get('/stores', ...need('stores.read'), async (_req, res) => {
    const stores = await store.find('stores', {}, { sort: { createdAt: -1 }, limit: 500 });
    const users = await store.find('users', { id: { $in: stores.map((s) => s.ownerUserId) } });
    const mail = new Map(users.map((u) => [u.id, u.email]));
    res.json({ stores: stores.map((s) => ({ id: s.id, name: s.name, ownerUserId: s.ownerUserId, ownerEmail: mail.get(s.ownerUserId) || null })) });
  });
  r.get('/store-claims', ...need('stores.read'), async (req, res) => {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    const claims = await store.find('storeClaims', { status }, { sort: { createdAt: -1 }, limit: 200 });
    const ids = [...new Set(claims.flatMap((c) => [c.userId, c.ownerUserId].filter(Boolean)))];
    const mail = new Map((await store.find('users', { id: { $in: ids } })).map((u) => [u.id, u.email]));
    res.json({
      claims: claims.map((c) => ({
        id: c.id, status: c.status, kind: c.kind, storeName: c.storeName, currentStoreName: c.currentStoreName,
        userId: c.userId, userEmail: mail.get(c.userId) || null, ownerEmail: mail.get(c.ownerUserId) || null, createdAt: c.createdAt,
      })),
    });
  });
  r.post('/store-claims/:id/approve', ...need('stores.approve'), async (req, res) => {
    const claim = await store.findOne('storeClaims', { id: req.params.id });
    const out = await approveClaim(store, req.params.id, req.admin.id);
    await audit(req, 'store.claim.approve', `Store request approved: ${claim?.storeName || ''}`.trim(), claim?.userId || null);
    res.json({ ok: true, ...out });
  });
  r.post('/store-claims/:id/reject', ...need('stores.approve'), async (req, res) => {
    const claim = await store.findOne('storeClaims', { id: req.params.id });
    await rejectClaim(store, req.params.id, req.admin.id);
    await audit(req, 'store.claim.reject', `Store request rejected: ${claim?.storeName || ''}`.trim(), claim?.userId || null);
    res.json({ ok: true });
  });

  // ----- limits
  r.get('/limits', ...need('limits.read'), async (req, res) => {
    const filter = typeof req.query.userId === 'string' ? { userId: req.query.userId } : {};
    res.json({ events: await listLimitEvents(store, filter, 200) });
  });

  // ----- roles and admin accounts
  r.get('/roles', ...need('admins.manage'), async (_req, res) => res.json({ roles: await store.find('roles', {}, { sort: { name: 1 } }) }));
  r.post('/roles', ...need('admins.manage'), async (req, res) => {
    try {
      const role = await store.insert('roles', { name: str(req.body.name, 'name', { max: 60 }), permissions: permList(req.body.permissions), createdAt: new Date() });
      await audit(req, 'role.create', `Role created: ${role.name}`);
      res.status(201).json({ role });
    } catch (e) {
      if (e instanceof DuplicateKeyError) throw conflict('role_exists');
      throw e;
    }
  });
  r.patch('/roles/:id', ...need('admins.manage'), async (req, res) => {
    const role = await store.findOne('roles', { id: req.params.id });
    if (!role) throw notFound();
    const set = {};
    if (req.body.permissions !== undefined) set.permissions = permList(req.body.permissions);
    if (req.body.name !== undefined) set.name = str(req.body.name, 'name', { max: 60 });
    await store.update('roles', { id: role.id }, set);
    await audit(req, 'role.update', `Role changed: ${role.name}`);
    res.json({ role: await store.findOne('roles', { id: role.id }) });
  });

  r.get('/admins', ...need('admins.manage'), async (_req, res) => {
    const admins = await store.find('admins', {}, { sort: { createdAt: 1 } });
    res.json({ admins: await Promise.all(admins.map((a) => publicAdmin(store, a).then((p) => ({ ...p, status: a.status })))) });
  });
  r.post('/admins', ...need('admins.manage'), async (req, res) => {
    const role = await store.findOne('roles', { id: str(req.body.roleId, 'roleId') });
    if (!role) throw bad('invalid_role');
    try {
      const a = await store.insert('admins', {
        email: email(req.body.email), passwordHash: await bcrypt.hash(password(req.body.password), cfg.bcryptRounds),
        roleId: role.id, sections: sectionList(req.body.sections), status: 'active', createdAt: new Date(),
      });
      await audit(req, 'admin.create', `Admin account added: ${a.email} (role ${role.name})`);
      res.status(201).json({ admin: await publicAdmin(store, a) });
    } catch (e) {
      if (e instanceof DuplicateKeyError) throw conflict('admin_exists');
      throw e;
    }
  });
  r.patch('/admins/:id', ...need('admins.manage'), async (req, res) => {
    const a = await store.findOne('admins', { id: req.params.id });
    if (!a) throw notFound();
    const set = {};
    if (req.body.roleId !== undefined) {
      if (!(await store.findOne('roles', { id: req.body.roleId }))) throw bad('invalid_role');
      set.roleId = req.body.roleId;
    }
    if (req.body.sections !== undefined) set.sections = sectionList(req.body.sections);
    if (req.body.status !== undefined) {
      if (!['active', 'disabled'].includes(req.body.status)) throw bad('invalid_status');
      if (a.id === req.admin.id && req.body.status !== 'active') throw bad('cannot_disable_self');
      set.status = req.body.status;
    }
    await store.update('admins', { id: a.id }, set);
    if (set.status === 'disabled') await revokeAll(store, 'admin', a.id);
    await audit(req, 'admin.update', `Admin account changed: ${a.email}`);
    res.json({ admin: await publicAdmin(store, await store.findOne('admins', { id: a.id })) });
  });
  return r;
}

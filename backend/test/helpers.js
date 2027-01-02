import bcrypt from 'bcryptjs';
import { loadConfig } from '../src/config.js';
import { createMemoryStore } from '../src/store/memory.js';
import { createEldorado } from '../src/eldorado/storeName.js';
import { loadKeyRing } from '../src/lib/secrets.js';
import { createNotifier } from '../src/lib/notify.js';
import { createApp } from '../src/app.js';

import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
process.env.UPLOAD_DIR ||= fs.mkdtempSync(path.join(os.tmpdir(), 'autorado-up-')); // tests never write into backend/uploads

export async function startApp(env = {}, { fetch: fetchImpl } = {}) {
  const cfg = loadConfig({ BCRYPT_ROUNDS: '4', AUTH_RATE_MAX: '1000', ELDORADO_MODE: 'fake', ...env });
  const store = createMemoryStore();
  const mails = [];
  const mailer = { async send(m) { mails.push(m); } };
  const ctx = { cfg, store, mailer, eldorado: createEldorado(cfg), ring: loadKeyRing(cfg), notifier: createNotifier(cfg, fetchImpl) };
  const server = createApp(ctx).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    ctx, store, mails, base, cfg,
    lastCode: () => mails.at(-1).text.match(/\b(\d{6})\b/)[1],
    close: () => new Promise((r) => server.close(r)),
    client: () => makeClient(base),
  };
}

// A tiny browser: keeps cookies, sends the CSRF header.
function makeClient(base) {
  const jar = new Map();
  const call = async (method, path, body, { csrf = true } = {}) => {
    const headers = { 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (csrf) headers['x-requested-with'] = 'autorado';
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split('; ');
      const [k, v] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
      if (v === '' || attrs.some((a) => a.toLowerCase().startsWith('expires=thu, 01 jan 1970'))) jar.delete(k);
      else jar.set(k, v);
    }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  };
  return { get: (p) => call('GET', p), post: (p, b = {}, o) => call('POST', p, b, o), patch: (p, b) => call('PATCH', p, b), put: (p, b) => call('PUT', p, b), del: (p) => call('DELETE', p), jar };
}

export async function registerUser(app, email = 'u@example.com', password = 'password123') {
  const c = app.client();
  await c.post('/api/auth/register', { email, password });
  const v = await c.post('/api/auth/register/verify', { email, code: app.lastCode() });
  return { c, user: v.body.user, email, password };
}

export async function seedAdmin(app, { email = 'admin@example.com', password = 'adminpass123', permissions = ['*'], sections = null, roleName = 'Owner' } = {}) {
  let role = await app.store.findOne('roles', { name: roleName });
  if (!role) role = await app.store.insert('roles', { name: roleName, permissions });
  await app.store.insert('admins', { email, passwordHash: await bcrypt.hash(password, 4), roleId: role.id, sections, status: 'active' });
  const c = app.client();
  const r = await c.post('/api/admin/auth/login', { email, password });
  return { c, email, password, login: r };
}

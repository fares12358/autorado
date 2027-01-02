// Chat pictures sent after an offer: one main picture and, if wanted, one per request type. PNG, JPG or WebP, up to 1.5 MB.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bad } from '../lib/http.js';

export const MAX_BYTES = 1_500_000;
// "global" (main picture) or "<gameId>:<request type key>". The key is the type's id (digits) or, for Net Wins, the word the settings use (netwins).
const KEY = /^(global|\d{1,6}:(\d{1,6}|[A-Za-z][A-Za-z0-9_-]{0,30}))$/;
const kind = (b) => (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png'
  : b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
  : b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null);

export const checkKey = (k) => { if (!KEY.test(k)) throw bad('invalid_image_key'); return k; };

// Files live in UPLOAD_DIR (default backend/uploads, a Docker volume on the server); MongoDB keeps only the reference (file name, type, size).
// One folder per user, random server-made file names (the browser's name is never used), type read from the real bytes.
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
export const uploadDir = () => process.env.UPLOAD_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'uploads');
const safe = (s) => String(s).replace(/[^\w-]/g, '');
const fileName = (userId, mime) => `${safe(userId)}/${crypto.randomBytes(16).toString('hex')}.${EXT[mime]}`;
const full = (name) => { const [u, f] = String(name).split('/'); return path.join(uploadDir(), 'chat', safe(u), path.basename(f || '')); };
const unlink = (name) => name && fs.unlink(full(name)).catch(() => {});
const write = async (name, b) => { await fs.mkdir(path.dirname(full(name)), { recursive: true }); await fs.writeFile(full(name), b, { mode: 0o640 }); };

export async function listImages(store, userId) {
  const rows = await store.find('chatImages', { userId });
  return Object.fromEntries(rows.map((r) => [r.key, { mime: r.mime, size: r.size || (r.data ? Buffer.from(r.data, 'base64').length : 0) }]));
}
export async function saveImage(store, userId, key, dataB64) {
  checkKey(key);
  const b = Buffer.from(String(dataB64 || ''), 'base64');
  if (!b.length) throw bad('invalid_image');
  if (b.length > MAX_BYTES) throw bad('image_too_big');
  const mime = kind(b); // the real bytes decide, not what the browser says
  if (!mime) throw bad('invalid_image');
  const file = fileName(userId, mime);
  await write(file, b);
  const old = await store.findOne('chatImages', { userId, key });
  if (old) { await store.update('chatImages', { id: old.id }, { mime, size: b.length, file, data: null }); await unlink(old.file); }
  else await store.insert('chatImages', { userId, key, mime, size: b.length, file });
  return { mime, size: b.length };
}
async function moveToFile(store, row) {
  const b = Buffer.from(row.data, 'base64'); const file = fileName(row.userId, row.mime);
  await write(file, b);
  await store.update('chatImages', { id: row.id }, { file, size: b.length, data: null });
  row.file = file; row.data = null;
}
// { mime, bytes } or null. A row that still holds the picture inside the database is moved to a file the first time it is read.
export async function readImageFile(store, userId, key) {
  const row = await store.findOne('chatImages', { userId, key: checkKey(key) });
  if (!row) return null;
  if (!row.file && row.data) await moveToFile(store, row);
  if (!row.file) return null;
  try { return { mime: row.mime, bytes: await fs.readFile(full(row.file)) }; } catch { return null; }
}
// At start-up: move every picture still stored in the database to a file, and delete files no row points to.
export async function migrateChatImages(store) {
  const rows = await store.find('chatImages', {});
  let moved = 0;
  for (const r of rows.filter((x) => x.data && !x.file)) { await moveToFile(store, r); moved++; }
  const used = new Set(rows.map((r) => r.file).filter(Boolean)); let orphans = 0;
  const root = path.join(uploadDir(), 'chat');
  for (const u of await fs.readdir(root).catch(() => [])) {
    for (const f of await fs.readdir(path.join(root, u)).catch(() => [])) if (!used.has(`${u}/${f}`)) { await fs.unlink(path.join(root, u, f)).catch(() => {}); orphans++; }
  }
  return { moved, orphans };
}
export async function removeImage(store, userId, key) {
  const old = await store.findOne('chatImages', { userId, key: checkKey(key) });
  if (old) { await store.delete('chatImages', { id: old.id }); await unlink(old.file); }
}

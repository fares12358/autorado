// Chat pictures sent after an offer: one main picture and, if wanted, one per request type. PNG, JPG or WebP, up to 1.5 MB.
import { bad } from '../lib/http.js';

export const MAX_BYTES = 1_500_000;
const KEY = /^(global|\d{1,6}:\d{1,6})$/;
const kind = (b) => (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png'
  : b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
  : b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null);

export const checkKey = (k) => { if (!KEY.test(k)) throw bad('invalid_image_key'); return k; };

export async function listImages(store, userId) {
  const rows = await store.find('chatImages', { userId });
  return Object.fromEntries(rows.map((r) => [r.key, { mime: r.mime, size: Buffer.from(r.data, 'base64').length }]));
}
export async function saveImage(store, userId, key, dataB64) {
  checkKey(key);
  const b = Buffer.from(String(dataB64 || ''), 'base64');
  if (!b.length) throw bad('invalid_image');
  if (b.length > MAX_BYTES) throw bad('image_too_big');
  const mime = kind(b); // the real bytes decide, not what the browser says
  if (!mime) throw bad('invalid_image');
  const old = await store.findOne('chatImages', { userId, key });
  if (old) await store.update('chatImages', { id: old.id }, { mime, data: b.toString('base64') });
  else await store.insert('chatImages', { userId, key, mime, data: b.toString('base64') });
  return { mime, size: b.length };
}
export async function readImage(store, userId, key) { return store.findOne('chatImages', { userId, key: checkKey(key) }); }
export async function removeImage(store, userId, key) {
  const old = await store.findOne('chatImages', { userId, key: checkKey(key) });
  if (old) await store.delete('chatImages', { id: old.id });
}

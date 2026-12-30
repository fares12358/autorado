// Envelope encryption for Eldorado credentials.
// A random data key per record encrypts the secret (AES-256-GCM); the master key wraps the data key.
// Rotating the master key means re-wrapping data keys only (add a new version to the key ring).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const b64 = (b) => b.toString('base64');
const un64 = (s) => Buffer.from(s, 'base64');

function seal(key, plain) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return { iv: b64(iv), tag: b64(c.getAuthTag()), ct: b64(ct) };
}
function open(key, box) {
  const d = createDecipheriv('aes-256-gcm', key, un64(box.iv));
  d.setAuthTag(un64(box.tag));
  return Buffer.concat([d.update(un64(box.ct)), d.final()]);
}

// keyRing: { current: 1, keys: { 1: Buffer(32) } }
export function loadKeyRing({ credentialsKey, credentialsKeyFile }) {
  const raw = credentialsKeyFile ? readFileSync(credentialsKeyFile, 'utf8').trim() : credentialsKey;
  const key = un64(raw);
  if (key.length !== 32) throw new Error('Credentials key must be 32 bytes (base64)');
  return { current: 1, keys: { 1: key } };
}

export function encryptJson(ring, obj) {
  const dataKey = randomBytes(32);
  const body = seal(dataKey, Buffer.from(JSON.stringify(obj), 'utf8'));
  const wrapped = seal(ring.keys[ring.current], dataKey);
  return { kv: ring.current, wrapped, body };
}

export function decryptJson(ring, rec) {
  const master = ring.keys[rec.kv];
  if (!master) throw new Error('Unknown key version');
  const dataKey = open(master, rec.wrapped);
  return JSON.parse(open(dataKey, rec.body).toString('utf8'));
}

// READ-ONLY check: which Eldorado answer gives the seller's store name when we only have the seller token?
// (Result on a real account, 2026-12-30: the token has no name; GET /api/users/me `username` is the store name.)
//   1. POST /api/authentication/seller/token  (the same call the bot makes)
//   2. looks at the NAMES of the fields inside the token (and shows the value only of name-like fields)
//   3. GET /api/users/me with the Bearer token (no cookie): status and field names only, plus the username value
// Nothing is created, changed or sent. Your keys are typed here (the secret is hidden), never stored, never printed.
//
// Run from the backend folder:   node scripts/eldorado-store-name-check.js
// (for a server/CI run you may set ELDORADO_CLIENT_ID and ELDORADO_CLIENT_SECRET instead of typing them)
import readline from 'node:readline';
import { createEldoradoClient, EldoradoError } from '../src/eldorado/client.js';
import { claimsOf, storeNameFromClaims, storeNameFromProfile } from '../src/eldorado/storeName.js';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
let muted = false;
const write = rl._writeToOutput?.bind(rl);
if (write) rl._writeToOutput = (s) => { if (!muted) write(s); };
const ask = (q, hidden) => new Promise((res) => { process.stdout.write(q); muted = !!(hidden && process.stdin.isTTY); rl.question('', (a) => { if (muted) process.stdout.write('\n'); muted = false; res(a.trim()); }); });

const clientId = process.env.ELDORADO_CLIENT_ID || (await ask('Client ID: '));
const clientSecret = process.env.ELDORADO_CLIENT_SECRET || (await ask('Client secret (hidden): ', true));
rl.close();
if (!clientId || !clientSecret) { console.error('Client ID and secret are required.'); process.exit(1); }

const events = [];
const api = createEldoradoClient({ base: process.env.ELDORADO_BASE || undefined, onLimit: (e) => events.push(e) });
const line = (ok, text) => console.log(`  [${ok ? 'OK ' : '-- '}] ${text}`);
const shapeOf = (v) => (v && typeof v === 'object' ? Object.keys(v).map((k) => `${k}:${Array.isArray(v[k]) ? 'array' : typeof v[k]}`).join(', ') : typeof v);
const NAMELIKE = /name|user|login|seller/i;

try {
  console.log('\n1. token');
  const t0 = Date.now();
  const { accessToken, expiresInS } = await api.getToken({ clientId, clientSecret });
  line(true, `token received in ${Date.now() - t0} ms, valid ${expiresInS} s`);

  console.log('\n2. fields inside the token');
  const claims = claimsOf(accessToken);
  if (!claims) line(false, 'the token is not a readable JWT (so the name cannot come from the token)');
  else {
    line(true, `claim names: ${Object.keys(claims).join(', ')}`);
    for (const [k, v] of Object.entries(claims)) if (NAMELIKE.test(k) && typeof v === 'string') line(true, `${k} = ${v}`);
    const n = storeNameFromClaims(claims);
    line(!!n, n ? `store name from the token: ${n}` : 'no store name in the token');
  }

  console.log('\n3. GET /api/users/me (Bearer only)');
  try {
    const profile = await api.get(accessToken, '/api/users/me');
    line(true, `answered. fields: ${shapeOf(profile)}`);
    const n = storeNameFromProfile(profile);
    line(!!n, n ? `store name from /api/users/me: ${n}` : 'no username field in the answer');
  } catch (e) {
    line(false, `${e instanceof EldoradoError ? `${e.kind} (HTTP ${e.status})` : e.message}`);
  }
} catch (e) {
  console.error(`\nSTOPPED: ${e instanceof EldoradoError ? `${e.kind}, HTTP ${e.status}: ${e.message}` : e.message}`);
  process.exitCode = 1;
}
if (events.length) console.log('\nRate-limit events:', events.map((e) => `${e.status} ${e.endpoint}`).join('; '));
console.log('\nSend the lines above back (they contain no keys). Done.');

// Creates (or resets) the first admin with a full-access role.
// Usage: ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='...' npm run seed:admin
// The password is read once from the environment of this command only; do not put it in .env.
import '../src/loadEnv.js';
import { loadConfig } from '../src/config.js';
import { openStore } from '../src/store/index.js';
import { seedAdmin } from '../src/services/seedAdmin.js';

const cfg = loadConfig();
const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const pw = process.env.ADMIN_PASSWORD || '';
if (!email || pw.length < 10) {
  console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 10 characters) for this command.');
  process.exit(1);
}
const store = await openStore(cfg);
console.log((await seedAdmin(store, cfg, email, pw)) ? 'Admin updated:' : 'Admin created:', email);
await store.close();

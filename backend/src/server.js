import './loadEnv.js';
import { loadConfig } from './config.js';
import { openStore } from './store/index.js';
import { createMailer } from './mailer.js';
import { createNotifier } from './lib/notify.js';
import { createEldorado } from './eldorado/storeName.js';
import { loadKeyRing } from './lib/secrets.js';
import { createApp } from './app.js';
import { createEldoradoClient } from './eldorado/client.js';
import { loadTalk } from './eldorado/chat.js';
import { startWorker } from './worker/index.js';
import { migrateChatImages } from './services/chatImages.js';
import { seedAdmin } from './services/seedAdmin.js';
import { createTrace, noopTrace } from './lib/trace.js';
import path from 'node:path';
import { uploadDir } from './services/chatImages.js';

// A stray error in a background task is logged, never a crash of the whole server.
process.on('unhandledRejection', (e) => console.error('[server] unhandled error:', e?.stack || e));
const cfg = loadConfig();
// BOOST_TRACE=on: a stop-watch around the boost bot and the database (records only, changes nothing). Off = no-op.
const trace = cfg.boostTrace ? createTrace({ file: path.join(uploadDir(), 'trace', 'boost-trace.log') }) : noopTrace;
const store = trace.wrapStore(await openStore(cfg));
const ctx = { cfg, store, trace, cacheMs: 15000, mailer: createMailer(cfg), eldorado: createEldorado(cfg), ring: loadKeyRing(cfg), notifier: createNotifier(cfg) };
trace.start(store);
// Local dev only: the in-memory store starts empty, so ADMIN_EMAIL/ADMIN_PASSWORD create an admin at boot.
if (store.kind === 'memory' && process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) await seedAdmin(store, cfg, process.env.ADMIN_EMAIL.toLowerCase(), process.env.ADMIN_PASSWORD);
try { const r = await migrateChatImages(store); if (r.moved || r.orphans) console.log(`[uploads] moved ${r.moved} picture(s) from the database to files, removed ${r.orphans} unused file(s)`); } catch (e) { console.error('[uploads] check failed:', e.message); }
// Always say clearly whether the boost engine runs, and if not, why.
if (!cfg.workerOn) console.log(`[worker] boost engine is OFF: WORKER is not on (WORKER=${process.env.WORKER ?? '(not set)'}). Set WORKER=on in backend/.env to start it.`);
else if (cfg.eldoradoMode !== 'real') console.warn(`[worker] boost engine is OFF: WORKER=on needs ELDORADO_MODE=real (now ELDORADO_MODE=${cfg.eldoradoMode}).`);
else {
  ctx.worker = startWorker(ctx, { createClient: (o) => createEldoradoClient({ base: cfg.eldoradoBase, ...o }), talk: await loadTalk() });
  console.log('[worker] boost engine started');
}
const server = createApp(ctx).listen(cfg.port, () => console.log(`[api] listening on ${cfg.port} (${store.kind} store, eldorado ${cfg.eldoradoMode})`));

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => server.close(async () => { ctx.worker?.stop(); await trace.stop(); await store.close(); process.exit(0); }));
}

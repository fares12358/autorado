// The scheduler: every second it looks for users whose bot is Live and runs one cycle for each one that is due.
// Nothing runs unless the server was started with WORKER=on and ELDORADO_MODE=real, and the admin kill switch is on.
import { createBoostWorker } from './boost.js';
import { createItemsService } from '../items/service.js';
import { createImporterService } from '../importer/service.js';
import { noopTrace } from '../lib/trace.js';
import { changes } from '../store/changes.js';

export const KILL_KEY = 'worker';
export async function getKillSwitch(store) {
  const row = await store.findOne('settings', { key: KILL_KEY });
  return { enabled: row ? row.value?.enabled !== false : true };
}
export async function setKillSwitch(store, enabled) {
  const row = await store.findOne('settings', { key: KILL_KEY });
  if (row) await store.update('settings', { id: row.id }, { value: { enabled: !!enabled } });
  else await store.insert('settings', { key: KILL_KEY, value: { enabled: !!enabled } });
}

export function startWorker(ctx, deps, { tickMs = 500, scanMs = 5000, registryMs = 10_000, now = () => Date.now() } = {}) {
  const boost = createBoostWorker(ctx, { now, ...deps });
  const importer = ctx.importer || (ctx.importer = createImporterService(ctx, { fetchImpl: deps.fetchImpl }));
  const items = ctx.items || (ctx.items = createItemsService(ctx, { now, fetchImpl: deps.fetchImpl }));
  const { store } = ctx;
  const tr = ctx.trace || noopTrace; // timing only, see lib/trace.js
  const nextAt = new Map(); // userId -> time of the next cycle
  const running = new Set();
  const status = { running: true, lastTickAt: null, active: 0 };
  let timer = null;

  // Who is Live and who has an open run is kept in memory (two small reads every 10 s, and again at once when a user's settings change),
  // so the 500 ms tick itself touches the database not at all.
  let live = [], open = [], registryAt = 0, registryBusy = null, killAt = 0, kill = true;
  const refreshRegistry = () => registryBusy || (registryBusy = (async () => {
    try {
      const a = await store.find('userSettings', {}, { limit: 100000, fields: ['userId', 'value.mode'] });
      live = a.filter((r) => r.value?.mode === 'live').map((r) => r.userId);
      const b = await store.find('botState', {}, { limit: 100000, fields: ['userId', 'runId'] });
      open = b.filter((r) => r.runId).map((r) => r.userId); // close finished runs
      registryAt = now();
    } catch (e) { console.error('[worker] registry failed:', e?.message); }
    finally { registryBusy = null; }
  })());
  let dirty = false;
  const onChange = (coll) => { if (coll === 'userSettings') dirty = true; else if (coll === 'settings') killAt = 0; };
  changes.on('changed', onChange);

  const runUser = (userId) => tr.scope('cycle', { user: String(userId).slice(0, 8) }, async () => {
    running.add(userId);
    tr.every(`cycle:${userId}`);
    const started = now();
    let every = 5;
    try {
      const user = await boost.userFor(userId);
      if (!user) return;
      tr.mark('user');
      const sum = await boost.cycle(user);
      tr.mark('boost_cycle');
      tr.note({ ran: !!sum.ran, offers: sum.offers || 0, skipped: sum.skipped || 0 });
      const settings = sum.settings || (await boost.settingsFor(userId));
      await boost.recordRun(user, sum, settings.mode === 'live');
      tr.mark('record_run');
      every = Math.max(1, Math.min(300, Number(settings.pollSeconds) || 5));
    } catch (e) {
      console.error('[worker] cycle failed:', e?.message);
      every = 10;
    } finally {
      nextAt.set(userId, started + every * 1000); // start to start: the time a cycle itself took counts inside the wait
      running.delete(userId);
    }
  });

  // Items, top-ups and the importer are scanned in the background, never inside the boost tick.
  let scanning = false, scanAt = 0;
  const scan = () => {
    if (scanning || now() - scanAt < scanMs) return;
    scanning = true; scanAt = now();
    tr.scope('scan', {}, async () => {
      await items.runDue(); tr.mark('items_runDue');
      await importer.wakeAll(); tr.mark('importer_wakeAll');
    }).catch((e) => console.error('[worker] scan failed:', e?.message)).finally(() => { scanning = false; });
  };

  // The sync of My items / My top-ups has its own loop (every second it starts the accounts that are due) and never waits for the scan above.
  let syncing = false;
  const sync = () => {
    if (syncing) return; syncing = true;
    items.syncDue().catch((e) => console.error('[worker] sync failed:', e?.message)).finally(() => { syncing = false; });
  };

  const tick = () => tr.scope('tick', {}, async () => {
    tr.every('tick');
    status.lastTickAt = now();
    if (now() - killAt > 2000) { kill = (await getKillSwitch(store)).enabled; killAt = now(); }
    if (!kill) { status.active = 0; return; }
    tr.mark('kill_switch');
    if (dirty || now() - registryAt >= registryMs) { dirty = false; await refreshRegistry(); }
    tr.mark('registry');
    scan();
    sync();
    const ids = [...new Set([...live, ...open])];
    status.active = live.length;
    for (const id of ids) {
      if (running.has(id) || now() < (nextAt.get(id) || 0)) continue;
      runUser(id); // not awaited: a slow user never holds up the others
    }
    tr.mark('dispatched');
  });

  const loop = async () => { try { await tick(); } catch (e) { console.error('[worker] tick failed:', e?.message); } timer = setTimeout(loop, tickMs); };
  loop();
  return { status, tick, stop: () => { clearTimeout(timer); changes.off('changed', onChange); status.running = false; }, idle: async () => { while (running.size || scanning || syncing) await new Promise((r) => setTimeout(r, 5)); await boost.idle(); }, boost };
}

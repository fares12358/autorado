// The scheduler: every second it looks for users whose bot is Live and runs one cycle for each one that is due.
// Nothing runs unless the server was started with WORKER=on and ELDORADO_MODE=real, and the admin kill switch is on.
import { createBoostWorker } from './boost.js';
import { createItemsService } from '../items/service.js';
import { createImporterService } from '../importer/service.js';
import { noopTrace } from '../lib/trace.js';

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

export function startWorker(ctx, deps, { tickMs = 1000, now = () => Date.now() } = {}) {
  const boost = createBoostWorker(ctx, { now, ...deps });
  const importer = ctx.importer || (ctx.importer = createImporterService(ctx, { fetchImpl: deps.fetchImpl }));
  const items = ctx.items || (ctx.items = createItemsService(ctx, { now, fetchImpl: deps.fetchImpl }));
  const { store } = ctx;
  const tr = ctx.trace || noopTrace; // timing only, see lib/trace.js
  const nextAt = new Map(); // userId -> time of the next cycle
  const running = new Set();
  const status = { running: true, lastTickAt: null, active: 0 };
  let timer = null;

  const runUser = (userId) => tr.scope('cycle', { user: String(userId).slice(0, 8) }, async () => {
    running.add(userId);
    tr.every(`cycle:${userId}`);
    try {
      const user = await store.findOne('users', { id: userId });
      if (!user) return;
      tr.mark('user');
      const sum = await boost.cycle(user);
      tr.mark('boost_cycle');
      tr.note({ ran: !!sum.ran, offers: sum.offers || 0, skipped: sum.skipped || 0 });
      const live = (await store.findOne('userSettings', { userId }))?.value?.mode === 'live';
      await boost.recordRun(user, sum, live);
      tr.mark('record_run');
      const every = Math.max(2, Number((await store.findOne('userSettings', { userId }))?.value?.pollSeconds) || 5);
      nextAt.set(userId, now() + every * 1000);
      tr.mark('rescheduled');
    } catch (e) {
      console.error('[worker] cycle failed:', e?.message);
      nextAt.set(userId, now() + 10_000);
    } finally { running.delete(userId); }
  });

  const tick = () => tr.scope('tick', {}, async () => {
    tr.every('tick');
    status.lastTickAt = now();
    if (!(await getKillSwitch(store)).enabled) { status.active = 0; return; }
    tr.mark('kill_switch');
    const live = (await store.find('userSettings', {}, { limit: 100000 })).filter((r) => r.value?.mode === 'live').map((r) => r.userId);
    tr.mark('scan_userSettings');
    const open = (await store.find('botState', {}, { limit: 100000 })).filter((r) => r.runId).map((r) => r.userId); // close finished runs
    tr.mark('scan_botState');
    await items.runDue();
    tr.mark('items_runDue');
    await importer.wakeAll();
    tr.mark('importer_wakeAll');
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
  return { status, tick, stop: () => { clearTimeout(timer); status.running = false; }, idle: async () => { while (running.size) await new Promise((r) => setTimeout(r, 5)); await boost.idle(); }, boost };
}

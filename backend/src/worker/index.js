// The scheduler: every second it looks for users whose bot is Live and runs one cycle for each one that is due.
// Nothing runs unless the server was started with WORKER=on and ELDORADO_MODE=real, and the admin kill switch is on.
import { createBoostWorker } from './boost.js';
import { createItemsService } from '../items/service.js';
import { createImporterService } from '../importer/service.js';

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
  const nextAt = new Map(); // userId -> time of the next cycle
  const running = new Set();
  const status = { running: true, lastTickAt: null, active: 0 };
  let timer = null;

  async function runUser(userId) {
    running.add(userId);
    try {
      const user = await store.findOne('users', { id: userId });
      if (!user) return;
      const sum = await boost.cycle(user);
      const live = (await store.findOne('userSettings', { userId }))?.value?.mode === 'live';
      await boost.recordRun(user, sum, live);
      const every = Math.max(2, Number((await store.findOne('userSettings', { userId }))?.value?.pollSeconds) || 5);
      nextAt.set(userId, now() + every * 1000);
    } catch (e) {
      console.error('[worker] cycle failed:', e?.message);
      nextAt.set(userId, now() + 10_000);
    } finally { running.delete(userId); }
  }

  async function tick() {
    status.lastTickAt = now();
    if (!(await getKillSwitch(store)).enabled) { status.active = 0; return; }
    const live = (await store.find('userSettings', {}, { limit: 100000 })).filter((r) => r.value?.mode === 'live').map((r) => r.userId);
    const open = (await store.find('botState', {}, { limit: 100000 })).filter((r) => r.runId).map((r) => r.userId); // close finished runs
    await items.runDue();
    await importer.wakeAll();
    const ids = [...new Set([...live, ...open])];
    status.active = live.length;
    for (const id of ids) {
      if (running.has(id) || now() < (nextAt.get(id) || 0)) continue;
      runUser(id); // not awaited: a slow user never holds up the others
    }
  }

  const loop = async () => { try { await tick(); } catch (e) { console.error('[worker] tick failed:', e?.message); } timer = setTimeout(loop, tickMs); };
  loop();
  return { status, tick, stop: () => { clearTimeout(timer); status.running = false; }, idle: async () => { while (running.size) await new Promise((r) => setTimeout(r, 5)); await boost.idle(); }, boost };
}

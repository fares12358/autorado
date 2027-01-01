// Boost timing trace. A stop-watch that only RECORDS: it never changes a decision, an order or a wait.
// It is off unless BOOST_TRACE=on. Off = `noopTrace` (every call does nothing), so the code that calls it needs no "if".
//
// What it keeps (memory only, never the database):
//   - scopes: one tick of the scheduler, one cycle of one user, one request, one chat, one alert. Each scope has marks
//     ("claimed", "offer_sent" ...) with the time since the scope began and how many database reads/writes happened so far.
//   - database calls: how many, how long, per collection and operation (worker calls apart from website calls).
//   - event loop delay, and the ping to the database (when the store can ping).
// Nothing secret goes in: no keys, tokens, messages or buyer names. Only times, counts and short ids.
import { AsyncLocalStorage } from 'node:async_hooks';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import fs from 'node:fs';
import path from 'node:path';

const SAMPLES = 1000; // values kept per number, for average / p95 / max
const RING = { tick: 120, cycle: 300, request: 300, chat: 300, alert: 300, scan: 120 };
const FLUSH_MS = 60_000;
const FILE_MAX = 5 * 1024 * 1024;
const BYTES_EVERY_MS = 30_000; // the size of a big read is measured at most this often (measuring costs CPU)

const r1 = (n) => Math.round(n * 10) / 10;

export function stats(values) {
  if (!values.length) return { n: 0 };
  const s = [...values].sort((a, b) => a - b);
  const at = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, avg: r1(s.reduce((a, b) => a + b, 0) / s.length), p50: r1(at(0.5)), p95: r1(at(0.95)), max: r1(s[s.length - 1]) };
}

export const noopTrace = {
  enabled: false,
  now: () => 0,
  scope: (_kind, _meta, fn) => fn(),
  mark() {}, note() {}, every() {}, keep() {}, eldoCall() {}, eldoLimit() {},
  wrapStore: (s) => s,
  start() {}, stop: async () => {},
  snapshot: () => ({ enabled: false }),
  text: () => '',
};

export function createTrace({ file = null, clock = Date.now } = {}) {
  const als = new AsyncLocalStorage();
  const samples = new Map(); // key -> number[]
  const rings = Object.fromEntries(Object.keys(RING).map((k) => [k, []]));
  const fresh = []; // events not yet written to the file
  const lastAt = new Map(); // key -> last time (for "gap between two runs")
  const lastBytes = new Map();
  const since = clock();
  let loop = null, timers = [], store = null;

  const push = (key, v) => {
    if (!Number.isFinite(v)) return;
    let a = samples.get(key);
    if (!a) samples.set(key, (a = []));
    a.push(v);
    if (a.length > SAMPLES) a.shift();
  };
  const safe = (fn) => { try { return fn(); } catch { /* the trace must never break the bot */ return undefined; } };

  function record(sc, err) {
    safe(() => {
      const ms = performance.now() - sc.t0;
      const ev = { kind: sc.kind, at: clock(), ms: r1(ms), reads: sc.reads, writes: sc.writes, dbMs: r1(sc.dbMs), ...(err ? { error: String(err?.message || err).slice(0, 120) } : {}), meta: sc.meta, marks: sc.marks };
      push(`${sc.kind}.ms`, ms); push(`${sc.kind}.reads`, sc.reads); push(`${sc.kind}.writes`, sc.writes); push(`${sc.kind}.dbMs`, sc.dbMs);
      let prev = 0;
      for (const m of sc.marks) { push(`${sc.kind}:${m.l}`, m.t - prev); prev = m.t; }
      const ring = rings[sc.kind];
      if (ring) { ring.push(ev); if (ring.length > RING[sc.kind]) ring.shift(); }
      if (sc.kind !== 'tick' && sc.kind !== 'cycle') { fresh.push(ev); if (fresh.length > 2000) fresh.shift(); }
    });
  }

  // Runs fn inside a scope. Returns exactly what fn returns (or throws what it throws).
  function scope(kind, meta, fn) {
    const sc = { kind, meta: { ...(meta || {}) }, t0: performance.now(), reads: 0, writes: 0, dbMs: 0, marks: [] };
    return als.run(sc, () => {
      let out;
      try { out = fn(); } catch (e) { record(sc, e); throw e; }
      if (out && typeof out.then === 'function') return out.then((v) => { record(sc, null); return v; }, (e) => { record(sc, e); throw e; });
      record(sc, null);
      return out;
    });
  }
  const mark = (label, extra) => safe(() => {
    const sc = als.getStore();
    if (sc) sc.marks.push({ l: label, t: r1(performance.now() - sc.t0), r: sc.reads, w: sc.writes, ...(extra || {}) });
  });
  const note = (obj) => safe(() => { const sc = als.getStore(); if (sc) Object.assign(sc.meta, obj); });
  // Time since the last call with the same key, e.g. the real gap between two cycles of one user.
  const every = (key) => safe(() => { const t = performance.now(); const p = lastAt.get(key); lastAt.set(key, t); if (p !== undefined) push(`${key.split(':')[0]}.gap`, t - p); });

  function wrapStore(s) {
    store = s;
    const timed = (op, write) => (coll, ...args) => {
      const t = performance.now();
      const sc = als.getStore();
      const done = (res) => safe(() => {
        const ms = performance.now() - t;
        const key = `${sc ? '' : 'api:'}${coll}.${op}`;
        push(`db:${key}`, ms);
        if (Array.isArray(res)) {
          push(`rows:${key}`, res.length);
          const now = performance.now();
          if (res.length && now - (lastBytes.get(key) || -1e9) > BYTES_EVERY_MS) { lastBytes.set(key, now); push(`kb:${key}`, JSON.stringify(res).length / 1024); }
        }
        if (sc) { if (write) sc.writes++; else sc.reads++; sc.dbMs += ms; }
      });
      const p = s[op](coll, ...args);
      if (p && typeof p.then === 'function') p.then(done, () => done(null)); else done(p);
      return p;
    };
    const out = { ...s };
    for (const op of ['find', 'findOne', 'count']) if (typeof s[op] === 'function') out[op] = timed(op, false);
    for (const op of ['insert', 'update', 'delete']) if (typeof s[op] === 'function') out[op] = timed(op, true);
    return out;
  }

  const lines = (events) => events.map((e) => JSON.stringify(e)).join('\n');

  // Eldorado calls per account (timestamps of the last 2 minutes) and every 429/403 with what this account and all accounts did just before.
  const calls = []; // { t, u, e }
  const limits = [];
  const kept = {};
  const keep = (k, v) => { kept[k] = v; };
  const within = (ms, f) => { const t0 = clock() - ms; let n = 0; for (let i = calls.length - 1; i >= 0 && calls[i].t >= t0; i--) if (f(calls[i])) n++; return n; };
  function eldoCall(u, e) {
    const t = clock(); calls.push({ t, u, e });
    const t0 = t - 120_000; while (calls.length && calls[0].t < t0) calls.shift();
  }
  function eldoLimit(u, e, status) {
    const own = (w) => within(w, (c) => c.u === u), all = (w) => within(w, () => true), same = (w) => within(w, (c) => c.u === u && c.e === e);
    limits.push({ at: clock(), user: u, endpoint: e, status, ownLast10s: own(10_000), ownLast30s: own(30_000), ownLast60s: own(60_000), allLast10s: all(10_000), allLast60s: all(60_000), sameEndpointLast60s: same(60_000) });
    if (limits.length > 100) limits.shift();
  }
  function eldoSnapshot() {
    const perEndpoint = {}, perUser = {};
    for (const c of calls) if (c.t >= clock() - 60_000) { perEndpoint[c.e] = (perEndpoint[c.e] || 0) + 1; perUser[c.u] = (perUser[c.u] || 0) + 1; }
    return { callsLast60s: within(60_000, () => true), perEndpoint: Object.entries(perEndpoint).map(([endpoint, n]) => ({ endpoint, n })).sort((a, b) => b.n - a.n), perUser: Object.entries(perUser).map(([user, n]) => ({ user, n })).sort((a, b) => b.n - a.n), limits: limits.slice().reverse() };
  }

  function snapshot() {
    const all = {};
    for (const [k, v] of samples) all[k] = stats(v);
    const pick = (prefix) => Object.entries(all).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => ({ key: k.slice(prefix.length), ...v })).sort((a, b) => (b.avg || 0) - (a.avg || 0));
    const sc = {};
    for (const kind of Object.keys(RING)) sc[kind] = { ms: all[`${kind}.ms`], reads: all[`${kind}.reads`], writes: all[`${kind}.writes`], dbMs: all[`${kind}.dbMs`], gap: all[`${kind}.gap`] };
    const steps = Object.entries(all).filter(([k]) => /^(tick|cycle|request|chat|alert|scan):/.test(k)).map(([k, v]) => ({ key: k, ...v }));
    return {
      enabled: true, since, uptimeS: Math.round((clock() - since) / 1000),
      eventLoop: loop ? { meanMs: r1(loop.mean / 1e6), p95Ms: r1(loop.percentile(95) / 1e6), maxMs: r1(loop.max / 1e6) } : null,
      ping: all['ping.ms'] || null,
      scopes: sc, steps,
      db: pick('db:').map((d) => ({ ...d, rows: all[`rows:${d.key}`] || null, kb: all[`kb:${d.key}`] || null })),
      recent: { requests: rings.request.slice(-50).reverse(), chats: rings.chat.slice(-30).reverse(), alerts: rings.alert.slice(-30).reverse(), cycles: rings.cycle.slice(-15).reverse(), ticks: rings.tick.slice(-15).reverse() },
      eldorado: eldoSnapshot(), kept,
      file: file || null,
    };
  }
  const text = () => lines([{ kind: 'summary', at: clock(), ...snapshot(), recent: undefined }, ...rings.request, ...rings.chat, ...rings.alert]);

  async function flush() {
    if (!file) { fresh.length = 0; return; }
    const events = fresh.splice(0);
    const line = lines([{ kind: 'summary', at: clock(), ...snapshot(), recent: undefined }, ...events]) + '\n';
    try {
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      const st = await fs.promises.stat(file).catch(() => null);
      if (st && st.size > FILE_MAX) await fs.promises.rename(file, `${file}.1`);
      await fs.promises.appendFile(file, line);
    } catch (e) { console.error('[trace] could not write the file:', e?.message); }
  }

  function start(theStore) {
    loop = monitorEventLoopDelay({ resolution: 10 });
    loop.enable();
    const st = theStore || store;
    timers = [setInterval(() => safe(flush), FLUSH_MS)];
    if (st && typeof st.ping === 'function') {
      timers.push(setInterval(() => { const t = performance.now(); Promise.resolve(st.ping()).then(() => push('ping.ms', performance.now() - t), () => {}); }, 10_000));
    }
    for (const t of timers) t.unref?.();
    console.log(`[trace] boost timing trace is ON${file ? `, file ${file}` : ''}`);
  }
  async function stop() { for (const t of timers) clearInterval(t); timers = []; loop?.disable(); await flush(); }

  return { enabled: true, now: () => performance.now(), scope, mark, note, every, keep, eldoCall, eldoLimit, wrapStore, start, stop, snapshot, text };
}

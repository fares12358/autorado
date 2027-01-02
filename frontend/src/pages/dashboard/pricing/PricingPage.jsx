// My items / My top-ups (view="list") and their Auto pricing (view="auto"). One page for both kinds; the server runs the pricing (the same engine as the extension).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FiPause, FiPlay, FiRefreshCw, FiTrash2, FiX } from 'react-icons/fi';
import { api, errorCode } from '../../../api/client.js';
import { messageFor } from '../../../lib/messages.js';
import { Alert, Badge, Button, Modal, IconButton, Seg, Select, SetRow, Switch, Thumb, Toast } from '../../../components/ui/index.js';
import { PageTitle } from '../../../components/layout/PageTitle.jsx';
import { Pager } from '../../../components/Pager.jsx';
import { StatusBar, clock, useTick } from '../../../components/StatusBar.jsx';
import { ago } from '../../../lib/hooks.js';

const WORD = { items: { one: 'item', many: 'items', My: 'My items' }, topups: { one: 'top-up', many: 'top-ups', My: 'My top-ups' } };
const money = (n) => (n == null ? '–' : `$${Number(n).toFixed(2)}`);
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const secs = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const clone = (o) => JSON.parse(JSON.stringify(o));
const TABS = [['items', 'Items'], ['settings', 'Settings'], ['log', 'Logs']];
const inCls = 'min-h-9 rounded-lg border border-line bg-surface px-3';

function NumberInput({ value, onChange, label, step = '0.01', w = 'w-24', sm = false }) {
  return <input aria-label={label} inputMode="decimal" step={step} className={`${w} ${sm ? 'min-h-7 px-1.5 text-sm' : 'min-h-9 px-2'} rounded-lg border border-line bg-surface`} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)} />;
}

// A small label above its value, used in the one-line auto-pricing row.
function Stat({ label, children }) { return <span className="flex flex-col text-xs leading-tight text-mut">{label}<b className="font-ui text-sm text-tx">{children}</b></span>; }
function Field2({ label, children }) {
  return <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-xs text-mut xl:flex-none"><span>{label} ($)</span>{children}</label>;
}

// The line under an item: when it last changed, whether it may change now, and the API state (same words as the extension).
function RowNote({ id, d, state }) {
  const t = Date.now(), st = d.status, r = (d.runtime || {})[id] || {}, c = (d.config.items || {})[id];
  if (state && /^paused$/i.test(state)) return <p className="text-xs text-mut">Paused. Auto pricing is off.</p>;
  if (c && c.on === false) return <p className="text-xs text-mut">Switched off. Not priced. Switch it on to price it again.</p>;
  if (r.gone) return <p className="text-xs text-warn">Gone from Eldorado. Not priced. Remove it with the x and switch on the new offer.</p>;
  const rest = (st.priceRest || {})[id];
  if (rest && rest > t) return <p className="text-xs text-warn">Holding until {secs(rest)}</p>;
  const lg = (d.log || []).filter((l) => l.id === id && l.kind === 'change').sort((a, b) => b.ts - a.ts)[0];
  const at = r.lastChangeAt || (lg && lg.ts) || 0;
  const last = !at ? 'Never changed' : lg && lg.from != null && lg.to != null && Math.abs(lg.ts - at) < 120e3 ? `Changed ${money(lg.from)} to ${money(lg.to)}, ${ago(at)}` : `Changed ${ago(at)}`;
  const nx = (d.priceNext || {})[id] || { at: 0, why: '' };
  const apiUntil = Math.max(st.backoff ? st.backoff.until : 0, st.readRest ? st.readRest.until : 0);
  const until = Math.max(nx.at > t ? nx.at : 0, apiUntil);
  const wait = until <= t ? 'Ready to change' : until === nx.at && nx.why === 'gap' ? `Next change at ${secs(nx.at)}` : until === nx.at && nx.why === 'rest' ? `This item rests until ${secs(nx.at)}` : `Waiting ${Math.max(1, Math.ceil((until - t) / 60000))} min`;
  const api = st.backoff ? [`API resting until ${clock(st.backoff.until)} (too many requests)`, true] : st.readRest ? [`Search resting until ${clock(st.readRest.until)}`, true] : ['API OK', false];
  return <p className="flex flex-wrap gap-x-4 text-xs text-mut"><span>{last}</span><span>{wait}</span><span className={api[1] ? 'text-warn' : 'text-ok'}>{api[0]}</span></p>;
}

export default function PricingPage({ kind, view = 'list' }) {
  const W = WORD[kind];
  const url = `/api/me/pricing/${kind}`;
  const isAuto = view === 'auto';
  const [d, setD] = useState(null);
  const [draft, setDraft] = useState(null);
  const [tab, setTab] = useState('items');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [f, setF] = useState({ q: '', state: 'all', game: 'all', auto: 'all', lq: '', lk: 'all' });
  const [pg, setPg] = useState({ items: { page: 1, size: 25 }, auto: { page: 1, size: 25 }, log: { page: 1, size: 25 } });
  const [askDel, setAskDel] = useState(null);
  useTick();

  const fail = (e) => setErr(messageFor(errorCode(e)));
  const load = useCallback(async () => { try { const r = await api.get(url); setD(r.data); } catch (e) { fail(e); } }, [url]);
  useEffect(() => { setD(null); setDraft(null); load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);

  const call = async (name, fn) => {
    setBusy(name); setErr(''); setNote('');
    try { const r = await fn(); setD((x) => ({ ...x, ...r.data, result: undefined })); return r.data; } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const cfg = draft || d?.config;
  const items = d?.items || [];
  const rt = d?.runtime || {};
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(d?.config);
  const edit = (fn) => setDraft((x) => { const c = clone(x || d.config); fn(c); return c; });
  const editItem = (id, patch) => edit((c) => { c.items[id] = { ...(c.items[id] || { auto: true, on: true, floor: null, ceiling: null, step: 0.01 }), ...patch }; });
  const normal = (c) => { Object.values(c.items).forEach((it) => { ['floor', 'ceiling', 'step'].forEach((k) => { it[k] = num(it[k]); }); }); ['runSeconds', 'listSeconds'].forEach((k) => { c[k] = num(c[k]); }); return c; };
  const save = async () => {
    for (const [id, it] of Object.entries(cfg.items)) if (it.auto && !(num(it.step) >= 0.01)) return setErr(`The step must be at least 0.01 (${(items.find((x) => x.id === id) || {}).title || id})`);
    const r = await call('save', () => api.put(`${url}/config`, { config: normal(clone(cfg)) }));
    if (r) { setDraft(null); setNote('Saved'); }
  };
  // Switching Auto pricing on or off in My items saves at once (there is no Save bar on that page).
  const setAuto = async (x, on) => {
    const c = clone(d.config);
    c.items[x.id] = { ...(c.items[x.id] || { auto: true, on: true, floor: null, ceiling: null, step: 0.01 }), auto: on, title: x.title, game: x.game };
    const r = await call('auto', () => api.put(`${url}/config`, { config: normal(c) }));
    if (r) setNote(on ? `Auto pricing is on for ${x.title}. Set its floor under Auto pricing.` : `Auto pricing is off for ${x.title}.`);
  };
  const refresh = async () => { const r = await call('refresh', () => api.post(`${url}/refresh`)); if (r?.result && r.result.ok === false) setErr(r.result.message || 'Eldorado did not answer'); };
  const op = (action, ids) => call(`op-${action}`, () => api.post(`${url}/op`, { action, ids }));

  const games = useMemo(() => [...new Set(items.map((x) => x.game).filter(Boolean))].sort(), [items]);
  const states = useMemo(() => [...new Set(items.map((x) => x.state).filter(Boolean))].sort(), [items]);
  const match = (x) => (!f.q || x.title.toLowerCase().includes(f.q.toLowerCase())) && (f.state === 'all' || x.state === f.state) && (f.game === 'all' || x.game === f.game);
  const slice = (key, arr) => { const { page, size } = pg[key]; return arr.slice((page - 1) * size, page * size); };
  const setPage = (key) => (p) => setPg((x) => ({ ...x, [key]: { ...x[key], ...p } }));

  if (!d) return err ? <Alert tone="error">{err}</Alert> : <p className="text-mut">Loading…</p>;
  const st = d.status, now = Date.now();
  const autoIds = Object.keys(cfg.items).filter((id) => cfg.items[id].auto);
  const autoRows = autoIds.map((id) => ({ id, it: cfg.items[id], o: items.find((x) => x.id === id) })).filter(({ it, o }) => (!f.q || (o?.title || it.title || '').toLowerCase().includes(f.q.toLowerCase())) && (f.auto === 'all' || (f.auto === 'on') === (it.on !== false)));
  const myRows = items.filter(match);
  const logs = d.log.filter((x) => (f.lk === 'all' || x.kind === f.lk || x.action === f.lk) && (!f.lq || JSON.stringify(x).toLowerCase().includes(f.lq.toLowerCase())));
  const live = d.config.mode === 'live';
  const paused = items.filter((x) => /^paused$/i.test(x.state)).length;
  const rd = st.read;
  const gone = autoIds.filter((id) => (rt[id] || {}).gone).length;
  const needFloor = autoIds.filter((id) => cfg.items[id].on !== false && !(num(cfg.items[id].floor) > 0) && !(rt[id] || {}).gone).length;
  const hour = (d.log || []).filter((l) => l.kind === 'change' && now - l.ts < 3600e3).length;
  const lc = st.lastCycle;
  const hold = st.backoff ? st.backoff.until : st.readRest ? st.readRest.until : 0;

  // The bot-state line (running / waiting / holding), as in the extension.
  const bs = (() => {
    if (st.locked) return ['hold', st.locked.charAt(0).toUpperCase() + st.locked.slice(1), ''];
    if (st.halt) return ['hold', 'Stopped by itself', st.halt.why || ''];
    if (st.reading || busy === 'refresh') return ['run', 'Reading', `Reading your ${W.many} from Eldorado.`];
    if (st.readRest) return ['hold', `Holding until ${clock(st.readRest.until)}`, 'Eldorado asked the bot to slow down on reading. Price changes are not affected.'];
    if (rd && rd.ok === false) return ['hold', 'The last read failed', rd.error || 'Try again at the next refresh.'];
    if (isAuto) {
      if (!live) return ['wait', 'Off', 'Auto pricing does nothing until it is switched Live.'];
      if (st.backoff) return ['hold', `Holding until ${clock(st.backoff.until)}`, 'Eldorado asked the bot to slow down. Prices wait.'];
      return ['wait', d.nextRun ? `Waiting for the next check at ${clock(d.nextRun)}` : 'Waiting for the next check', `Checks every ${cfg.runSeconds >= 60 && cfg.runSeconds % 60 === 0 ? `${cfg.runSeconds / 60} min` : `${cfg.runSeconds} s`}.`];
    }
    if (cfg.listOn === false) return ['wait', 'Background sync is Off', 'Press Refresh to read your list.'];
    return ['wait', d.nextSync ? `Next sync at ${clock(d.nextSync)}` : 'Waiting for the next sync', `The list syncs every ${cfg.listSeconds || 5} s, also when auto pricing is Off.`];
  })();
  const BS_TONE = { run: 'text-ok', wait: 'text-mut', hold: 'text-warn' };

  const listCells = [
    { t: W.one === 'item' ? 'Items' : 'Top-ups', v: String(items.length), s: paused ? `${paused} paused` : 'None paused' },
    { t: 'Last read', v: rd ? ago(rd.at) : 'Never', s: rd ? (rd.ok === false ? 'Failed' : `${rd.count} offers`) : 'Waiting' },
    { t: 'Next read', v: live && d.nextRun ? clock(d.nextRun) : '–', s: live ? `Every ${cfg.runSeconds >= 60 && cfg.runSeconds % 60 === 0 ? `${cfg.runSeconds / 60} min` : `${cfg.runSeconds} s`}` : 'Auto pricing is off' },
    { t: 'Reading', v: st.readRest ? 'Resting' : 'OK', s: st.readRest ? `Until ${clock(st.readRest.until)}` : 'No limit active', tone: st.readRest ? 'rest' : 'ok' },
  ];
  const autoCells = [
    { t: 'Mode', v: live ? 'Live' : 'Off', s: live ? 'Changes real prices' : 'Does nothing' },
    { t: `${W.one === 'item' ? 'Items' : 'Top-ups'} on auto`, v: String(autoIds.length), s: gone ? `${gone} gone from Eldorado` : needFloor ? `${needFloor} need a floor` : 'All set' },
    { t: 'Last check', v: lc ? ago(lc.at || lc) : 'Never', s: lc && lc.checked != null ? `${lc.checked} checked, ${lc.changes} changed${lc.errors ? `, ${lc.errors} error${lc.errors > 1 ? 's' : ''}` : ''}` : `Runs every ${cfg.runSeconds} s` },
    { t: 'Next check', v: live && d.nextRun ? clock(d.nextRun) : live ? '–' : 'Off', s: live && d.nextRun ? `in ${Math.max(0, Math.round((d.nextRun - now) / 60000))} min` : '' },
    { t: 'Price changes', v: String(hour), s: 'in the last hour' },
    { t: 'Eldorado API', v: hold ? `Resting until ${clock(hold)}` : 'OK', s: st.backoff ? 'Too many requests' : st.readRest ? 'Prices stay as they are' : 'No limit active', tone: hold ? 'rest' : 'ok' },
  ];

  return (
    <div className="grid gap-4">
      <Toast tone="error">{err}</Toast>
      <Toast tone="ok">{note}</Toast>
      <PageTitle title={isAuto ? `${W.many === 'items' ? 'Item' : 'Top-up'} auto pricing` : W.My}>
        {!isAuto && <Button onClick={refresh}><FiRefreshCw className={busy === 'refresh' ? 'animate-spin' : ''} /> {d.listedAt ? 'Refresh list' : `Load my ${W.many}`}</Button>}
      </PageTitle>
      {st.locked && <Alert tone="info">{st.locked}</Alert>}
      {st.halt && <Alert tone="error">Auto pricing stopped itself. {st.halt.why}</Alert>}

      <div>
        <StatusBar label={`${W.My} status`} cells={isAuto ? autoCells : listCells} />
        <p className="-mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card px-3 py-2 text-sm" role="status">
          <i aria-hidden="true" className={`size-2.5 rounded-full ${bs[0] === 'run' ? 'bg-ok' : bs[0] === 'hold' ? 'bg-warn' : 'bg-mut'}`} /><b className={BS_TONE[bs[0]]}>{bs[1]}</b><span className="text-mut">{bs[2]}</span>
        </p>
      </div>

      {isAuto && (
        <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
          {TABS.map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`cursor-pointer border-b-2 px-4 py-2 text-sm ${tab === k ? 'border-acc font-semibold' : 'border-transparent text-mut'}`}>{t}{k === 'items' && autoIds.length ? <span className="ms-2 rounded-full bg-card2 px-2 text-xs">{autoIds.length}</span> : k === 'log' && d.log.length ? <span className="ms-2 rounded-full bg-card2 px-2 text-xs">{d.log.length}</span> : null}</button>)}
        </div>
      )}

      {!isAuto && (
        <section className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Search" type="search" placeholder="Search by title or game" className={`${inCls} min-w-48 flex-1`} value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setPage('items')({ page: 1 }); }} />
            <Select aria-label="Game" value={f.game} onChange={(e) => setF({ ...f, game: e.target.value })}><option value="all">All games</option>{games.map((g) => <option key={g}>{g}</option>)}</Select>
            <Select aria-label="Status" value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })}><option value="all">All statuses</option>{states.map((g) => <option key={g}>{g}</option>)}</Select>
            <span className="text-sm text-mut">{myRows.length} of {items.length}{d.listedAt ? ` · updated ${ago(d.listedAt)}` : ''}</span>
          </div>
          {!myRows.length && <p className="rounded-xl border border-line bg-card p-6 text-center text-mut">{items.length ? 'Nothing matches the filters.' : `No ${W.many} read yet. Press “Load my ${W.many}”.`}</p>}
          {slice('items', myRows).map((x) => {
            const c = cfg.items[x.id]; const on = !!c?.auto; const isPaused = /^paused$/i.test(x.state);
            return (
              <div key={x.id} className="grid gap-1 rounded-xl border border-line bg-card p-3">
                <div className="grid items-center gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
                  <div className="flex min-w-0 items-center gap-3"><Thumb name={x.image} /><div className="min-w-0"><b className="block truncate">{x.title}</b><small className="text-mut">{x.game} · qty {x.qty ?? '–'}</small></div></div>
                  <span className="font-ui font-bold">{money(x.usd ?? x.price)}</span>
                  <Badge tone={isPaused ? 'warn' : /active/i.test(x.state) ? 'ok' : undefined}>{x.state || '–'}</Badge>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-mut">Auto</span>
                    <Switch label={`Auto pricing for ${x.title}`} on={on} disabled={isPaused} onChange={(v) => setAuto(x, v)} />
                    <IconButton label={isPaused ? 'Resume' : 'Pause'} onClick={() => op(isPaused ? 'resume' : 'pause', [x.id])}>{isPaused ? <FiPlay /> : <FiPause />}</IconButton>
                    <IconButton label="Delete" danger onClick={() => setAskDel(x)}><FiTrash2 /></IconButton>
                  </div>
                </div>
                {(on || isPaused) && <RowNote id={x.id} d={d} state={x.state} />}
              </div>
            );
          })}
          <Pager total={myRows.length} {...pg.items} onChange={setPage('items')} />
        </section>
      )}

      {isAuto && tab === 'items' && (
        <section className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Search" type="search" placeholder="Search by name" className={`${inCls} min-w-48 flex-1`} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
            <Select aria-label="Pricing" value={f.auto} onChange={(e) => setF({ ...f, auto: e.target.value })}><option value="all">All</option><option value="on">Pricing on</option><option value="off">Pricing off</option></Select>
          </div>
          {!autoRows.length && <p className="rounded-xl border border-line bg-card p-6 text-center text-mut">No {W.many} on auto pricing. Switch Auto on under {W.My}.</p>}
          {slice('auto', autoRows).map(({ id, it, o }) => {
            const r = rt[id] || {};
            const noFloor = it.on !== false && !r.gone && !(num(it.floor) > 0);
            return (
              <div key={id} className="grid gap-1 rounded-xl border border-line bg-card px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 xl:flex-nowrap">
                  <div className="order-1 flex min-w-0 flex-1 basis-40 items-center gap-3 xl:order-none xl:basis-56">
                    <Thumb name={o?.image} size={40} />
                    <div className="min-w-0">
                      <b className="block truncate leading-tight">{o?.title || it.title || (r.gone && r.gone.title) || id}</b>
                      <small className="block truncate text-mut">{o?.game || it.game || ''}{o?.state && !/active/i.test(o.state) ? ` · ${o.state}` : ''}</small>
                    </div>
                  </div>
                  <div className="order-3 flex basis-full flex-wrap items-center gap-x-5 gap-y-1 xl:order-none xl:basis-auto xl:flex-nowrap">
                    <Stat label="Your price">{money(r.current ?? o?.usd ?? o?.price)}</Stat>
                    <Stat label="Top seller">{money(r.competitor?.price)}</Stat>
                    <Stat label="Plan">{r.target != null && r.action !== 'skip' ? money(r.target) : '–'}</Stat>
                    {r.gone && <Badge tone="err">Gone</Badge>}{noFloor && <Badge tone="warn">Needs floor</Badge>}{r.action === 'error' && <Badge tone="err">Failed, see Logs</Badge>}
                  </div>
                  <div className="order-4 flex basis-full items-end gap-3 xl:order-none xl:basis-auto">
                    <Field2 label="Floor"><NumberInput sm label="Floor price" value={it.floor} onChange={(v) => editItem(id, { floor: v })} w="w-full xl:w-20" /></Field2>
                    <Field2 label="Step"><NumberInput sm label="Step under" value={it.step} onChange={(v) => editItem(id, { step: v })} w="w-full xl:w-16" /></Field2>
                    <Field2 label="Ceiling"><NumberInput sm label="Ceiling price" value={it.ceiling} onChange={(v) => editItem(id, { ceiling: v })} w="w-full xl:w-20" /></Field2>
                  </div>
                  <span className="order-2 flex items-center gap-2 xl:order-none">
                    <Switch label={`Pricing on for ${o?.title || id}`} on={it.on !== false && !r.gone} disabled={!!r.gone} onChange={(v) => editItem(id, { on: v })} />
                    <button className="cursor-pointer rounded-lg border border-line p-1.5" aria-label="Remove from auto pricing" onClick={() => editItem(id, { auto: false })}><FiX /></button>
                  </span>
                </div>
                <RowNote id={id} d={d} state={o?.state} />
              </div>
            );
          })}
          <Pager total={autoRows.length} {...pg.auto} onChange={setPage('auto')} />
        </section>
      )}

      {isAuto && tab === 'settings' && (
        <section className="rounded-xl border border-line bg-card px-4">
          <SetRow title="Price type" help="Recommended follows the first seller in Eldorado's own list. Cheapest follows the seller with the lowest price. Both stay above your floor. Saves at once."><Seg label="Price type" value={d.priceBy || 'recommended'} onChange={(v) => call('priceBy', () => api.put(`${url}/price-by`, { by: v }))} options={[['recommended', 'Recommended'], ['cheapest', 'Cheapest']]} /></SetRow>
          <SetRow title="Bot runs every" help="Seconds between checks (30 to 300)."><NumberInput label="Seconds" step="1" value={cfg.runSeconds} onChange={(v) => edit((c) => { c.runSeconds = v; })} /></SetRow>
          <SetRow title={`Keep ${W.My} up to date`} help="Reads your list in the background, also when auto pricing is Off."><Switch label="Keep list up to date" on={cfg.listOn !== false} onChange={(v) => edit((c) => { c.listOn = v; })} /></SetRow>
          <SetRow title="Refresh every (seconds)" help="1 to 300."><NumberInput label="Seconds" step="1" value={cfg.listSeconds} onChange={(v) => edit((c) => { c.listSeconds = v; })} /></SetRow>
          <SetRow title="Raise prices" help="Raise a price when the other sellers raise theirs. Off means the bot only lowers."><Switch label="Raise prices" on={!!cfg.raise} onChange={(v) => edit((c) => { c.raise = v; })} /></SetRow>
          <SetRow title="Stop on error" help="A failed price change switches auto pricing off."><Switch label="Stop on error" on={cfg.stopOnError !== false} onChange={(v) => edit((c) => { c.stopOnError = v; })} /></SetRow>
        </section>
      )}

      {isAuto && tab === 'log' && (
        <section className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <input aria-label="Search logs" type="search" placeholder="Search logs" className={`${inCls} min-w-48`} value={f.lq} onChange={(e) => setF({ ...f, lq: e.target.value })} />
            <Button onClick={() => call('clear', () => api.delete(`${url}/log`))}>Clear logs</Button>
          </div>
          {!logs.length && <p className="rounded-xl border border-line bg-card p-6 text-center text-mut">Nothing logged yet.</p>}
          {slice('log', logs).map((x, i) => (
            <div key={i} className="rounded-lg border border-line bg-card p-3 text-sm"><time className="text-mut">{when(x.at || x.ts)}</time> <b>{x.title || ''}</b> {x.text || x.reason || x.message || x.action || x.kind}</div>
          ))}
          <Pager total={logs.length} {...pg.log} onChange={setPage('log')} />
        </section>
      )}

      {dirty && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-line bg-card px-4 py-3 md:ps-64">
          <span className="text-sm">You have unsaved changes.</span>
          <span className="flex gap-2"><Button onClick={() => setDraft(null)}>Discard</Button><Button variant="primary" onClick={save} disabled={busy === 'save'}>Save changes</Button></span>
        </div>
      )}

      <Modal open={!!askDel} title={`Delete this ${W.one}?`} onClose={() => setAskDel(null)}>
        <p className="mb-4 text-mut">{askDel?.title} will be deleted on Eldorado. This cannot be undone.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => setAskDel(null)}>Cancel</Button><Button variant="primary" onClick={async () => { await op('delete', [askDel.id]); setAskDel(null); }}>Delete</Button></div>
      </Modal>
    </div>
  );
}

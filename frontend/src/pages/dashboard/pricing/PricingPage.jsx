// My items / My top-ups and their Auto pricing. One page for both kinds; the server runs the pricing (the same engine as the extension).
import { Toast } from '../../../components/ui/Toast.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FiPause, FiPlay, FiRefreshCw, FiTrash2, FiX } from 'react-icons/fi';
import { api, errorCode } from '../../../api/client.js';
import { messageFor } from '../../../lib/messages.js';
import { Alert, Badge, Button, Modal, Seg, SetRow, Switch } from '../../../components/ui/index.js';
import { PageTitle } from '../../../components/layout/PageTitle.jsx';
import { Pager } from '../../../components/Pager.jsx';
import { ago } from '../../../lib/hooks.js';

const WORD = { items: { one: 'item', many: 'items', My: 'My items' }, topups: { one: 'top-up', many: 'top-ups', My: 'My top-ups' } };
const money = (n) => (n == null ? '–' : `$${Number(n).toFixed(2)}`);
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const clone = (o) => JSON.parse(JSON.stringify(o));
const TABS = [['items', 'list'], ['auto', 'Auto pricing'], ['settings', 'Settings'], ['log', 'Logs']];

function NumberInput({ value, onChange, label, step = '0.01', w = 'w-24' }) {
  return <input aria-label={label} inputMode="decimal" step={step} className={`${w} min-h-9 rounded-lg border border-line bg-surface px-2`} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)} />;
}

export default function PricingPage({ kind }) {
  const W = WORD[kind];
  const url = `/api/me/pricing/${kind}`;
  const [d, setD] = useState(null);
  const [draft, setDraft] = useState(null);
  const [tab, setTab] = useState('items');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [f, setF] = useState({ q: '', state: 'all', game: 'all', auto: 'all', lq: '', lk: 'all' });
  const [pg, setPg] = useState({ items: { page: 1, size: 25 }, auto: { page: 1, size: 25 }, log: { page: 1, size: 25 } });
  const [askLive, setAskLive] = useState(false);
  const [askDel, setAskDel] = useState(null);

  const fail = (e) => setErr(messageFor(errorCode(e)));
  const load = useCallback(async () => { try { const r = await api.get(url); setD(r.data); } catch (e) { fail(e); } }, [url]);
  useEffect(() => { setD(null); setDraft(null); load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);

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
  const save = async () => {
    for (const [id, it] of Object.entries(cfg.items)) if (it.auto && !(num(it.step) >= 0.01)) return setErr(`The step must be at least 0.01 (${(items.find((x) => x.id === id) || {}).title || id})`);
    const num2 = (c) => { Object.values(c.items).forEach((it) => { ['floor', 'ceiling', 'step'].forEach((k) => { it[k] = num(it[k]); }); }); ['runSeconds', 'listMinutes'].forEach((k) => { c[k] = num(c[k]); }); return c; };
    const r = await call('save', () => api.put(`${url}/config`, { config: num2(clone(cfg)) }));
    if (r) { setDraft(null); setNote('Saved'); }
  };
  const setMode = (m) => { if (m === d.config.mode) return; if (m === 'live') setAskLive(true); else call('mode', () => api.put(`${url}/mode`, { mode: 'off' })); };
  const refresh = async () => { const r = await call('refresh', () => api.post(`${url}/refresh`)); if (r?.result && r.result.ok === false) setErr(r.result.message || 'Eldorado did not answer'); };
  const op = (action, ids) => call(`op-${action}`, () => api.post(`${url}/op`, { action, ids }));

  const games = useMemo(() => [...new Set(items.map((x) => x.game).filter(Boolean))].sort(), [items]);
  const states = useMemo(() => [...new Set(items.map((x) => x.state).filter(Boolean))].sort(), [items]);
  const match = (x) => (!f.q || x.title.toLowerCase().includes(f.q.toLowerCase())) && (f.state === 'all' || x.state === f.state) && (f.game === 'all' || x.game === f.game);
  const slice = (key, arr) => { const { page, size } = pg[key]; return arr.slice((page - 1) * size, page * size); };
  const setPage = (key) => (p) => setPg((x) => ({ ...x, [key]: { ...x[key], ...p } }));

  if (!d) return err ? <Alert tone="error">{err}</Alert> : <p className="text-mut">Loading…</p>;
  const st = d.status;
  const autoIds = Object.keys(cfg.items).filter((id) => cfg.items[id].auto);
  const autoRows = autoIds.map((id) => ({ id, it: cfg.items[id], o: items.find((x) => x.id === id) })).filter(({ it, o }) => (!f.q || (o?.title || it.title || '').toLowerCase().includes(f.q.toLowerCase())) && (f.auto === 'all' || (f.auto === 'on') === (it.on !== false)));
  const myRows = items.filter(match);
  const logs = d.log.filter((x) => (f.lk === 'all' || x.kind === f.lk || x.action === f.lk) && (!f.lq || JSON.stringify(x).toLowerCase().includes(f.lq.toLowerCase())));

  const stateLine = st.locked ? <Badge tone="err">{st.locked}</Badge> : st.halt ? <Badge tone="err">Stopped</Badge> : d.config.mode === 'live' ? <Badge tone="ok">Running</Badge> : <Badge>Off</Badge>;

  return (
    <div className="grid gap-4">
      <PageTitle title={W.My}>
        <div className="flex flex-wrap items-center gap-3">{stateLine}<Seg label="Mode" value={d.config.mode} onChange={setMode} options={[['off', 'Off'], ['live', 'Live']]} />
          <Button onClick={refresh} disabled={busy === 'refresh'}><FiRefreshCw className={busy === 'refresh' ? 'animate-spin' : ''} /> Refresh</Button></div>
      </PageTitle>
      {err && <Toast tone="error">{err}</Toast>}
      {note && <Toast tone="ok">{note}</Toast>}
      {st.locked && <Alert tone="info">{st.locked}</Alert>}
      {st.halt && <Alert tone="error">Auto pricing stopped itself. {st.halt.why}</Alert>}
      {st.backoff && <Alert tone="info">Eldorado asked the bot to slow down. Pricing waits until {when(st.backoff.until)}.</Alert>}
      {st.readRest && <Alert tone="info">Reading other sellers is resting until {when(st.readRest.until)}. Prices stay as they are until then.</Alert>}
      <p className="text-sm text-mut">List read {d.listedAt ? ago(d.listedAt) : 'never'}. {st.lastCycle ? `Last check ${ago(st.lastCycle.at || st.lastCycle)}.` : ''}</p>

      <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
        {TABS.map(([k, t]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`cursor-pointer border-b-2 px-4 py-2 text-sm ${tab === k ? 'border-acc font-semibold' : 'border-transparent text-mut'}`}>{t === 'list' ? W.My : t}</button>)}
      </div>

      {tab === 'items' && (
        <section className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <input aria-label="Search" placeholder="Search" className="min-h-9 rounded-lg border border-line bg-surface px-3" value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setPage('items')({ page: 1 }); }} />
            <Select aria-label="Game" className="min-h-9 rounded-lg border border-line bg-surface px-2" value={f.game} onChange={(e) => setF({ ...f, game: e.target.value })}><option value="all">All games</option>{games.map((g) => <option key={g}>{g}</option>)}</Select>
            <Select aria-label="Status" className="min-h-9 rounded-lg border border-line bg-surface px-2" value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })}><option value="all">All statuses</option>{states.map((g) => <option key={g}>{g}</option>)}</Select>
          </div>
          {!myRows.length && <p className="rounded-xl border border-line bg-card p-6 text-center text-mut">{items.length ? 'Nothing matches the filters.' : `No ${W.many} read yet. Press Refresh.`}</p>}
          {slice('items', myRows).map((x) => {
            const auto = cfg.items[x.id]?.auto; const paused = /^paused$/i.test(x.state);
            return (
              <div key={x.id} className="grid items-center gap-3 rounded-xl border border-line bg-card p-3 sm:grid-cols-[1fr_auto_auto_auto]">
                <div className="min-w-0"><b className="block truncate">{x.title}</b><small className="text-mut">{x.game} · qty {x.qty ?? '–'}</small></div>
                <span className="font-ui font-bold">{money(x.usd ?? x.price)}</span>
                <Badge tone={paused ? 'warn' : /active/i.test(x.state) ? 'ok' : undefined}>{x.state || '–'}</Badge>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-mut">Auto</span>
                  <Switch label={`Auto pricing for ${x.title}`} on={!!auto} disabled={paused} onChange={(v) => { editItem(x.id, { auto: v, title: x.title, game: x.game }); setTab('auto'); }} />
                  <button className="cursor-pointer rounded-lg border border-line p-2" aria-label={paused ? 'Resume' : 'Pause'} onClick={() => op(paused ? 'resume' : 'pause', [x.id])}>{paused ? <FiPlay /> : <FiPause />}</button>
                  <button className="cursor-pointer rounded-lg border border-line p-2" aria-label="Delete" onClick={() => setAskDel(x)}><FiTrash2 /></button>
                </div>
              </div>
            );
          })}
          <Pager total={myRows.length} {...pg.items} onChange={setPage('items')} />
        </section>
      )}

      {tab === 'auto' && (
        <section className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <input aria-label="Search" placeholder="Search" className="min-h-9 rounded-lg border border-line bg-surface px-3" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
            <Select aria-label="Pricing" className="min-h-9 rounded-lg border border-line bg-surface px-2" value={f.auto} onChange={(e) => setF({ ...f, auto: e.target.value })}><option value="all">All</option><option value="on">Pricing on</option><option value="off">Pricing off</option></Select>
          </div>
          {!autoRows.length && <p className="rounded-xl border border-line bg-card p-6 text-center text-mut">No {W.many} on auto pricing. Switch Auto on under {W.My}.</p>}
          {slice('auto', autoRows).map(({ id, it, o }) => {
            const r = rt[id] || {};
            return (
              <div key={id} className="grid gap-3 rounded-xl border border-line bg-card p-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1"><b className="block truncate">{o?.title || it.title || id}</b>
                    <small className="text-mut">{r.gone ? 'Gone from Eldorado. Remove it and switch on the new offer.' : r.reason || 'Waiting for the next check'}</small></div>
                  <span className="font-ui font-bold">{money(r.current ?? o?.usd ?? o?.price)}</span>
                  {st.priceRest[id] && <Badge tone="warn">Holding until {new Date(st.priceRest[id]).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Badge>}
                  <Switch label="Pricing on" on={it.on !== false} onChange={(v) => editItem(id, { on: v })} />
                  <button className="cursor-pointer rounded-lg border border-line p-2" aria-label="Remove from auto pricing" onClick={() => editItem(id, { auto: false })}><FiX /></button>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <label className="flex items-center gap-2">Lowest price $<NumberInput label="Lowest price" value={it.floor} onChange={(v) => editItem(id, { floor: v })} /></label>
                  <label className="flex items-center gap-2">Highest price $<NumberInput label="Highest price" value={it.ceiling} onChange={(v) => editItem(id, { ceiling: v })} /></label>
                  <label className="flex items-center gap-2">Step $<NumberInput label="Step" value={it.step} onChange={(v) => editItem(id, { step: v })} w="w-20" /></label>
                  <span className="text-mut">First listed seller: {money(r.top ?? r.rival)}</span>
                </div>
              </div>
            );
          })}
          <Pager total={autoRows.length} {...pg.auto} onChange={setPage('auto')} />
        </section>
      )}

      {tab === 'settings' && (
        <section className="rounded-xl border border-line bg-card px-4">
          <SetRow title="Bot runs every" help="Seconds between checks (30 to 300)."><NumberInput label="Seconds" step="1" value={cfg.runSeconds} onChange={(v) => edit((c) => { c.runSeconds = v; })} /></SetRow>
          <SetRow title={`Keep ${W.My} up to date`} help="Reads your list in the background."><Switch label="Keep list up to date" on={cfg.listOn !== false} onChange={(v) => edit((c) => { c.listOn = v; })} /></SetRow>
          <SetRow title="Refresh every (minutes)" help="1 to 5."><NumberInput label="Minutes" step="1" value={cfg.listMinutes} onChange={(v) => edit((c) => { c.listMinutes = v; })} /></SetRow>
          <SetRow title="Raise prices" help="Raise a price when the other sellers raise theirs. Off means the bot only lowers."><Switch label="Raise prices" on={!!cfg.raise} onChange={(v) => edit((c) => { c.raise = v; })} /></SetRow>
          <SetRow title="Stop on error" help="A failed price change switches auto pricing off."><Switch label="Stop on error" on={cfg.stopOnError !== false} onChange={(v) => edit((c) => { c.stopOnError = v; })} /></SetRow>
        </section>
      )}

      {tab === 'log' && (
        <section className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <input aria-label="Search logs" placeholder="Search logs" className="min-h-9 rounded-lg border border-line bg-surface px-3" value={f.lq} onChange={(e) => setF({ ...f, lq: e.target.value })} />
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

      <Modal open={askLive} title={`Switch ${W.one} pricing to Live?`} onClose={() => setAskLive(false)}>
        <p className="mb-4 text-mut">The bot will change real prices on your Eldorado {W.many}.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => setAskLive(false)}>Cancel</Button><Button variant="primary" onClick={() => { setAskLive(false); call('mode', () => api.put(`${url}/mode`, { mode: 'live' })); }}>Go Live</Button></div>
      </Modal>
      <Modal open={!!askDel} title={`Delete this ${W.one}?`} onClose={() => setAskDel(null)}>
        <p className="mb-4 text-mut">{askDel?.title} will be deleted on Eldorado. This cannot be undone.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => setAskDel(null)}>Cancel</Button><Button variant="primary" onClick={() => { const id = askDel.id; setAskDel(null); op('delete', [id]); }}>Delete</Button></div>
      </Modal>
    </div>
  );
}

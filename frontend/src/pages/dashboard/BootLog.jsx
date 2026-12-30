// Boost bot, Logs tab: every request the bot looked at, with filters like the extension's log.
import { Toast } from '../../components/ui/Toast.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client.js';
import { Alert, Button, Modal } from '../../components/ui/index.js';
import { Pager } from '../../components/Pager.jsx';
import { useBot } from '../../settings/SettingsContext.jsx';
import { cls } from './service/fields.jsx';

const STATUS = [['offer', 'Offered'], ['skip', 'Skipped'], ['error', 'Errors'], ['other', 'Other']];
const RANGES = [['any', 'Any time'], ['1h', 'Last hour'], ['24h', 'Last 24 hours'], ['7d', 'Last 7 days'], ['custom', 'Custom range']];
const FIRST = { q: '', game: '', cat: '', range: 'any', from: '', to: '', status: new Set(STATUS.map(([k]) => k)) };
const when = (t) => { const d = new Date(t); return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString()}`; };

function Entry({ l, gameName }) {
  const kind = l.kind === 'request' ? (l.action === 'offer' ? 'offer' : 'skip') : l.kind;
  const f = l.fields || {};
  const detail = [f.currentRank && f.desiredRank ? `${f.currentRank} to ${f.desiredRank}` : '', f.queue, f.region, f.completion].filter(Boolean).join(', ');
  const why = (l.reasons || []).join('; ') || l.outcome || '';
  const edge = { offer: 'border-s-ok', skip: 'border-s-line', error: 'border-s-err' }[kind] || 'border-s-line';
  return (
    <div className={`border-s-4 ${edge} rounded-lg border border-line bg-card p-3`}>
      <div className="text-xs text-mut">{when(l.ts)}</div>
      {l.kind === 'request' ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <strong>{l.action === 'offer' ? `$${l.price} for ${l.delivery}` : 'Skipped'}</strong>
            <span className="rounded bg-card2 px-1.5 text-xs">{String(l.effective || l.mode || '').toUpperCase()}</span>
            <span className="text-sm text-mut">{[gameName(l), l.category].filter(Boolean).join(', ')}{l.buyer ? ` from ${l.buyer}` : ''}</span>
          </div>
          {detail && <div className="text-sm text-mut">{detail}</div>}
          {why && <div className="text-sm">{l.action === 'offer' ? l.outcome : why}</div>}
          {l.chatOutcome && <div className="text-sm">Chat: {l.chatOutcome}</div>}
          {l.chatPlan && <details className="mt-1 text-sm"><summary className="cursor-pointer">Chat message ({l.chatPlan.image ? 'text and image' : 'text'}, after {l.chatPlan.delaySeconds} s)</summary><pre className="whitespace-pre-wrap">{l.chatPlan.text}</pre></details>}
          {l.payload && <details className="mt-1 text-sm"><summary className="cursor-pointer">Exact request (not sent)</summary><pre className="overflow-auto text-xs">{l.payload.method} {l.payload.url}{'\n'}{JSON.stringify(l.payload.body, null, 2)}</pre></details>}
        </>
      ) : (
        <>
          <span className="rounded bg-card2 px-1.5 text-xs">{{ error: 'Error', sent: 'Sent', info: 'Info' }[l.kind] || l.kind}</span>
          <div className="text-sm">{l.text}</div>
        </>
      )}
    </div>
  );
}

export function BootLog() {
  const bot = useBot();
  const [f, setF] = useState(FIRST);
  const [pg, setPg] = useState({ page: 1, size: 25 });
  const [data, setData] = useState(null);
  const [ask, setAsk] = useState(null); // 'clear' | 'reset'
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    const params = { ...pg, q: f.q, game: f.game, cat: f.cat, range: f.range, status: [...f.status].join(',') };
    if (f.range === 'custom') { params.from = f.from ? new Date(f.from).getTime() : ''; params.to = f.to ? new Date(f.to).getTime() : ''; }
    setData((await api.get('/api/me/logs', { params })).data);
  }, [f, pg]);
  useEffect(() => { const t = setTimeout(() => load().catch(() => {}), f.q ? 200 : 0); return () => clearTimeout(t); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch) => { setPg((p) => ({ ...p, page: 1 })); setF((x) => ({ ...x, ...patch })); };
  const gameName = (l) => l.gameName || bot.S.games[l.game]?.name || (l.game ? `Game ${l.game}` : '');
  if (!data) return <p className="text-mut">Loading…</p>;
  const toggle = (k) => { const s = new Set(f.status); s.has(k) ? s.delete(k) : s.add(k); set({ status: s }); };
  const reset = () => { setPg((p) => ({ ...p, page: 1 })); setF({ ...FIRST, status: new Set(FIRST.status) }); };

  return (
    <div>
      <div className="mb-3 grid gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
        <input type="search" aria-label="Search the log" placeholder="Search buyer, rank, region, reason" value={f.q} onChange={(e) => set({ q: e.target.value })} className={cls} />
        <Select aria-label="Game" className={cls} value={f.game} onChange={(e) => set({ game: e.target.value, cat: '' })}>
          <option value="">All games</option>{data.games.map((g) => <option key={g.id} value={g.id}>{g.name || bot.S.games[g.id]?.name || `Game ${g.id}`}</option>)}
        </Select>
        <Select aria-label="Category" className={cls} value={f.cat} onChange={(e) => set({ cat: e.target.value })}>
          <option value="">All categories</option>{data.categories.map((c) => <option key={c}>{c}</option>)}
        </Select>
        <Select aria-label="Time" className={cls} value={f.range} onChange={(e) => set({ range: e.target.value })}>{RANGES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
      </div>
      {f.range === 'custom' && (
        <div className="mb-3 flex flex-wrap gap-3">
          <label className="grid gap-1 text-sm text-mut">From<input type="datetime-local" className={cls} value={f.from} onChange={(e) => set({ from: e.target.value })} /></label>
          <label className="grid gap-1 text-sm text-mut">To<input type="datetime-local" className={cls} value={f.to} onChange={(e) => set({ to: e.target.value })} /></label>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Show entries" className="flex flex-wrap gap-2">
          {STATUS.map(([k, t]) => <button key={k} aria-pressed={f.status.has(k)} onClick={() => toggle(k)} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${f.status.has(k) ? 'border-acc bg-soft' : 'border-line text-mut'}`}>{t} <b>{data.counts[k]}</b></button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-mut">{data.matched === data.total ? `${data.total} entries` : `${data.matched} of ${data.total} entries`}</span>
          <Button size="sm" onClick={reset}>Reset filters</Button><Button size="sm" onClick={load}>Refresh</Button>
          <Button size="sm" onClick={() => setAsk('reset')}>Reset starting point</Button><Button size="sm" variant="danger" onClick={() => setAsk('clear')}>Clear log</Button>
        </div>
      </div>
      {note && <div className="mb-3"><Toast tone="ok">{note}</Toast></div>}
      <div className="grid gap-2">
        {!data.total && <div className="rounded-xl border border-dashed border-line p-8 text-center text-mut">Nothing yet. When the bot is on, new requests show up here.</div>}
        {!!data.total && !data.matched && <div className="rounded-xl border border-dashed border-line p-8 text-center text-mut">No entries match these filters. Reset the filters to see everything.</div>}
        {data.entries.map((l) => <Entry key={l.id} l={l} gameName={gameName} />)}
      </div>
      <Pager page={data.page} size={data.size} total={data.matched} onChange={setPg} />
      <Modal open={!!ask} title={ask === 'clear' ? 'Clear the boost log?' : 'Reset the starting point?'} onClose={() => setAsk(null)}>
        <p className="mb-4 text-mut">{ask === 'clear' ? 'Every entry in the log is deleted. This cannot be undone.' : 'The bot forgets which requests it has seen. The next check sets a new starting point.'}</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setAsk(null)}>Cancel</Button>
          <Button variant={ask === 'clear' ? 'danger' : 'primary'} onClick={async () => {
            const a = ask; setAsk(null);
            if (a === 'clear') { await api.delete('/api/me/logs'); setPg((p) => ({ ...p, page: 1 })); await load(); } else { await api.post('/api/me/logs/reset-start'); setNote('Starting point reset.'); setTimeout(() => setNote(''), 3000); }
          }}>{ask === 'clear' ? 'Clear log' : 'Reset'}</Button>
        </div>
      </Modal>
    </div>
  );
}

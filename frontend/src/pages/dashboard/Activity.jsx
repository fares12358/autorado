// Activity: when the bot ran and what went wrong (including every 429 and 403 from Eldorado), plus the Limits table.
import { Select } from '../../components/ui/Select.jsx';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../api/client.js';
import { Badge, Button, Modal } from '../../components/ui/index.js';
import { Pager } from '../../components/Pager.jsx';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { useBot } from '../../settings/SettingsContext.jsx';
import { cls } from './service/fields.jsx';
import Limits from './Limits.jsx';

const HINT = {
  'live-stopped': 'Live stopped', 'chat-paused': 'Chat problem', 'rate-limit': 'Too many requests. The bot waits before it checks again', 'rate-limit-warning': 'Close to the request limit',
  forbidden: 'Blocked by Eldorado. The bot waits before it tries again', captcha: 'Captcha shown. Open Eldorado and complete it', challenge: 'Got a web page instead of data. Probably a captcha or the login page',
  auth: 'The access token was refused. Check your keys on Setup', server: 'Eldorado had a server error', network: 'The request did not reach Eldorado', http: 'Unexpected answer from Eldorado',
};
const MODE = { off: 'Off', dry: 'Dry', live: 'Live' };
const n = (x, w) => `${Number(x || 0).toLocaleString('en')} ${w}${x === 1 ? '' : 's'}`;
const len = (ms) => { const m = Math.round(ms / 60e3); return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const when = (t) => { const d = new Date(t); return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`; };
const TYPES = [['all', 'All'], ['run', 'Runs'], ['error', 'Errors']];

function Row({ x }) {
  const run = x.type === 'run';
  return (
    <div className={`grid gap-1 rounded-lg border p-3 sm:grid-cols-[110px_1fr_auto] ${run ? 'border-line' : 'border-err/40'} bg-card`}>
      <time className="text-sm text-mut">{when(x.ts)}</time>
      <div>
        <b>{run ? `${MODE[x.mode] || x.mode} run${x.from ? ', ' + len(x.ts - x.from) : ''}` : HINT[x.kind] || x.kind}</b>
        <small className="block text-mut">
          {run ? `${n(x.checks, 'check')}, ${n(x.offers, 'offer')}${x.mode === 'live' ? '' : ' worked out'}, ${x.skipped} skipped${x.errors ? `, ${n(x.errors, 'error')}` : ''}.`
            : [x.method, x.endpoint, x.section && `(${x.section})`, x.text].filter(Boolean).join(' ')}
        </small>
        {x.detail && <details className="text-sm"><summary className="cursor-pointer">Details</summary><pre className="whitespace-pre-wrap text-xs">{x.detail}</pre></details>}
      </div>
      <span className="self-start"><Badge tone={run ? (x.errors ? 'warn' : 'ok') : 'err'}>{run ? (x.errors ? 'With errors' : 'Done') : x.status ? `Error ${x.status}` : 'Error'}</Badge></span>
    </div>
  );
}

function Runs() {
  const bot = useBot();
  const [f, setF] = useState({ type: 'all', range: 'any', q: '' });
  const [pg, setPg] = useState({ page: 1, size: 25 });
  const [data, setData] = useState(null);
  const [ask, setAsk] = useState(false);
  const load = useCallback(async () => setData((await api.get('/api/me/activity', { params: { ...f, ...pg } })).data), [f, pg]);
  useEffect(() => { const t = setTimeout(() => load().catch(() => {}), f.q ? 200 : 0); return () => clearTimeout(t); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p) => { setPg((x) => ({ ...x, page: 1 })); setF((x) => ({ ...x, ...p })); };
  if (!data) return <p className="text-mut">Loading…</p>;
  const cell = (t, v, s) => <div className="rounded-xl border border-line bg-card p-3"><dt className="text-xs text-mut">{t}</dt><dd className="font-ui text-xl font-extrabold">{v}</dd><small className="text-mut">{s}</small></div>;
  return (
    <>
      <dl className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {cell('Boost bot', MODE[bot.saved.mode] || 'Off', bot.saved.mode === 'off' ? 'The bot is off' : 'Working')}
        {cell('Runs', data.last24h.runs, 'in the last 24 hours')}
        {cell('Errors', data.last24h.errors, 'in the last 24 hours')}
        {cell('Eldorado limits', 'Logged', 'every 429 and 403 is listed')}
      </dl>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input type="search" aria-label="Search runs and errors" placeholder="Search runs and errors" value={f.q} onChange={(e) => set({ q: e.target.value })} className={`${cls} min-w-48 flex-1`} />
        <div role="group" aria-label="Kind" className="inline-flex rounded-lg border border-line bg-card2 p-0.5">
          {TYPES.map(([k, t]) => <button key={k} aria-pressed={f.type === k} onClick={() => set({ type: k })} className={`min-h-8 cursor-pointer rounded-md px-3 text-sm ${f.type === k ? 'bg-acc font-semibold text-ink' : 'text-mut'}`}>{t} {data.counts[k === 'all' ? 'all' : k]}</button>)}
        </div>
        <Select aria-label="Time" className={cls} value={f.range} onChange={(e) => set({ range: e.target.value })}>
          {[['any', 'Any time'], ['1h', 'Last hour'], ['24h', 'Last 24 hours'], ['7d', 'Last 7 days']].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </Select>
        <Button variant="danger" onClick={() => setAsk(true)}>Clear</Button>
      </div>
      <div className="grid gap-2">
        {!data.matched && <div className="rounded-xl border border-dashed border-line p-8 text-center"><b>{data.total ? 'Nothing matches these filters' : 'Nothing yet'}</b><p className="text-mut">{data.total ? 'Change the kind, the time or the search.' : 'Runs show here once the bot is switched on.'}</p></div>}
        {data.entries.map((x, i) => <Row key={`${x.type}${x.ts}${i}`} x={x} />)}
      </div>
      <Pager page={data.page} size={data.size} total={data.matched} onChange={setPg} />
      <Modal open={ask} title="Clear the activity?" onClose={() => setAsk(false)}>
        <p className="mb-4 text-mut">All runs and errors up to now leave this page. The boost log stays.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => setAsk(false)}>Cancel</Button><Button variant="danger" onClick={async () => { setAsk(false); await api.delete('/api/me/activity'); setPg((p) => ({ ...p, page: 1 })); await load(); }}>Clear</Button></div>
      </Modal>
    </>
  );
}

export default function Activity() {
  const [qs, setQs] = useSearchParams();
  const tab = qs.get('tab') === 'limits' ? 'limits' : 'runs';
  return (
    <>
      <PageTitle title="Activity" />
      <p className="-mt-3 mb-4 text-mut">When the bot ran and what went wrong. Offers are in the Logs tab of the Boost bot.</p>
      <div role="tablist" className="mb-4 flex gap-2">
        {[['runs', 'Runs and errors'], ['limits', 'Limits']].map(([k, t]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setQs(k === 'runs' ? {} : { tab: k })} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm ${tab === k ? 'border-acc bg-acc font-semibold text-ink' : 'border-line'}`}>{t}</button>
        ))}
      </div>
      {tab === 'runs' ? <Runs /> : <Limits bare />}
    </>
  );
}

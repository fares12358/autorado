import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Toast } from '../../components/ui/Toast.jsx';
import { Badge, Card, Select } from '../../components/ui/index.js';
import { Pager } from '../../components/Pager.jsx';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { ago, usePolling } from '../../lib/hooks.js';

const BOTS = [['boost', 'Boost'], ['items', 'Items'], ['topups', 'Top-ups']];

export function BotBadges({ bots }) {
  return <span className="flex flex-wrap gap-1">{BOTS.map(([k, n]) => <Badge key={k} tone={bots?.[k] === 'live' ? 'ok' : 'idle'}>{n} {bots?.[k] === 'live' ? 'on' : 'off'}</Badge>)}</span>;
}

const anyLive = (b) => Object.values(b.bots || {}).includes('live');
// One state per account: off (no bot on), keys (Eldorado keys not working), waiting (holding after a limit), running (checked in the last minute), quiet (bot on but no recent check)
export function botState(b, now = Date.now()) {
  if (!anyLive(b)) return 'off';
  if (b.keys !== 'ok') return 'keys';
  if (b.backoffUntil) return 'waiting';
  return b.lastCheckAt && now - b.lastCheckAt < 60000 ? 'running' : 'quiet';
}
const STATES = { running: ['ok', 'Running'], waiting: ['warn', 'Waiting (limit)'], keys: ['err', 'Keys problem'], quiet: ['warn', 'No recent check'], off: ['idle', 'All bots off'] };

function Stat({ label, value, tone, active, onClick }) {
  const cls = `rounded-xl border p-3 text-start ${active ? 'border-ink bg-card2' : 'border-line bg-card'} ${onClick ? 'cursor-pointer hover:border-acc-t' : ''}`;
  const inner = <><p className={`font-ui text-2xl font-extrabold ${tone || ''}`}>{value}</p><p className="text-xs text-mut">{label}</p></>;
  return onClick ? <button type="button" aria-pressed={active} onClick={onClick} className={cls}>{inner}</button> : <div className={cls}>{inner}</div>;
}

// Every account with its bots. The bar on top is the overview; the filters narrow the list.
export default function Bots() {
  const { data, loading, error } = usePolling('/api/admin/bots', 10000);
  const [f, setF] = useState({ q: '', state: 'all', bot: 'all', who: 'all' });
  const [pg, setPg] = useState({ page: 1, size: 25 });
  const all = data?.bots || [];
  const now = Date.now();
  const rows0 = all.map((b) => [b, botState(b, now)]);
  const n = (s) => rows0.filter(([, x]) => x === s).length;
  const sum = (k) => all.reduce((t, b) => t + (b[k] || 0), 0);
  const set = (patch) => { setF((x) => ({ ...x, ...patch })); setPg((p) => ({ ...p, page: 1 })); };
  const q = f.q.trim().toLowerCase();
  const who = (b) => (f.who === 'all' ? true : f.who === 'blocked' ? b.blocked : f.who === 'expired' ? b.access.state === 'expired' : !b.blocked && b.access.state !== 'expired');
  const rows = rows0.filter(([b, s]) => (f.state === 'all' || s === f.state) && (f.bot === 'all' || (f.bot === 'none' ? !anyLive(b) : b.bots[f.bot] === 'live')) && who(b) && (!q || `${b.email} ${b.store || ''}`.toLowerCase().includes(q)));
  const page = rows.slice((pg.page - 1) * pg.size, pg.page * pg.size);
  return (
    <>
      <PageTitle title="Bots" />
      {error && <Toast tone="error">{error}</Toast>}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        <Stat label="Accounts" value={all.length} active={f.state === 'all'} onClick={() => set({ state: 'all' })} />
        <Stat label="Running" value={n('running')} tone="text-ok" active={f.state === 'running'} onClick={() => set({ state: 'running' })} />
        <Stat label="Waiting (limit)" value={n('waiting')} tone={n('waiting') ? 'text-acc-t' : ''} active={f.state === 'waiting'} onClick={() => set({ state: 'waiting' })} />
        <Stat label="Keys problem" value={n('keys')} tone={n('keys') ? 'text-err' : ''} active={f.state === 'keys'} onClick={() => set({ state: 'keys' })} />
        <Stat label="No recent check" value={n('quiet')} tone={n('quiet') ? 'text-acc-t' : ''} active={f.state === 'quiet'} onClick={() => set({ state: 'quiet' })} />
        <Stat label="All bots off" value={n('off')} active={f.state === 'off'} onClick={() => set({ state: 'off' })} />
        <Stat label="Offers today" value={sum('offersToday')} />
        <Stat label="Limit hits, 24 h" value={sum('limits24h')} tone={sum('limits24h') ? 'text-err' : ''} />
      </div>
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <input type="search" aria-label="Search" placeholder="Search email or store" autoComplete="off" className="min-h-9 min-w-48 flex-1 rounded-lg border border-line bg-surface px-3" value={f.q} onChange={(e) => set({ q: e.target.value })} />
          <Select aria-label="State" value={f.state} onChange={(e) => set({ state: e.target.value })}>
            <option value="all">All states</option>{Object.entries(STATES).map(([k, [, name]]) => <option key={k} value={k}>{name}</option>)}
          </Select>
          <Select aria-label="Bot" value={f.bot} onChange={(e) => set({ bot: e.target.value })}>
            <option value="all">Any bot</option>{BOTS.map(([k, name]) => <option key={k} value={k}>{name} on</option>)}<option value="none">No bot on</option>
          </Select>
          <Select aria-label="Account" value={f.who} onChange={(e) => set({ who: e.target.value })}>
            <option value="all">All accounts</option><option value="live">Active accounts</option><option value="expired">Expired accounts</option><option value="blocked">Disabled accounts</option>
          </Select>
          <span className="text-sm text-mut">{rows.length === all.length ? `${all.length} accounts` : `${rows.length} of ${all.length} accounts`}</span>
        </div>
        {!loading && !rows.length && <p className="rounded-xl border border-dashed border-line p-6 text-center text-mut">{all.length ? 'No account matches the filters.' : 'No accounts yet.'}</p>}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-mut"><tr><th className="py-2 text-start">Account</th><th className="text-start">Store</th><th className="px-3 text-start">Bots</th><th className="text-start">State</th><th className="text-start">Last check</th><th className="text-end">Offers today</th><th className="text-end">Errors today</th><th className="text-end">Limit hits 24 h</th><th className="text-end">Waiting chats</th></tr></thead>
              <tbody>{page.map(([b, s]) => (
                <tr key={b.id} className="border-t border-line">
                  <td className="py-2"><Link className="font-medium underline-offset-2 hover:underline" to={`/admin/users/${b.id}`}>{b.email}</Link>{(b.blocked || b.access.state === 'expired') && <><br /><span className="text-xs text-err">{b.blocked ? 'Disabled account' : 'Expired account'}</span></>}</td>
                  <td>{b.store || '—'}</td><td className="px-3"><BotBadges bots={b.bots} /></td>
                  <td><Badge tone={STATES[s][0]}>{STATES[s][1]}</Badge></td><td>{s === 'off' ? '—' : ago(b.lastCheckAt, now)}</td>
                  <td className="text-end">{b.offersToday}</td><td className={`text-end ${b.errorsToday ? 'text-err' : ''}`}>{b.errorsToday}</td>
                  <td className={`text-end ${b.limits24h ? 'text-err' : ''}`}>{b.limits24h}</td><td className="text-end">{b.waitingChats}</td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
        <Pager total={rows.length} {...pg} onChange={setPg} />
        <p className="mt-3 text-xs text-mut">Add users in batches (2, 5, 10, 20). Grow only while limit hits and errors stay near zero. <Link className="underline" to="/admin/limits">Open Limits</Link></p>
      </Card>
    </>
  );
}

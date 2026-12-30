import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api/client.js';
import { Alert, Badge, Button, Card, Input, PasswordInput, Select, Toggle } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { adminAuth } from '../../auth/makeAuth.jsx';
import { fmtDay, useAction, useFetch } from '../../lib/hooks.js';
import { can } from './AdminLayout.jsx';

const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const fromDateInput = (v) => (v ? new Date(v + 'T23:59:59Z').toISOString() : null);

const AREAS = [['boost', 'Boost'], ['items', 'Items'], ['topups', 'Top-ups'], ['importer', 'Importer']];

export function PermissionsEditor({ value, onChange }) {
  const { data } = useFetch('/api/admin/games');
  const [q, setQ] = useState('');
  const [area, setArea] = useState('');
  const all = value.games.includes('*');
  const norm = value.games.map((g) => (g === 'lol' ? '17' : g)); // "lol" is the old name for 17
  const has = (id) => norm.includes(id);
  const toggle = (id) => onChange({ ...value, games: has(id) ? norm.filter((g) => g !== id) : [...norm, id] });
  const list = (data?.games || []).filter((g) => (!q || g.name.toLowerCase().includes(q.toLowerCase())) && (!area || g[area]));
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {AREAS.map(([k, name]) => (
          <Toggle key={k} label={name} checked={!!value[k]} onChange={(v) => onChange({ ...value, [k]: v })} />
        ))}
      </div>
      {value.importer && (
        <label className="flex items-center gap-2 text-sm">Importer: most items per day
          <input type="number" min="1" max="1000" className="min-h-9 w-24 rounded-lg border border-line bg-surface px-2" value={value.importerPerDay ?? 100}
            onChange={(e) => onChange({ ...value, importerPerDay: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </label>
      )}
      <Toggle label="All games" checked={all} onChange={(v) => onChange({ ...value, games: v ? ['*'] : [] })} />
      {!all && (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            <div className="min-w-48 flex-1"><Input placeholder="Search games" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <Select value={area} onChange={(e) => setArea(e.target.value)} aria-label="Show games of">
              <option value="">All areas</option>
              {AREAS.map(([k, name]) => <option key={k} value={k}>{name} games</option>)}
            </Select>
          </div>
          <div className="grid max-h-72 gap-1 overflow-y-auto rounded-lg border border-line p-1">
            {list.map((g) => (
              <button type="button" key={g.id} aria-pressed={has(g.id)} onClick={() => toggle(g.id)}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-md px-3 py-1.5 text-start text-sm ${has(g.id) ? 'bg-ink text-white' : 'hover:bg-card2'}`}>
                <span>{g.name}</span>
                <span className="flex gap-1">{AREAS.filter(([k]) => g[k]).map(([k, name]) => <span key={k} className={`rounded-full px-2 text-[11px] ${has(g.id) ? 'bg-white/20' : 'bg-card2 text-mut'}`}>{name}</span>)}</span>
              </button>
            ))}
            {!list.length && <p className="p-2 text-sm text-mut">No game matches.</p>}
          </div>
          <span className="text-xs text-mut">{value.games.length} selected</span>
        </div>
      )}
    </div>
  );
}

function EditUser({ user, onClose, onSaved, canWrite }) {
  const [perm, setPerm] = useState(user.permissions || { boost: false, items: false, topups: false, importer: false, games: [] });
  const [trial, setTrial] = useState(toDateInput(user.access.trialEndsAt));
  const [sub, setSub] = useState(toDateInput(user.access.subscriptionEndsAt));
  const save = useAction(async (extra = {}) => {
    await api.patch(`/api/admin/users/${user.id}`, { permissions: perm, trialEndsAt: fromDateInput(trial), subscriptionEndsAt: fromDateInput(sub), ...extra });
    onSaved();
  });
  const info = useFetch(`/api/admin/users/${user.id}`);
  const logout = useAction(async () => { await api.post(`/api/admin/users/${user.id}/logout`); setDone('Signed out on every device.'); });
  const [done, setDone] = useState('');
  const extend = (days) => {
    const cur = sub && new Date(sub) > new Date() ? new Date(sub) : new Date();
    cur.setDate(cur.getDate() + days);
    setSub(cur.toISOString().slice(0, 10));
  };
  const d = info.data;
  return (
    <div className="grid gap-4">
      {d && (
        <div className="grid gap-1 rounded-lg bg-card2 p-3 text-sm">
          <div className="flex justify-between"><span className="text-mut">Store</span><b>{d.setup.store?.name || (d.setup.pendingClaim ? `${d.setup.pendingClaim.storeName} (waiting)` : '—')}</b></div>
          <div className="flex justify-between"><span className="text-mut">Eldorado keys</span><span>{d.setup.credentials ? d.setup.credentials.status : 'none'}</span></div>
          <div className="flex justify-between"><span className="text-mut">Bot</span><span>{d.bot.mode === 'live' ? 'Live' : 'Off'}{d.bot.games.length ? `, ${d.bot.games.join(', ')}` : ''}</span></div>
        </div>
      )}
      <PermissionsEditor value={perm} onChange={setPerm} />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Trial ends" type="date" value={trial} onChange={(e) => setTrial(e.target.value)} />
        <Input label="Paid until" type="date" value={sub} onChange={(e) => setSub(e.target.value)} />
      </div>
      {canWrite && <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-mut">Extend paid time:</span>
        <Button size="sm" onClick={() => extend(30)}>+30 days</Button><Button size="sm" onClick={() => extend(365)}>+1 year</Button>
        <Button size="sm" onClick={() => setSub('2099-12-31')}>Permanent</Button><Button size="sm" onClick={() => setSub('')}>Clear</Button></div>}
      {done && <Alert tone="ok">{done}</Alert>}
      <Alert tone="error">{logout.error}</Alert>
      <Alert tone="error">{save.error}</Alert>
      {canWrite && (
        <div className="flex flex-wrap justify-between gap-2">
          <div className="flex gap-2"><Button variant="danger" onClick={() => save.run({ status: user.status === 'banned' ? 'active' : 'banned' })}>{user.status === 'banned' ? 'Unblock' : 'Block account'}</Button><Button loading={logout.loading} onClick={() => logout.run()}>Sign out everywhere</Button></div>
          <div className="flex gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.loading} onClick={() => save.run()}>Save</Button></div>
        </div>
      )}
    </div>
  );
}

export default function Users() {
  const { account } = adminAuth.useAuth();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(null);
  const { data, loading, error, reload } = useFetch(`/api/admin/users?q=${encodeURIComponent(q)}`);
  const tone = { trial: 'warn', subscribed: 'ok', expired: 'err' };
  return (
    <>
      <PageTitle title="Users"><div className="w-full sm:w-64"><Input placeholder="Search email" value={q} onChange={(e) => setQ(e.target.value)} /></div></PageTitle>
      <Card>
        {error && <Alert tone="error">{error}</Alert>}
        {!loading && !data?.users.length && <p className="text-mut">No users.</p>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-mut"><tr><th className="py-2 text-start">Email</th><th className="text-start">Status</th><th className="text-start">Access</th><th className="text-start">Ends</th><th /></tr></thead>
            <tbody>{data?.users.map((u) => (
              <tr key={u.id} className="border-t border-line">
                <td className="py-2">{u.email}</td>
                <td><Badge tone={u.status === 'active' ? 'ok' : u.status === 'banned' ? 'err' : 'idle'}>{u.status}</Badge></td>
                <td><Badge tone={tone[u.access.state]}>{u.access.state}</Badge></td>
                <td>{fmtDay(u.access.subscriptionEndsAt || u.access.trialEndsAt)}</td>
                <td className="text-end"><Button size="sm" onClick={() => setEditing(u)}>Open</Button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Card>
      <Modal open={!!editing} title={editing?.email} onClose={() => setEditing(null)}>
        {editing && <EditUser user={editing} canWrite={can(account, 'users.write')} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      </Modal>
    </>
  );
}

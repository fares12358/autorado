import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api/client.js';
import { Alert, Badge, Button, Card, Input, PasswordInput, Select, Toggle } from '../../components/ui/index.js';
import { Pager } from '../../components/Pager.jsx';
import { AccountHistory } from './History.jsx';
import { AREAS as AREA_LIST, endOf, endText, isPermanent, statusOf, STATUS } from './accountStatus.js';
import { BotBadges } from './Bots.jsx';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { adminAuth } from '../../auth/makeAuth.jsx';
import { fmtDay, useAction, useFetch } from '../../lib/hooks.js';
import { can } from './AdminLayout.jsx';

const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const fromDateInput = (v) => (v ? new Date(v + 'T23:59:59Z').toISOString() : null);

const AREAS = [['boost', 'Boost', 'gamesBoost'], ['items', 'Items', 'gamesItems'], ['topups', 'Top-ups', 'gamesTopups'], ['importer', 'Importer', 'gamesImporter']];
const norm = (l) => (l || []).map((g) => (g === 'lol' ? '17' : g)); // "lol" is the old name for 17

// One area: on or off, and which games it works with. An area without its own list uses the old shared list.
function AreaBox({ area, name, gk, value, onChange, games }) {
  const [q, setQ] = useState('');
  const on = !!value[area];
  const list = norm(value[gk] ?? value.games);
  const all = list.includes('*');
  const set = (l) => onChange({ ...value, [gk]: l });
  const toggle = (id) => set(list.includes(id) ? list.filter((g) => g !== id) : [...list, id]);
  const shown = games.filter((g) => g[area] && (!q || g.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <section className={`rounded-xl border p-3 ${on ? 'border-line' : 'border-line opacity-70'}`}>
      <Toggle label={name} checked={on} onChange={(v) => onChange({ ...value, [area]: v, [gk]: value[gk] ?? list })} />
      {on && (
        <div className="mt-3 grid gap-2">
          {area === 'importer' && (
            <label className="flex items-center gap-2 text-sm">Most items per day
              <input type="number" min="1" max="1000" className="min-h-9 w-24 rounded-lg border border-line bg-surface px-2" value={value.importerPerDay ?? 100}
                onChange={(e) => onChange({ ...value, importerPerDay: e.target.value === '' ? undefined : Number(e.target.value) })} />
            </label>
          )}
          <Toggle label={`All ${name.toLowerCase()} games`} checked={all} onChange={(v) => set(v ? ['*'] : [])} />
          {!all && (
            <>
              <Input placeholder={`Search ${name.toLowerCase()} games`} autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
                {shown.map((g) => (
                  <button type="button" key={g.id} aria-pressed={list.includes(g.id)} onClick={() => toggle(g.id)}
                    className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${list.includes(g.id) ? 'border-ink bg-ink text-white' : 'border-line bg-surface'}`}>{g.name}</button>
                ))}
                {!shown.length && <p className="text-sm text-mut">No game matches.</p>}
              </div>
              <span className="text-xs text-mut">{list.length} selected</span>
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function PermissionsEditor({ value, onChange }) {
  const { data } = useFetch('/api/admin/games');
  const games = data?.games || [];
  return (
    <div className="grid items-start gap-3 md:grid-cols-2">
      {AREAS.map(([area, name, gk]) => <AreaBox key={area} area={area} name={name} gk={gk} value={value} onChange={onChange} games={games} />)}
    </div>
  );
}

const EMPTY_PERM = { boost: false, items: false, topups: false, importer: false, games: [] };

// One page for both "Add user" (no id) and "Edit user" (id in the address).
export function UserPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { account } = adminAuth.useAuth();
  const canWrite = can(account, 'users.write');
  const info = useFetch(id ? `/api/admin/users/${id}` : null);
  const defs = useFetch(id ? null : '/api/admin/defaults');
  if (id ? info.loading : defs.loading) return <PageTitle title={id ? 'User' : 'Add user'} />;
  if (id && !info.data) return <><PageTitle title="User" /><Alert tone="error">{info.error || 'Not found'}</Alert></>;
  return <UserForm key={id || 'new'} id={id} data={info.data} defaults={defs.data?.defaults} canWrite={canWrite} onDone={() => nav('/admin/users')} />;
}

const randomPass = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 54]).join('');

function Row({ label, children }) { return <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-mut">{label}</span><span className="text-end">{children}</span></div>; }

function UserForm({ id, data, defaults, canWrite, onDone }) {
  const user = data?.user;
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [perm, setPerm] = useState(user?.permissions || structuredClone(defaults?.permissions || EMPTY_PERM));
  const [trial, setTrial] = useState(user ? toDateInput(user.access.trialEndsAt) : toDateInput(new Date(Date.now() + (defaults?.trialDays ?? 7) * 86400000)));
  const [sub, setSub] = useState(user ? toDateInput(user.access.subscriptionEndsAt) : '');
  const [note, setNote] = useState(user?.note || '');
  const [cur, setCur] = useState(user);
  const [msg, setMsg] = useState('');
  const [newPw, setNewPw] = useState('');
  const [shownPw, setShownPw] = useState('');
  const body = (extra = {}) => ({ permissions: perm, trialEndsAt: fromDateInput(trial), subscriptionEndsAt: fromDateInput(sub), note, ...extra });
  const save = useAction(async (extra = {}) => {
    if (id) await api.patch(`/api/admin/users/${id}`, body(extra));
    else await api.post('/api/admin/users', body({ email: email.trim().toLowerCase(), password: pw }));
    onDone();
  });
  // Quick actions save at once and stay on the page.
  const quick = useAction(async (patch, done) => {
    const { data: d } = await api.patch(`/api/admin/users/${id}`, patch);
    setCur(d.user); setSub(toDateInput(d.user.access.subscriptionEndsAt)); setTrial(toDateInput(d.user.access.trialEndsAt)); setMsg(done);
  });
  const logout = useAction(async () => { await api.post(`/api/admin/users/${id}/logout`); setMsg('Signed out on every device.'); });
  const setPassword = useAction(async () => { await api.patch(`/api/admin/users/${id}`, { password: newPw }); setShownPw(newPw); setNewPw(''); setMsg('Password changed. The user is signed out everywhere.'); });
  const extend = (days) => {
    const base = cur.access.subscriptionEndsAt && new Date(cur.access.subscriptionEndsAt) > new Date() ? new Date(cur.access.subscriptionEndsAt) : new Date();
    base.setDate(base.getDate() + days);
    return quick.run({ subscriptionEndsAt: base.toISOString() }, `Paid time extended to ${fmtDay(base)}.`);
  };
  const setup = data?.setup;
  const s = cur ? statusOf(cur) : null;
  const copy = (t) => navigator.clipboard?.writeText(t).then(() => setMsg('Copied.'));
  return (
    <>
      <PageTitle title={id ? cur.email : 'Add user'}><Link to="/admin/users" className="text-sm underline">Back to users</Link></PageTitle>
      <div className="grid gap-4">
        {id && (
          <Card title="Account">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Badge tone={STATUS[s][0]}>{STATUS[s][1]}</Badge>
              <Badge tone={{ trial: 'warn', subscribed: 'ok', expired: 'err' }[cur.access.state]}>{{ trial: 'Trial', subscribed: 'Paid', expired: 'Ended' }[cur.access.state]}</Badge>
              <span className="text-sm text-mut">Added {fmtDay(cur.createdAt)}</span>
              <Button size="sm" onClick={() => copy(cur.email)}>Copy email</Button>
            </div>
            <div className="grid gap-2 text-sm md:grid-cols-2 md:gap-x-10">
              <Row label="Access ends"><b>{isPermanent(cur) ? 'Permanent' : fmtDay(endOf(cur))}</b>{!isPermanent(cur) && <span className="ms-2 text-mut">{endText(cur)}</span>}</Row>
              <Row label="Store"><b>{setup.store?.name || (setup.pendingClaim ? `${setup.pendingClaim.storeName} (waiting)` : '—')}</b></Row>
              <Row label="Eldorado keys">{setup.credentials ? setup.credentials.status : 'none'}</Row>
              <Row label="Bots"><BotBadges bots={data.bots} /></Row>
              {data.bot.games.length > 0 && <Row label="Boost games">{data.bot.games.join(', ')}</Row>}
            </div>
          </Card>
        )}
        {id && canWrite && (
          <Card title="Quick actions">
            <p className="mb-2 text-sm text-mut">These save at once.</p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-mut">Extend paid time:</span>
              {[[7, '+7 days'], [30, '+30 days'], [365, '+1 year']].map(([d, n]) => <Button key={d} size="sm" disabled={quick.loading} onClick={() => extend(d)}>{n}</Button>)}
              <Button size="sm" onClick={() => quick.run({ subscriptionEndsAt: '2099-12-31T23:59:59Z' }, 'Access is now permanent.')}>Permanent</Button>
              <span className="mx-1 hidden h-6 w-px bg-line sm:block" />
              <Button size="sm" variant={cur.status === 'banned' ? 'primary' : 'danger'} onClick={() => quick.run({ status: cur.status === 'banned' ? 'active' : 'banned' }, cur.status === 'banned' ? 'Account enabled.' : 'Account disabled and signed out.')}>{cur.status === 'banned' ? 'Enable account' : 'Disable account'}</Button>
              <Button size="sm" loading={logout.loading} onClick={() => logout.run()}>Sign out everywhere</Button>
            </div>
          </Card>
        )}
        {!id && (
          <Card title="Login">
            <form autoComplete="off" onSubmit={(e) => e.preventDefault()} className="grid gap-3 sm:grid-cols-2">
              <Input label="Email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
              <PasswordInput label="Password (8 characters or more)" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </form>
            <p className="mt-2 text-xs text-mut">The account is active at once, no email code. Tell the user the password; they can change it on the Account page.</p>
          </Card>
        )}
        {id && canWrite && (
          <Card title="Password">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-56 flex-1"><Input label="New password (8 characters or more)" autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} /></div>
              <Button onClick={() => setNewPw(randomPass())}>Generate</Button>
              <Button variant="primary" disabled={newPw.length < 8} loading={setPassword.loading} onClick={() => setPassword.run()}>Set password</Button>
            </div>
            {shownPw && <p className="mt-3 rounded-lg bg-card2 p-3 text-sm">New password: <b className="font-mono">{shownPw}</b> <Button size="sm" onClick={() => copy(shownPw)}>Copy</Button><br /><span className="text-mut">It is shown only now. Send it to the user.</span></p>}
            <Alert tone="error">{setPassword.error}</Alert>
          </Card>
        )}
        <Card title="What this account can use"><PermissionsEditor value={perm} onChange={setPerm} /></Card>
        <Card title="Time">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Trial ends" type="date" value={trial} onChange={(e) => setTrial(e.target.value)} />
            <Input label="Paid until" type="date" value={sub} onChange={(e) => setSub(e.target.value)} />
          </div>
          {canWrite && <div className="mt-3 flex flex-wrap items-center gap-2 text-sm"><span className="text-mut">Quick set:</span>
            <Button size="sm" onClick={() => setSub('2099-12-31')}>Permanent</Button><Button size="sm" onClick={() => setSub('')}>Clear paid time</Button></div>}
        </Card>
        <Card title="Note"><Input label="Private note (only admins see it)" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Card>
        {msg && <Alert tone="ok">{msg}</Alert>}
        {id && <AccountHistory id={id} stamp={msg} />}
        <Alert tone="error">{quick.error || logout.error || save.error}</Alert>
        {canWrite ? (
          <div className="flex justify-end gap-2"><Button onClick={onDone}>Cancel</Button><Button variant="primary" loading={save.loading} onClick={() => save.run()}>{id ? 'Save changes' : 'Add user'}</Button></div>
        ) : <p className="text-sm text-mut">You can look but not change users.</p>}
      </div>
    </>
  );
}

const TABS = [['all', 'All accounts'], ['expired', 'Expired'], ['soon', 'Expiring soon'], ['off', 'Disabled']];
const SORTS = [['new', 'Newest first'], ['email', 'Email (A to Z)'], ['end', 'Ending soonest']];

function StatCard({ label, value, tone, onClick, active }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`cursor-pointer rounded-xl border p-3 text-start ${active ? 'border-ink bg-card2' : 'border-line bg-card hover:border-acc-t'}`}>
      <p className={`font-ui text-2xl font-extrabold ${tone || ''}`}>{value}</p>
      <p className="text-xs text-mut">{label}</p>
    </button>
  );
}

export default function Users() {
  const { account } = adminAuth.useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ tab: 'all', q: '', area: 'all', sort: 'new' });
  const [pg, setPg] = useState({ page: 1, size: 25 });
  const { data, loading, error } = useFetch('/api/admin/users');
  const all = data?.users || [];
  const st = useMemo(() => all.map((u) => [u, statusOf(u)]), [all]);
  const count = (fn) => st.filter(([u, s]) => fn(u, s)).length;
  const counts = { all: all.length, expired: count((_u, s) => s === 'expired'), soon: count((_u, s) => s === 'soon'), off: count((_u, s) => s === 'off') };
  const paid = count((u, s) => u.access.state === 'subscribed' && (s === 'active' || s === 'soon'));
  const trial = count((u, s) => u.access.state === 'trial' && (s === 'active' || s === 'soon'));
  const set = (patch) => { setF((x) => ({ ...x, ...patch })); setPg((p) => ({ ...p, page: 1 })); };
  const q = f.q.trim().toLowerCase();
  const rows = st
    .filter(([u, s]) => (f.tab === 'all' || s === f.tab) && (f.area === 'all' || u.permissions?.[f.area]) && (!q || `${u.email} ${u.store || ''}`.toLowerCase().includes(q)))
    .sort(([a], [b]) => (f.sort === 'email' ? a.email.localeCompare(b.email) : f.sort === 'end' ? (new Date(endOf(a) || 8.64e15) - new Date(endOf(b) || 8.64e15)) : 0));
  const page = rows.slice((pg.page - 1) * pg.size, pg.page * pg.size);
  return (
    <>
      <PageTitle title="Users">{can(account, 'users.write') && <Button variant="primary" onClick={() => nav('/admin/users/new')}>Add user</Button>}</PageTitle>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="All accounts" value={counts.all} active={f.tab === 'all'} onClick={() => set({ tab: 'all' })} />
        <StatCard label="Paid" value={paid} tone="text-ok" onClick={() => set({ tab: 'all' })} />
        <StatCard label="On trial" value={trial} onClick={() => set({ tab: 'all' })} />
        <StatCard label="Expiring in 7 days" value={counts.soon} tone={counts.soon ? 'text-acc-t' : ''} active={f.tab === 'soon'} onClick={() => set({ tab: 'soon' })} />
        <StatCard label="Expired" value={counts.expired} tone={counts.expired ? 'text-err' : ''} active={f.tab === 'expired'} onClick={() => set({ tab: 'expired' })} />
        <StatCard label="Disabled" value={counts.off} tone={counts.off ? 'text-err' : ''} active={f.tab === 'off'} onClick={() => set({ tab: 'off' })} />
      </div>
      <Card>
        <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-line">
          {TABS.map(([k, n]) => (
            <button key={k} role="tab" aria-selected={f.tab === k} onClick={() => set({ tab: k })}
              className={`-mb-px cursor-pointer border-b-2 px-3 py-2 text-sm ${f.tab === k ? 'border-acc font-bold' : 'border-transparent text-mut hover:text-tx'}`}>
              {n} <span className="ms-1 rounded-full bg-card2 px-2 text-xs">{counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <input type="search" aria-label="Search" placeholder="Search email or store" autoComplete="off" className="min-h-9 min-w-48 flex-1 rounded-lg border border-line bg-surface px-3" value={f.q} onChange={(e) => set({ q: e.target.value })} />
          <Select aria-label="Section" value={f.area} onChange={(e) => set({ area: e.target.value })}>
            <option value="all">All sections</option>{AREA_LIST.map(([k, n]) => <option key={k} value={k}>{n} allowed</option>)}
          </Select>
          <Select aria-label="Sort" value={f.sort} onChange={(e) => set({ sort: e.target.value })}>{SORTS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select>
          <span className="text-sm text-mut">{rows.length === all.length ? `${all.length} accounts` : `${rows.length} of ${all.length} accounts`}</span>
        </div>
        {!loading && !rows.length && <p className="rounded-xl border border-dashed border-line p-6 text-center text-mut">{all.length ? 'No account matches. Change the tab, search or filters.' : 'No accounts yet.'}</p>}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-mut"><tr><th className="py-2 text-start">Account</th><th className="text-start">Store</th><th className="text-start">Access</th><th className="text-start">Ends</th><th className="text-start">Sections</th><th className="text-start">Status</th><th /></tr></thead>
              <tbody>{page.map(([u, s]) => (
                <tr key={u.id} className="cursor-pointer border-t border-line hover:bg-card2" onClick={() => nav(`/admin/users/${u.id}`)}>
                  <td className="py-2"><b className="font-medium">{u.email}</b><br /><span className="text-xs text-mut">Added {fmtDay(u.createdAt)}</span></td>
                  <td>{u.store || <span className="text-mut">—</span>}</td>
                  <td><Badge tone={{ trial: 'warn', subscribed: 'ok', expired: 'err' }[u.access.state]}>{{ trial: 'Trial', subscribed: 'Paid', expired: 'Ended' }[u.access.state]}</Badge></td>
                  <td>{isPermanent(u) ? 'Permanent' : fmtDay(endOf(u))}{!isPermanent(u) && <><br /><span className={`text-xs ${s === 'expired' ? 'text-err' : s === 'soon' ? 'text-acc-t' : 'text-mut'}`}>{endText(u)}</span></>}</td>
                  <td><span className="flex flex-wrap gap-1">{AREA_LIST.filter(([k]) => u.permissions?.[k]).map(([k, n]) => <Badge key={k} tone="idle">{n}</Badge>)}{!AREA_LIST.some(([k]) => u.permissions?.[k]) && <span className="text-mut">None</span>}</span></td>
                  <td><Badge tone={STATUS[s][0]}>{STATUS[s][1]}</Badge></td>
                  <td className="text-end"><Button size="sm" onClick={(e) => { e.stopPropagation(); nav(`/admin/users/${u.id}`); }}>Open</Button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <Pager total={rows.length} {...pg} onChange={setPg} />
      </Card>
    </>
  );
}

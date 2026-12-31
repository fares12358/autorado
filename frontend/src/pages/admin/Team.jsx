import { useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api/client.js';
import { Alert, Badge, Button, Card, Input, PasswordInput, Select, Toggle } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { useAction, useFetch } from '../../lib/hooks.js';

// Plain words for the permission codes ("users.read" and so on).
const SECTION_NAME = { users: 'Users and bots', stores: 'Store approvals', settings: 'New account defaults and engine', limits: 'Limits', admins: 'Admins and roles' };
const ACTION_NAME = { read: 'Can look', write: 'Can change', approve: 'Can approve', manage: 'Can manage' };
const bySection = (perms) => perms.reduce((m, p) => { const [s, a] = p.split('.'); (m[s] ||= []).push([p, a]); return m; }, {});

function Tabs() {
  const cls = ({ isActive }) => `-mb-px border-b-2 px-3 py-2 text-sm ${isActive ? 'border-acc font-bold' : 'border-transparent text-mut hover:text-tx'}`;
  return <div className="mb-4 flex gap-1 border-b border-line"><NavLink to="/admin/team/admins" className={cls}>Admin accounts</NavLink><NavLink to="/admin/team/roles" className={cls}>Roles</NavLink></div>;
}

function Head({ title, back }) {
  return <PageTitle title={title}><Link to={back} className="text-sm underline">Back</Link></PageTitle>;
}

// ----- admin accounts
function AdminsList() {
  const admins = useFetch('/api/admin/admins');
  const nav = useNavigate();
  return (
    <>
      <PageTitle title="Admins and roles"><Button variant="primary" onClick={() => nav('/admin/team/admins/new')}>Add admin</Button></PageTitle>
      <Tabs />
      <Card>
        <Alert tone="error">{admins.error}</Alert>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-mut"><tr><th className="py-2 text-start">Email</th><th className="text-start">Role</th><th className="text-start">Sections</th><th className="text-start">Status</th><th /></tr></thead>
            <tbody>{admins.data?.admins.map((a) => (
              <tr key={a.id} className="border-t border-line">
                <td className="py-2">{a.email}</td><td>{a.role}</td>
                <td className="text-mut">{a.sections ? (a.sections.map((s) => SECTION_NAME[s] || s).join(', ') || 'None') : 'Everything the role allows'}</td>
                <td><Badge tone={a.status === 'active' ? 'ok' : 'idle'}>{a.status === 'active' ? 'Active' : 'Disabled'}</Badge></td>
                <td className="text-end"><Button size="sm" onClick={() => nav(`/admin/team/admins/${a.id}`)}>Open</Button></td>
              </tr>))}</tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function AdminPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const admins = useFetch('/api/admin/admins');
  const roles = useFetch('/api/admin/roles');
  const meta = useFetch('/api/admin/meta');
  if (!roles.data || !meta.data || (id && !admins.data)) return <Head title={id ? 'Admin' : 'Add admin'} back="/admin/team/admins" />;
  const cur = id ? admins.data.admins.find((a) => a.id === id) : null;
  if (id && !cur) return <><Head title="Admin" back="/admin/team/admins" /><Alert tone="error">Not found</Alert></>;
  return <AdminForm key={id || 'new'} cur={cur} roles={roles.data.roles} meta={meta.data} onDone={() => nav('/admin/team/admins')} />;
}

function AdminForm({ cur, roles, meta, onDone }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState(cur ? roles.find((r) => r.name === cur.role)?.id || roles[0]?.id : roles[0]?.id || '');
  const [sections, setSections] = useState(cur ? cur.sections : null); // null = everything the role allows
  const [active, setActive] = useState(cur ? cur.status === 'active' : true);
  const save = useAction(async () => {
    if (cur) await api.patch(`/api/admin/admins/${cur.id}`, { roleId, sections, status: active ? 'active' : 'disabled' });
    else await api.post('/api/admin/admins', { email, password, roleId, sections });
    onDone();
  });
  const toggle = (s, on) => setSections(on ? [...(sections || []), s] : (sections || []).filter((x) => x !== s));
  return (
    <>
      <Head title={cur ? cur.email : 'Add admin'} back="/admin/team/admins" />
      <div className="grid gap-4">
        {!cur && (
          <Card title="Login">
            <form autoComplete="off" onSubmit={(e) => e.preventDefault()} className="grid gap-3 sm:grid-cols-2">
              <Input label="Email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
              <PasswordInput label="Temporary password (8 characters or more)" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </form>
          </Card>
        )}
        <Card title="Role">
          <div className="max-w-sm"><Select aria-label="Role" value={roleId} onChange={(e) => setRoleId(e.target.value)}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></div>
          <p className="mt-2 text-sm text-mut">{roles.find((r) => r.id === roleId)?.permissions.join(', ') || 'No permissions'}</p>
        </Card>
        <Card title="Sections">
          <Toggle label="Limit this admin to some sections only" checked={sections !== null} onChange={(on) => setSections(on ? [] : null)} />
          {sections !== null && <div className="mt-3 grid gap-3 sm:grid-cols-2">{meta.sections.map((s) => <Toggle key={s} label={SECTION_NAME[s] || s} checked={sections.includes(s)} onChange={(on) => toggle(s, on)} />)}</div>}
        </Card>
        {cur && <Card title="Account"><Toggle label="Account is active (off = this admin cannot sign in)" checked={active} onChange={setActive} /></Card>}
        <Alert tone="error">{save.error}</Alert>
        <div className="flex justify-end gap-2"><Button onClick={onDone}>Cancel</Button><Button variant="primary" loading={save.loading} disabled={!roleId || (!cur && (!email || password.length < 8))} onClick={() => save.run()}>{cur ? 'Save changes' : 'Add admin'}</Button></div>
      </div>
    </>
  );
}

// ----- roles
function RolesList() {
  const roles = useFetch('/api/admin/roles');
  const nav = useNavigate();
  return (
    <>
      <PageTitle title="Admins and roles"><Button variant="primary" onClick={() => nav('/admin/team/roles/new')}>Add role</Button></PageTitle>
      <Tabs />
      <Card>
        <Alert tone="error">{roles.error}</Alert>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-mut"><tr><th className="py-2 text-start">Role</th><th className="text-start">What it can do</th><th /></tr></thead>
            <tbody>{roles.data?.roles.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="py-2 font-medium">{r.name}</td>
                <td className="text-mut">{r.permissions.includes('*') ? 'Everything' : r.permissions.join(', ') || 'Nothing'}</td>
                <td className="text-end"><Button size="sm" onClick={() => nav(`/admin/team/roles/${r.id}`)}>Open</Button></td>
              </tr>))}</tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

function RolePage() {
  const { id } = useParams();
  const nav = useNavigate();
  const roles = useFetch('/api/admin/roles');
  const meta = useFetch('/api/admin/meta');
  if (!meta.data || (id && !roles.data)) return <Head title={id ? 'Role' : 'Add role'} back="/admin/team/roles" />;
  const cur = id ? roles.data.roles.find((r) => r.id === id) : null;
  if (id && !cur) return <><Head title="Role" back="/admin/team/roles" /><Alert tone="error">Not found</Alert></>;
  return <RoleForm key={id || 'new'} cur={cur} meta={meta.data} onDone={() => nav('/admin/team/roles')} />;
}

function RoleForm({ cur, meta, onDone }) {
  const [name, setName] = useState(cur?.name || '');
  const [perms, setPerms] = useState(cur?.permissions || []);
  const all = perms.includes('*');
  const save = useAction(async () => {
    if (cur) await api.patch(`/api/admin/roles/${cur.id}`, { name, permissions: perms });
    else await api.post('/api/admin/roles', { name, permissions: perms });
    onDone();
  });
  const toggle = (p, on) => setPerms(on ? [...perms, p] : perms.filter((x) => x !== p));
  const groups = Object.entries(bySection(meta.permissions));
  return (
    <>
      <Head title={cur ? cur.name : 'Add role'} back="/admin/team/roles" />
      <div className="grid gap-4">
        <Card title="Name"><div className="max-w-sm"><Input label="Role name" value={name} onChange={(e) => setName(e.target.value)} /></div></Card>
        <Card title="What this role can do">
          {all ? <p className="text-sm text-mut">This role can do everything. It cannot be narrowed here.</p> : (
            <div className="grid gap-4 md:grid-cols-2">
              {groups.map(([s, list]) => (
                <section key={s} className="grid gap-2 rounded-xl border border-line p-3">
                  <b>{SECTION_NAME[s] || s}</b>
                  {list.map(([p, a]) => <Toggle key={p} label={ACTION_NAME[a] || a} checked={perms.includes(p)} onChange={(on) => toggle(p, on)} />)}
                </section>
              ))}
            </div>
          )}
        </Card>
        <Alert tone="error">{save.error}</Alert>
        <div className="flex justify-end gap-2"><Button onClick={onDone}>Cancel</Button><Button variant="primary" loading={save.loading} disabled={!name.trim() || all && !cur} onClick={() => save.run()}>{cur ? 'Save changes' : 'Add role'}</Button></div>
      </div>
    </>
  );
}

export default function Team() {
  return (
    <Routes>
      <Route index element={<Navigate to="admins" replace />} />
      <Route path="admins" element={<AdminsList />} />
      <Route path="admins/new" element={<AdminPage />} />
      <Route path="admins/:id" element={<AdminPage />} />
      <Route path="roles" element={<RolesList />} />
      <Route path="roles/new" element={<RolePage />} />
      <Route path="roles/:id" element={<RolePage />} />
    </Routes>
  );
}

import { useState } from 'react';
import { Toast } from '../../components/ui/Toast.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { api } from '../../api/client.js';
import { Alert, Badge, Button, Card, Input, Modal, PasswordInput, Toggle } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { useAction, useFetch } from '../../lib/hooks.js';

function RoleForm({ meta, onDone }) {
  const [name, setName] = useState('');
  const [perms, setPerms] = useState([]);
  const save = useAction(async () => { await api.post('/api/admin/roles', { name, permissions: perms }); onDone(); });
  const toggle = (p, on) => setPerms(on ? [...perms, p] : perms.filter((x) => x !== p));
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.run(); }}>
      <Input label="Role name" required value={name} onChange={(e) => setName(e.target.value)} />
      <div className="grid grid-cols-2 gap-2">{meta.permissions.map((p) => <Toggle key={p} label={p} checked={perms.includes(p)} onChange={(on) => toggle(p, on)} />)}</div>
      <Toast tone="error">{save.error}</Toast>
      <Button variant="primary" loading={save.loading}>Create role</Button>
    </form>
  );
}

function AdminForm({ meta, roles, onDone }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState(roles[0]?.id || '');
  const [sections, setSections] = useState(null); // null = everything the role allows
  const save = useAction(async () => { await api.post('/api/admin/admins', { email, password, roleId, sections }); onDone(); });
  const toggle = (s, on) => setSections(on ? [...(sections || []), s] : (sections || []).filter((x) => x !== s));
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.run(); }}>
      <Input label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <PasswordInput label="Temporary password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
      <label className="grid gap-1.5 text-sm text-mut">Role
        <Select className="min-h-10 rounded-lg border border-line bg-surface px-3 text-tx" value={roleId} onChange={(e) => setRoleId(e.target.value)}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
      </label>
      <div>
        <Toggle label="Limit to some sections only" checked={sections !== null} onChange={(on) => setSections(on ? [] : null)} />
        {sections !== null && <div className="mt-2 grid grid-cols-2 gap-2">{meta.sections.map((s) => <Toggle key={s} label={s} checked={sections.includes(s)} onChange={(on) => toggle(s, on)} />)}</div>}
      </div>
      <Toast tone="error">{save.error}</Toast>
      <Button variant="primary" loading={save.loading} disabled={!roleId}>Create admin</Button>
    </form>
  );
}

export default function Team() {
  const roles = useFetch('/api/admin/roles');
  const admins = useFetch('/api/admin/admins');
  const meta = useFetch('/api/admin/meta');
  const [modal, setModal] = useState(null);
  const done = () => { setModal(null); roles.reload(); admins.reload(); };
  return (
    <>
      <PageTitle title="Admins and roles" />
      <div className="grid gap-4">
        <Card title="Admin accounts" action={<Button size="sm" onClick={() => setModal('admin')} disabled={!roles.data?.roles.length}>Add admin</Button>}>
          <Toast tone="error">{admins.error}</Toast>
          <ul className="grid gap-2 text-sm">{admins.data?.admins.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 first:border-0 first:pt-0">
              <span>{a.email} <span className="text-mut">· {a.role}{a.sections ? ` · only ${a.sections.join(', ') || 'nothing'}` : ''}</span></span>
              <Badge tone={a.status === 'active' ? 'ok' : 'idle'}>{a.status}</Badge>
            </li>))}</ul>
        </Card>
        <Card title="Roles" action={<Button size="sm" onClick={() => setModal('role')}>Add role</Button>}>
          <Toast tone="error">{roles.error}</Toast>
          <ul className="grid gap-2 text-sm">{roles.data?.roles.map((r) => (
            <li key={r.id} className="border-t border-line pt-2 first:border-0 first:pt-0"><b>{r.name}</b> <span className="text-mut">{r.permissions.join(', ') || 'no permissions'}</span></li>))}</ul>
        </Card>
      </div>
      <Modal open={modal === 'role'} title="New role" onClose={() => setModal(null)}>{meta.data && <RoleForm meta={meta.data} onDone={done} />}</Modal>
      <Modal open={modal === 'admin'} title="New admin account" onClose={() => setModal(null)}>{meta.data && roles.data && <AdminForm meta={meta.data} roles={roles.data.roles} onDone={done} />}</Modal>
    </>
  );
}

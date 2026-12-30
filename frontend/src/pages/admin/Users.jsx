import { useState } from 'react';
import { api } from '../../api/client.js';
import { Alert, Badge, Button, Card, Input, Modal, Toggle } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { adminAuth } from '../../auth/makeAuth.jsx';
import { fmtDay, useAction, useFetch } from '../../lib/hooks.js';
import { can } from './AdminLayout.jsx';

const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const fromDateInput = (v) => (v ? new Date(v + 'T23:59:59Z').toISOString() : null);

export function PermissionsEditor({ value, onChange }) {
  return (
    <div className="grid gap-2">
      <div className="grid grid-cols-2 gap-2">
        {['boost', 'items', 'topups', 'importer'].map((k) => (
          <Toggle key={k} label={k} checked={!!value[k]} onChange={(v) => onChange({ ...value, [k]: v })} />
        ))}
      </div>
      <Input label="Allowed games (comma separated ids)" value={value.games.join(', ')} onChange={(e) => onChange({ ...value, games: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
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
  return (
    <div className="grid gap-4">
      <PermissionsEditor value={perm} onChange={setPerm} />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Trial ends" type="date" value={trial} onChange={(e) => setTrial(e.target.value)} />
        <Input label="Paid until" type="date" value={sub} onChange={(e) => setSub(e.target.value)} />
      </div>
      <Alert tone="error">{save.error}</Alert>
      {canWrite && (
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="danger" onClick={() => save.run({ status: user.status === 'banned' ? 'active' : 'banned' })}>{user.status === 'banned' ? 'Unblock' : 'Block account'}</Button>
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

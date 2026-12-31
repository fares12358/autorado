import { useEffect, useState } from 'react';
import { Toast } from '../../components/ui/Toast.jsx';
import { api } from '../../api/client.js';
import { Alert, Button, Card, Input } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { adminAuth } from '../../auth/makeAuth.jsx';
import { useAction, useFetch } from '../../lib/hooks.js';
import { can } from './AdminLayout.jsx';
import { PermissionsEditor } from './Users.jsx';

export default function Defaults() {
  const { account } = adminAuth.useAuth();
  const { data, error } = useFetch('/api/admin/defaults');
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (data) setForm(data.defaults); }, [data]);
  const save = useAction(async () => { await api.put('/api/admin/defaults', { trialDays: Number(form.trialDays), permissions: form.permissions }); setSaved(true); });
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!form) return null;
  const change = (patch) => { setSaved(false); setForm({ ...form, ...patch }); };
  return (
    <>
      <PageTitle title="New account defaults" />
      <p className="mb-4 text-sm text-mut">Every new registration gets these. Accounts that already exist are not changed: edit those on their account page.</p>
      <div className="grid gap-4">
        <Card title="Free trial">
          <div className="max-w-xs"><Input label="Trial length (days)" type="number" min="0" max="365" value={form.trialDays} onChange={(e) => change({ trialDays: e.target.value })} hint="0 means no free trial." /></div>
        </Card>
        <Card title="What a new account can use">
          <p className="mb-3 text-sm text-mut">Switch a section on, then choose its games. A section that is off does not show for the user.</p>
          <PermissionsEditor value={form.permissions} onChange={(permissions) => change({ permissions })} />
        </Card>
        <Toast tone="error">{save.error}</Toast>
        {saved && <Toast tone="ok">Saved. New registrations use these from now on.</Toast>}
        {can(account, 'settings.write') && <div className="flex justify-end"><Button variant="primary" loading={save.loading} onClick={() => save.run()}>Save defaults</Button></div>}
      </div>
    </>
  );
}

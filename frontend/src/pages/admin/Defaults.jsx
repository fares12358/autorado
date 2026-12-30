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
  return (
    <>
      <PageTitle title="New account defaults" />
      <Card>
        <p className="mb-4 text-sm text-mut">Every new registration gets these. Existing accounts are not changed; edit those in Users.</p>
        <div className="grid gap-4">
          <Input label="Free trial (days)" type="number" min="0" max="365" value={form.trialDays} onChange={(e) => { setSaved(false); setForm({ ...form, trialDays: e.target.value }); }} />
          <PermissionsEditor value={form.permissions} onChange={(permissions) => { setSaved(false); setForm({ ...form, permissions }); }} />
          <Toast tone="error">{save.error}</Toast>
          {saved && <Toast tone="ok">Saved.</Toast>}
          {can(account, 'settings.write') && <Button variant="primary" loading={save.loading} onClick={() => save.run()}>Save</Button>}
        </div>
      </Card>
    </>
  );
}

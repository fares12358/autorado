import { useState } from 'react';
import { Toast } from '../../components/ui/Toast.jsx';
import { api } from '../../api/client.js';
import { Alert, Badge, Button, Card } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { adminAuth } from '../../auth/makeAuth.jsx';
import { fmtDate, useAction, useFetch } from '../../lib/hooks.js';
import { can } from './AdminLayout.jsx';

export default function Approvals() {
  const { account } = adminAuth.useAuth();
  const [status, setStatus] = useState('pending');
  const { data, error, reload } = useFetch(`/api/admin/store-claims?status=${status}`);
  const decide = useAction(async (id, verb) => { await api.post(`/api/admin/store-claims/${id}/${verb}`); reload(); });
  const canDecide = can(account, 'stores.approve');
  return (
    <>
      <PageTitle title="Store approvals">
        <div className="flex gap-1">{['pending', 'approved', 'rejected'].map((s) => <Button key={s} size="sm" variant={s === status ? 'primary' : 'secondary'} onClick={() => setStatus(s)}>{s}</Button>)}</div>
      </PageTitle>
      <div className="grid gap-3">
        <Toast tone="error">{error || decide.error}</Toast>
        {data && !data.claims.length && <Card><p className="text-mut">Nothing here.</p></Card>}
        {data?.claims.map((c) => (
          <Card key={c.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="grid gap-1 text-sm">
                <p><b>{c.userEmail}</b> asks for the store <b>{c.storeName}</b></p>
                {c.kind === 'store_taken' && <p className="text-mut">Now owned by <b className="text-tx">{c.ownerEmail}</b>. If you approve, that account loses it at once.</p>}
                {c.kind === 'second_store' && <p className="text-mut">This account already has the store <b className="text-tx">{c.currentStoreName}</b>. If you approve, it is released.</p>}
                <p className="text-xs text-mut">{fmtDate(c.createdAt)}</p>
              </div>
              {c.status === 'pending' && canDecide
                ? <div className="flex gap-2"><Button variant="danger" onClick={() => decide.run(c.id, 'reject')}>Reject</Button><Button variant="primary" loading={decide.loading} onClick={() => decide.run(c.id, 'approve')}>Approve</Button></div>
                : <Badge tone={c.status === 'approved' ? 'ok' : c.status === 'rejected' ? 'err' : 'warn'}>{c.status}</Badge>}
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}

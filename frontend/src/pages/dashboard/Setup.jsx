import { useState } from 'react';
import { api } from '../../api/client.js';
import { Alert, Badge, Button, Card, Input, PasswordInput } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { userAuth } from '../../auth/makeAuth.jsx';
import { fmtDate, useAction } from '../../lib/hooks.js';

export default function Setup() {
  const { account, reload } = userAuth.useAuth();
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [result, setResult] = useState(null);

  const save = useAction(async () => {
    const { data } = await api.post('/api/me/credentials', { clientId, clientSecret });
    setResult(data);
    setClientSecret('');
    await reload();
  });
  const remove = useAction(async () => { await api.delete('/api/me/credentials'); setResult(null); await reload(); });
  const { store, credentials, pendingClaim } = account;

  return (
    <>
      <PageTitle title="Setup: Eldorado keys" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Connection">
          <div className="grid gap-3 text-sm">
            <div className="flex items-center justify-between"><span className="text-mut">Store</span><b>{store?.name || '—'}</b></div>
            <div className="flex items-center justify-between"><span className="text-mut">Keys</span>
              {credentials ? <Badge tone={credentials.status === 'ok' ? 'ok' : 'err'}>{credentials.status === 'ok' ? 'saved' : credentials.status}</Badge> : <Badge>none</Badge>}</div>
            {credentials && <div className="flex items-center justify-between"><span className="text-mut">Client ID</span><span>…{credentials.clientIdLast4}</span></div>}
            {credentials && <div className="flex items-center justify-between"><span className="text-mut">Saved</span><span>{fmtDate(credentials.savedAt)}</span></div>}
            {pendingClaim && <Alert tone="info">Waiting for admin approval to use “{pendingClaim.storeName}”
              {pendingClaim.kind === 'store_taken' ? ' (this store belongs to another account).' : ' (your account already has another store).'} Your new keys wait, encrypted, until it is decided.</Alert>}
            {credentials && <Button variant="danger" size="sm" loading={remove.loading} onClick={() => remove.run()}>Remove my keys</Button>}
            <Alert tone="error">{remove.error}</Alert>
          </div>
        </Card>
        <Card title={credentials ? 'Replace your keys' : 'Add your keys'}>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.run(); }} autoComplete="off">
            <Input label="Client ID" required value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" />
            <PasswordInput label="Client secret" required value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="new-password" hint="Stored encrypted. It is never shown again." />
            <Alert tone="error">{save.error}</Alert>
            {result?.outcome === 'saved' && <Alert tone="ok">Saved. Your store is “{result.storeName}”.</Alert>}
            {result?.outcome === 'pending_approval' && <Alert tone="info">This needs admin approval first. We told the admin; you will see the result here.</Alert>}
            <Button variant="primary" loading={save.loading}>Check and save</Button>
          </form>
          <p className="mt-4 text-xs text-mut">We read your store name from Eldorado with these keys. One Eldorado store can belong to one account only.</p>
        </Card>
      </div>
    </>
  );
}

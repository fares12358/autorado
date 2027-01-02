import { Link } from 'react-router-dom';
import { Toast } from '../../components/ui/Toast.jsx';
import { api } from '../../api/client.js';
import { Alert, Card, Toggle } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { adminAuth } from '../../auth/makeAuth.jsx';
import { useAction, useFetch } from '../../lib/hooks.js';
import { can } from './AdminLayout.jsx';

function Pending() {
  const { data } = useFetch('/api/admin/store-claims?status=pending');
  const n = data?.claims.length ?? 0;
  return (
    <Card title="Store approvals">
      <p className="text-3xl font-ui font-extrabold">{n}</p>
      <p className="text-sm text-mut">waiting for a decision</p>
      <Link to="/admin/approvals" className="mt-3 inline-block text-sm underline">Open</Link>
    </Card>
  );
}

function Stat({ label, value, tone }) {
  return <div className="rounded-lg border border-line bg-surface p-3"><p className={`text-2xl font-ui font-extrabold ${tone || ''}`}>{value ?? '…'}</p><p className="text-xs text-mut">{label}</p></div>;
}

function Numbers() {
  const { data: d } = useFetch('/api/admin/stats');
  return (
    <Card title="Accounts" className="md:col-span-2">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Accounts" value={d?.users} /><Stat label="On trial" value={d?.trial} /><Stat label="Paid" value={d?.subscribed} />
        <Stat label="Ended" value={d?.expired} /><Stat label="Bots Live" value={d?.live} /><Stat label="Limit hits, 24 h" value={d?.limits24h} tone={d?.limits24h ? 'text-err' : ''} />
      </div>
    </Card>
  );
}

function Engine() {
  const { data, reload } = useFetch('/api/admin/worker');
  const set = useAction(async (enabled) => { await api.put('/api/admin/worker', { enabled }); await reload(); });
  return (
    <Card title="Boost engine" className="md:col-span-2">
      <div className="grid gap-3 text-sm">
        <Toggle label="Engine switch (off = every bot stops at once)" checked={!!data?.enabled} onChange={(v) => set.run(v)} />
        {data && !data.started && <Alert tone="info">The server was not started with the engine (WORKER=on and ELDORADO_MODE=real), so no bot is running now.</Alert>}
        {data?.started && <p className="text-mut">Running. Bots Live now: <b className="text-tx">{data.active}</b>{data.lastTickAt ? `, last check ${new Date(data.lastTickAt).toLocaleTimeString()}` : ''}.</p>}
        <Toast tone="error">{set.error}</Toast>
      </div>
    </Card>
  );
}

export default function Overview() {
  const { account } = adminAuth.useAuth();
  return (
    <>
      <PageTitle title="Overview" />
      <div className="grid gap-4 md:grid-cols-2">
        {can(account, 'users.read') && <Numbers />}
        {can(account, 'settings.read') && <Engine />}
        {can(account, 'stores.read') && <Pending />}
        <Card title="Your access"><p className="text-sm text-mut">Role: <b className="text-tx">{account.role || 'none'}</b></p>
          <p className="mt-1 text-sm text-mut">Sections: <b className="text-tx">{account.sections ? account.sections.join(', ') : 'all of the role'}</b></p></Card>
      </div>
    </>
  );
}

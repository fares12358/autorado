import { Link } from 'react-router-dom';
import { Card } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { adminAuth } from '../../auth/makeAuth.jsx';
import { useFetch } from '../../lib/hooks.js';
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

export default function Overview() {
  const { account } = adminAuth.useAuth();
  return (
    <>
      <PageTitle title="Overview" />
      <div className="grid gap-4 md:grid-cols-2">
        {can(account, 'stores.read') && <Pending />}
        <Card title="Your access"><p className="text-sm text-mut">Role: <b className="text-tx">{account.role || 'none'}</b></p>
          <p className="mt-1 text-sm text-mut">Sections: <b className="text-tx">{account.sections ? account.sections.join(', ') : 'all of the role'}</b></p></Card>
      </div>
    </>
  );
}

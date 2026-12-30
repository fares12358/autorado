import { Alert, Card } from '../../components/ui/index.js';
import { Toast } from '../../components/ui/Toast.jsx';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { fmtDate, useFetch } from '../../lib/hooks.js';

export default function Limits() {
  const { data, error } = useFetch('/api/admin/limits');
  return (
    <>
      <PageTitle title="Limits (429 and 403 from Eldorado)" />
      <Card>
        <Toast tone="error">{error}</Toast>
        {data && !data.events.length && <p className="text-mut">No events yet. Charts and per-user filters come with the worker in phase 4.</p>}
        {!!data?.events.length && (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-mut"><tr><th className="py-2 text-start">When</th><th className="text-start">User</th><th className="text-start">Part</th><th className="text-start">Call</th><th className="text-start">Status</th><th className="text-start">Waited</th></tr></thead>
            <tbody>{data.events.map((e) => (
              <tr key={e.id} className="border-t border-line"><td className="py-2">{fmtDate(e.at)}</td><td className="font-mono text-xs">{e.userId?.slice(0, 8)}</td><td>{e.section}</td><td className="font-mono text-xs">{e.endpoint}</td><td>{e.status}</td><td>{e.waitedS ? `${e.waitedS}s` : '—'}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
    </>
  );
}

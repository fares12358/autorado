import { Card } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { fmtDate, useFetch } from '../../lib/hooks.js';

export default function Limits({ bare }) {
  const { data, loading, error } = useFetch('/api/me/limits');
  return (
    <>
      {!bare && <PageTitle title="Limits" />}
      <Card>
        <p className="mb-4 text-sm text-mut">Every time Eldorado slows us down (429) or blocks a call (403) for your account, it appears here.</p>
        {error && <p className="text-err">{error}</p>}
        {!loading && !error && !data.events.length && <p className="text-mut">Nothing yet. That is good.</p>}
        {!!data?.events.length && (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead className="text-mut"><tr><th className="py-2 text-start">When</th><th className="text-start">Part</th><th className="text-start">Call</th><th className="text-start">Status</th><th className="text-start">Waited</th></tr></thead>
              <tbody>{data.events.map((e) => (
                <tr key={e.id} className="border-t border-line"><td className="py-2">{fmtDate(e.at)}</td><td>{e.section}</td><td className="font-mono text-xs">{e.endpoint}</td><td>{e.status}</td><td>{e.waitedS ? `${e.waitedS}s` : '—'}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

import { Link } from 'react-router-dom';
import { Toast } from '../../components/ui/Toast.jsx';
import { Alert, Badge, Card } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { ago, usePolling } from '../../lib/hooks.js';

// Every account whose bot is Live. Watch this while users are added in batches.
export default function Bots() {
  const { data, loading, error } = usePolling('/api/admin/bots', 5000);
  const rows = data?.bots || [];
  const now = Date.now();
  const state = (b) => (b.keys !== 'ok' ? ['err', 'keys: ' + b.keys] : b.backoffUntil ? ['warn', 'waiting (limit)'] : b.lastCheckAt && now - b.lastCheckAt < 60000 ? ['ok', 'running'] : ['warn', 'no recent check']);
  return (
    <>
      <PageTitle title="Bots" />
      <Card>
        {error && <Toast tone="error">{error}</Toast>}
        {!loading && !rows.length && <p className="text-mut">No bot is Live right now.</p>}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-mut"><tr><th className="py-2 text-start">Account</th><th className="text-start">Store</th><th className="text-start">State</th><th className="text-start">Last check</th><th className="text-end">Offers today</th><th className="text-end">Errors today</th><th className="text-end">Limit hits 24 h</th><th className="text-end">Waiting chats</th></tr></thead>
            <tbody>{rows.map((b) => { const [tone, label] = state(b); return (
              <tr key={b.id} className="border-t border-line">
                <td className="py-2">{b.email}</td><td>{b.store || '—'}</td>
                <td><Badge tone={tone}>{label}</Badge></td><td>{ago(b.lastCheckAt, now)}</td>
                <td className="text-end">{b.offersToday}</td><td className={`text-end ${b.errorsToday ? 'text-err' : ''}`}>{b.errorsToday}</td>
                <td className={`text-end ${b.limits24h ? 'text-err' : ''}`}>{b.limits24h}</td><td className="text-end">{b.waitingChats}</td>
              </tr>); })}</tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-mut">Add users in batches (2, 5, 10, 20). Grow only while limit hits and errors stay near zero. <Link className="underline" to="/admin/limits">Open Limits</Link></p>
      </Card>
    </>
  );
}

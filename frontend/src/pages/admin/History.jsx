import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Badge, Card, Select } from '../../components/ui/index.js';
import { Pager } from '../../components/Pager.jsx';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { fmtDate, useFetch } from '../../lib/hooks.js';

export const KINDS = { account: 'Account', access: 'Access and time', security: 'Password and sign-out', store: 'Store and keys', settings: 'Settings and admins' };
const TONE = { account: 'idle', access: 'warn', security: 'err', store: 'ok', settings: 'idle' };
const who = (e) => (e.by?.kind === 'admin' ? `Admin ${e.by.email || ''}`.trim() : e.by?.kind === 'user' ? 'The user' : 'Automatic');

// A list of events: time, what happened, who did it. showAccount adds the account email (global log).
export function EventList({ events, showAccount }) {
  if (!events.length) return <p className="rounded-xl border border-dashed border-line p-6 text-center text-mut">Nothing here yet.</p>;
  return (
    <ul className="grid gap-0">
      {events.map((e) => (
        <li key={e.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 border-t border-line py-3 first:border-0">
          <time className="w-44 shrink-0 text-sm text-mut" dateTime={new Date(e.at).toISOString()}>{fmtDate(e.at)}</time>
          <span className="min-w-0 flex-1">
            <span className="block">{e.summary}</span>
            <span className="text-xs text-mut">
              {who(e)}
              {showAccount && e.userEmail && <> · <Link className="underline" to={`/admin/users/${e.userId}`}>{e.userEmail}</Link></>}
            </span>
          </span>
          <Badge tone={TONE[e.kind] || 'idle'}>{KINDS[e.kind] || e.kind}</Badge>
        </li>
      ))}
    </ul>
  );
}

// The history card on the account page.
export function AccountHistory({ id, stamp }) {
  const { data, error, reload } = useFetch(`/api/admin/users/${id}/history`);
  useEffect(() => { reload(); }, [stamp]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pg, setPg] = useState({ page: 1, size: 10 });
  const all = data?.events || [];
  return (
    <Card title="History">
      <p className="mb-2 text-sm text-mut">Everything that happened to this account and who did it, newest first.</p>
      <Alert tone="error">{error}</Alert>
      <EventList events={all.slice((pg.page - 1) * pg.size, pg.page * pg.size)} />
      <Pager total={all.length} {...pg} onChange={setPg} />
    </Card>
  );
}

// The global log.
export default function Activity() {
  const [f, setF] = useState({ q: '', kind: 'all', page: 1, size: 25 });
  const qs = new URLSearchParams({ q: f.q, ...(f.kind !== 'all' ? { kind: f.kind } : {}), page: String(f.page), size: String(f.size) });
  const { data, error } = useFetch(`/api/admin/activity?${qs}`);
  const set = (patch) => setF((x) => ({ ...x, page: 1, ...patch }));
  return (
    <>
      <PageTitle title="Activity log" />
      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <input type="search" aria-label="Search" placeholder="Search account, admin or text" autoComplete="off" className="min-h-9 min-w-48 flex-1 rounded-lg border border-line bg-surface px-3" value={f.q} onChange={(e) => set({ q: e.target.value })} />
          <Select aria-label="Type" value={f.kind} onChange={(e) => set({ kind: e.target.value })}>
            <option value="all">All types</option>{Object.entries(KINDS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </Select>
          {data && <span className="text-sm text-mut">{data.total} events</span>}
        </div>
        <Alert tone="error">{error}</Alert>
        <EventList events={data?.events || []} showAccount />
        <Pager total={data?.total || 0} page={f.page} size={f.size} onChange={({ page, size }) => setF((x) => ({ ...x, page, size }))} />
      </Card>
    </>
  );
}

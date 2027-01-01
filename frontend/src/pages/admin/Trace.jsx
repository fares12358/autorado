import { Alert, Button, Card } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { api } from '../../api/client.js';
import { fmtDate, useAction, usePolling } from '../../lib/hooks.js';

const f = (v) => (v === undefined || v === null ? '—' : `${v}`);
const avgOf = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);

function Num({ label, value, hint }) {
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="text-sm text-mut">{label}</div>
      <div className="text-xl font-semibold">{value}</div>
      {hint && <div className="text-xs text-mut">{hint}</div>}
    </div>
  );
}

function Table({ head, rows, empty = 'Nothing yet.' }) {
  if (!rows.length) return <p className="text-mut">{empty}</p>;
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm">
      <thead className="text-mut"><tr>{head.map((h) => <th key={h} className="py-2 pe-3 text-start font-medium">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="py-2 pe-3 align-top">{c}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

// "detail +120 ms" chain from the marks of one event: each step shows how long it took after the one before.
const chain = (marks) => marks.map((m, i) => `${m.l} +${Math.round((m.t - (marks[i - 1]?.t || 0)) * 10) / 10}`).join(' › ');

export default function Trace() {
  const { data, error } = usePolling('/api/admin/trace', 5000);
  const dl = useAction(async () => {
    const { data: text } = await api.get('/api/admin/trace/download', { responseType: 'blob' });
    const url = URL.createObjectURL(text);
    const a = document.createElement('a'); a.href = url; a.download = 'boost-trace.jsonl'; a.click(); URL.revokeObjectURL(url);
  });

  if (data && !data.enabled) {
    return (
      <>
        <PageTitle title="Boost timing trace" />
        <Card>
          <p className="font-medium">The trace is off.</p>
          <p className="mt-2 text-mut">To measure the boost bot, add <code>BOOST_TRACE=on</code> to the server <code>.env</code>, then <code>docker compose up -d --build</code>. It only records times. It changes nothing in the bot. Remove the line and restart to switch it off.</p>
        </Card>
      </>
    );
  }
  const s = data;
  const offers = (s?.recent.requests || []).filter((r) => r.meta.outcome === 'offer');
  const ages = offers.map((r) => r.marks.find((m) => m.l === 'offer_sent')?.ageMs).filter((v) => Number.isFinite(v));
  const st = (key) => s?.steps.find((x) => x.key === key);
  return (
    <>
      <PageTitle title="Boost timing trace">
        <Button onClick={dl.run} disabled={!s}>Download</Button>
      </PageTitle>
      <Alert tone="error">{error || dl.error}</Alert>
      {s && (
        <div className="grid gap-4">
          <Card title="At a glance">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Num label="Request created → offer sent" value={ages.length ? `${avgOf(ages)} ms avg, ${Math.max(...ages)} ms worst` : 'no offer yet'} hint={`${ages.length} real offer(s) seen. Uses Eldorado's own creation time.`} />
              <Num label="Real gap between two checks (one user)" value={s.scopes.cycle.gap ? `${s.scopes.cycle.gap.avg} ms avg, ${s.scopes.cycle.gap.max} max` : '—'} hint="What the bot really waits, not the setting" />
              <Num label="Scheduler tick (runs every second)" value={s.scopes.tick.ms ? `${s.scopes.tick.ms.avg} ms avg, ${s.scopes.tick.ms.p95} p95` : '—'} hint="Includes the 4 big database scans" />
              <Num label="Database ping" value={s.ping ? `${s.ping.avg} ms avg, ${s.ping.max} max` : 'not measured'} hint="From this server to the database, every 10 s" />
              <Num label="Event loop delay" value={s.eventLoop ? `${s.eventLoop.meanMs} ms avg, ${s.eventLoop.maxMs} max` : '—'} hint="If high, the server is too busy" />
              <Num label="One check: database reads / writes" value={s.scopes.cycle.reads ? `${s.scopes.cycle.reads.avg} / ${s.scopes.cycle.writes?.avg}` : '—'} hint={`One check takes ${s.scopes.cycle.ms?.avg ?? '—'} ms on average`} />
            </div>
            <p className="mt-3 text-sm text-mut">Running since {fmtDate(s.since)} ({Math.round(s.uptimeS / 60)} min). Numbers are milliseconds. Nothing is stored in the database{s.file ? `; a copy is written to ${s.file} every minute` : ''}.</p>
          </Card>

          <Card title="Every step (time after the step before)">
            <Table head={['Step', 'Times seen', 'Average ms', 'p95 ms', 'Worst ms']} rows={s.steps.map((x) => [<code key="k">{x.key}</code>, x.n, f(x.avg), f(x.p95), f(x.max)])} />
            <p className="mt-2 text-sm text-mut">Example: <code>request:offer_sent</code> is the time of the offer call, counted from the step before it.</p>
          </Card>

          <Card title="Database calls">
            <Table head={['Call', 'Times', 'Average ms', 'p95 ms', 'Worst ms', 'Rows (avg)', 'Size KB (avg)']}
              rows={s.db.map((d) => [<code key="k">{d.key}</code>, d.n, f(d.avg), f(d.p95), f(d.max), f(d.rows?.avg), f(d.kb?.avg && Math.round(d.kb.avg))])} />
            <p className="mt-2 text-sm text-mut"><code>api:</code> = calls made by the website, the others are made by the bot. Big "Size KB" on itemData or importData means the scan each second is heavy.</p>
          </Card>

          <Card title="Eldorado calls (last 60 seconds)">
            <div className="grid gap-3 sm:grid-cols-3">
              <Num label="All accounts together" value={s.eldorado?.callsLast60s ?? 0} hint="calls to Eldorado in the last 60 s" />
              <div className="sm:col-span-2">
                <Table head={['Account', 'Calls in 60 s']} rows={(s.eldorado?.perUser || []).map((u) => [<code key="u">{u.user}</code>, u.n])} empty="No calls yet." />
              </div>
            </div>
            <div className="mt-3"><Table head={['Call', 'Calls in 60 s']} rows={(s.eldorado?.perEndpoint || []).map((e) => [<code key="e">{e.endpoint}</code>, e.n])} empty="No calls yet." /></div>
          </Card>

          <Card title="Eldorado 429 / 403 (what was happening just before)">
            <Table head={['When', 'Account', 'Call', 'Code', 'Own calls 10 s / 30 s / 60 s', 'Same call 60 s', 'All accounts 10 s / 60 s']}
              rows={(s.eldorado?.limits || []).map((l) => [fmtDate(l.at), <code key="u">{l.user}</code>, <code key="e">{l.endpoint}</code>, l.status, `${l.ownLast10s} / ${l.ownLast30s} / ${l.ownLast60s}`, l.sameEndpointLast60s, `${l.allLast10s} / ${l.allLast60s}`])}
              empty="No 429 or 403 since the server started." />
            <p className="mt-2 text-sm text-mut">This shows if Eldorado limits by the number of calls of one account, of one call type, or of the whole server.</p>
          </Card>

          {s.kept?.listItemFields && (
            <Card title="Field names of a listed request (names only)">
              <p className="break-words text-sm"><code>{s.kept.listItemFields.join(', ')}</code></p>
            </Card>
          )}

          <Card title="Latest requests handled">
            <Table head={['When', 'Request', 'Result', 'Age at detect', 'Waited in cycle', 'DB r/w', 'Steps']}
              rows={s.recent.requests.map((r) => [fmtDate(r.at), <code key="i">{r.meta.req}</code>, r.meta.outcome || r.error || '—', `${f(r.meta.ageAtDetectMs)} ms`, `${f(r.meta.queuedMs)} ms`, `${r.reads}/${r.writes}`, <span key="c" className="text-xs">{chain(r.marks)}</span>])}
              empty="No request yet. It fills when a real request arrives while the bot is Live." />
          </Card>

          <Card title="Latest chats">
            <Table head={['When', 'Request', 'Result', 'Total ms', 'Steps']}
              rows={s.recent.chats.map((r) => [fmtDate(r.at), <code key="i">{r.meta.req}</code>, r.meta.result || r.error || '—', r.ms, <span key="c" className="text-xs">{chain(r.marks)}</span>])} />
          </Card>

          <Card title="Latest alerts (Telegram / Discord)">
            <Table head={['When', 'Total ms', 'Steps']}
              rows={s.recent.alerts.map((r) => [fmtDate(r.at), r.ms, <span key="c" className="text-xs">{chain(r.marks)}{r.marks.some((m) => m.ok === false) ? ' · a send FAILED' : ''}</span>])} />
          </Card>
        </div>
      )}
    </>
  );
}

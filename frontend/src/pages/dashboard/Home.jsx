import { Link } from 'react-router-dom';
import { Badge, Card, Alert } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { userAuth } from '../../auth/makeAuth.jsx';
import { daysLeft, fmtDay } from '../../lib/hooks.js';

export default function Home() {
  const { account: a } = userAuth.useAuth();
  const steps = [
    { done: !!a.credentials, text: 'Connect your Eldorado keys', to: '/dashboard/setup' },
    { done: false, text: 'Set your prices (built in phase 5)', to: '/dashboard/boost' },
    { done: false, text: 'Switch the bot on (built in phase 4)', to: '/dashboard/boost' },
  ];
  return (
    <>
      <PageTitle title="Home" />
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Your plan">
          {a.access.state === 'trial' && <p>Free trial, <b>{daysLeft(a.access.trialEndsAt)} days</b> left (until {fmtDay(a.access.trialEndsAt)}).</p>}
          {a.access.state === 'subscribed' && <p>Active until {fmtDay(a.access.subscriptionEndsAt)}.</p>}
          {a.access.state === 'expired' && <Alert tone="error">Your access has ended. Contact the admin to continue.</Alert>}
        </Card>
        <Card title="Eldorado store">
          {a.store ? <p className="flex items-center gap-2"><b>{a.store.name}</b> <Badge tone={a.credentials?.status === 'ok' ? 'ok' : 'warn'}>{a.credentials?.status === 'ok' ? 'connected' : 'no keys'}</Badge></p>
            : <p className="text-mut">Not connected yet.</p>}
          {a.pendingClaim && <div className="mt-3"><Alert tone="info">Waiting for admin approval to use “{a.pendingClaim.storeName}”.</Alert></div>}
        </Card>
        <Card title="Get started" className="md:col-span-2">
          <ol className="grid gap-2">
            {steps.map((s, i) => (
              <li key={i} className="flex items-center gap-3">
                <span className={`grid size-6 place-items-center rounded-full text-xs font-bold ${s.done ? 'bg-ok-bg text-ok' : 'bg-card2 text-mut'}`}>{s.done ? '✓' : i + 1}</span>
                <Link to={s.to} className="hover:underline">{s.text}</Link>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}

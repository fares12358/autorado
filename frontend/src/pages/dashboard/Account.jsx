import { useState } from 'react';
import { Toast } from '../../components/ui/Toast.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { api } from '../../api/client.js';
import { Alert, Badge, Button, Card, Field, PasswordInput } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { userAuth } from '../../auth/makeAuth.jsx';
import { fmtDate, useAction } from '../../lib/hooks.js';

const SECTIONS = [['boost', 'Boosting'], ['items', 'Items'], ['topups', 'Top-ups'], ['importer', 'Importer']];
const STATE = { trial: ['Free trial', 'warn'], subscribed: ['Active', 'ok'], expired: ['Ended', 'err'] };

function daysLeft(d) { return d ? Math.ceil((new Date(d).getTime() - Date.now()) / 864e5) : null; }

function ChangePassword() {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [done, setDone] = useState(false);
  const act = useAction(async () => {
    await api.post('/api/me/password', { currentPassword: cur, newPassword: next });
    setCur(''); setNext(''); setAgain(''); setDone(true);
  });
  return (
    <Card title="Change password">
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setDone(false); if (next !== again) { act.setError('The two new passwords are not the same.'); return; } act.run(); }}>
        <PasswordInput label="Current password" required value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
        <PasswordInput label="New password" required value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" hint="At least 8 characters." />
        <PasswordInput label="New password again" required value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        <Toast tone="error">{act.error}</Toast>
        {done && <Toast tone="ok">Password changed. Your other devices were signed out.</Toast>}
        <Button variant="primary" loading={act.loading}>Change password</Button>
      </form>
    </Card>
  );
}

export default function Account() {
  const { account, reload } = userAuth.useAuth();
  const setLang = useAction(async (language) => { await api.patch('/api/me', { language }); await reload(); });
  const { access, permissions: perm } = account;
  const [label, tone] = STATE[access.state] || STATE.expired;
  const end = access.state === 'subscribed' ? access.subscriptionEndsAt : access.trialEndsAt;
  const left = daysLeft(end);
  const games = perm?.games || [];
  return (
    <>
      <PageTitle title="Account" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Profile">
          <div className="grid gap-4">
            <Field label="Email"><div>{account.email}</div></Field>
            <Field label="Language">
              <Select className="min-h-10 rounded-lg border border-line bg-surface px-3" value={account.language} onChange={(e) => setLang.run(e.target.value)}>
                <option value="en">English</option><option value="ar">العربية</option>
              </Select>
            </Field>
          </div>
        </Card>
        <Card title="Subscription">
          <div className="grid gap-3 text-sm">
            <div className="flex items-center justify-between"><span className="text-mut">Status</span><Badge tone={tone}>{label}</Badge></div>
            <div className="flex items-center justify-between"><span className="text-mut">Ends</span><span>{end ? fmtDate(end) : '—'}</span></div>
            {left != null && <div className="flex items-center justify-between"><span className="text-mut">Days left</span><b>{Math.max(left, 0)}</b></div>}
            {access.state === 'expired' && <Alert tone="error">Your access ended. The bot cannot go Live until the admin extends it.</Alert>}
            {access.state !== 'expired' && left != null && left <= 7 && <Alert tone="info">Your access ends soon.</Alert>}
          </div>
        </Card>
        <Card title="What you can use">
          <ul className="grid gap-2 text-sm">
            {SECTIONS.map(([k, name]) => (
              <li key={k} className="flex items-center justify-between"><span>{name}</span>
                <Badge tone={perm?.[k] ? 'ok' : 'idle'}>{perm?.[k] ? 'Allowed' : 'Not allowed'}</Badge></li>
            ))}
            <li className="flex items-start justify-between gap-3"><span>Games</span>
              <span className="text-right text-mut">{games.includes('*') ? 'All games' : games.length ? `${games.length} allowed` : 'None'}</span></li>
          </ul>
          <p className="mt-3 text-xs text-mut">Only the admin can change this.</p>
        </Card>
        <ChangePassword />
      </div>
    </>
  );
}

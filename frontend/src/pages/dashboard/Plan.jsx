import { FaWhatsapp } from 'react-icons/fa';
import { FiCheck, FiX } from 'react-icons/fi';
import { Alert, Badge, Card } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { userAuth } from '../../auth/makeAuth.jsx';
import { fmtDate, useFetch } from '../../lib/hooks.js';

const WHATSAPP = '+201122620225';
const AREAS = [['boost', 'Boosting bot'], ['items', 'Item pricing'], ['topups', 'Top-up pricing'], ['importer', 'Item importer']];
const STATE = { trial: ['Free trial', 'warn'], subscribed: ['Active subscription', 'ok'], expired: ['Ended', 'err'] };

// How long is left, in plain words: "3 days 4 hours", "5 hours", "less than an hour".
function timeLeft(end) {
  const ms = new Date(end).getTime() - Date.now();
  if (!end || ms <= 0) return null;
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5);
  if (d) return `${d} day${d === 1 ? '' : 's'}${h ? ` ${h} hour${h === 1 ? '' : 's'}` : ''}`;
  return h ? `${h} hour${h === 1 ? '' : 's'}` : 'less than an hour';
}

export default function Plan() {
  const { account } = userAuth.useAuth();
  const { data: gm } = useFetch('/api/me/games');
  const { access, permissions: perm } = account;
  const [label, tone] = STATE[access.state] || STATE.expired;
  const end = access.state === 'subscribed' ? access.subscriptionEndsAt : access.trialEndsAt;
  const left = timeLeft(end);
  const days = end ? (new Date(end).getTime() - Date.now()) / 864e5 : 0;
  const wa = `https://wa.me/${WHATSAPP.replace(/\D/g, '')}?text=${encodeURIComponent(`Hi, I want to ${access.state === 'subscribed' ? 'renew' : 'subscribe to'} Autorado. My account email: ${account.email}`)}`;
  const count = (k) => (!gm ? null : k === 'importer' ? gm.importer.games.length : gm[k].length);
  return (
    <>
      <PageTitle title="Plan" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Your plan">
          <div className="grid gap-3 text-sm">
            <div className="flex items-center justify-between"><span className="text-mut">Status</span><Badge tone={tone}>{label}</Badge></div>
            <div className="flex items-center justify-between"><span className="text-mut">{access.state === 'expired' ? 'Ended on' : 'Ends on'}</span><b>{end ? fmtDate(end) : access.state === 'expired' ? (access.trialEndsAt ? fmtDate(access.trialEndsAt) : '—') : '—'}</b></div>
            {left && <div className="flex items-center justify-between"><span className="text-mut">Time left</span><b className="text-base">{left}</b></div>}
            {access.state === 'trial' && left && (
              <div className="h-2 overflow-hidden rounded-full bg-card2" aria-hidden="true"><div className="h-full rounded-full bg-acc" style={{ width: `${Math.min(100, Math.max(3, (days / 7) * 100))}%` }} /></div>
            )}
            {access.state === 'trial' && <Alert tone="info">You are on the free trial. Everything in your plan works until it ends.</Alert>}
            {access.state !== 'expired' && days <= 3 && <Alert tone="warn">Your access ends soon. Message us to keep your bots running.</Alert>}
            {access.state === 'expired' && <Alert tone="error">Your access has ended. Your bots cannot go Live and your settings are kept. Renew to continue.</Alert>}
            <p className="text-mut">When the time runs out, your account closes: no bot can go Live. Your settings and logs stay saved.</p>
            <a href={wa} target="_blank" rel="noreferrer" className="mt-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-acc px-5 py-2.5 font-ui font-extrabold text-ink hover:brightness-105">
              <FaWhatsapp className="text-xl" />{access.state === 'subscribed' ? 'Renew on WhatsApp' : 'Subscribe on WhatsApp'}
            </a>
            <p className="text-center text-xs text-mut">WhatsApp {WHATSAPP}. Send us your account email and we will extend your time.</p>
          </div>
        </Card>
        <Card title="What you can use">
          <ul className="grid gap-3 text-sm">
            {AREAS.map(([k, name]) => {
              const on = !!perm?.[k]; const n = count(k);
              return (
                <li key={k} className="flex items-start justify-between gap-3">
                  <span className="flex items-start gap-2">{on ? <FiCheck className="mt-0.5 shrink-0 text-ok" /> : <FiX className="mt-0.5 shrink-0 text-mut" />}
                    <span><b>{name}</b>
                      <span className="block text-mut">{!on ? 'Not in your plan' : n == null ? '…' : k === 'importer' ? `${n} game${n === 1 ? '' : 's'}, up to ${gm.importer.perDay} items a day` : `${n} game${n === 1 ? '' : 's'}`}</span>
                    </span>
                  </span>
                  <Badge tone={on ? 'ok' : 'idle'}>{on ? 'Included' : 'Off'}</Badge>
                </li>
              );
            })}
          </ul>
          <p className="mt-4 text-xs text-mut">Want more games or another service? Message us on WhatsApp and we will add it to your account.</p>
        </Card>
      </div>
    </>
  );
}

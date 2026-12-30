import { Link } from 'react-router-dom';
import { FiCheck, FiCircle } from 'react-icons/fi';
import { Alert, Badge, Card } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { userAuth } from '../../auth/makeAuth.jsx';
import { useBot } from '../../settings/SettingsContext.jsx';
import { priceState, plural } from '../../settings/paths.js';
import { ago, daysLeft, fmtDay, usePolling } from '../../lib/hooks.js';

function Todo({ done, title, text, to, go }) {
  return (
    <li className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
      <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs ${done ? 'bg-ok-bg text-ok' : 'bg-card2 text-mut'}`}>{done ? <FiCheck /> : <FiCircle />}</span>
      <div className="min-w-0 flex-1"><b className="font-medium">{title}</b>{text && <small className="block text-mut">{text}</small>}</div>
      {!done && to && <Link to={to} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:border-acc-t">{go}</Link>}
    </li>
  );
}

const fig = (n, t, y) => <div key={t}><b className={`block font-ui text-2xl font-extrabold ${y ? 'text-acc-t' : ''}`}>{n}</b><span className="text-sm text-mut">{t}</span></div>;

function Hero({ title, mode, text, note, figs, to, go }) {
  return (
    <section className="grid content-between gap-4 rounded-2xl border border-line bg-card p-5" aria-label={title}>
      <div>
        <h2 className="flex items-center gap-2 text-lg">{title} <Badge tone={mode === 'live' ? 'ok' : 'idle'}>{mode === 'live' ? 'Live' : 'Off'}</Badge></h2>
        <p className="text-mut">{text}</p>
        {note && <p className="mt-1 text-sm text-mut">{note}</p>}
      </div>
      <div className="grid grid-cols-3 gap-3">{figs.map(([n, t, y]) => fig(n, t, y))}</div>
      <Link to={to} className="rounded-lg border border-acc bg-acc px-3.5 py-2 text-center font-ui font-extrabold text-ink">{go}</Link>
    </section>
  );
}

// The Items and Top-ups cards: same look as the Boosting card. Numbers come from the auto pricing page data.
function PricingHero({ kind, title, word, data, to }) {
  const mode = data?.config?.mode === 'live' ? 'live' : 'off';
  const list = data?.items || [];
  const auto = Object.values(data?.config?.items || {}).filter((x) => x.auto).length;
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const today = (data?.log || []).filter((l) => l.kind === 'change' && l.ts >= day.getTime()).length;
  const locked = data?.status?.locked;
  return (
    <Hero title={title} mode={mode}
      text={locked ? `Auto pricing cannot run: ${locked}.` : mode === 'live' ? 'Follows the first listed seller and changes your real prices.' : `${title === 'Items' ? 'Item' : 'Top-up'} prices stay as they are.`}
      note={data?.status?.halt ? 'Stopped by itself: ' + data.status.halt.why : ''}
      figs={[[data?.listedAt ? list.length : '–', data?.listedAt ? `${word}, ${list.filter((x) => /active/i.test(x.state)).length} active` : `${word}, not loaded`], [auto, 'on auto pricing', true], [today, 'price changes today']]}
      to={`${to}?tab=auto`} go="Open Auto pricing" />
  );
}

export default function Home() {
  const { account: a } = userAuth.useAuth();
  const bot = useBot();
  const { S, services } = bot;
  const live = bot.saved.mode === 'live';
  const games = Object.entries(S.games).filter(([, g]) => g.enabled);
  const on = games.filter(([, g]) => g.active !== false);
  const need = services.filter((d) => { const s = priceState(d, S); return s.enabled && s.empty && S.games[d.g].active !== false; });
  const { data: st } = usePolling('/api/me/bot-status', 10000);
  const perm = a.permissions || {};
  const { data: items } = usePolling(perm.items ? '/api/me/pricing/items' : null, 30000);
  const { data: topups } = usePolling(perm.topups ? '/api/me/pricing/topups' : null, 30000);
  const cards = [1, perm.items, perm.topups].filter(Boolean);
  return (
    <>
      <PageTitle title="Home" />
      <div className={`mb-4 grid gap-4 ${cards.length > 1 ? 'lg:grid-cols-3' : ''}`}>
        <Hero title="Boosting" mode={live ? 'live' : 'off'} text={live ? 'New requests get an offer from your account as soon as they arrive.' : 'Checks nothing and sends nothing.'}
          note={live && st ? (st.backoffUntil ? 'Eldorado asked us to slow down. Waiting a moment.' : `Last check ${ago(st.lastCheckAt)}.`) + (st.waitingChats ? ` ${st.waitingChats} chat(s) wait for the buyer.` : '') : ''}
          figs={[[on.length, 'games on'], [need.length, 'without prices'], ...(live && st ? [[st.today.offers, 'offers today', true], [st.today.skipped, 'skipped today']] : [])]}
          to="/dashboard/boost" go="Open Boost bot" />
        {perm.items && <PricingHero kind="items" title="Items" word="items" data={items} to="/dashboard/items" />}
        {perm.topups && <PricingHero kind="topups" title="Top-ups" word="top-ups" data={topups} to="/dashboard/topups" />}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="To do">
          <ul>
            <Todo done={!!a.credentials} title="Eldorado keys are connected" text={a.credentials ? '' : 'The bot needs them to work for you.'} to="/dashboard/setup" go="Open Setup" />
            <Todo done={!!String(S.message || '').trim()} title="Offer message is written" to="/dashboard/messages" go="Write it" />
            {!games.length && <Todo done={false} title="Add your first game" text="The bot only answers games you add." to="/dashboard/games/add" go="Add a game" />}
            {need.slice(0, 3).map((d) => {
              const s = priceState(d, S);
              return <Todo key={d.g + d.c} done={false} title={`Set prices for ${d.game} ${d.name}`} text={s.empty === d.boxes.length ? 'No price yet. These requests are skipped.' : `${s.empty} of ${d.boxes.length} prices missing`} to={`/dashboard/games/${d.g}/${d.c}`} go="Set prices" />;
            })}
            {need.length > 3 && <Todo done={false} title={`${plural(need.length - 3, 'more request type')} without prices`} to="/dashboard/games" go="See all" />}
          </ul>
        </Card>
        <div className="grid content-start gap-4">
          {live && st?.recent?.length > 0 && (
            <Card title="Latest offers">
              <ul className="grid gap-2 text-sm">{st.recent.map((r) => (
                <li key={r.ts} className="flex justify-between gap-3"><span className="min-w-0 truncate">{r.game} · {r.category} · {r.buyer}</span><b>${r.price}</b></li>
              ))}</ul>
              <Link to="/dashboard/boost?tab=logs" className="mt-3 inline-block text-sm underline">Open the log</Link>
            </Card>
          )}
          <Card title="Your plan">
            {a.access.state === 'trial' && <p>Free trial, <b>{daysLeft(a.access.trialEndsAt)} days</b> left (until {fmtDay(a.access.trialEndsAt)}).</p>}
            {a.access.state === 'subscribed' && <p>Active until {fmtDay(a.access.subscriptionEndsAt)}.</p>}
            {a.access.state === 'expired' && <Alert tone="error">Your access has ended. Contact the admin to continue.</Alert>}
          </Card>
          <Card title="Eldorado store">
            {a.store ? <p className="flex items-center gap-2"><b>{a.store.name}</b> <Badge tone={a.credentials?.status === 'ok' ? 'ok' : 'warn'}>{a.credentials?.status === 'ok' ? 'connected' : 'no keys'}</Badge></p> : <p className="text-mut">Not connected yet.</p>}
            {a.pendingClaim && <div className="mt-3"><Alert tone="info">Waiting for admin approval to use “{a.pendingClaim.storeName}”.</Alert></div>}
          </Card>
        </div>
      </div>
    </>
  );
}

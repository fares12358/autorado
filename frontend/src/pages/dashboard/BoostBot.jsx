import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BootLog } from './BootLog.jsx';
import { Alert, Badge, Button, Card, SetRow, Switch } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { useBot } from '../../settings/SettingsContext.jsx';
import { plural, priceState } from '../../settings/paths.js';
import { StatusBar, clock, useTick } from '../../components/StatusBar.jsx';
import { ago, usePolling } from '../../lib/hooks.js';

const HELP = { off: 'The bot does nothing.', live: 'Sends real offers and chat messages.' };

// A number field. With min above 0 (the check interval) it can be empty while typing, never sends 0, and snaps back into min..max when you leave it.
export function NumberBox({ value, onChange, unit, label, min = 0, max }) {
  const [text, setText] = useState(null); // what is typed while the field has focus
  const fit = (n) => Math.max(min, max != null ? Math.min(max, n) : n);
  const change = (raw) => {
    setText(raw);
    if (raw === '') { if (min === 0) onChange(0); return; }
    const n = Number(raw); if (!Number.isFinite(n)) return;
    if (n >= min && (max == null || n <= max)) onChange(n);
  };
  return (
    <span className="inline-flex items-center gap-2">
      <input type="number" min={min} max={max} aria-label={label} value={text ?? value ?? ''} onChange={(e) => change(e.target.value)}
        onBlur={() => { if (text !== null) { const n = Number(text); const f = text === '' || !Number.isFinite(n) ? (min === 0 ? 0 : fit(Number(value) || min)) : fit(Math.round(n)); onChange(f); setText(null); } }}
        className="min-h-10 w-24 rounded-lg border border-line bg-surface px-3 py-2 text-tx focus:border-acc-t" />
      {unit && <span className="text-sm text-mut">{unit}</span>}
    </span>
  );
}

export default function BoostBot() {
  const bot = useBot();
  const [qs, setQs] = useSearchParams();
  const tab = qs.get('tab') === 'logs' ? 'logs' : 'settings';
  const { S, services } = bot;
  const games = Object.entries(S.games).filter(([, g]) => g.enabled);
  const on = games.filter(([, g]) => g.active !== false);
  const need = services.filter((d) => priceState(d, S).tone === 'need' && S.games[d.g].active !== false).length;
  const { data: st } = usePolling('/api/me/bot-status', 10000);
  useTick();
  const live = bot.saved.mode === 'live';
  const poll = Number(S.pollSeconds) || 5;
  const fresh = st?.lastCheckAt && (Date.now() - st.lastCheckAt) / 1000 <= Math.max(30, 4 * poll);
  const hold = st?.backoffUntil;
  const status = !live ? ['Off', 'The bot is off', 'idle'] : hold ? ['On hold', `Until ${clock(hold)}`, 'rest'] : fresh ? ['Running', `Checked ${ago(st.lastCheckAt)}`, 'ok'] : ['Waiting', 'Waiting for the next check', 'rest'];
  return (
    <>
      <PageTitle title="Boost bot"><Link to="/dashboard/games" className="rounded-lg border border-line px-3 py-2 text-sm hover:border-acc-t md:hidden">Boost games</Link></PageTitle>
      <p className="-mt-3 mb-4 text-mut">{HELP[bot.saved.mode]}</p>
      {bot.saved.mode === 'live' && !bot.saved.pricesReviewed && (
        <div className="mb-4"><Alert tone="info">
          <span>Live is on, but you have not confirmed your prices yet. The prices in a new account are examples. </span>
          <Button size="sm" onClick={bot.reviewPrices}>My prices are right</Button>
        </Alert></div>
      )}
      <StatusBar label="Boost bot status" cells={[
        { t: 'Mode', v: live ? 'Live' : 'Off', s: live ? 'Sends real offers' : 'Does nothing' },
        { t: 'Games on', v: `${on.length} of ${games.length}`, s: need ? plural(need, 'request type') + ' without prices' : games.length ? 'All prices set' : 'Add your first game' },
        { t: 'Last check', v: st?.lastCheckAt ? ago(st.lastCheckAt) : 'Never', s: live ? `Every ${poll} seconds` : 'The bot is off' },
        { t: 'Requests today', v: st ? st.today.requests : '–', s: st ? `${st.today.skipped} skipped` : '' },
        { t: 'Offers today', v: st ? st.today.offers : '–', s: +S.maxOffersPerDay ? `Limit: ${S.maxOffersPerDay} a day` : 'Limit: none' },
        { t: 'Eldorado API', v: hold ? `Paused until ${clock(hold)}` : 'OK', s: hold ? 'Too many requests' : 'No limit active', tone: hold ? 'rest' : 'ok' },
        { t: 'Bot status', v: status[0], s: status[1], tone: status[2] },
      ]} />
      <div role="tablist" aria-label="Boost bot sections" className="mb-4 flex gap-2">
        {[['settings', 'Settings'], ['logs', 'Logs']].map(([k, t]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setQs(k === 'settings' ? {} : { tab: k })} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm ${tab === k ? 'border-acc bg-acc font-semibold text-ink' : 'border-line'}`}>{t}</button>
        ))}
      </div>
      {tab === 'logs' ? <BootLog /> : <>
      <Card title="How the bot runs">
        <SetRow title="Check for new requests every" help="1 second to 5 minutes (1 to 300 seconds)."><NumberBox label="Seconds" unit="seconds" min={1} max={300} value={S.pollSeconds} onChange={(v) => bot.set('pollSeconds', v)} /></SetRow>
        <SetRow title="Most offers per hour" help="Empty or 0 means no limit."><NumberBox label="Offers per hour" unit="offers" value={S.maxOffersPerHour} onChange={(v) => bot.set('maxOffersPerHour', v)} /></SetRow>
        <SetRow title="Most offers per day" help="Empty or 0 means no limit."><NumberBox label="Offers per day" unit="offers" value={S.maxOffersPerDay} onChange={(v) => bot.set('maxOffersPerDay', v)} /></SetRow>
        <SetRow title="Turn off when Eldorado refuses an offer" help="Recommended. You see the reason on Home."><Switch label="Stop on error" on={S.stopOnError} onChange={(v) => bot.set('stopOnError', v)} /></SetRow>
        <SetRow title="Skip muted buyers"><Switch label="Skip muted buyers" on={S.skipMuted} onChange={(v) => bot.set('skipMuted', v)} /></SetRow>
        <SetRow title="Answer requests that were already open" help="Off means only requests that arrive after the bot starts."><Switch label="Open requests" on={S.processExistingOnStart} onChange={(v) => bot.set('processExistingOnStart', v)} /></SetRow>
        <SetRow title="Test with one buyer only" help="The bot ignores everyone else while a name is here.">
          <input aria-label="Test buyer" placeholder="Buyer name" value={S.testBuyer || ''} onChange={(e) => bot.set('testBuyer', e.target.value)}
            className="min-h-10 w-48 rounded-lg border border-line bg-surface px-3 py-2 text-tx focus:border-acc-t" />
        </SetRow>
        <SetRow title="Offer alerts" help="Telegram and Discord."><Link to="/dashboard/alerts" className="rounded-lg border border-line px-3 py-2 text-sm hover:border-acc-t">Open Alerts</Link></SetRow>
      </Card>
      <p className="mt-4"><Badge tone="idle">The bot itself starts working in a later step. Settings you save here are kept on the server.</Badge></p>
      </>}
    </>
  );
}

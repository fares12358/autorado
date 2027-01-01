// The signed-in website, laid out like the extension's options page:
// top bar (brand, mode switch), black side menu in groups, Save bar at the bottom while there are unsaved changes.
import { useEffect, useState } from 'react';
import { api, errorCode } from '../../api/client.js';
import toast from 'react-hot-toast';
import { messageFor } from '../../lib/messages.js';
import { NavLink, Outlet } from 'react-router-dom';
import { FiActivity, FiBell, FiGrid, FiHome, FiKey, FiLogOut, FiMenu, FiMessageCircle, FiMessageSquare, FiPlay, FiDownload, FiTag, FiTrendingUp, FiAward, FiUser, FiX, FiRefreshCw } from 'react-icons/fi';
import { Logo, Badge, Button, Modal, Seg } from '../ui/index.js';
import { userAuth } from '../../auth/makeAuth.jsx';
import { useBot } from '../../settings/SettingsContext.jsx';
import { priceState } from '../../settings/paths.js';
import { daysLeft } from '../../lib/hooks.js';

// Off/Live switch for the Item or Top-up pricing bot, in the top bar (the same bots as the pages under Items and Top-ups).
function PricingSwitch({ kind, label }) {
  const [mode, setMode] = useState(null);
  const [ask, setAsk] = useState(false);
  const load = () => api.get(`/api/me/pricing/${kind}`).then((r) => setMode(r.data.config.mode)).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const put = (m) => api.put(`/api/me/pricing/${kind}/mode`, { mode: m }).then((r) => setMode(r.data.config.mode)).catch((e) => { toast.error(messageFor(errorCode(e))); load(); });
  if (!mode) return null;
  return (
    <div className="flex items-center gap-2"><span className="text-sm text-mut">{label}</span>
      <Seg label={`${label} mode`} value={mode} onChange={(m) => { if (m === mode) return; if (m === 'live') setAsk(true); else return put('off'); }} options={[['off', 'Off'], ['live', 'Live']]} />
      <Modal open={ask} title={`Switch ${label} pricing to Live?`} onClose={() => setAsk(false)}>
        <p className="mb-4 text-mut">The bot will change real prices on your Eldorado account.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => setAsk(false)}>Cancel</Button><Button variant="primary" onClick={async () => { await put('live'); setAsk(false); }}>Go Live</Button></div>
      </Modal>
    </div>
  );
}

export function BotShell() {
  const { account, logout } = userAuth.useAuth();
  const bot = useBot();
  const [open, setOpen] = useState(false);
  const [askLive, setAskLive] = useState(false);
  const a = account.access;
  const perm = account.permissions || {};
  const needPrices = bot.services.filter((d) => priceState(d, bot.S).tone === 'need' && bot.S.games[d.g].active !== false).length;

  const groups = [
    { items: [{ to: '/dashboard', label: 'Home', icon: FiHome, end: true }] },
    { items: [{ to: '/dashboard/chat', label: 'Chat', icon: FiMessageCircle }] },
    { title: 'Boost', items: [
      { to: '/dashboard/boost', label: 'Boost bot', icon: FiPlay },
      { to: '/dashboard/games', label: 'Boost games', icon: FiGrid, badge: needPrices },
      { to: '/dashboard/messages', label: 'Messages', icon: FiMessageSquare },
    ] },
    ...(perm.items || perm.importer ? [{ title: 'Items', items: [
      ...(perm.items ? [{ to: '/dashboard/items', label: 'My items', icon: FiTag, end: true }, { to: '/dashboard/items/pricing', label: 'Auto pricing', icon: FiTrendingUp }] : []),
      ...(perm.importer ? [{ to: '/dashboard/importer', label: 'Item importer', icon: FiDownload }] : []),
    ] }] : []),
    ...(perm.topups ? [{ title: 'Top-ups', items: [{ to: '/dashboard/topups', label: 'My top-ups', icon: FiTag, end: true }, { to: '/dashboard/topups/pricing', label: 'Auto pricing', icon: FiTrendingUp }] }] : []),
    { title: 'General', items: [
      { to: '/dashboard/account', label: 'Account', icon: FiUser },
      { to: '/dashboard/plan', label: 'Plan', icon: FiAward },
      { to: '/dashboard/alerts', label: 'Alerts', icon: FiBell },
      { to: '/dashboard/activity', label: 'Activity', icon: FiActivity },
      { to: '/dashboard/setup', label: 'Setup', icon: FiKey },
      { to: '/dashboard/updates', label: 'Updates', icon: FiRefreshCw },
    ] },
  ];
  const link = ({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${isActive ? 'bg-acc text-ink font-semibold' : 'text-white/80 hover:bg-white/10'}`;
  const chooseMode = (m) => { if (m === bot.saved.mode) return; if (m === 'live') setAskLive(true); else return bot.setMode('off'); };

  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      <aside className={`fixed inset-y-0 start-0 z-40 w-60 overflow-auto bg-side p-4 text-white transition-transform md:sticky md:top-0 md:h-screen md:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full'}`}>
        <div className="mb-6 flex items-center justify-between">
          <Logo className="h-8" tone="dark" />
          <button className="cursor-pointer md:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><FiX /></button>
        </div>
        <nav className="grid gap-4">
          {groups.map((g, i) => (
            <div key={i} className="grid gap-1">
              {g.title && <span className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-white/45">{g.title}</span>}
              {g.items.map(({ to, label, icon: Icon, end, badge }) => (
                <NavLink key={to} to={to} end={end} className={link} onClick={() => setOpen(false)}>
                  <Icon /> <span className="flex-1">{label}</span>
                  {badge > 0 && <span className="rounded-full bg-acc px-2 text-xs font-bold text-ink">{badge}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={() => setOpen(false)} />}

      <div className="min-w-0 pb-24">
        <header className="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3">
          <button className="grid size-10 cursor-pointer place-items-center rounded-lg border border-line md:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><FiMenu /></button>
          <div className="flex items-center gap-2"><span className="text-sm text-mut">Boost bot</span><Seg label="Boost bot mode" value={bot.saved.mode} onChange={chooseMode} options={[['off', 'Off'], ['live', 'Live']]} /></div>
          {perm.items && <PricingSwitch kind="items" label="Item bot" />}
          {perm.topups && <PricingSwitch kind="topups" label="Top-up bot" />}
          {bot.S.testBuyer && <Badge tone="warn">TEST BUYER: {bot.S.testBuyer}</Badge>}
          <div className="ms-auto flex items-center gap-3">
            {a.state === 'trial' ? <Badge tone="warn">Trial: {daysLeft(a.trialEndsAt)} days left</Badge> : a.state === 'subscribed' ? <Badge tone="ok">Active</Badge> : <Badge tone="err">Expired</Badge>}
            <span className="hidden text-sm text-mut lg:inline">{account.email}</span>
            <button onClick={logout} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:border-acc-t"><FiLogOut /> Sign out</button>
          </div>
        </header>
        <main className="w-full p-4 md:p-6"><Outlet /></main>
      </div>

      {bot.dirty && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-line bg-card px-4 py-3 md:ps-64">
          <span className="text-sm">You have unsaved changes.</span>
          <span className="flex gap-2"><Button onClick={bot.discard}>Discard</Button><Button variant="primary" onClick={bot.save}>Save changes</Button></span>
        </div>
      )}
      {bot.toast && <div role="status" className="fixed bottom-20 start-1/2 z-50 -translate-x-1/2 rounded-lg bg-ink px-4 py-2 text-sm text-white shadow-lg rtl:translate-x-1/2">{bot.toast}</div>}

      <Modal open={askLive} title="Switch the Boost bot to Live?" onClose={() => setAskLive(false)}>
        <p className="mb-4 text-mut">The bot will send real offers and chat messages from your account.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setAskLive(false)}>Cancel</Button>
          <Button variant="primary" onClick={async () => { await bot.setMode('live'); setAskLive(false); }}>Go Live</Button>
        </div>
      </Modal>
    </div>
  );
}

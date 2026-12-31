import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiBell, FiInbox, FiPackage, FiUsers, FiCpu, FiUser, FiGift, FiCheck, FiStar, FiClock, FiDollarSign, FiMail, FiMessageCircle, FiShield, FiUploadCloud, FiTrendingUp, FiShoppingBag } from 'react-icons/fi';
import { FaWhatsapp } from 'react-icons/fa';
import { Logo } from '../components/ui/index.js';
import { userAuth } from '../auth/makeAuth.jsx';
import { useFetch } from '../lib/hooks.js';

// Game icons are small local files (src/assets/games/<game-name>.webp or .svg). A game without one gets a letter badge.
const ICONS = import.meta.glob('../assets/games/*.{webp,svg}', { eager: true, query: '?url', import: 'default' });
const iconOf = (name) => {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const key = Object.keys(ICONS).find((k) => k.endsWith(`/${slug}.webp`) || k.endsWith(`/${slug}.svg`));
  return key ? { url: ICONS[key], flat: key.endsWith('.svg') } : null;
};

function GameChip({ name }) {
  const ic = iconOf(name);
  return (
    <li className="flex items-center gap-2 rounded-full border border-line bg-card py-1 pe-3 ps-1 text-sm">
      {ic ? <img src={ic.url} alt="" loading="lazy" className={`size-6 shrink-0 rounded-full bg-white ${ic.flat ? 'object-contain p-1' : 'object-cover'}`} />
        : <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-acc font-ui text-[11px] font-extrabold text-ink">{name.replace(/^the /i, '').charAt(0).toUpperCase()}</span>}
      {name}
    </li>
  );
}

const EMAIL = 'fares.dev.m@gmail.com';
const WHATSAPP = '+201122620225';
const WHATSAPP_LINK = 'https://wa.me/201122620225';
const REGISTER = '/dashboard/login?view=register';

const FEATURES = [
  { icon: FiDollarSign, title: 'Boosting prices your way', text: 'Set prices per game, request type, rank and region once. Every new request gets your price and delivery time.' },
  { icon: FiClock, title: 'Offers in seconds, 24/7', text: 'Our server reads new boosting requests and answers them. No browser and no computer needs to stay on.' },
  { icon: FiMessageCircle, title: 'Automatic chat message', text: 'After an offer, the buyer gets your message in the Eldorado chat. Text and picture, per game.' },
  { icon: FiTrendingUp, title: 'Item auto-pricing', text: 'Keep your item offers first in the listing. You set the floor, the ceiling and the step. We never go below your floor.' },
  { icon: FiShoppingBag, title: 'Top-up auto-pricing', text: 'The same smart pricing for your top-up offers, with its own on and off switch and its own log.' },
  { icon: FiUploadCloud, title: 'Item importer', text: 'Copy another seller\'s items into your store: review them, change many at once, and publish them one by one.' },
  { icon: FiBell, title: 'Telegram and Discord alerts', text: 'Know about every offer sent and every problem, on your phone, as it happens.' },
  { icon: FiShield, title: 'Safe keys, honest logs', text: 'Your Eldorado keys are encrypted and never shown again. Every limit Eldorado gives us is logged where you can see it.' },
];

const STEPS = [
  ['Create your account', 'Register with your email. You get a 7-day free trial.'],
  ['Connect Eldorado', 'Paste your seller API keys. We read your store name from Eldorado, so it is always the right one.'],
  ['Set your prices and go', 'Check your prices, then switch the bot to Live. Offers go out on their own.'],
];

const FULL = { title: 'Full plan', price: '$25', was: '$50', save: 'Save 50%', games: 'all', note: 'Everything, all supported games', items: ['Boosting bot', 'Items and top-ups auto-pricing', 'Item importer, 100 items a day', 'Telegram and Discord alerts', 'Automatic chat message', 'Limits log and activity history'] };
const SERVICES = [
  { icon: FiClock, title: 'Boosting bot', games: 5, items: ['Your prices per game and rank', 'Offers in seconds, 24/7', 'Chat message and alerts'] },
  { icon: FiTrendingUp, title: 'Items pricing', games: 5, items: ['Stay first in the listing', 'Floor, ceiling and step', 'Price log'], addon: { title: 'item importer', text: '100 items a day', price: '+$5' } },
  { icon: FiShoppingBag, title: 'Top-ups pricing', games: 3, items: ['Stay first in the listing', 'Own switch and log', 'Floor, ceiling and step'] },
];

// The logo as a faint square turning on its X and Z axes (three layers give it depth), plus a flat 2D copy.
function LogoBackdrop({ className = '', strength = 1 }) {
  const layers = [[-60, 0.05], [-20, 0.08], [20, 0.12]];
  return (
    <div aria-hidden="true" className={`pointer-events-none overflow-hidden ${className}`}>
      <div className="lp-stage absolute -end-24 top-1/2 size-[34rem] -translate-y-1/2 md:-end-10 md:size-[44rem]">
        <div className="lp-turn relative size-full">
          {layers.map(([z, o]) => (
            <div key={z} className="lp-layer" style={{ transform: `translateZ(${z}px)`, opacity: o * strength }}>
              <img src="/brand/mark.svg" alt="" className="size-full" draggable="false" />
            </div>
          ))}
          <div className="lp-layer rounded-[22%] border-2 border-acc" style={{ opacity: 0.14 * strength }} />
        </div>
      </div>
      <img src="/brand/mark.svg" alt="" draggable="false" className="absolute -start-16 bottom-8 size-64 -rotate-12 opacity-[0.05] md:size-80" style={{ opacity: 0.05 * strength }} />
    </div>
  );
}

const SOON = [
  [FiInbox, 'Messages box', 'One chat box for all your messages, boosting and orders.'],
  [FiPackage, 'Your orders', 'See and follow all your orders in one place.'],
  [FiUsers, 'Team', 'Your team can use your Eldorado account without opening it through our system.'],
  [FiCpu, 'AI chat bot', 'An AI bot that answers your chats for you.'],
  [FiUser, 'Accounts', 'Manage your Eldorado accounts.'],
  [FiDollarSign, 'Currency', 'Currency offers and pricing.'],
  [FiGift, 'Gift cards', 'Gift card offers and pricing.'],
];

function Games() {
  const { data } = useFetch('/api/public/games');
  const chip = 'rounded-full border border-line bg-card px-3 py-1 text-sm';
  return (
    <section id="games" className="relative z-10 mx-auto max-w-6xl px-4 py-12 sm:py-16">
      <h2 className="text-2xl sm:text-3xl">Games we support</h2>
      <p className="mt-2 max-w-2xl text-mut">Boosting runs on the games below. Items and top-ups cover hundreds of games on Eldorado. Need one that is not here? Tell us and we will add it.</p>
      <div className="mt-8 grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-line bg-card/90 p-5">
          <h3 className="text-base">Boosting bot</h3>
          <ul className="mt-3 flex flex-wrap gap-2">{(data?.boost || []).map((n) => <GameChip key={n} name={n} />)}</ul>
        </div>
        {[['Items', data?.items], ['Top-ups', data?.topups]].map(([title, d]) => (
          <div key={title} className="rounded-2xl border border-line bg-card/90 p-5">
            <h3 className="text-base">{title}{d ? <span className="ms-2 text-sm font-normal text-mut">{d.count} games</span> : null}</h3>
            <ul className="mt-3 flex flex-wrap gap-2">
              {(d?.names || []).map((n) => <GameChip key={n} name={n} />)}
              {d && d.count > d.names.length && <li className={`${chip} text-mut`}>and {d.count - d.names.length} more</li>}
            </ul>
          </div>
        ))}
      </div>
      <div className="mt-6 flex flex-col items-start justify-between gap-4 rounded-2xl border border-line bg-card p-5 sm:flex-row sm:items-center sm:p-6">
        <div>
          <h3 className="text-lg">Your game is missing?</h3>
          <p className="mt-1 text-sm text-mut">Tell us which game you need and we will add it.</p>
        </div>
        <div className="flex w-full flex-col gap-2 min-[420px]:flex-row sm:w-auto">
          <a href={WHATSAPP_LINK} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-2 rounded-lg bg-acc px-5 py-2.5 font-ui text-sm font-extrabold text-ink hover:brightness-105"><FaWhatsapp />WhatsApp</a>
          <a href={`mailto:${EMAIL}`} className="inline-flex items-center justify-center gap-2 rounded-lg border-[1.5px] border-tx px-5 py-2.5 font-ui text-sm font-extrabold hover:bg-card2"><FiMail />Email</a>
        </div>
      </div>
    </section>
  );
}

export default function Landing() {
  const { account } = userAuth.useAuth();
  return (
    <div className="relative min-h-screen overflow-x-clip bg-surface">
      <LogoBackdrop className="fixed inset-0 z-0" strength={0.6} />
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-3 sm:px-4 sm:py-4">
        <Logo className="h-6 shrink-0 min-[360px]:h-7 sm:h-9" />
        <nav className="flex min-w-0 items-center gap-0.5 sm:gap-2">
          <a href="#pricing" className="hidden rounded-lg px-2 py-2 text-[13px] hover:bg-card2 min-[400px]:block sm:px-3 sm:text-sm">Pricing</a>
          {account ? (
            <Link to="/dashboard" className="whitespace-nowrap rounded-lg bg-acc px-3 py-2 font-ui text-[13px] font-extrabold text-ink hover:brightness-105 sm:px-4 sm:text-sm">My store</Link>
          ) : (<>
            <Link to="/dashboard/login" className="whitespace-nowrap rounded-lg px-2 py-2 text-[13px] hover:bg-card2 sm:px-3 sm:text-sm">Sign in</Link>
            <Link to={REGISTER} className="whitespace-nowrap rounded-lg bg-acc px-2.5 py-2 font-ui text-[13px] font-extrabold text-ink hover:brightness-105 sm:px-4 sm:text-sm"><span className="min-[400px]:hidden">Free trial</span><span className="hidden min-[400px]:inline">Start free trial</span></Link>
          </>)}
        </nav>
      </header>

      <section className="relative z-10 flex min-h-[calc(100svh-4.25rem)] items-center overflow-hidden bg-side text-white">
        <div className="relative mx-auto w-full max-w-6xl px-4 py-12 sm:py-16 md:py-24">
          <motion.h1 initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="max-w-3xl text-3xl leading-tight min-[360px]:text-4xl md:text-6xl">
            Answer every Eldorado request <span className="text-acc">in seconds.</span>
          </motion.h1>
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.15 }} className="mt-5 max-w-2xl text-base text-white/75 sm:text-lg">
            Autorado prices your boosting requests with your own rules, sends the offer and the chat message, keeps your items and top-ups at the top of the listing, and tells you on Telegram or Discord.
          </motion.p>
          <div className="mt-8 flex flex-col gap-3 min-[420px]:flex-row min-[420px]:flex-wrap">
            <Link to={REGISTER} className="rounded-lg bg-acc px-6 py-3 text-center font-ui font-extrabold text-ink hover:brightness-105">Start 7-day free trial</Link>
            <a href="#features" className="rounded-lg border border-white/25 px-6 py-3 text-center hover:bg-white/10">See what it does</a>
          </div>
        </div>
      </section>

      <section id="features" className="relative z-10 mx-auto max-w-6xl px-4 py-12 sm:py-16">
        <h2 className="text-2xl sm:text-3xl">What you get</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ icon: Icon, title, text }, i) => (
            <motion.article key={title} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: (i % 4) * 0.05 }}
              className="rounded-2xl border border-line bg-card/90 p-5">
              <span className="mb-3 grid size-10 place-items-center rounded-lg bg-acc text-ink"><Icon /></span>
              <h3 className="text-base">{title}</h3>
              <p className="mt-2 text-sm text-mut">{text}</p>
            </motion.article>
          ))}
        </div>
      </section>

      <section id="soon" className="relative z-10 mx-auto max-w-6xl px-4 pb-4 sm:pb-8">
        <h2 className="flex flex-wrap items-center gap-3 text-2xl sm:text-3xl">Coming soon <span className="rounded-full bg-acc px-3 py-0.5 font-ui text-xs font-extrabold text-ink">NEW</span></h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SOON.map(([Icon, title, text]) => (
            <article key={title} className="rounded-2xl border border-dashed border-line bg-card/90 p-5">
              <span className="mb-3 grid size-10 place-items-center rounded-lg bg-card2 text-acc-t"><Icon /></span>
              <h3 className="text-base">{title}</h3>
              <p className="mt-2 text-sm text-mut">{text}</p>
            </article>
          ))}
        </div>
      </section>

      <Games />

      <section className="relative z-10 bg-card2/80">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
          <h2 className="text-2xl sm:text-3xl">How it works</h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {STEPS.map(([t, d], i) => (
              <li key={t} className="rounded-2xl border border-line bg-card p-5">
                <span className="font-ui text-3xl font-extrabold text-acc-t">{i + 1}</span>
                <h3 className="mt-2 text-base">{t}</h3>
                <p className="mt-1 text-sm text-mut">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="trial" className="relative z-10 mx-auto max-w-6xl px-4 py-12 sm:py-16">
        <div className="rounded-3xl bg-side p-6 text-center text-white sm:p-8 md:p-12">
          <h2 className="text-3xl md:text-4xl">Get your <span className="text-acc">free trial</span></h2>
          <p className="mx-auto mt-3 max-w-xl text-white/75">Use everything free for 7 days. Register with your email, connect your Eldorado keys and try it on your own store.</p>
          <Link to={REGISTER} className="mt-6 inline-block rounded-lg bg-acc px-8 py-3 font-ui font-extrabold text-ink hover:brightness-105">Start 7-day free trial</Link>
        </div>
      </section>

      <section id="pricing" className="relative z-10 mx-auto max-w-6xl px-4 pb-16 pt-4 sm:pb-20">
        <div className="text-center">
          <h2 className="text-3xl md:text-4xl">Simple pricing</h2>
          <p className="mx-auto mt-3 max-w-xl text-mut md:text-lg">Take everything, or only the part you need. Try it free for 7 days first.</p>
        </div>
        <div className="mt-12 grid items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-[1.25fr_1fr_1fr_1fr]">
          <div className="relative flex flex-col rounded-[22px] border border-white/15 bg-ink p-5 text-white min-[360px]:p-7 shadow-[0_24px_60px_-20px_rgba(245,182,58,0.45)] sm:col-span-2 lg:col-span-1 lg:-translate-y-3.5 lg:-mb-3.5">
            <span className="absolute -top-3 start-7 rounded-full bg-acc px-3.5 py-1 font-ui text-xs font-extrabold tracking-wide text-ink">BEST VALUE</span>
            <span className="mb-3.5 grid size-10 place-items-center rounded-xl bg-white/10 text-acc"><FiStar /></span>
            <h3 className="text-xl">{FULL.title}</h3>
            <p className="mt-1.5 flex items-center gap-1.5 text-sm text-white/70">Everything, <b className="rounded-full border border-white/20 bg-white/10 px-2.5 font-ui text-[13px] text-white">all</b> supported games</p>
            <p className="mt-5 flex flex-wrap items-end gap-2">
              <span className="font-ui text-4xl font-extrabold leading-none min-[360px]:text-5xl">{FULL.price}</span>
              <span className="pb-1 text-white/70">/ month</span>
              <span className="pb-0.5 text-lg text-white/60 line-through decoration-2" aria-label="was 50 dollars">{FULL.was}</span>
            </p>
            <span className="mt-2 self-start rounded-full bg-acc px-2.5 py-0.5 font-ui text-xs font-extrabold text-ink">{FULL.save}</span>
            <ul className="mt-5 grid flex-1 content-start gap-2.5 text-[15px]">
              {FULL.items.map((t) => <li key={t} className="flex items-start gap-2.5"><FiCheck className="mt-1 shrink-0 text-acc" />{t}</li>)}
            </ul>
            <Link to={REGISTER} className="mt-6 block rounded-xl bg-acc px-5 py-3 text-center font-ui text-sm font-extrabold text-ink hover:brightness-105">Start 7-day free trial</Link>
          </div>
          {SERVICES.map(({ icon: Icon, title, games, items, addon }) => (
            <div key={title} className="flex flex-col rounded-[22px] border border-line bg-card/95 p-5 min-[360px]:p-6">
              <span className="mb-3.5 grid size-10 place-items-center rounded-xl bg-acc text-ink"><Icon /></span>
              <h3 className="text-xl">{title}</h3>
              <p className="mt-1.5 flex items-center gap-1.5 text-sm text-mut">For <b className="rounded-full border border-line bg-card2 px-2.5 font-ui text-[13px] text-tx">{games}</b> games</p>
              <p className="mt-5 flex flex-wrap items-end gap-2">
                <span className="font-ui text-4xl font-extrabold leading-none min-[360px]:text-5xl">$10</span>
                <span className="pb-1 text-mut">/ month</span>
                <span className="pb-0.5 text-lg text-mut line-through decoration-2" aria-label="was 15 dollars">$15</span>
              </p>
              <span className="mt-2 self-start rounded-full bg-ok-bg px-2.5 py-0.5 font-ui text-xs font-extrabold text-ok">Save $5</span>
              <ul className="mt-5 grid flex-1 content-start gap-2.5 text-[15px]">
                {items.map((t) => <li key={t} className="flex items-start gap-2.5"><FiCheck className="mt-1 shrink-0 text-ok" />{t}</li>)}
              </ul>
              {addon && (
                <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border-[1.5px] border-dashed border-acc bg-soft px-3 py-2.5 text-sm">
                  <span>Add the <b className="font-ui">{addon.title}</b><br />{addon.text}</span>
                  <b className="font-ui">{addon.price}</b>
                </div>
              )}
              <Link to={REGISTER} className="mt-6 block rounded-xl border-[1.5px] border-tx px-5 py-3 text-center font-ui text-sm font-extrabold hover:bg-card2">Start free trial</Link>
            </div>
          ))}
        </div>
        <p className="mt-10 text-center text-mut"><b className="text-tx">Cheaper together:</b> the three services alone cost $30 a month. The Full plan is $25 and has no game limit.<br />To subscribe, message us on <a href={WHATSAPP_LINK} target="_blank" rel="noreferrer" className="font-bold text-tx underline">WhatsApp</a> or <a href={`mailto:${EMAIL}`} className="font-bold text-tx underline">email</a>.</p>
      </section>

      <footer className="relative z-10 border-t border-line bg-card/80">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 text-sm md:grid-cols-2">
          <div>
            <Logo className="h-8" />
            <p className="mt-3 text-mut">© {new Date().getFullYear()} Autorado. All rights reserved.</p>
            <p className="text-mut">Developed by Fares Mohamed.</p>
          </div>
          <div className="grid gap-2 md:justify-items-end">
            <b className="font-ui">Contact us</b>
            <a href={`mailto:${EMAIL}`} className="inline-flex items-center gap-2 hover:text-acc-t hover:underline"><FiMail />{EMAIL}</a>
            <a href={WHATSAPP_LINK} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 hover:text-acc-t hover:underline"><FaWhatsapp />WhatsApp {WHATSAPP}</a>
          </div>
        </div>
      </footer>
    </div>
  );
}

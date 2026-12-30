import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiBell, FiCheck, FiClock, FiDollarSign, FiMail, FiMessageCircle, FiShield, FiUploadCloud, FiTrendingUp, FiShoppingBag } from 'react-icons/fi';
import { FaWhatsapp } from 'react-icons/fa';
import { Logo } from '../components/ui/index.js';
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

const PARTS = [
  { title: 'Items pricing', price: '$10', text: 'Auto-pricing for your item offers: floor, ceiling, step, and a log.' },
  { title: 'Top-ups pricing', price: '$10', text: 'Auto-pricing for your top-up offers, with its own switch and log.' },
  { title: 'Importer add-on', price: '+$5', text: 'Add the item importer to Items pricing: up to 100 items a day.' },
];

const PLAN = ['Boosting bot for every supported game', 'Item and top-up auto-pricing', 'Item importer, 100 items a day', 'Telegram and Discord alerts', 'Automatic chat message after each offer', 'Limits log and activity history'];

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

function Games() {
  const { data } = useFetch('/api/public/games');
  const chip = 'rounded-full border border-line bg-card px-3 py-1 text-sm';
  return (
    <section id="games" className="relative z-10 mx-auto max-w-6xl px-4 py-16">
      <h2 className="text-3xl">Games we support</h2>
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
      <p className="mt-6 text-sm">Your game is missing? <a href={WHATSAPP_LINK} className="font-bold underline" target="_blank" rel="noreferrer">Message us on WhatsApp</a> or <a href={`mailto:${EMAIL}`} className="font-bold underline">send an email</a>.</p>
    </section>
  );
}

export default function Landing() {
  return (
    <div className="relative min-h-screen overflow-x-clip bg-surface">
      <LogoBackdrop className="fixed inset-0 z-0" strength={0.6} />
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
        <Logo className="h-9" />
        <nav className="flex items-center gap-2">
          <a href="#pricing" className="hidden rounded-lg px-3 py-2 text-sm hover:bg-card2 sm:block">Pricing</a>
          <Link to="/dashboard/login" className="rounded-lg px-3 py-2 text-sm hover:bg-card2">Sign in</Link>
          <Link to={REGISTER} className="rounded-lg bg-acc px-4 py-2 font-ui text-sm font-extrabold text-ink hover:brightness-105">Start free trial</Link>
        </nav>
      </header>

      <section className="relative z-10 flex min-h-[calc(100svh-4.25rem)] items-center overflow-hidden bg-side text-white">
        <LogoBackdrop className="absolute inset-0" strength={1.3} />
        <div className="relative mx-auto w-full max-w-6xl px-4 py-16 md:py-24">
          <motion.h1 initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="max-w-3xl text-4xl leading-tight md:text-6xl">
            Answer every Eldorado request <span className="text-acc">in seconds.</span>
          </motion.h1>
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.15 }} className="mt-5 max-w-2xl text-lg text-white/75">
            Autorado prices your boosting requests with your own rules, sends the offer and the chat message, keeps your items and top-ups at the top of the listing, and tells you on Telegram or Discord.
          </motion.p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={REGISTER} className="rounded-lg bg-acc px-6 py-3 font-ui font-extrabold text-ink hover:brightness-105">Start 7-day free trial</Link>
            <a href="#features" className="rounded-lg border border-white/25 px-6 py-3 hover:bg-white/10">See what it does</a>
          </div>
        </div>
      </section>

      <section id="features" className="relative z-10 mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-3xl">What you get</h2>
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

      <Games />

      <section className="relative z-10 bg-card2/80">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <h2 className="text-3xl">How it works</h2>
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

      <section id="trial" className="relative z-10 mx-auto max-w-6xl px-4 py-16">
        <div className="rounded-3xl bg-side p-8 text-center text-white md:p-12">
          <h2 className="text-3xl md:text-4xl">Get your <span className="text-acc">free trial</span></h2>
          <p className="mx-auto mt-3 max-w-xl text-white/75">Use everything free for 7 days. Register with your email, connect your Eldorado keys and try it on your own store.</p>
          <Link to={REGISTER} className="mt-6 inline-block rounded-lg bg-acc px-8 py-3 font-ui font-extrabold text-ink hover:brightness-105">Start 7-day free trial</Link>
        </div>
      </section>

      <section id="pricing" className="relative z-10 mx-auto max-w-6xl px-4 pb-16">
        <h2 className="text-3xl">Pricing</h2>
        <p className="mt-2 text-mut">Take everything, or only the part you need. Boosting is included in the Full plan.</p>
        <div className="mt-8 grid items-start gap-4 lg:grid-cols-[1.2fr_1fr]">
          <div className="rounded-3xl border-2 border-acc bg-card p-8">
            <div className="flex items-center justify-between">
              <h3 className="text-xl">Full plan</h3>
              <span className="rounded-full bg-acc px-3 py-1 font-ui text-xs font-extrabold text-ink">Save 60%</span>
            </div>
            <p className="mt-1 text-sm text-mut">All features, nothing left out.</p>
            <p className="mt-5 flex items-end gap-3">
              <span className="font-ui text-5xl font-extrabold">$20</span>
              <span className="pb-1 text-mut">per month</span>
              <span className="pb-1 text-xl text-mut line-through decoration-2" aria-label="was 50 dollars">$50</span>
            </p>
            <ul className="mt-6 grid gap-2 text-sm">
              {PLAN.map((t) => <li key={t} className="flex items-start gap-2"><FiCheck className="mt-0.5 shrink-0 text-ok" />{t}</li>)}
            </ul>
            <Link to={REGISTER} className="mt-7 block rounded-lg bg-acc px-6 py-3 text-center font-ui font-extrabold text-ink hover:brightness-105">Start 7-day free trial</Link>
          </div>
          <div className="grid gap-4">
            {PARTS.map((x) => (
              <div key={x.title} className="rounded-2xl border border-line bg-card p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-base">{x.title}</h3>
                  <p className="font-ui"><span className="text-2xl font-extrabold">{x.price}</span><span className="text-sm text-mut"> per month</span></p>
                </div>
                <p className="mt-1 text-sm text-mut">{x.text}</p>
              </div>
            ))}
          </div>
        </div>
        <p className="mt-6 text-center text-sm text-mut">Try everything free for 7 days first. To subscribe, message us on <a href={WHATSAPP_LINK} target="_blank" rel="noreferrer" className="font-bold text-tx underline">WhatsApp</a> or <a href={`mailto:${EMAIL}`} className="font-bold text-tx underline">email</a>.</p>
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

import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FiBell, FiClock, FiDollarSign, FiMessageCircle, FiShield, FiPackage, FiUploadCloud, FiActivity } from 'react-icons/fi';
import { Logo } from '../components/ui/index.js';

const FEATURES = [
  { icon: FiDollarSign, title: 'Your pricing rules', text: 'Set prices per game, service, rank and region once. Every new request gets your price and delivery time, never a guess.' },
  { icon: FiClock, title: 'Fast offers, 24/7', text: 'New boosting requests are read and answered by our server, so you do not need a browser or a computer turned on.' },
  { icon: FiMessageCircle, title: 'Automatic chat message', text: 'After an offer, the buyer gets your message in the Eldorado chat. Text and picture, per game.' },
  { icon: FiBell, title: 'Telegram and Discord alerts', text: 'Know about every offer sent and every problem, on your phone, as it happens.' },
  { icon: FiShield, title: 'Your keys stay safe', text: 'Your Eldorado keys are encrypted, never shown again and never written to logs. Revoke them on Eldorado any time.' },
  { icon: FiActivity, title: 'Honest limits log', text: 'Every rate limit Eldorado gives us is logged and shown to you, so you can see exactly what happened.' },
  { icon: FiPackage, title: 'Item auto-pricing', text: 'Soon: keep your item offers at the top of the listing, never below your floor price.', soon: true },
  { icon: FiUploadCloud, title: 'Bulk importer', text: 'Soon: copy a seller\'s catalogue into your store with the official CSV route.', soon: true },
];

const STEPS = [
  ['Create your account', 'Register with your email. You get a 7-day free trial.'],
  ['Connect Eldorado', 'Paste your seller API keys. We read your store name from Eldorado, so it is always the right one.'],
  ['Set your prices and go', 'Choose Dry (test), then Live. Offers go out on their own.'],
];

export default function Landing() {
  return (
    <div className="min-h-screen bg-surface">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
        <Logo className="h-9" />
        <nav className="flex items-center gap-2">
          <Link to="/dashboard/login" className="rounded-lg px-3 py-2 text-sm hover:bg-card2">Sign in</Link>
          <Link to="/dashboard/login?view=register" className="rounded-lg bg-acc px-4 py-2 font-ui text-sm font-extrabold text-ink hover:brightness-105">Start free trial</Link>
        </nav>
      </header>

      <section className="bg-side text-white">
        <div className="mx-auto max-w-6xl px-4 py-16 md:py-24">
          <motion.h1 initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="max-w-3xl text-4xl leading-tight md:text-6xl">
            Answer every Eldorado request <span className="text-acc">in seconds.</span>
          </motion.h1>
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.15 }} className="mt-5 max-w-2xl text-lg text-white/75">
            Autorado reads your new boosting requests, prices them with your own rules, sends the offer and the chat message, and tells you on Telegram or Discord.
          </motion.p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/dashboard/login?view=register" className="rounded-lg bg-acc px-6 py-3 font-ui font-extrabold text-ink hover:brightness-105">Start 7-day free trial</Link>
            <a href="#features" className="rounded-lg border border-white/25 px-6 py-3 hover:bg-white/10">See what it does</a>
          </div>
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-4 py-16">
        <h2 className="text-3xl">What you get</h2>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ icon: Icon, title, text, soon }, i) => (
            <motion.article key={title} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: (i % 4) * 0.05 }}
              className="rounded-2xl border border-line bg-card p-5">
              <span className="mb-3 grid size-10 place-items-center rounded-lg bg-acc text-ink"><Icon /></span>
              <h3 className="text-base">{title} {soon && <span className="ms-1 rounded-full bg-card2 px-2 py-0.5 align-middle text-xs font-medium text-mut">soon</span>}</h3>
              <p className="mt-2 text-sm text-mut">{text}</p>
            </motion.article>
          ))}
        </div>
      </section>

      <section className="bg-card2">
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

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-8 text-sm text-mut">
        <span>© {new Date().getFullYear()} Autorado</span>
        <Link to="/admin/login" className="hover:text-tx">Admin</Link>
      </footer>
    </div>
  );
}

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiChevronDown, FiPlus, FiTrash2 } from 'react-icons/fi';
import { Badge, Button, Modal, Switch } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { useBot } from '../../settings/SettingsContext.jsx';
import { money, plural, priceState } from '../../settings/paths.js';

export const mono = (n = '') => { const w = n.split(' '); return (w[1] ? w[0][0] + w[1][0] : n.slice(0, 2)).toUpperCase(); };
const TONES = { ready: 'ok', need: 'warn', off: 'idle' };

export default function BoostGames() {
  const bot = useBot();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(() => new Set());
  const [rm, setRm] = useState(null);
  const { S, services } = bot;
  const all = Object.entries(S.games).filter(([, g]) => g.enabled);
  const isOn = (g) => g.active !== false;
  const hits = all.filter(([, g]) => g.name.toLowerCase().includes(q.trim().toLowerCase()) && (filter === 'all' || (filter === 'on') === isOn(g)));
  const toggle = (id) => setOpen((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <>
      <PageTitle title="Boost games">
        <Link to="/dashboard/games/add" className="inline-flex items-center gap-2 rounded-lg border border-acc bg-acc px-3.5 py-2 font-ui font-extrabold text-ink"><FiPlus /> Add a game</Link>
      </PageTitle>
      <p className="-mt-3 mb-4 text-mut">Open a game to see its request types, then pick one to set its price. A request type without prices is skipped.</p>
      {!all.length ? (
        <div className="rounded-2xl border border-dashed border-line p-10 text-center"><b>No game yet</b><p className="text-mut">The bot only answers games you add.</p></div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <input type="search" placeholder="Search games" aria-label="Search games" value={q} onChange={(e) => setQ(e.target.value)}
              className="min-h-10 min-w-48 flex-1 rounded-lg border border-line bg-surface px-3 py-2 focus:border-acc-t" />
            <div role="group" aria-label="Show games" className="inline-flex rounded-lg border border-line bg-card2 p-0.5">
              {[['all', 'All'], ['on', 'On'], ['off', 'Off']].map(([k, t]) => (
                <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)} className={`min-h-8 cursor-pointer rounded-md px-3 text-sm ${filter === k ? 'bg-acc font-semibold text-ink' : 'text-mut'}`}>{t}</button>
              ))}
            </div>
          </div>
          <div className="grid gap-3">
            {!hits.length && <p className="text-mut">No game here. Change the search or the filter.</p>}
            {hits.map(([id, g]) => {
              const cs = services.filter((d) => d.g === id);
              const needs = cs.filter((d) => { const s = priceState(d, S); return s.enabled && s.empty; }).length;
              const op = open.has(id);
              return (
                <section key={id} className="overflow-hidden rounded-2xl border border-line bg-card">
                  <header className="flex items-center gap-3 p-3">
                    <button type="button" onClick={() => toggle(id)} aria-expanded={op} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-start">
                      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-acc font-ui font-extrabold text-ink" aria-hidden="true">{mono(g.name)}</span>
                      <span className="min-w-0"><b className="block truncate">{g.name}</b><small className="text-mut">{plural(cs.length, 'request type')}{needs ? `, ${needs} without prices` : ', all prices set'}</small></span>
                      <FiChevronDown className={`ms-auto shrink-0 transition ${op ? 'rotate-180' : ''}`} />
                    </button>
                    <span className="hidden text-sm text-mut sm:inline">{isOn(g) ? 'On' : 'Off'}</span>
                    <Switch label={g.name} on={isOn(g)} onChange={(v) => bot.set(`games.${id}.active`, v)} />
                    <button type="button" onClick={() => setRm([id, g.name])} aria-label={`Remove ${g.name}`} title={`Remove ${g.name}`} className="grid size-9 cursor-pointer place-items-center rounded-lg text-err hover:bg-err-bg"><FiTrash2 /></button>
                  </header>
                  {op && cs.map((d) => {
                    const s = priceState(d, S);
                    const how = d.flat ? 'One fixed price' : `Price per ${d.unit}`;
                    return (
                      <div key={d.c} className={`flex flex-wrap items-center gap-3 border-t border-line px-3 py-2.5 ${s.enabled && isOn(g) ? '' : 'opacity-60'}`}>
                        <Switch label={d.name} on={s.enabled} onChange={(v) => bot.set(d.P + 'enabled', v)} />
                        <Link to={`/dashboard/games/${id}/${d.c}`} className="min-w-0 flex-1 font-medium hover:underline">{d.name}</Link>
                        <span className="text-sm text-mut">{how}{s.lo != null ? `, ${money(s.lo)}${s.hi > s.lo ? ` to ${money(s.hi)}` : ''}` : ''}</span>
                        <Badge tone={TONES[s.tone]}>{s.label}</Badge>
                        <Button size="sm" onClick={() => nav(`/dashboard/games/${id}/${d.c}`)} aria-label={`Edit ${g.name} ${d.name}`}>Edit</Button>
                      </div>
                    );
                  })}
                </section>
              );
            })}
          </div>
        </>
      )}
      <Modal open={!!rm} title={rm ? `Remove ${rm[1]}?` : ''} onClose={() => setRm(null)}>
        <p className="mb-4 text-mut">The bot stops answering this game. Its prices are kept if you add it again.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => setRm(null)}>Cancel</Button><Button variant="danger" onClick={async () => { const [id, name] = rm; setRm(null); await bot.removeGame(id, name); }}>Remove</Button></div>
      </Modal>
    </>
  );
}

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorCode } from '../../api/client.js';
import { Badge, Button, Spinner } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { useBot } from '../../settings/SettingsContext.jsx';
import { messageFor } from '../../lib/messages.js';
import { plural } from '../../settings/paths.js';
import { mono } from './BoostGames.jsx';

export default function AddGame() {
  const bot = useBot();
  const [games, setGames] = useState(null);
  const [q, setQ] = useState('');
  const [f, setF] = useState('all');
  const [own, setOwn] = useState({ id: '', name: '', cats: '' });
  const [busy, setBusy] = useState('');
  const [found, setFound] = useState(null);
  const [findErr, setFindErr] = useState('');
  useEffect(() => { api.get('/api/me/catalog').then((r) => setGames(r.data.games)); }, []);
  if (!games) return <div className="grid place-items-center p-16"><Spinner /></div>;

  const added = (id) => !!bot.S.games[id]?.enabled;
  const list = games.filter((g) => g.name.toLowerCase().includes(q.trim().toLowerCase()) && (f === 'all' || (f === 'added') === added(g.id)));
  const add = async (g) => { setBusy(g.id); await bot.addGame({ id: g.id, name: g.name, categories: g.categories }); setBusy(''); };
  const addOwn = async () => {
    const cats = own.cats.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean).map((x) => { const [id, ...n] = x.split(/[:=\s]+/); return { id, name: n.join(' ') || `Category ${id}` }; });
    if (await bot.addGame({ id: own.id, name: own.name.trim() || `Game ${own.id}`, categories: cats })) setOwn({ id: '', name: '', cats: '' });
  };
  const find = async () => {
    setBusy('find'); setFindErr(''); setFound(null);
    try { setFound((await api.post('/api/me/find-games', {})).data.games); } catch (e) { setFindErr(messageFor(errorCode(e))); } finally { setBusy(''); }
  };
  const addFound = (g) => { const known = games.find((x) => x.id === g.id); return add(known || { id: g.id, name: g.name || `Game ${g.id}`, categories: g.categories }); };
  const inCls = 'min-h-10 w-full rounded-lg border border-line bg-surface px-3 py-2 focus:border-acc-t';

  return (
    <>
      <p className="mb-2 text-sm"><Link to="/dashboard/games" className="text-mut hover:underline">Boost games</Link> / Add a game</p>
      <PageTitle title="Add a game" />
      <p className="-mt-3 mb-4 text-mut">Adding a game brings all its request types with empty prices, so nothing is offered until you set them.</p>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input type="search" placeholder="Search by game name" aria-label="Search by game name" value={q} onChange={(e) => setQ(e.target.value)} className={`${inCls} flex-1 basis-48`} />
        <div role="group" aria-label="Show games" className="inline-flex rounded-lg border border-line bg-card2 p-0.5">
          {[['all', 'All'], ['added', 'Added'], ['can', 'Can be added']].map(([k, t]) => (
            <button key={k} aria-pressed={f === k} onClick={() => setF(k)} className={`min-h-8 cursor-pointer rounded-md px-3 text-sm ${f === k ? 'bg-acc font-semibold text-ink' : 'text-mut'}`}>{t}</button>
          ))}
        </div>
      </div>
      <div className="mb-4 rounded-2xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-center gap-3"><Button onClick={find} loading={busy === 'find'}>Find games from my account</Button><small className="text-mut">Looks at your Eldorado subscriptions and recent requests. Read only.</small></div>
        {findErr && <p className="mt-2 text-sm text-err" role="alert">{findErr}</p>}
        {found && !found.length && <p className="mt-2 text-sm text-mut">Nothing found.</p>}
        {found && found.length > 0 && <div className="mt-3 grid gap-2">{found.map((g) => (
          <div key={g.id} className="flex items-center gap-3"><b className="flex-1 truncate">{g.name || games.find((x) => x.id === g.id)?.name || `Game ${g.id}`}</b>
            {g.subscribed && <Badge tone="ok">Subscribed</Badge>}
            {added(g.id) ? <Badge tone="ok">Added</Badge> : <Button variant="primary" loading={busy === g.id} onClick={() => addFound(g)}>Add</Button>}</div>
        ))}</div>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {!list.length && <p className="text-mut sm:col-span-2 xl:col-span-3">No game matches. Change the search or the filter, or add it under “My game is not here”.</p>}
        {list.map((g) => (
          <article key={g.id} className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-acc font-ui font-extrabold text-ink" aria-hidden="true">{mono(g.name)}</span>
            <div className="min-w-0 flex-1"><b className="block truncate">{g.name}</b><small className="text-mut">{plural(g.categories.length, 'request type')}</small></div>
            {added(g.id) ? <Badge tone="ok">Added</Badge> : g.allowed === false ? <Badge tone="idle">Not allowed</Badge> : <Button variant="primary" loading={busy === g.id} onClick={() => add(g)} aria-label={`Add ${g.name}`}>Add</Button>}
          </article>
        ))}
      </div>
      <details className="mt-6 rounded-2xl border border-line bg-card p-4">
        <summary className="cursor-pointer font-semibold">My game is not here <small className="block font-normal text-mut">Add it yourself with the ids from its Eldorado page</small></summary>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm text-mut">Game id<input className={inCls} inputMode="numeric" value={own.id} onChange={(e) => setOwn({ ...own, id: e.target.value })} /></label>
          <label className="grid gap-1 text-sm text-mut">Game name<input className={inCls} value={own.name} onChange={(e) => setOwn({ ...own, name: e.target.value })} /></label>
          <label className="grid gap-1 text-sm text-mut sm:col-span-2">Request types, one per line as “id name”<textarea rows={3} className={inCls} placeholder="4 Custom request" value={own.cats} onChange={(e) => setOwn({ ...own, cats: e.target.value })} /></label>
        </div>
        <div className="mt-3"><Button variant="primary" disabled={!/^\d+$/.test(own.id)} onClick={addOwn}>Add game</Button></div>
      </details>
    </>
  );
}

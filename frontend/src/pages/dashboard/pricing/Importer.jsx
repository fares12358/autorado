// Item importer: copy another seller's public items into your store. The server does the reading, checking and the one-by-one publishing (20 s apart).
import { Toast } from '../../../components/ui/Toast.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorCode } from '../../../api/client.js';
import { messageFor } from '../../../lib/messages.js';
import { Alert, Badge, Button, Checkbox, Input, Modal, ProgressBar, Seg, SetRow } from '../../../components/ui/index.js';
import { PageTitle } from '../../../components/layout/PageTitle.jsx';
import { Pager } from '../../../components/Pager.jsx';
import { ImporterRow } from './ImporterRow.jsx';
import { BsSignStopFill } from 'react-icons/bs';
import { userAuth } from '../../../auth/makeAuth.jsx';
import { idbDel, idbGet, idbSet } from '../../../lib/idb.js';

const URL_ = '/api/me/importer';
const money = (n) => (n == null ? '–' : `$${Number(n).toFixed(2)}`);
const STATUS = { queued: ['Waiting', undefined], sending: ['Sending', 'warn'], done: ['Published', 'ok'], failed: ['Failed', 'err'], unsure: ['Check on Eldorado', 'warn'] };
// What a row needs: Fix = a problem that blocks it, Same = already in my store or repeated in the list, Check = something not set, Ready = can be published.
const rowStatus = (r) => (r.blocked ? 'fix' : r.dup ? 'same' : r.warns && r.warns.length ? 'check' : 'ready');
const LOGKIND = { read: 'Read', cancel: 'Cancelled', error: 'Error', stop: 'Stopped', start: 'Started', done: 'Published', end: 'Finished', fail: 'Failed', cap: 'Daily limit', rest: 'Resting', image: 'Picture' };
// Texts for the daily limit (kept together so they can be translated later).
const T = {
  limitBar: (used, cap) => `Limit reached (${used} of ${cap} today). Continues tomorrow.`,
  limitNote: (cap) => `Your daily limit of ${cap} items is reached. The items still waiting are published by themselves tomorrow. You do not need to do anything.`,
  limitBadge: 'Limit reached',
};
// The limit is reached when today's count is at the daily cap and items are still waiting (and the publish was not stopped by hand).
const limitReached = (state, sum, queue) => !!state && Number(state.perDay) > 0 && Number(state.used) >= Number(state.perDay) && (sum.queued || 0) > 0 && !queue.paused;
const MODES = [['pct', 'Change by %'], ['add', 'Add $'], ['mul', 'Multiply'], ['set', 'Set to $']];

// Publishing progress from the queue itself: finished items out of all items, one every 20 seconds.
function PublishBar({ queue, sum, onCancel, limit }) {
  const total = queue.rows.length, fin = (sum.done || 0) + (sum.failed || 0) + (sum.unsure || 0), act = (sum.queued || 0) + (sum.sending || 0) > 0;
  const pct = total ? (fin / total) * 100 : 0;
  let label, tone = 'acc';
  if (limit) { label = T.limitBar(limit.used, limit.perDay); tone = 'warn'; }
  else if (queue.paused) { label = `Stopped. ${fin} of ${total} done.${queue.stopped ? ` ${queue.stopped}` : ''}`; tone = 'warn'; }
  else if (act) label = `Publishing item ${Math.min(total, fin + 1)} of ${total}. One every 20 seconds.`;
  else { label = `Finished: ${sum.done || 0} published${sum.failed ? `, ${sum.failed} failed` : ''}${sum.unsure ? `, ${sum.unsure} to check on Eldorado` : ''}.`; tone = sum.failed || sum.unsure ? 'warn' : 'ok'; }
  return (
    <div className="flex flex-wrap items-center gap-3">
      {limit && <BsSignStopFill className="size-8 shrink-0 text-err" role="img" aria-label="Stopped: daily limit reached" />}
      <div className="min-w-60 flex-1"><ProgressBar pct={pct} label={label} tone={tone} pulse={act && !queue.paused && !limit} /></div>
      {(act || queue.paused) && (sum.queued || 0) > 0 && <Button variant="danger" size="sm" onClick={onCancel}>Cancel import</Button>}
    </div>
  );
}

export default function Importer() {
  const [url, setUrl] = useState('');
  const [rows, setRows] = useState([]);
  const [sel, setSel] = useState(new Set());
  const [info, setInfo] = useState(null);
  const [state, setState] = useState(null);
  const [queue, setQueue] = useState({ rows: [] });
  const [log, setLog] = useState([]);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [pg, setPg] = useState({ page: 1, size: 25 });
  const [rule, setRule] = useState({ mode: 'pct', value: '', round: '' });
  const [qty, setQty] = useState('');
  const [askFirst, setAskFirst] = useState(false);
  const [tab, setTab] = useState('review');
  const [forms, setForms] = useState({});
  const [open, setOpen] = useState(new Set());
  const [rev, setRev] = useState(0);        // goes up when the server rewrites rows (bulk edit), so open edit boxes show the new values
  const [askDelete, setAskDelete] = useState(null);
  const [f, setF] = useState({ q: '', status: 'all', game: 'all' });   // filters of the review list (the list itself is not changed)
  const rowsRef = useRef([]);
  const idx = useRef(null);                  // the index of my own store from the last read, so one edit does not read the store again
  const timer = useRef(null);
  const { account } = userAuth.useAuth();
  const KEY = `importer-review:${account.email}`;   // the list being reviewed is kept in this browser (IndexedDB) until it is published
  const loaded = useRef(false);
  const watching = useRef(false);

  const poll = useCallback(async () => { try { const { data } = await api.get(`${URL_}/queue`); setQueue(data.queue); setLog(data.log); setState(data.state); } catch (e) { setErr(messageFor(errorCode(e))); } }, []);
  const sumNow = (state && state.summary) || {};
  const live = (sumNow.queued || 0) + (sumNow.sending || 0) > 0;
  useEffect(() => { poll(); const t = setInterval(poll, live ? 1500 : 4000); return () => clearInterval(t); }, [poll, live]);
  // Reading a shop runs on the server by itself. The page only asks how far it is, so a refresh or a closed tab does not stop or restart it.
  const [prog, setProg] = useState({ pct: 0, text: '' });
  const run = async (name, fn) => {
    setBusy(name); setErr(''); setNote('');
    try { const { data } = await fn(); if (data && data.ok === false) { setErr(data.message || 'It did not work.'); return null; } return data; } catch (e) { setErr(messageFor(errorCode(e))); return null; } finally { setBusy(''); }
  };
  const prepare = async (nextRows, edit) => {
    const d = await run('prepare', () => api.post(`${URL_}/prepare`, { rows: nextRows, edit, checkStore: !idx.current, index: idx.current || undefined }));
    if (d) { if (d.index) idx.current = d.index; rowsRef.current = d.rows; setRows(d.rows); setForms(d.forms || {}); setRev((n) => n + 1); setInfo((x) => ({ ...x, dups: d.dups })); }
    return d;
  };
  const showList = (d) => {
    setInfo({ seller: d.seller, games: d.games, note: d.note, dups: d.dups }); setSel(new Set()); setOpen(new Set()); setPg((p) => ({ ...p, page: 1 }));
    idx.current = d.index || null; rowsRef.current = d.rows; setRows(d.rows); setForms(d.forms || {}); setRev((n) => n + 1);
  };
  const watchRead = useCallback(async () => {
    if (watching.current) return;
    watching.current = true; setBusy('read'); setProg({ pct: 0, text: 'Reading the seller shop…' });
    let fails = 0;
    try {
      for (;;) {
        try {
          const { data } = await api.get(`${URL_}/progress`); fails = 0;
          if (data.reading) setProg({ pct: data.pct, text: data.text });
          else if (data.done) {
            const r = await api.get(`${URL_}/read/result`);
            if (r.data.ok) { showList(r.data); setNote(`${r.data.rows.length} items read. They are kept in this browser until you publish them.`); } else setErr(r.data.message || 'It did not work.');
            await api.delete(`${URL_}/read`).catch(() => {});
            return;
          } else if (data.cancelled) { setNote('Reading cancelled. Nothing was added to the list.'); await api.delete(`${URL_}/read`).catch(() => {}); return; }
          else if (data.error) { setErr(data.code ? messageFor(data.code) : data.error); await api.delete(`${URL_}/read`).catch(() => {}); return; }
          else { setErr('The read was interrupted. Press "Read items" again.'); return; }
        } catch (e) { if (++fails >= 8) { setErr(messageFor(errorCode(e))); return; } }
        await new Promise((ok) => setTimeout(ok, 800));
      }
    } finally { watching.current = false; setBusy(''); }
  }, []);
  const read = async () => {
    const d = await run('start', () => api.post(`${URL_}/read/start`, { url }));
    if (d) watchRead();
  };
  // When the page opens: bring back the list kept in this browser, and carry on with a read that is still running (or finished) on the server.
  useEffect(() => {
    let dead = false;
    (async () => {
      const saved = await idbGet(KEY);
      if (dead) return;
      if (saved && Array.isArray(saved.rows) && saved.rows.length) {
        idx.current = saved.index || null; rowsRef.current = saved.rows; setRows(saved.rows); setForms(saved.forms || {}); setInfo(saved.info || null); if (saved.url) setUrl(saved.url);
      }
      loaded.current = true;
      try {
        const { data } = await api.get(`${URL_}/progress`);
        if (data.reading || ((data.done || data.error) && !(saved && saved.rows && saved.rows.length))) { if (data.url) setUrl(data.url); watchRead(); }
        else if (data.done || data.error) await api.delete(`${URL_}/read`).catch(() => {});
      } catch { /* the page still works; the status is asked again on the next read */ }
    })();
    return () => { dead = true; };
  }, [KEY, watchRead]);
  useEffect(() => {
    if (!loaded.current) return undefined;
    const t = setTimeout(() => { if (!rows.length) idbDel(KEY); else idbSet(KEY, { rows, forms, info, url, index: idx.current, at: Date.now() }); }, 600);
    return () => clearTimeout(t);
  }, [rows, forms, info, url, KEY]);
  const chosen = rows.filter((r) => sel.has(r.id));
  const apply = async (edit, what) => {
    if (!chosen.length) return setErr('Select some items first.');
    const d = await prepare(rows, { ...edit, ids: [...sel] });
    if (d) setNote(`${what} changed for ${chosen.length} selected item(s).`);
  };
  // One picture of the person's own, uploaded once and used by the given items (the selected ones, or one row).
  const usePicture = async (file, ids) => {
    if (!file) return;
    const target = ids || [...sel];
    if (!target.length) return setErr('Select some items first.');
    if (file.size > 2_000_000) return setErr('The picture is bigger than 2 MB.');
    const dataUrl = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(file); });
    const d = await run('image', () => api.post(`${URL_}/image`, { dataUrl, name: file.name, mime: file.type }));
    if (!d) return;
    const set = new Set(target);
    const next = rowsRef.current.map((r) => (set.has(r.id) ? { ...r, images: [d.url], imgSets: { ...(r.imgSets || {}), ...d.sets } } : r));
    await prepare(next); setNote(`Your picture is on ${target.length} item${target.length === 1 ? '' : 's'}.`);
  };
  // One field of one row was edited: show it at once, check the rows again a moment later (without reading the store).
  const revalidate = async () => {
    try {
      const { data } = await api.post(`${URL_}/prepare`, { rows: rowsRef.current, checkStore: false, index: idx.current || undefined });
      if (!data?.ok) return;
      const by = Object.fromEntries(data.rows.map((x) => [x.id, x]));
      const merged = rowsRef.current.map((r) => (by[r.id] ? { ...r, errors: by[r.id].errors, warns: by[r.id].warns, blocked: by[r.id].blocked, dup: by[r.id].dup } : r));
      rowsRef.current = merged; setRows(merged);
    } catch (e) { setErr(messageFor(errorCode(e))); }
  };
  const editRow = (id, patch) => {
    const next = rowsRef.current.map((r) => (r.id === id ? { ...r, ...patch } : r));
    rowsRef.current = next; setRows(next);
    clearTimeout(timer.current); timer.current = setTimeout(revalidate, 500);
  };
  const removeRows = (ids) => {
    const gone = new Set(ids);
    const next = rowsRef.current.filter((r) => !gone.has(r.id));
    rowsRef.current = next; setRows(next);
    setSel((s) => { const n = new Set(s); ids.forEach((i) => n.delete(i)); return n; });
    setOpen((s) => { const n = new Set(s); ids.forEach((i) => n.delete(i)); return n; });
    setNote(`Removed ${ids.length} item${ids.length === 1 ? '' : 's'} from the list. Nothing changed on Eldorado.`);
  };
  const toggleOpen = (id) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const publish = async (confirmed) => {
    const send = chosen.filter((r) => !r.blocked && !r.dup);
    if (!send.length) return setErr('Nothing to publish: the selected items have problems or are already in your store.');
    const d = await run('publish', () => api.post(`${URL_}/publish`, { rows: send.map((r) => ({ id: r.id, item: r })), confirmedFirst: confirmed }));
    if (d) {
      // the published items leave the review list (the queue on the server holds them now); the rest stay, also after a refresh
      const gone = new Set(send.map((r) => r.id)); const next = rowsRef.current.filter((r) => !gone.has(r.id)); rowsRef.current = next; setRows(next); setSel(new Set());
      setNote(`Publishing ${d.count} item(s), one every 20 seconds.`); poll(); setTab('published');
    }
  };
  const cancelPublish = async () => {
    const d = await run('control', () => api.post(`${URL_}/control`, { action: 'cancel' }));
    if (d) setNote(`Publishing cancelled. ${d.count} waiting item${d.count === 1 ? '' : 's'} removed from the queue; items already sent stay on Eldorado.`);
    poll();
  };
  const cancelRead = async () => { await run('cancelRead', () => api.post(`${URL_}/read/cancel`)); };
  const control = async (action, id) => { await run('control', () => api.post(`${URL_}/control`, { action, id })); poll(); };

  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const view = rows.filter((r) => (!f.q.trim() || `${r.title} ${r.game}`.toLowerCase().includes(f.q.trim().toLowerCase())) && (f.game === 'all' || r.game === f.game) && (f.status === 'all' || rowStatus(r) === f.status));
  const gamesIn = [...new Set(rows.map((r) => r.game).filter(Boolean))].sort();
  const setFilter = (patch) => { setF((x) => ({ ...x, ...patch })); setPg((p) => ({ ...p, page: 1 })); };
  const page = view.slice((pg.page - 1) * pg.size, pg.page * pg.size);
  const allOn = page.length > 0 && page.every((r) => sel.has(r.id));
  const sum = (state && state.summary) || {};
  const active = (sum.queued || 0) + (sum.sending || 0) > 0;
  const limit = limitReached(state, sum, queue) ? { used: state.used, perDay: state.perDay } : null;

  return (
    <div className="grid gap-4">
      <PageTitle title="Item importer">{state && <Badge tone={state.used >= state.perDay ? 'warn' : 'ok'}>{state.used >= state.perDay ? `${T.limitBadge}: ` : ''}Today {state.used} of {state.perDay}</Badge>}</PageTitle>
      {err && <Toast tone="error">{err}</Toast>}
      {note && <Toast tone="ok">{note}</Toast>}

      <section className="grid gap-3 rounded-xl border border-line bg-card p-4">
        <b>Read a seller's shop</b>
        <div className="flex flex-wrap gap-2">
          <div className="min-w-72 flex-[3_1_50%]"><Input className="w-full" placeholder="https://www.eldorado.gg/users/NAME/shop/CustomItem or just the name" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Seller shop link" /></div>
          <Button variant="primary" onClick={read} disabled={!url.trim() || busy === 'read'}>{busy === 'read' ? 'Reading…' : 'Read items'}</Button>
        </div>
        {busy === 'read' && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-60 flex-1"><ProgressBar pct={prog.pct} label={prog.text} /></div>
            <Button variant="danger" size="sm" onClick={cancelRead} disabled={/Cancelling/.test(prog.text)}>Cancel reading</Button>
          </div>
        )}
        {busy === 'prepare' && !rows.length && <ProgressBar pct={100} pulse label="Checking the items against your store…" />}
        {info?.seller && <p className="text-sm text-mut">{info.seller.name}: {rows.length} items ({(info.games || []).map((g) => `${g.name} ${g.count}`).join(', ')}). {info.note}</p>}
      </section>

      {(active || queue.paused) && queue.rows.length > 0 && <PublishBar queue={queue} sum={sum} onCancel={cancelPublish} limit={limit} />}

      <div role="tablist" aria-label="Importer sections" className="flex flex-wrap gap-1 border-b border-line">
        {[['review', 'Review', rows.length], ['published', 'Published', (sum.done || 0) + (sum.queued || 0) + (sum.sending || 0) + (sum.failed || 0) + (sum.unsure || 0)], ['logs', 'Logs', 0]].map(([k, t, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`cursor-pointer border-b-2 px-4 py-2 text-sm ${tab === k ? 'border-acc font-semibold' : 'border-transparent text-mut'}`}>{t}{n ? <span className="ms-2 rounded-full bg-card2 px-2 text-xs">{n}</span> : null}</button>
        ))}
      </div>
      {tab === 'review' && !rows.length && <p className="rounded-xl border border-dashed border-line p-8 text-center text-mut">Nothing to review yet. Paste a seller's shop link above and press “Read items”. Items you read show here, then you change them and publish.</p>}

      {tab === 'review' && rows.length > 0 && (
        <section className="grid gap-3">
          <div className="grid gap-3 rounded-xl border border-line bg-card p-4">
            <b>Change many at once <small className="font-normal text-mut">({chosen.length} selected)</small></b>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Seg label="Price rule" value={rule.mode} onChange={(m) => setRule({ ...rule, mode: m })} options={MODES} />
              <input aria-label="Price value" inputMode="decimal" className="min-h-9 w-24 rounded-lg border border-line bg-surface px-2" value={rule.value} onChange={(e) => setRule({ ...rule, value: e.target.value })} />
              <Select aria-label="Round" className="min-h-9 rounded-lg border border-line bg-surface px-2" value={rule.round} onChange={(e) => setRule({ ...rule, round: e.target.value })}><option value="">No rounding</option><option value=".99">End in .99</option><option value="1">Whole dollar</option></Select>
              <Button onClick={() => apply({ price: rule }, 'Price')} disabled={rule.value === ''}>Apply price</Button>
              <input aria-label="Quantity" placeholder="Quantity" inputMode="numeric" className="min-h-9 w-24 rounded-lg border border-line bg-surface px-2" value={qty} onChange={(e) => setQty(e.target.value)} />
              <Button onClick={() => apply({ qty }, 'Quantity')} disabled={!qty}>Apply quantity</Button>
              <label className="inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-line bg-surface px-3 hover:border-acc-t">{busy === 'image' ? 'Uploading…' : 'Use my picture'}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { usePicture(e.target.files[0]); e.target.value = ''; }} /></label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Search items" type="search" placeholder="Search by title or game" className="min-h-9 min-w-48 flex-1 rounded-lg border border-line bg-surface px-3" value={f.q} onChange={(e) => setFilter({ q: e.target.value })} />
            <Select aria-label="Status" value={f.status} onChange={(e) => setFilter({ status: e.target.value })}>
              <option value="all">All statuses</option><option value="ready">Ready</option><option value="check">Check (something not set)</option><option value="fix">Fix (a problem)</option><option value="same">Already in my store / repeated</option>
            </Select>
            <Select aria-label="Game" value={f.game} onChange={(e) => setFilter({ game: e.target.value })}>
              <option value="all">All games</option>{gamesIn.map((g) => <option key={g} value={g}>{g}</option>)}
            </Select>
            <span className="text-sm text-mut">{view.length === rows.length ? `${rows.length} items` : `${view.length} of ${rows.length} items`}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm"><Checkbox label="Select this page" checked={allOn} onChange={() => setSel((s) => { const n = new Set(s); page.forEach((r) => (allOn ? n.delete(r.id) : n.add(r.id))); return n; })} /> Select this page</label>
            <Button onClick={() => setSel(new Set(view.filter((r) => !r.blocked && !r.dup).map((r) => r.id)))}>Select all that are ready</Button>
            <Button onClick={() => setSel(new Set())}>Clear</Button>
            {chosen.length > 0 && <Button variant="danger" onClick={() => setAskDelete(chosen.map((r) => r.id))}>Remove {chosen.length} selected</Button>}
            <Button onClick={() => setAskDelete(rows.map((r) => r.id))}>Clear the whole list</Button>
            <span className="ms-auto" />
            <Button variant="primary" disabled={!chosen.length || active || busy === 'publish'} onClick={() => (state && state.first ? publish(false) : setAskFirst(true))}>Publish {chosen.length} selected</Button>
          </div>

          {page.map((r) => (
            <ImporterRow key={r.id} r={r} lib={forms[r.gameId]} rev={rev} open={open.has(r.id)} selected={sel.has(r.id)}
              onSelect={() => toggle(r.id)} onToggle={() => toggleOpen(r.id)} onChange={(patch) => editRow(r.id, patch)}
              onDelete={() => removeRows([r.id])} onPicture={(f) => usePicture(f, [r.id])} />
          ))}
          {!view.length && <p className="rounded-xl border border-dashed border-line p-6 text-center text-mut">No item matches the filters.</p>}
          <Pager total={view.length} {...pg} onChange={setPg} />
        </section>
      )}

      {tab === 'published' && !queue.rows.length && <p className="rounded-xl border border-dashed border-line p-8 text-center text-mut">Nothing published yet. Items you publish from Review show here with their result.</p>}
      {tab === 'published' && queue.rows.length > 0 && (
        <section className="grid gap-3 rounded-xl border border-line bg-card p-4">
          <b>Published items</b>
          {limit && <Alert tone="info">{T.limitNote(limit.perDay)}</Alert>}
          {queue.rows.length > 0 && <PublishBar queue={queue} sum={sum} onCancel={cancelPublish} limit={limit} />}
          <p className="text-sm text-mut">{['queued', 'sending', 'done', 'failed', 'unsure'].map((k) => `${STATUS[k][0]} ${sum[k] || 0}`).join(' · ')}</p>
          {queue.stopped && <Alert tone="info">{queue.stopped}</Alert>}
          <div className="flex flex-wrap gap-2">
            {active && !queue.paused && <Button onClick={() => control('stop')}>Stop</Button>}
            {(queue.paused || active) && queue.paused && <Button variant="primary" onClick={() => control('resume')}>Resume</Button>}
            {(sum.failed || 0) > 0 && <Button onClick={() => control('retry')}>Try failed ones again</Button>}
            {!active && queue.rows.length > 0 && <Button onClick={() => control('clear')}>Clear the list</Button>}
          </div>
          {queue.rows.filter((r) => r.status !== 'queued').slice(-30).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 text-sm"><Badge tone={STATUS[r.status]?.[1]}>{STATUS[r.status]?.[0] || r.status}</Badge><span className="min-w-0 flex-1 truncate">{r.item.title}</span>{r.error && <small className="text-err">{r.error}</small>}</div>
          ))}
        </section>
      )}

      {tab === 'logs' && (
        <section className="grid gap-2 rounded-xl border border-line bg-card p-4">
          <b>Logs</b>
          {!log.length && <p className="text-sm text-mut">Nothing yet. Reads, publishing, errors and cancels are written here.</p>}
          {log.map((x, i) => (
            <div key={i} className="flex flex-wrap items-baseline gap-2 text-sm">
              <time className="text-mut">{new Date(x.ts).toLocaleString()}</time>
              <Badge tone={x.kind === 'error' || x.kind === 'stop' ? 'err' : x.kind === 'cancel' ? 'warn' : undefined}>{LOGKIND[x.kind] || x.kind || 'info'}</Badge>
              <span className="min-w-0 flex-1">{x.msg}</span>
            </div>
          ))}
        </section>
      )}

      <Modal open={!!askDelete} title="Remove items from the list?" onClose={() => setAskDelete(null)}>
        <p className="mb-4 text-mut">{askDelete?.length} item{askDelete?.length === 1 ? '' : 's'} will be removed from this review list. Nothing changes on Eldorado. You can read the shop again to get them back.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => setAskDelete(null)}>Cancel</Button><Button variant="danger" onClick={() => { removeRows(askDelete); setAskDelete(null); }}>Remove</Button></div>
      </Modal>

      <Modal open={askFirst} title="Your first upload" onClose={() => setAskFirst(false)}>
        <p className="mb-4 text-mut">The very first real upload must be ONE item with quantity 1. It is a real offer on your Eldorado store. Give it a very high price, publish it, then check it on Eldorado.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => setAskFirst(false)}>Cancel</Button><Button variant="primary" onClick={() => { setAskFirst(false); publish(true); }}>Publish it</Button></div>
      </Modal>
    </div>
  );
}

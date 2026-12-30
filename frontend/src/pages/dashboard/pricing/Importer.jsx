// Item importer: copy another seller's public items into your store. The server does the reading, checking and the one-by-one publishing (20 s apart).
import { Toast } from '../../../components/ui/Toast.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { useCallback, useEffect, useState } from 'react';
import { api, errorCode } from '../../../api/client.js';
import { messageFor } from '../../../lib/messages.js';
import { Alert, Badge, Button, Checkbox, Input, Modal, Seg, SetRow } from '../../../components/ui/index.js';
import { PageTitle } from '../../../components/layout/PageTitle.jsx';
import { Pager } from '../../../components/Pager.jsx';

const URL_ = '/api/me/importer';
const money = (n) => (n == null ? '–' : `$${Number(n).toFixed(2)}`);
const STATUS = { queued: ['Waiting', undefined], sending: ['Sending', 'warn'], done: ['Published', 'ok'], failed: ['Failed', 'err'], unsure: ['Check on Eldorado', 'warn'] };
const MODES = [['pct', 'Change by %'], ['add', 'Add $'], ['mul', 'Multiply'], ['set', 'Set to $']];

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

  const poll = useCallback(async () => { try { const { data } = await api.get(`${URL_}/queue`); setQueue(data.queue); setLog(data.log); setState(data.state); } catch (e) { setErr(messageFor(errorCode(e))); } }, []);
  useEffect(() => { poll(); const t = setInterval(poll, 4000); return () => clearInterval(t); }, [poll]);

  const run = async (name, fn) => {
    setBusy(name); setErr(''); setNote('');
    try { const { data } = await fn(); if (data && data.ok === false) { setErr(data.message || 'It did not work.'); return null; } return data; } catch (e) { setErr(messageFor(errorCode(e))); return null; } finally { setBusy(''); }
  };
  const prepare = async (nextRows, edit) => {
    const d = await run('prepare', () => api.post(`${URL_}/prepare`, { rows: nextRows, edit }));
    if (d) { setRows(d.rows); setInfo((x) => ({ ...x, dups: d.dups })); }
    return d;
  };
  const read = async () => {
    const d = await run('read', () => api.post(`${URL_}/read`, { url }));
    if (!d) return;
    setInfo({ seller: d.seller, games: d.games, note: d.note }); setSel(new Set());
    await prepare(d.rows);
  };
  const chosen = rows.filter((r) => sel.has(r.id));
  const apply = async (edit, what) => {
    if (!chosen.length) return setErr('Select some items first.');
    const d = await prepare(rows, { ...edit, ids: [...sel] });
    if (d) setNote(`${what} changed for ${chosen.length} selected item(s).`);
  };
  // One picture of the person's own, uploaded once and used by all selected items.
  const usePicture = async (file) => {
    if (!file) return;
    if (!chosen.length) return setErr('Select some items first.');
    if (file.size > 2_000_000) return setErr('The picture is bigger than 2 MB.');
    const dataUrl = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(file); });
    const d = await run('image', () => api.post(`${URL_}/image`, { dataUrl, name: file.name, mime: file.type }));
    if (!d) return;
    const next = rows.map((r) => (sel.has(r.id) ? { ...r, images: [d.url], imgSets: { ...(r.imgSets || {}), ...d.sets } } : r));
    setRows(next); await prepare(next); setNote(`Your picture is on ${chosen.length} selected item(s).`);
  };
  const publish = async (confirmed) => {
    const send = chosen.filter((r) => !r.blocked && !r.dup);
    if (!send.length) return setErr('Nothing to publish: the selected items have problems or are already in your store.');
    const d = await run('publish', () => api.post(`${URL_}/publish`, { rows: send.map((r) => ({ id: r.id, item: r })), confirmedFirst: confirmed }));
    if (d) { setNote(`Publishing ${d.count} item(s), one every 20 seconds.`); poll(); setTab('published'); }
  };
  const control = async (action, id) => { await run('control', () => api.post(`${URL_}/control`, { action, id })); poll(); };

  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const page = rows.slice((pg.page - 1) * pg.size, pg.page * pg.size);
  const allOn = page.length > 0 && page.every((r) => sel.has(r.id));
  const sum = (state && state.summary) || {};
  const active = (sum.queued || 0) + (sum.sending || 0) > 0;

  return (
    <div className="grid gap-4">
      <PageTitle title="Item importer">{state && <Badge tone={state.used >= state.perDay ? 'warn' : 'ok'}>Today {state.used} of {state.perDay}</Badge>}</PageTitle>
      {err && <Toast tone="error">{err}</Toast>}
      {note && <Toast tone="ok">{note}</Toast>}

      <section className="grid gap-3 rounded-xl border border-line bg-card p-4">
        <b>Read a seller's shop</b>
        <div className="flex flex-wrap gap-2">
          <div className="min-w-72 flex-[3_1_50%]"><Input className="w-full" placeholder="https://www.eldorado.gg/users/NAME/shop/CustomItem or just the name" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Seller shop link" /></div>
          <Button variant="primary" onClick={read} disabled={!url.trim() || busy === 'read'}>{busy === 'read' ? 'Reading…' : 'Read items'}</Button>
        </div>
        {info?.seller && <p className="text-sm text-mut">{info.seller.name}: {rows.length} items ({(info.games || []).map((g) => `${g.name} ${g.count}`).join(', ')}). {info.note}</p>}
      </section>

      <div role="tablist" aria-label="Importer sections" className="flex flex-wrap gap-1 border-b border-line">
        {[['review', 'Review', rows.length], ['published', 'Published', (sum.done || 0) + (sum.queued || 0) + (sum.sending || 0) + (sum.failed || 0) + (sum.unsure || 0)]].map(([k, t, n]) => (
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

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm"><Checkbox label="Select this page" checked={allOn} onChange={() => setSel((s) => { const n = new Set(s); page.forEach((r) => (allOn ? n.delete(r.id) : n.add(r.id))); return n; })} /> Select this page</label>
            <Button onClick={() => setSel(new Set(rows.filter((r) => !r.blocked && !r.dup).map((r) => r.id)))}>Select all that are ready</Button>
            <Button onClick={() => setSel(new Set())}>Clear</Button>
            <span className="ms-auto" />
            <Button variant="primary" disabled={!chosen.length || active || busy === 'publish'} onClick={() => (state && state.first ? publish(false) : setAskFirst(true))}>Publish {chosen.length} selected</Button>
          </div>

          {page.map((r) => (
            <label key={r.id} className={`grid items-center gap-3 rounded-xl border bg-card p-3 sm:grid-cols-[auto_1fr_auto_auto] ${r.blocked ? 'border-err/40' : 'border-line'}`}>
              <Checkbox checked={sel.has(r.id)} onChange={() => toggle(r.id)} label={`Select ${r.title}`} />
              <div className="min-w-0"><b className="block truncate">{r.title}</b>
                <small className="text-mut">{r.game} · qty {r.qty} · {r.delivery || 'no delivery time'}</small>
                {r.errors?.length > 0 && <small className="block text-err">{r.errors.join(' ')}</small>}
                {r.warns?.length > 0 && <small className="block text-warn">Not set: {r.warns.join(', ')}</small>}</div>
              <span className="font-ui font-bold">{money(r.price)}</span>
              <span className="flex gap-1">{r.dup && <Badge tone="warn">{r.dup.kind === 'store' ? 'In my store' : 'Repeated'}</Badge>}{r.blocked ? <Badge tone="err">Fix</Badge> : r.warns?.length ? <Badge tone="warn">Check</Badge> : <Badge tone="ok">Ready</Badge>}</span>
            </label>
          ))}
          <Pager total={rows.length} {...pg} onChange={setPg} />
        </section>
      )}

      {tab === 'published' && !(queue.rows.length > 0 || log.length > 0) && <p className="rounded-xl border border-dashed border-line p-8 text-center text-mut">Nothing published yet. Items you publish from Review show here with their result.</p>}
      {tab === 'published' && (queue.rows.length > 0 || log.length > 0) && (
        <section className="grid gap-3 rounded-xl border border-line bg-card p-4">
          <b>Published items</b>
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
          {log.length > 0 && <details className="text-sm"><summary className="cursor-pointer">Log</summary>{log.slice(0, 30).map((x, i) => <div key={i} className="text-mut">{new Date(x.ts).toLocaleTimeString()} {x.msg}</div>)}</details>}
        </section>
      )}

      <Modal open={askFirst} title="Your first upload" onClose={() => setAskFirst(false)}>
        <p className="mb-4 text-mut">The very first real upload must be ONE item with quantity 1. It is a real offer on your Eldorado store. Give it a very high price, publish it, then check it on Eldorado.</p>
        <div className="flex justify-end gap-2"><Button onClick={() => setAskFirst(false)}>Cancel</Button><Button variant="primary" onClick={() => { setAskFirst(false); publish(true); }}>Publish it</Button></div>
      </Modal>
    </div>
  );
}

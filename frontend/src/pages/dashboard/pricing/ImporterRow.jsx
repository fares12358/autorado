// One row of the importer Review list: picture, short facts, and an arrow that opens every detail of the copied item for editing.
import { FiChevronDown, FiImage, FiTrash2 } from 'react-icons/fi';
import { Select } from '../../../components/ui/Select.jsx';
import { Badge, Checkbox, Input } from '../../../components/ui/index.js';

const DELIVERY = [['Minute5', '5 min'], ['Minute20', '20 min'], ['Hour1', '1 h'], ['Hour2', '2 h'], ['Hour3', '3 h'], ['Hour5', '5 h'], ['Hour8', '8 h'], ['Hour12', '12 h'], ['Day1', '1 day'], ['Day2', '2 days'], ['Day3', '3 days'], ['Day5', '5 days'], ['Day7', '7 days'], ['Day10', '10 days'], ['Day14', '14 days'], ['Day28', '28 days'], ['Day45', '45 days'], ['Day60', '60 days'], ['Day80', '80 days'], ['Day100', '100 days'], ['Instant', 'Instant']];
const LABEL = Object.fromEntries(DELIVERY);
const money = (n) => (n == null || n === '' ? '–' : `$${Number(n).toFixed(2)}`);
const nodeInfo = (n) => ({ name: n.name, value: n.value, id: n.id });

// Item type / rarity / name choices of the game form, so a row with a missing or wrong path can be fixed.
function EnvFields({ r, lib, onChange }) {
  if (!lib || !Array.isArray(lib.tree) || !lib.tree.length) return null;
  const out = [];
  let level = lib.tree;
  for (let i = 0; level && level.length; i++) {
    const cur = (r.envs || [])[i], node = cur && level.find((n) => n.id === cur.id), lvl = level, idx = i;
    out.push(
      <div key={i} className="grid gap-1.5"><span className="text-sm text-mut">{lvl[0].name || `Choice ${i + 1}`}</span>
        <Select className="w-full" aria-label={lvl[0].name || `Choice ${i + 1}`} value={node ? node.id : ''} onChange={(e) => {
          const path = (r.envs || []).slice(0, idx), n = lvl.find((x) => x.id === e.target.value);
          onChange({ envs: n ? [...path, nodeInfo(n)] : path });
        }}><option value="">Choose…</option>{lvl.map((n) => <option key={n.id} value={n.id}>{n.value}</option>)}</Select>
      </div>,
    );
    if (!node) break;
    level = node.children;
  }
  return out;
}

// The game's own choices (Mutations, Traits, Server, M/s ...): the same inputs the site's Add item form has.
function AttrFields({ r, lib, onChange }) {
  if (!lib || !Array.isArray(lib.attrs) || !lib.attrs.length) return null;
  const setAttr = (a, vals) => { const attrs = { ...(r.attrs || {}) }; if (vals.length) attrs[a] = vals; else delete attrs[a]; onChange({ attrs }); };
  return lib.attrs.map((a) => {
    const nm = a.name + (a.required ? ' *' : '');
    if (a.type === 'Numeric') {
      return <Input key={a.id} label={nm} inputMode="decimal" placeholder="0" defaultValue={(r.nums || {})[a.id] ?? ''} onChange={(e) => { const nums = { ...(r.nums || {}) }; if (e.target.value === '') delete nums[a.id]; else nums[a.id] = e.target.value; onChange({ nums }); }} />;
    }
    const cur = (r.attrs || {})[a.id] || [];
    if (a.multi) {
      return (
        <div key={a.id} className="grid gap-1.5 sm:col-span-2"><span className="text-sm text-mut">{nm} (tick several)</span>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">{(a.opts || []).map((o) => <label key={o.id} className="flex items-center gap-2 text-sm"><Checkbox label={o.name} checked={cur.includes(o.id)} onChange={(on) => setAttr(a.id, on ? [...cur, o.id] : cur.filter((x) => x !== o.id))} />{o.name}</label>)}</div>
        </div>
      );
    }
    return (
      <div key={a.id} className="grid gap-1.5"><span className="text-sm text-mut">{nm}</span>
        <Select className="w-full" aria-label={a.name} value={cur[0] || ''} onChange={(e) => setAttr(a.id, e.target.value ? [e.target.value] : [])}><option value="">Choose…</option>{(a.opts || []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
      </div>
    );
  });
}

export function ImporterRow({ r, lib, rev, open, selected, onSelect, onToggle, onChange, onDelete, onPicture }) {
  const pick = (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) onPicture(f); };
  return (
    <div className={`rounded-xl border bg-card ${r.blocked ? 'border-err/40' : 'border-line'}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
        <Checkbox checked={selected} onChange={onSelect} label={`Select ${r.title}`} />
        <label className="relative grid size-14 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-lg border border-line bg-card2 text-mut" title="Change the picture of this item">
          <FiImage />
          {r.images && r.images[0] && <img src={r.images[0]} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.display = 'none'; }} className="absolute inset-0 size-full object-cover" />}
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={`Use my picture for ${r.title}`} onChange={pick} />
        </label>
        <div className="min-w-0 flex-1 basis-40"><b className="block truncate">{r.title || '(no title)'}</b>
          <small className="block truncate text-mut">{r.game}{(r.envs || []).length ? ` · ${r.envs.map((e) => e.value).filter(Boolean).join(' › ')}` : ''}</small>
          {r.errors?.length > 0 && <small className="block text-err">{r.errors[0]}</small>}
          {r.dup?.kind === 'store' && <small className="block text-mut">Same as an item in your store.</small>}
        </div>
        <span className="flex items-center gap-1 sm:order-last">
          <button type="button" aria-expanded={open} aria-label={open ? 'Close details' : 'Open details'} onClick={onToggle} className="cursor-pointer rounded-lg border border-line p-2 hover:bg-card2"><FiChevronDown className={`transition ${open ? 'rotate-180' : ''}`} /></button>
          <button type="button" aria-label={`Remove ${r.title} from the list`} onClick={onDelete} className="cursor-pointer rounded-lg border border-line p-2 text-err hover:bg-card2"><FiTrash2 /></button>
        </span>
        <div className="flex basis-full flex-wrap items-center gap-x-4 gap-y-1 ps-[4.75rem] sm:basis-auto sm:ps-0">
          <span className="font-ui font-bold">{money(r.price)}</span>
          <span className="text-sm text-mut">{r.qty} · {LABEL[r.delivery] || r.delivery || 'no delivery time'}</span>
          <span className="flex gap-1">{r.dup && <Badge tone="warn">{r.dup.kind === 'store' ? 'In my store' : 'Repeated'}</Badge>}{r.blocked ? <Badge tone="err">Fix</Badge> : r.warns?.length ? <Badge tone="warn">Check</Badge> : <Badge tone="ok">Ready</Badge>}</span>
        </div>
      </div>
      {open && (
        <div className="grid gap-3 border-t border-line p-3 sm:grid-cols-2" key={`${r.id}:${rev}`}>
          <Input label="Title" maxLength={160} defaultValue={r.title} onChange={(e) => onChange({ title: e.target.value })} />
          <Input label="Price (USD)" inputMode="decimal" defaultValue={r.price ?? ''} onChange={(e) => onChange({ price: e.target.value === '' ? null : Number(e.target.value.replace(',', '.')) })} />
          <Input label="Quantity" inputMode="numeric" defaultValue={r.qty ?? ''} onChange={(e) => onChange({ qty: e.target.value })} />
          <div className="grid gap-1.5"><span className="text-sm text-mut">Delivery time</span>
            <Select className="w-full" aria-label="Delivery time" value={DELIVERY.some(([v]) => v === r.delivery) ? r.delivery : ''} onChange={(e) => onChange({ delivery: e.target.value })}>
              <option value="">{r.delivery ? `Choose a delivery time (the seller uses "${r.delivery}")` : 'Choose a delivery time'}</option>
              {DELIVERY.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </Select>
          </div>
          <EnvFields r={r} lib={lib} onChange={onChange} />
          <AttrFields r={r} lib={lib} onChange={onChange} />
          <label className="grid gap-1.5 sm:col-span-2"><span className="text-sm text-mut">Description</span>
            <textarea rows={4} maxLength={2000} defaultValue={r.desc} onChange={(e) => onChange({ desc: e.target.value })} className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-tx focus:border-acc-t" /></label>
          <label className="grid gap-1.5 sm:col-span-2"><span className="text-sm text-mut">Picture links (one per line, the first is the main one). They must already be on Eldorado.</span>
            <textarea rows={3} defaultValue={(r.images || []).join('\n')} onChange={(e) => onChange({ images: e.target.value.split(/\s+/).filter(Boolean) })} className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-tx focus:border-acc-t" /></label>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm hover:border-acc-t"><FiImage />Use my picture for this item
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={pick} /></label>
            {r.warns?.length > 0 && <small className="text-warn">Not set: {r.warns.join(', ')}</small>}
            {r.errors?.length > 1 && <small className="text-err">{r.errors.slice(1).join(' ')}</small>}
          </div>
        </div>
      )}
    </div>
  );
}

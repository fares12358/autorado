import { useMemo, useState } from 'react';
import { Select } from '../../../components/ui/Select.jsx';
import { Alert, Button, Seg, SetRow } from '../../../components/ui/index.js';
import { useBot } from '../../../settings/SettingsContext.jsx';
import { get, has, plural } from '../../../settings/paths.js';
import { Block, Num, PNum, PSelect, PSwitch, cls } from './fields.jsx';

const HOW = {
  pick: 'Set one price for each rank.',
  lanes: "Set what you charge for each step up. The bot adds the steps between the buyer's rank and the rank they want.",
  range: 'Set one price for a range of levels. The bot adds up every level the buyer asks for.',
  list: 'Set one price for each choice.',
  matrix: 'Set one price for each choice.',
};

// One price box: a small label (the step) and the dollar input.
function Cell({ p, name, cap }) {
  const bot = useBot();
  const missing = !has(bot.get(p));
  return (
    <label className={`grid gap-1 rounded-lg border p-2 ${missing ? 'border-warn bg-warn-bg/40' : 'border-line'}`}>
      {cap && <small className="truncate text-mut">{cap}</small>}
      <Num pre="$" label={`Price ${name}`} placeholder="not set" value={bot.get(p)} onChange={(v) => bot.set(p, v)} className="w-full min-w-0" />
    </label>
  );
}

// "Set [a] to [b] to $x" and "Raise all by x%".
function FillTools({ d, cells, emptyOnly }) {
  const bot = useBot();
  const [a, setA] = useState(0);
  const [b, setB] = useState(cells.length - 1);
  const [price, setPrice] = useState(null);
  const [pct, setPct] = useState(10);
  const fill = () => {
    if (price == null) return;
    d.boxes.forEach((p, i) => { if (emptyOnly ? !has(bot.get(p)) : i >= Math.min(a, b) && i <= Math.max(a, b)) bot.set(p, price); });
  };
  const raise = () => { if (pct == null) return; d.boxes.forEach((p) => { const v = bot.get(p); if (has(v)) bot.set(p, Math.round(v * (1 + pct / 100) * 100) / 100); }); };
  const sel = (v, set, label) => (
    <Select aria-label={label} className={cls} value={v} onChange={(e) => set(Number(e.target.value))}>{cells.map((c, i) => <option key={i} value={i}>{c.name}</option>)}</Select>
  );
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl bg-card2 p-3 text-sm">
      {emptyOnly ? <span>Set every empty price to</span> : <><span>Set</span>{sel(a, setA, 'From')}<span>to</span>{sel(b, setB, 'To')}</>}
      <Num pre="$" label="Price" value={price} onChange={setPrice} />
      <Button size="sm" onClick={fill}>Fill</Button>
      <span className="ms-auto inline-flex items-center gap-2"><Num pre="+" post="%" label="Percent" value={pct} onChange={setPct} className="w-16" /><Button size="sm" onClick={raise}>Raise all</Button></span>
    </div>
  );
}

function Lanes({ d }) {
  const bot = useBot();
  const flat = d.lanes.flatMap((l) => l.cells);
  const same = (l) => {
    const first = bot.get(l.cells.find((x) => has(bot.get(x.p)))?.p ?? l.cells[0].p);
    if (has(first)) l.cells.forEach((x) => bot.set(x.p, first));
  };
  return (
    <>
      <FillTools d={d} cells={flat} />
      {d.lanes.map((l) => (
        <div key={l.name} className="mb-3">
          <div className="mb-1 flex items-center justify-between"><b>{l.name}</b>{l.cells.length > 1 && <button className="cursor-pointer text-sm text-mut underline" onClick={() => same(l)}>Same price for all</button>}</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {l.cells.map((x) => <Cell key={x.p} p={x.p} name={x.name} cap={d.pick ? x.cap : `${x.name.replace(l.name, '').trim()} ${x.cap.includes(l.name + ' ') ? x.cap.replace(l.name + ' ', '') : x.cap}`} />)}
          </div>
        </div>
      ))}
    </>
  );
}

function List({ d }) {
  return (
    <>
      <FillTools d={d} cells={d.rows} emptyOnly />
      <div className="grid gap-2">{d.rows.map((r) => <div key={r.p} className="flex items-center justify-between gap-3"><span>{r.name}</span><div className="w-32"><Cell p={r.p} name={r.name} /></div></div>)}</div>
    </>
  );
}

function Matrix({ d }) {
  return (
    <>
      <FillTools d={d} cells={d.rows} emptyOnly />
      <div className="overflow-auto">
        <table className="w-full min-w-max border-separate border-spacing-1 text-sm">
          <thead><tr><th />{d.cols.map((c) => <th key={c} className="px-1 font-medium text-mut">{c}</th>)}</tr></thead>
          <tbody>{d.rows.map((r) => <tr key={r.name}><th className="pe-2 text-start font-medium">{r.name}</th>{r.cells.map((p, i) => <td key={p}><Cell p={p} name={`${r.name} ${d.cols[i]}`} /></td>)}</tr>)}</tbody>
        </table>
      </div>
    </>
  );
}

// Levels as ranges of equal price ("levels 1 to 20 cost $2"). The ranges are kept while editing so a fresh split does not merge back.
function Range({ d }) {
  const bot = useBot();
  const initial = useMemo(() => {
    const o = [];
    for (let i = d.lo; i < d.hi; i++) { const v = get(bot.S, `${d.path}.${i}`); const l = o[o.length - 1]; if (l && l.v === v) l.b = i + 1; else o.push({ a: i, b: i + 1, v }); }
    return o;
  }, [d.path]); // eslint-disable-line react-hooks/exhaustive-deps
  const [rs, setRs] = useState(initial);
  const write = (list) => { setRs(list); list.forEach((r) => { for (let i = r.a; i < r.b; i++) bot.set(`${d.path}.${i}`, has(r.v) ? r.v : null); }); };
  const setTo = (i, to) => {
    const n = Math.max(rs[i].a + 1, Math.min(d.hi - 1, Math.round(to || 0)));
    const next = rs.map((r) => ({ ...r })); next[i].b = n;
    let cut = n; const out = [];
    next.forEach((r, k) => { if (k <= i) { out.push(r); return; } if (r.b <= cut) return; out.push({ ...r, a: Math.max(r.a, cut) }); cut = r.b; });
    out[out.length - 1].b = d.hi; out.forEach((r, k) => { if (k) r.a = out[k - 1].b; });
    write(out);
  };
  const add = () => {
    const last = rs[rs.length - 1]; if (last.b - last.a < 2) return;
    const mid = Math.floor((last.a + last.b) / 2);
    write([...rs.slice(0, -1), { ...last, b: mid }, { a: mid, b: last.b, v: last.v }]);
  };
  const del = (i) => { const next = rs.filter((_, k) => k !== i).map((r) => ({ ...r })); next[0].a = d.lo; next.forEach((r, k) => { if (k) r.a = next[k - 1].b; }); next[next.length - 1].b = d.hi; write(next); };
  return (
    <div className="grid gap-2">
      {rs.map((r, i) => (
        <div key={i} className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm text-mut">From {d.unit}<input readOnly tabIndex={-1} value={r.a} className={`${cls} w-20`} /></label>
          <label className="grid gap-1 text-sm text-mut">To {d.unit}<Num label="To" value={r.b} onChange={(v) => setTo(i, v)} className="w-20" /></label>
          <label className="grid gap-1 text-sm text-mut">Price per {d.unit}<Num pre="$" label="Price" placeholder="not set" value={r.v} onChange={(v) => write(rs.map((x, k) => (k === i ? { ...x, v } : x)))} /></label>
          {rs.length > 1 && <Button size="sm" variant="ghost" onClick={() => del(i)}>Remove</Button>}
        </div>
      ))}
      <div><Button onClick={add}>Add a range</Button></div>
    </div>
  );
}

// A small bar chart of the prices in order (one bar per step or level), so a wrong jump is easy to see.
function Curve({ d }) {
  const bot = useBot();
  const vs = d.boxes.map((p) => bot.get(p));
  if (!d.boxes.length || vs.every((v) => !has(v))) return null;
  const hi = Math.max(1, ...vs.filter(has).map(Number));
  const first = d.kind === 'lanes' ? d.lanes[0].cells[0].name : `${d.unit === 'rank' ? 'Rank' : 'Level'} ${d.lo}`;
  const last = d.kind === 'lanes' ? d.lanes[d.lanes.length - 1].cells.slice(-1)[0].name : d.hi;
  return (
    <div className="mb-4" aria-hidden="true">
      <div className="flex h-20 items-end gap-0.5 border-b border-line">
        {vs.map((v, i) => <span key={i} title={`${d.boxes[i].split('.').pop()}: ${has(v) ? '$' + Number(v).toFixed(2) : 'not set'}`}
          className={`min-h-0.5 flex-1 rounded-t ${has(v) ? 'bg-acc' : 'border-t border-dashed border-line'}`} style={{ height: has(v) ? `${Math.max(3, (Number(v) / hi) * 100)}%` : '14%' }} />)}
      </div>
      <div className="mt-1 flex justify-between text-xs text-mut"><span>{first}</span><span>{last}</span></div>
    </div>
  );
}

// "Copy prices from <type>": the same steps in a sister request type (for example Valorant Radiant Boost from Rank Boost).
function CopyPrices({ d }) {
  const bot = useBot();
  const src = d.copyFrom != null ? bot.S.games[d.g]?.categories[d.copyFrom] : null;
  const [msg, setMsg] = useState('');
  if (!src) return null;
  const copy = () => {
    const step = src.pricing && src.pricing.step;
    if (!step) return setMsg('Nothing to copy yet.');
    let n = 0;
    d.boxes.forEach((p) => { const k = p.split('.').pop(); if (has(step[k])) { bot.set(p, step[k]); n++; } });
    setMsg(`Copied ${plural(n, 'price')}.`);
  };
  return <div className="mb-4 flex items-center gap-3"><Button onClick={copy}>Copy prices from {src.name}</Button>{msg && <span className="text-sm text-mut" role="status">{msg}</span>}</div>;
}

const EDITORS = { lanes: Lanes, list: List, matrix: Matrix, range: Range };

export function PriceTab({ d, state }) {
  const bot = useBot();
  const P = d.P;
  const Editor = EDITORS[d.kind];
  const flatSection = (
    <Block title="One price for every request" help={`The bot does not read the buyer's text. Every ${d.name} request gets this offer.`}>
      <SetRow title="Price"><PNum p={P + 'fixedPrice'} pre="$" label="Price" placeholder="not set" /></SetRow>
      <SetRow title="Delivery time"><PSelect p={P + 'fixedHours'} label="Delivery time" options={bot.meta.deliveryOptions.map((o) => [o.hours, o.label])} /></SetRow>
    </Block>
  );
  const modeSwitch = d.canFlat && (
    <div className="mb-4"><Seg label="Price mode" value={bot.get(P + 'priceMode') === 'flat' ? 'flat' : 'calc'} onChange={(v) => bot.set(P + 'priceMode', v)} options={[['calc', 'Work out the price'], ['flat', 'One fixed price']]} /></div>
  );
  if (d.flat) return <>{modeSwitch}{flatSection}</>;
  const old = d.old;
  const duoP = P + (old ? 'pricing.completionMult.duo' : 'pricing.duoPct');
  const duo = bot.get(duoP);
  return (
    <>
      {modeSwitch}
      {state.empty > 0 && <div className="mb-4"><Alert tone="info">{plural(state.empty, 'price')} missing. Requests that need {state.empty === 1 ? 'it' : 'them'} are skipped.</Alert></div>}
      <Block title={`Price per ${d.unit}`} help={HOW[d.pick ? 'pick' : d.kind] + (d.type === 'netWins' || d.qty ? ' It is multiplied by the number the buyer asks for.' : '')}>
        <CopyPrices d={d} />
        {(d.kind === 'lanes' || d.kind === 'range') && <Curve d={d} />}
        <Editor d={d} />
      </Block>
      <Block title="Adjust">
        {!d.noDuo && (
          <SetRow title="Duo costs more" help="40 means a Duo job costs 40% more than Solo.">
            <Num pre="+" post="%" label="Duo percent" value={old ? (has(duo) ? Math.round((duo - 1) * 100) : 0) : duo} onChange={(v) => bot.set(duoP, old ? 1 + (v || 0) / 100 : v)} />
          </SetRow>
        )}
        {d.progress && <SetRow title={`Take current ${d.progress[1]} off the first step`} help={`A buyer with 50 ${d.progress[1]} pays half of the first step.`}><PSwitch p={P + d.progress[0]} label={`Take off ${d.progress[1]}`} /></SetRow>}
        <SetRow title="Never charge less than"><PNum p={P + 'pricing.minPrice'} pre="$" label="Lowest price" placeholder="no limit" /></SetRow>
        <SetRow title="Never charge more than"><PNum p={P + 'pricing.maxPrice'} pre="$" label="Highest price" placeholder="no limit" /></SetRow>
      </Block>
    </>
  );
}

// Small inputs used by the price page. Each one reads and writes a dotted path of the draft settings.
import { Select } from '../../../components/ui/Select.jsx';
import { useEffect, useState } from 'react';
import { Switch } from '../../../components/ui/index.js';
import { useBot } from '../../../settings/SettingsContext.jsx';
import { has } from '../../../settings/paths.js';

export const cls = 'min-h-10 rounded-lg border border-line bg-surface px-3 py-2 text-tx focus:border-acc-t';

// A number box. Empty = not set (null). Typing "1." or "0," works because the text is kept locally until it is a number.
export function Num({ value, onChange, pre, post, placeholder, label, className = 'w-24' }) {
  const [text, setText] = useState(has(value) ? String(value) : '');
  useEffect(() => { if ((has(value) ? Number(value) : null) !== (parseNum(text))) setText(has(value) ? String(value) : ''); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (e) => {
    const t = e.target.value;
    if (t !== '' && !/^\d*[.,]?\d*$/.test(t)) return;
    setText(t);
    onChange(parseNum(t));
  };
  return (
    <span className="inline-flex items-center gap-1.5">
      {pre && <span className="text-sm text-mut">{pre}</span>}
      <input inputMode="decimal" aria-label={label} placeholder={placeholder} value={text} onChange={change} className={`${cls} ${className}`} />
      {post && <span className="text-sm text-mut">{post}</span>}
    </span>
  );
}
const parseNum = (t) => { if (t === '') return null; const n = parseFloat(String(t).replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : null; };

export function PNum({ p, ...rest }) {
  const bot = useBot();
  return <Num value={bot.get(p)} onChange={(v) => bot.set(p, v)} {...rest} />;
}
export function PSwitch({ p, label }) {
  const bot = useBot();
  return <Switch label={label} on={!!bot.get(p)} onChange={(v) => bot.set(p, v)} />;
}
export function PSelect({ p, options, label }) {
  const bot = useBot();
  return (
    <Select aria-label={label} className={cls} value={String(bot.get(p) ?? '')} onChange={(e) => { const o = options.find(([v]) => String(v) === e.target.value); bot.set(p, o ? o[0] : e.target.value); }}>
      {options.map(([v, t]) => <option key={String(v)} value={String(v)}>{t}</option>)}
    </Select>
  );
}
export function PText({ p, rows = 4, placeholder, label }) {
  const bot = useBot();
  return <textarea aria-label={label} rows={rows} maxLength={500} placeholder={placeholder} value={bot.get(p) || ''} onChange={(e) => bot.set(p, e.target.value)} className={`${cls} w-full`} />;
}
export function Block({ title, help, children }) {
  return (
    <section className="mb-4 rounded-2xl border border-line bg-card p-5">
      <h2 className="text-lg">{title}</h2>
      {help && <p className="mb-2 text-sm text-mut">{help}</p>}
      {children}
    </section>
  );
}

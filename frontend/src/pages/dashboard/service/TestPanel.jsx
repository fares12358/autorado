import { useEffect, useRef, useState } from 'react';
import { Select } from '../../../components/ui/Select.jsx';
import { api, errorCode } from '../../../api/client.js';
import { messageFor } from '../../../lib/messages.js';
import { useBot } from '../../../settings/SettingsContext.jsx';
import { money } from '../../../settings/paths.js';
import { cls } from './fields.jsx';

const nice = (l) => l.replace(/Completion Method/, 'Solo or Duo').replace(/^Select (a|an)? ?/, '').replace(/^./, (x) => x.toUpperCase());
const delivery = (l) => String(l || '').replace(/^(\d+)h$/, (m, n) => `${n} hour${n === '1' ? '' : 's'}`);

// "Test a request": the server runs the real offer code on a made-up request with the settings on screen.
export function TestPanel({ d }) {
  const bot = useBot();
  const [vals, setVals] = useState(() => Object.fromEntries(d.test.map((x) => [x[0], x[2]])));
  const [out, setOut] = useState(null);
  const [err, setErr] = useState('');
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const { data } = await api.post('/api/me/test', { settings: bot.S, g: d.g, c: d.c, values: vals });
        if (n === seq.current) { setOut(data); setErr(''); }
      } catch (e) { if (n === seq.current) setErr(messageFor(errorCode(e))); }
    }, 350);
    return () => clearTimeout(t);
  }, [bot.S, vals, d.g, d.c]);

  return (
    <aside aria-label="Test a request" className="rounded-2xl border border-line bg-card p-4 lg:sticky lg:top-20">
      <h2 className="text-lg">Test a request</h2>
      <p className="mb-3 text-sm text-mut">See the offer before a buyer does.</p>
      <div className="grid gap-2">
        {d.test.map(([l, o]) => (
          <label key={l} className="grid gap-1 text-sm text-mut">{nice(l)}
            {o === 'num'
              ? <input inputMode="numeric" className={`${cls} text-tx`} value={vals[l]} onChange={(e) => setVals({ ...vals, [l]: e.target.value })} />
              : <Select className={`${cls} text-tx`} value={vals[l]} onChange={(e) => setVals({ ...vals, [l]: e.target.value })}>{o.map((v) => <option key={v}>{v}</option>)}</Select>}
          </label>
        ))}
      </div>
      <div className="mt-4 border-t border-line pt-3" aria-live="polite">
        {err && <p className="text-err">{err}</p>}
        {out && out.action === 'offer' && (
          <>
            {out.lines.map(([t, v]) => <div key={t} className="flex justify-between text-sm"><span>{t}</span><b>{v > 0 && t !== 'Fixed price' && !/ (division|win|level|rank|step|job|item|skill|rating)s?$/.test(t) ? '+' : ''}{v < 0 ? '-' : ''}{money(Math.abs(v))}</b></div>)}
            <div className="mt-2 flex items-end justify-between"><strong className="font-ui text-2xl font-extrabold">{money(out.price)}</strong><span className="text-sm text-mut">{delivery(out.delivery?.label)} delivery</span></div>
          </>
        )}
        {out && out.action !== 'offer' && <div><b>The bot skips this</b><p className="text-sm text-mut">{out.reasons.join('. ').replace(/^./, (x) => x.toUpperCase())}.</p></div>}
      </div>
    </aside>
  );
}

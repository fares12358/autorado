import { useEffect, useRef, useState } from 'react';
import { Spinner } from './Spinner.jsx';
import { useAsyncClick } from './useAsyncClick.js';

// On/off switch (same look as the extension). Use Seg for a choice between more than two things.
// If onChange returns a promise, a small spinner shows in the knob until it finishes.
export function Switch({ on, onChange, label, disabled, loading }) {
  const [pending, click] = useAsyncClick(() => onChange(!on));
  const busy = loading || pending;
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} aria-busy={busy || undefined} disabled={disabled || busy} onClick={click}
      className={`relative h-6 w-11 shrink-0 rounded-full border transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${on ? 'border-acc bg-acc' : 'border-line bg-card2'}`}>
      <span className={`absolute top-0.5 grid size-4.5 place-items-center rounded-full bg-ink transition-all ${on ? 'start-5.5' : 'start-0.5 bg-mut'}`}>{busy && <Spinner size={12} />}</span>
    </button>
  );
}

// Row of buttons where exactly one is chosen: options = [[value, text], ...]
export function Seg({ value, options, onChange, label }) {
  const [wait, setWait] = useState(null); // the choice being saved: it shows a spinner and the group is locked until it finishes
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const pick = (v) => {
    const r = onChange(v);
    if (r && typeof r.then === 'function') { setWait(v); const done = () => alive.current && setWait(null); r.then(done, done); }
  };
  return (
    <div role="radiogroup" aria-label={label} aria-busy={wait != null || undefined} className="inline-flex rounded-lg border border-line bg-card2 p-0.5">
      {options.map(([v, t]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} disabled={wait != null} onClick={() => pick(v)}
          className={`inline-flex min-h-8 items-center gap-1.5 rounded-md px-3 text-sm cursor-pointer disabled:cursor-wait ${value === v ? 'bg-acc font-semibold text-ink' : 'text-mut hover:text-tx'}`}>{wait === v && <Spinner size={12} />}{t}</button>
      ))}
    </div>
  );
}

// One settings row: name and help on one side, the control on the other.
export function SetRow({ title, help, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-3 last:border-0">
      <div className="min-w-0 flex-1 basis-60"><b className="font-medium">{title}</b>{help && <small className="block text-mut">{help}</small>}</div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

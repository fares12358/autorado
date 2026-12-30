// On/off switch (same look as the extension). Use Seg for a choice between more than two things.
export function Switch({ on, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full border transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${on ? 'border-acc bg-acc' : 'border-line bg-card2'}`}>
      <span className={`absolute top-0.5 size-4.5 rounded-full bg-ink transition-all ${on ? 'start-5.5' : 'start-0.5 bg-mut'}`} />
    </button>
  );
}

// Row of buttons where exactly one is chosen: options = [[value, text], ...]
export function Seg({ value, options, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-line bg-card2 p-0.5">
      {options.map(([v, t]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={`min-h-8 rounded-md px-3 text-sm cursor-pointer ${value === v ? 'bg-acc font-semibold text-ink' : 'text-mut hover:text-tx'}`}>{t}</button>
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

import { Children, useEffect, useId, useMemo, useRef, useState } from 'react';
import { FiCheck, FiChevronDown } from 'react-icons/fi';

// A styled drop-down. Drop-in for a native select: give it <option> children, `value` and onChange(e) with e.target.value.
export function Select({ value, onChange, children, className = '', disabled, 'aria-label': aria, placeholder = 'Choose' }) {
  const opts = useMemo(() => Children.toArray(children).filter((c) => c && c.props).map((c) => {
    const label = Array.isArray(c.props.children) ? c.props.children.join('') : String(c.props.children ?? '');
    return { v: String(c.props.value ?? label), label };
  }), [children]);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef(null);
  const id = useId();
  const cur = opts.findIndex((o) => o.v === String(value ?? ''));
  const pick = (v) => { setOpen(false); if (String(value ?? '') !== v) onChange?.({ target: { value: v } }); };

  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [open]);

  const key = (e) => {
    if (disabled) return;
    if (e.key === 'Escape') { setOpen(false); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { setHi(Math.max(cur, 0)); setOpen(true); return; }
      setHi((h) => Math.min(opts.length - 1, Math.max(0, h + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) { setHi(Math.max(cur, 0)); setOpen(true); } else if (opts[hi]) pick(opts[hi].v);
    }
  };

  return (
    <div ref={box} className={`relative inline-block ${className.includes('w-full') ? 'w-full' : ''}`}>
      <button type="button" disabled={disabled} aria-label={aria} aria-haspopup="listbox" aria-expanded={open} aria-controls={id}
        onClick={() => { setHi(Math.max(cur, 0)); setOpen((o) => !o); }} onKeyDown={key}
        className={`flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 text-left text-tx hover:border-acc-t focus-visible:outline-2 focus-visible:outline-acc disabled:cursor-not-allowed disabled:opacity-50 ${className}`}>
        <span className="min-w-0 truncate">{cur >= 0 ? opts[cur].label : <span className="text-mut">{placeholder}</span>}</span>
        <FiChevronDown className={`shrink-0 text-mut transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul id={id} role="listbox" className="absolute left-0 z-40 mt-1 max-h-64 min-w-full overflow-auto rounded-lg border border-line bg-card py-1 shadow-lg">
          {opts.map((o, i) => (
            <li key={o.v + i} role="option" aria-selected={i === cur} onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(o.v); }}
              className={`flex cursor-pointer items-center justify-between gap-3 whitespace-nowrap px-3 py-1.5 text-sm ${i === hi ? 'bg-card2' : ''} ${i === cur ? 'font-semibold' : ''}`}>
              {o.label}{i === cur && <FiCheck className="text-acc-t" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

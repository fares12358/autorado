import { useEffect, useState } from 'react';

const DOT = { ok: 'bg-ok', rest: 'bg-warn', err: 'bg-err', idle: 'bg-mut' };

// The status bar of a bot page: small cells with a title, a value and a line under it.
// cells: [{ t, v, s, tone }]  (tone shows a coloured dot before the value)
export function StatusBar({ label, cells }) {
  return (
    <section aria-label={label} className="mb-6">
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cells.filter(Boolean).map((c) => (
          <div key={c.t} className="rounded-xl border border-line bg-card p-3">
            <dt className="text-xs text-mut">{c.t}</dt>
            <dd className="flex items-center gap-2 font-ui text-xl font-extrabold">{c.tone && <i aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${DOT[c.tone]}`} />}<span className="min-w-0 truncate">{c.v}</span></dd>
            {c.s && <small className="text-mut">{c.s}</small>}
          </div>
        ))}
      </dl>
    </section>
  );
}

// Re-renders every few seconds so "12 s ago" keeps moving.
export function useTick(ms = 5000) {
  const [, set] = useState(0);
  useEffect(() => { const id = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(id); }, [ms]);
}

export const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

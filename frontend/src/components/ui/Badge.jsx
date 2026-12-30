const TONES = { ok: 'bg-ok-bg text-ok', warn: 'bg-warn-bg text-warn', err: 'bg-err-bg text-err', idle: 'bg-card2 text-mut' };

export function Badge({ tone = 'idle', children }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>;
}

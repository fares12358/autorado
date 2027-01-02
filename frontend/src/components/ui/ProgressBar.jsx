// A bar that fills from left to right with the percentage written on it. `pct` is real progress (0 to 100); never a timer.
export function ProgressBar({ pct, label, tone = 'acc', pulse = false }) {
  const v = Math.max(0, Math.min(100, Math.round(pct || 0)));
  const fill = { acc: 'bg-acc', ok: 'bg-ok', warn: 'bg-warn', err: 'bg-err' }[tone] || 'bg-acc';
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={label} className="grid gap-1">
      <div className="flex items-center gap-3">
        <div className="h-3 flex-1 overflow-hidden rounded-full border border-line bg-card2">
          <div className={`h-full rounded-full ${fill} transition-[width] duration-500 ease-out ${pulse ? 'animate-pulse' : ''}`} style={{ width: `${v}%` }} />
        </div>
        <span className="w-11 text-end font-ui text-sm font-extrabold">{v}%</span>
      </div>
      {label && <p className="text-sm text-mut">{label}</p>}
    </div>
  );
}

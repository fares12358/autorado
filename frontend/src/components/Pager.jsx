import { Select } from './ui/Select.jsx';
// Page buttons plus "rows per page". state = { page, size }; total = number of rows after filtering.
export function Pager({ page, size, total, onChange }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const btn = 'min-h-8 min-w-8 cursor-pointer rounded-md border border-line px-2 text-sm hover:border-acc-t disabled:cursor-not-allowed disabled:opacity-40';
  if (total <= 10) return null; // 10 rows or fewer: everything fits on one page, no pager
  return (
    <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
      <span className="text-mut">{(page - 1) * size + 1} to {Math.min(total, page * size)} of {total}</span>
      <span className="flex items-center gap-1">
        <button className={btn} disabled={page <= 1} onClick={() => onChange({ page: page - 1, size })} aria-label="Previous page">‹</button>
        <span className="px-2">Page {page} of {pages}</span>
        <button className={btn} disabled={page >= pages} onClick={() => onChange({ page: page + 1, size })} aria-label="Next page">›</button>
      </span>
      <label className="flex items-center gap-2 text-mut">Per page
        <Select className="min-h-8 rounded-md border border-line bg-surface px-2 text-tx" value={size} onChange={(e) => onChange({ page: 1, size: Number(e.target.value) })}>
          {[10, 25, 50, 100].map((n) => <option key={n}>{n}</option>)}
        </Select>
      </label>
    </nav>
  );
}

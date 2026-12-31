import { Spinner } from './Spinner.jsx';
import { useAsyncClick } from './useAsyncClick.js';

// Small square button with only an icon (pause, resume, delete, remove). The spinner replaces the icon while the action runs.
export function IconButton({ label, children, onClick, loading, disabled, danger, className = '', ...rest }) {
  const [pending, click] = useAsyncClick(onClick);
  const busy = loading || pending;
  return (
    <button type="button" aria-label={label} title={label} aria-busy={busy || undefined} disabled={disabled || busy} onClick={click}
      className={`inline-grid size-9 cursor-pointer place-items-center rounded-lg border border-line bg-card2 transition hover:border-acc-t disabled:cursor-not-allowed disabled:opacity-60 ${danger ? 'text-err hover:border-err' : ''} ${className}`} {...rest}>
      {busy ? <Spinner size={16} /> : children}
    </button>
  );
}

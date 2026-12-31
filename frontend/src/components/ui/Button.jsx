import { Spinner } from './Spinner.jsx';
import { useAsyncClick } from './useAsyncClick.js';

const VARIANTS = {
  primary: 'bg-acc border-acc text-ink font-ui font-extrabold hover:brightness-105',
  secondary: 'bg-card2 border-line hover:border-acc-t',
  ghost: 'bg-transparent border-transparent hover:bg-card2',
  danger: 'bg-card2 border-line text-err hover:border-err',
};

// A click handler that returns a promise (async function) shows the spinner by itself until it finishes. `loading` forces it.
export function Button({ variant = 'secondary', size = 'md', block, loading, className = '', children, disabled, onClick, ...rest }) {
  const [pending, click] = useAsyncClick(onClick);
  const busy = loading || pending;
  const sizes = size === 'sm' ? 'min-h-8 px-2.5 py-1 text-sm' : 'min-h-10 px-3.5 py-2';
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-lg border cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed ${VARIANTS[variant]} ${sizes} ${block ? 'w-full' : ''} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={onClick ? click : undefined}
      {...rest}
    >
      {busy && <Spinner size={16} />}
      {children}
    </button>
  );
}

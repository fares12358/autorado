import { useId, useState } from 'react';
import { FiEye, FiEyeOff } from 'react-icons/fi';

export function Field({ label, hint, error, children }) {
  return (
    <div className="grid gap-1.5">
      {label && <span className="text-sm text-mut">{label}</span>}
      {children}
      {hint && !error && <span className="text-xs text-mut">{hint}</span>}
      {error && <span className="text-sm text-err">{error}</span>}
    </div>
  );
}

const inputCls = 'w-full min-h-10 rounded-lg border border-line bg-surface px-3 py-2 text-tx placeholder:text-mut/70 focus:border-acc-t disabled:opacity-60';

export function Input({ label, hint, error, className = '', ...rest }) {
  const id = useId();
  return (
    <Field label={label && <label htmlFor={id}>{label}</label>} hint={hint} error={error}>
      <input id={id} className={`${inputCls} ${error ? 'border-err' : ''} ${className}`} {...rest} />
    </Field>
  );
}

export function PasswordInput({ label, hint, error, ...rest }) {
  const [show, setShow] = useState(false);
  const id = useId();
  return (
    <Field label={label && <label htmlFor={id}>{label}</label>} hint={hint} error={error}>
      <div className="relative">
        <input id={id} type={show ? 'text' : 'password'} className={`${inputCls} pe-11 ${error ? 'border-err' : ''}`} {...rest} />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute inset-y-0 end-0 grid w-10 place-items-center text-mut hover:text-tx cursor-pointer">
          {show ? <FiEyeOff /> : <FiEye />}
        </button>
      </div>
    </Field>
  );
}

export function Toggle({ checked, onChange, label }) {
  return (
    <label className="flex items-center gap-2 cursor-pointer">
      <input type="checkbox" className="size-4 accent-acc" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

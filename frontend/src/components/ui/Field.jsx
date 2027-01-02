import { useId, useState } from 'react';
import { FiEye, FiEyeOff } from 'react-icons/fi';
import { Switch } from './Switch.jsx';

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

// The one checkbox of the site: a gold square with a tick, same look in every browser.
export function Checkbox({ checked, onChange, label, className = '', ...rest }) {
  return (
    <input type="checkbox" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked, e)}
      className={`size-5 shrink-0 cursor-pointer cb appearance-none rounded-md border-[1.5px] border-line bg-surface bg-center bg-no-repeat transition checked:border-acc checked:bg-acc hover:border-tx/50 disabled:cursor-not-allowed disabled:opacity-50 ${className}`} {...rest} />
  );
}

// An on/off choice as a switch (label on the left, switch on the right). Same props as before: checked, onChange(value), label.
export function Toggle({ checked, onChange, label }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <Switch on={!!checked} onChange={onChange} label={typeof label === 'string' ? label : undefined} />
    </div>
  );
}

import { FiAlertCircle, FiCheckCircle, FiInfo } from 'react-icons/fi';

const TONES = {
  error: ['bg-err-bg text-err', FiAlertCircle],
  ok: ['bg-ok-bg text-ok', FiCheckCircle],
  info: ['bg-warn-bg text-warn', FiInfo],
};

export function Alert({ tone = 'info', children }) {
  if (!children) return null;
  const [cls, Icon] = TONES[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${cls}`}>
      <Icon className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

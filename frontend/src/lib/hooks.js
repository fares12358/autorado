import { useCallback, useEffect, useState } from 'react';
import { api, errorCode } from '../api/client.js';
import { messageFor } from './messages.js';

// Wraps an async action: { run, loading, error }. run() never throws; it returns the result or undefined.
export function useAction(fn) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(async (...args) => {
    setLoading(true);
    setError('');
    try {
      return await fn(...args);
    } catch (e) {
      setError(messageFor(errorCode(e)));
    } finally {
      setLoading(false);
    }
  }, [fn]);
  return { run, loading, error, setError };
}

// GET on mount and on reload(). { data, loading, error, reload }
export function useFetch(url) {
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const load = useCallback(async () => {
    if (!url) { setState({ data: null, loading: false, error: '' }); return; }
    try {
      const { data } = await api.get(url);
      setState({ data, loading: false, error: '' });
    } catch (e) {
      setState({ data: null, loading: false, error: messageFor(errorCode(e)) });
    }
  }, [url]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}

export const fmtDate = (d) => (d ? new Date(d).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const fmtDay = (d) => (d ? new Date(d).toLocaleDateString([], { dateStyle: 'medium' }) : '—');
export const daysLeft = (d) => (d ? Math.max(0, Math.ceil((new Date(d) - Date.now()) / 86400000)) : 0);

// "12 s ago", "3 min ago". Empty value gives "never".
export function ago(t, now = Date.now()) {
  if (!t) return 'never';
  const s = Math.max(0, Math.round((now - t) / 1000));
  return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`;
}

// useFetch that reloads itself every `ms`.
export function usePolling(url, ms = 10000) {
  const f = useFetch(url);
  const { reload } = f;
  useEffect(() => { const id = setInterval(reload, ms); return () => clearInterval(id); }, [reload, ms]);
  return f;
}

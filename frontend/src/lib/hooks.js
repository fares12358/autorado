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

// The boost settings of the signed-in user. The server holds the real copy; this keeps a draft for the Save bar.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, errorCode } from '../api/client.js';
import { messageFor } from '../lib/messages.js';
import { Spinner } from '../components/ui/Spinner.jsx';
import { Alert } from '../components/ui/index.js';
import { clone, get, put } from './paths.js';

const Ctx = createContext(null);
export const useBot = () => useContext(Ctx);

export function SettingsProvider({ children }) {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [services, setServices] = useState([]);
  const [meta, setMeta] = useState({ deliveryOptions: [], ranks: [] });
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const say = useCallback((t) => { setToast(t); setTimeout(() => setToast(''), 2500); }, []);
  const loadServices = useCallback(async () => { setServices((await api.get('/api/me/services')).data.services); }, []);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/api/me/settings');
      setSaved(data.settings); setDraft(clone(data.settings));
      await loadServices();
      setMeta((await api.get('/api/me/catalog')).data);
    } catch (e) { setError(messageFor(errorCode(e))); }
  }, [loadServices]);
  useEffect(() => { load(); }, [load]);

  const dirty = useMemo(() => !!saved && JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);

  const value = useMemo(() => {
    if (!saved) return null;
    // Wraps a server call and shows its error as a toast message, never throwing to the screen.
    const guard = async (fn) => { try { return await fn(); } catch (e) { say(messageFor(errorCode(e))); return undefined; } };
    // Adds or removes games on the server, then brings the new games into both copies without losing unsaved edits.
    const takeGames = async (data) => {
      setSaved((s) => ({ ...s, games: data.settings.games }));
      setDraft((d) => ({ ...d, games: data.settings.games }));
      await loadServices();
    };
    return {
      S: draft, saved, services, meta, dirty, toast,
      get: (p) => get(draft, p),
      set: (p, v) => setDraft((d) => put(d, p, v)),
      discard: () => setDraft(clone(saved)),
      save: () => guard(async () => {
        const { data } = await api.put('/api/me/settings', { settings: draft });
        setSaved(data.settings); setDraft(clone(data.settings)); await loadServices(); say('Saved');
      }),
      setMode: (mode) => guard(async () => {
        const { data } = await api.put('/api/me/mode', { mode });
        setSaved((s) => ({ ...s, mode: data.settings.mode })); setDraft((d) => ({ ...d, mode: data.settings.mode }));
        say(mode === 'live' ? 'Live: real offers are sent' : 'The bot is off');
      }),
      reviewPrices: () => guard(async () => {
        await api.post('/api/me/settings/prices-reviewed');
        setSaved((s) => ({ ...s, pricesReviewed: true })); setDraft((d) => ({ ...d, pricesReviewed: true }));
      }),
      addGame: (g) => guard(async () => { await takeGames((await api.post('/api/me/games', g)).data); say(`${g.name} added`); return true; }),
      removeGame: (id, name) => guard(async () => { await takeGames((await api.delete(`/api/me/games/${id}`)).data); say(`${name} removed`); return true; }),
      say, reload: load,
    };
  }, [saved, draft, services, meta, dirty, toast, loadServices, say, load]);

  if (error) return <div className="p-6"><Alert tone="error">{error}</Alert></div>;
  if (!value) return <div className="grid place-items-center p-16"><Spinner /></div>;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

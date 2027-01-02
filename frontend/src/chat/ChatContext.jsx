// Keeps ONE chat connection open while the dashboard is open (it survives moving between pages).
// It starts the first time the Chat tab is opened, so accounts that never use chat never connect.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { errorCode } from '../api/client.js';
import { messageFor } from '../lib/messages.js';
import { openChat } from './chatSession.js';

const Ctx = createContext(null);
export const useChat = () => useContext(Ctx);

export function ChatProvider({ children }) {
  const [status, setStatus] = useState('idle'); // idle | connecting | ready | error
  const [error, setError] = useState('');
  const [items, setItems] = useState([]);
  const [loadedAll, setLoadedAll] = useState(true);
  const [activeId, setActiveId] = useState(null);
  const [thread, setThread] = useState({ id: null, messages: [], loadedAll: true, loading: false, loadingOlder: false });
  const handle = useRef(null); const sub = useRef(null); const starting = useRef(false);

  const fail = useCallback((text) => { setStatus('error'); setError(text); starting.current = false; }, []);

  const start = useCallback(async () => {
    if (starting.current || handle.current) return;
    starting.current = true; setStatus('connecting'); setError('');
    try {
      const talk = await import('@talkjs/core');
      handle.current = await openChat(talk, {
        onConversations: (list, all) => { setItems(list); setLoadedAll(all); setStatus('ready'); },
        onStatus: (s, text) => { if (s === 'error') fail(text); },
      });
      setStatus('ready');
    } catch (e) {
      handle.current?.close(); handle.current = null;
      fail(e?.response ? messageFor(errorCode(e)) : (e?.message || 'Could not open the chat.'));
    }
  }, [fail]);

  const retry = useCallback(() => { handle.current?.close(); handle.current = null; starting.current = false; start(); }, [start]);

  const pick = useCallback((id) => {
    sub.current?.close(); sub.current = null; setActiveId(id);
    if (!id || !handle.current) { setThread({ id: null, messages: [], loadedAll: true, loading: false, loadingOlder: false }); return; }
    setThread({ id, messages: [], loadedAll: true, loading: true, loadingOlder: false });
    sub.current = handle.current.openConversation(id, (messages, all) => setThread((t) => (t.id === id ? { ...t, messages, loadedAll: all, loading: false, loadingOlder: false } : t)));
  }, []);

  const loadOlder = useCallback(async () => {
    if (!sub.current) return;
    setThread((t) => ({ ...t, loadingOlder: true }));
    try { await sub.current.loadMore(); } finally { setThread((t) => ({ ...t, loadingOlder: false })); }
  }, []);

  useEffect(() => () => { sub.current?.close(); handle.current?.close(); handle.current = null; }, []);

  const value = useMemo(() => ({
    status, error, items, loadedAll, activeId, thread, start, retry, pick, loadOlder,
    sendText: (id, text, replyTo) => handle.current.sendText(id, text, replyTo),
    react: (id, messageId, emoji, on) => handle.current.react(id, messageId, emoji, on),
    sendImage: (id, file, replyTo) => handle.current.sendImage(id, file, replyTo),
    loadMoreChats: () => handle.current?.loadMoreConversations(),
  }), [status, error, items, loadedAll, activeId, thread, start, retry, pick, loadOlder]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

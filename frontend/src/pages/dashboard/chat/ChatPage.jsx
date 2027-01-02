import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Button, Spinner } from '../../../components/ui/index.js';
import { useChat } from '../../../chat/ChatContext.jsx';
import { ConversationList } from './ConversationList.jsx';
import { MessagePane } from './MessagePane.jsx';

function Notice({ title, text, action }) {
  return <div className="grid h-full place-items-center p-8 text-center"><div className="grid max-w-sm gap-3"><p className="font-ui text-lg font-extrabold">{title}</p><p className="text-sm text-mut">{text}</p>{action}</div></div>;
}

// Chat tab, version 1: view only. Two panes from md up; on a phone the list and the conversation take turns.
export default function Chat() {
  const chat = useChat();
  const { status, start, items, activeId, thread } = chat;
  useEffect(() => { start(); }, [start]);

  const conv = useMemo(() => {
    const c = items.find((x) => x.id === activeId);
    if (!c) return null;
    const other = thread.messages.find((m) => m.sender && m.sender !== 'me')?.senderName;
    return { ...c, buyer: other || c.buyer, messages: thread.id === c.id ? thread.messages : [], hasOlder: thread.id === c.id && !thread.loadedAll, loading: thread.loading };
  }, [items, activeId, thread]);

  // Fill the space under the top bar, whatever height it has on this screen.
  const wrap = useRef(null);
  useLayoutEffect(() => {
    const fit = () => { const el = wrap.current; if (el) el.style.height = `${Math.max(360, window.innerHeight - el.getBoundingClientRect().top - (window.innerWidth >= 768 ? 24 : 0))}px`; };
    window.scrollTo(0, 0); fit();
    window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit);
  }, []);

  let body;
  if (status === 'error') {
    const noKeys = /keys first|no_credentials/i.test(chat.error);
    body = <Notice title="Chat is not available" text={chat.error || 'Could not open the chat.'} action={noKeys ? <Link to="/dashboard/setup" className="font-semibold underline">Open Setup</Link> : <Button onClick={chat.retry}>Try again</Button>} />;
  } else if (status !== 'ready') {
    body = <div className="grid h-full place-items-center"><div className="grid justify-items-center gap-2 text-mut"><Spinner /><span className="text-sm">Opening your chats…</span></div></div>;
  } else {
    body = (
      <div className="grid h-full grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
        <section className={`min-h-0 min-w-0 border-line bg-card md:border-e ${conv ? 'hidden md:block' : 'block'}`}><ConversationList items={items} activeId={activeId} onPick={chat.pick} canLoadMore={!chat.loadedAll} onLoadMore={chat.loadMoreChats} /></section>
        <section className={`min-h-0 min-w-0 bg-card ${conv ? 'block' : 'hidden md:block'}`}><MessagePane conv={conv} onBack={() => chat.pick(null)} onLoadOlder={chat.loadOlder} onSendText={(text, replyTo) => chat.sendText(conv.id, text, replyTo)} onSendImage={(file, replyTo) => chat.sendImage(conv.id, file, replyTo)} onReact={(messageId, emoji, on) => chat.react(conv.id, messageId, emoji, on)} loadingOlder={thread.loadingOlder} /></section>
      </div>
    );
  }
  return <div ref={wrap} className="-mx-4 -mt-4 md:mx-0 md:mt-0 md:overflow-hidden md:rounded-2xl md:border md:border-line md:bg-card">{body}</div>;
}

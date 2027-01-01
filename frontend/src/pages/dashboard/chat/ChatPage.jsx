import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ConversationList } from './ConversationList.jsx';
import { MessagePane } from './MessagePane.jsx';
import { MOCK_CONVERSATIONS } from './mockData.js';

// Chat tab, version 1: view only. Two panes from md up; on a phone the list and the conversation take turns.
export default function Chat() {
  const [items] = useState(MOCK_CONVERSATIONS); // DESIGN PREVIEW: mock data. Replaced by the TalkJS session in step 2.
  const [activeId, setActiveId] = useState(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const conv = useMemo(() => items.find((c) => c.id === activeId) || null, [items, activeId]);

  // Fill the space under the top bar, whatever height it has on this screen.
  const wrap = useRef(null);
  useLayoutEffect(() => {
    const fit = () => { const el = wrap.current; if (el) el.style.height = `${Math.max(360, window.innerHeight - el.getBoundingClientRect().top - (window.innerWidth >= 768 ? 24 : 0))}px`; };
    window.scrollTo(0, 0); fit();
    window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit);
  }, []);

  const loadOlder = () => { setLoadingOlder(true); setTimeout(() => setLoadingOlder(false), 600); };

  return (
    <div ref={wrap} className="-mx-4 -mt-4 md:mx-0 md:mt-0 md:overflow-hidden md:rounded-2xl md:border md:border-line md:bg-card">
      <div className="grid h-full grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
        <section className={`min-h-0 min-w-0 border-line bg-card md:border-e ${conv ? 'hidden md:block' : 'block'}`}><ConversationList items={items} activeId={activeId} onPick={setActiveId} /></section>
        <section className={`min-h-0 min-w-0 bg-card ${conv ? 'block' : 'hidden md:block'}`}><MessagePane conv={conv} onBack={() => setActiveId(null)} onLoadOlder={loadOlder} loadingOlder={loadingOlder} /></section>
      </div>
    </div>
  );
}

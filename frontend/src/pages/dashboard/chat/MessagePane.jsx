import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FiArrowLeft, FiImage } from 'react-icons/fi';
import { Badge, Button } from '../../../components/ui/index.js';
import { Avatar } from './Avatar.jsx';
import { Attachments } from './Attachments.jsx';
import { Composer } from './Composer.jsx';
import { clock, dayLabel, withSeparators } from './chatUtils.js';

const STATE = { OfferSent: ['warn', 'Offer sent'], OfferAccepted: ['ok', 'Offer accepted'], Completed: ['ok', 'Completed'], Declined: ['idle', 'Declined'] };

function Bubble({ m, mine, grouped }) {
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'} ${grouped ? 'mt-0.5' : 'mt-3'}`}>
      <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 sm:max-w-[70%] ${mine ? 'rounded-ee-md bg-acc text-ink' : 'rounded-es-md bg-card2 text-tx'}`}>
        {m.attachments?.length > 0 && <Attachments list={m.attachments} />}
        {m.text && <p className={`whitespace-pre-wrap break-words ${m.attachments?.length ? 'mt-1.5' : ''}`}>{m.text}</p>}
        <span className={`mt-0.5 block text-end text-[11px] ${mine ? 'text-ink/60' : 'text-mut'}`}>{clock(m.createdAt)}</span>
      </div>
    </div>
  );
}

export function MessagePane({ conv, onBack, onLoadOlder, loadingOlder, onSendText, onSendImage }) {
  const [dropped, setDropped] = useState(null);
  const [over, setOver] = useState(false);
  const box = useRef(null);
  const items = useMemo(() => (conv ? withSeparators(conv.messages) : []), [conv]);
  // Scroll the message box itself (not the page) to the newest message.
  const toEnd = (behavior) => box.current?.scrollTo({ top: box.current.scrollHeight, behavior });
  useLayoutEffect(() => { toEnd('auto'); }, [conv?.id]);
  const lastId = conv?.messages.at(-1)?.id;
  const prevLast = useRef(null); // smooth scroll only for a NEW newest message; the first load of a chat jumps straight to the bottom
  useEffect(() => { toEnd(prevLast.current ? 'smooth' : 'auto'); prevLast.current = lastId || null; }, [lastId]);
  useEffect(() => { prevLast.current = null; }, [conv?.id]);

  if (!conv) return <div className="grid h-full place-items-center p-8 text-center text-mut"><div><p className="font-ui text-lg font-extrabold text-tx">Select a chat</p><p className="text-sm">Pick a conversation on the left to read it.</p></div></div>;
  const [tone, label] = STATE[conv.custom?.requestState] || ['idle', conv.custom?.requestState || ''];

  return (
    <div className="relative flex h-full min-h-0 flex-col"
      onDragOver={(e) => { if (conv.access !== 'Read' && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = [...e.dataTransfer.files][0]; if (f && conv.access !== 'Read') setDropped({ file: f, at: Date.now() }); }}>
      {over && <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center bg-acc/20 ring-2 ring-inset ring-acc"><span className="flex items-center gap-2 rounded-full bg-card px-4 py-2 font-semibold"><FiImage aria-hidden /> Drop a picture to send it</span></div>}
      <header className="flex items-center gap-3 border-b border-line px-3 py-2.5">
        <button onClick={onBack} aria-label="Back to chats" className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg hover:bg-hover md:hidden"><FiArrowLeft /></button>
        <Avatar name={conv.buyer} src={conv.photoUrl} size={40} />
        <div className="min-w-0 flex-1"><p className="truncate font-semibold">{conv.buyer}</p><p className="truncate text-xs text-mut">{conv.subject !== conv.buyer && conv.subject}</p></div>
        {label && <span className="hidden sm:block"><Badge tone={tone}>{label}</Badge></span>}
      </header>

      <div ref={box} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-surface px-3 pb-3 sm:px-5" role="log" aria-label={`Messages with ${conv.buyer}`}>
        {conv.loading && <div className="grid place-items-center py-10 text-sm text-mut">Loading messages…</div>}
        {!conv.loading && conv.messages.length === 0 && <p className="py-10 text-center text-sm text-mut">No messages in this chat yet.</p>}
        {conv.hasOlder && <div className="flex justify-center pt-3"><Button onClick={onLoadOlder} disabled={loadingOlder}>{loadingOlder ? 'Loading…' : 'Load older messages'}</Button></div>}
        {items.map((it) => it.kind === 'day'
          ? <div key={it.key} className="flex justify-center py-2"><span className="rounded-full bg-card2 px-3 py-1 text-xs font-medium text-mut shadow-sm">{dayLabel(it.ts)}</span></div>
          : it.m.type === 'SystemMessage'
            ? <p key={it.key} className="my-3 text-center text-xs text-mut">{it.m.plaintext} · {clock(it.m.createdAt)}</p>
            : <Bubble key={it.key} m={it.m} mine={it.m.sender === 'me'} grouped={it.grouped} />)}
      </div>

      <Composer conv={conv} onSendText={onSendText} onSendImage={onSendImage} dropped={dropped} />
    </div>
  );
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FiArrowLeft, FiCopy, FiCornerUpLeft, FiImage, FiMoreHorizontal, FiPlus } from 'react-icons/fi';
import { Badge, Button } from '../../../components/ui/index.js';
import { Avatar } from './Avatar.jsx';
import { Attachments } from './Attachments.jsx';
import { Composer } from './Composer.jsx';
import { EmojiPicker, QUICK } from './EmojiPicker.jsx';
import { clock, dayLabel, withSeparators } from './chatUtils.js';

const STATE = { OfferSent: ['warn', 'Offer sent'], OfferAccepted: ['ok', 'Offer accepted'], Completed: ['ok', 'Completed'], Declined: ['idle', 'Declined'] };

// One message: quote (if it is a reply), pictures, text, reactions. The "..." button (always there on touch screens, on hover with a mouse) opens the actions.
function Bubble({ m, mine, grouped, onReact, onReply, onJump }) {
  const [menu, setMenu] = useState(false);
  const [up, setUp] = useState(true);
  const [more, setMore] = useState(false);
  const [copied, setCopied] = useState(false);
  const pics = m.attachments?.some((a) => a.kind === 'image');
  const close = () => { setMenu(false); setMore(false); };
  const react = (emoji) => { close(); const on = !m.reactions.find((r) => r.emoji === emoji)?.mine; onReact(m.id, emoji, on); };
  const copy = async () => { try { await navigator.clipboard.writeText(m.text || m.plaintext); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* ignore */ } close(); };
  return (
    <div data-mid={m.id} className={`group flex items-start gap-1 ${mine ? 'flex-row-reverse' : ''} ${grouped ? 'mt-0.5' : 'mt-3'}`}>
      <div className={`max-w-[88%] ${pics ? 'sm:max-w-[560px]' : 'sm:max-w-[70%]'}`}>
        <div className={`rounded-2xl px-3.5 py-2 ${mine ? 'rounded-ee-md bg-acc text-ink' : 'rounded-es-md bg-card2 text-tx'}`}>
          {m.reply && (
            <button onClick={() => onJump(m.reply.id)} className={`mb-1.5 block w-full cursor-pointer rounded-lg border-s-4 px-2 py-1 text-start text-sm ${mine ? 'border-ink/60 bg-black/10' : 'border-acc bg-black/5'}`}>
              <span className="block truncate text-xs font-bold">{m.reply.name || 'Message'}</span><span className="line-clamp-2 break-words opacity-80">{m.reply.text}</span>
            </button>
          )}
          {m.attachments?.length > 0 && <Attachments list={m.attachments} />}
          {m.text && <p className={`whitespace-pre-wrap break-words ${m.attachments?.length ? 'mt-1.5' : ''}`}>{m.text}</p>}
          <span className={`mt-0.5 block text-end text-[11px] ${mine ? 'text-ink/60' : 'text-mut'}`}>{copied ? 'Copied' : clock(m.createdAt)}</span>
        </div>
        {m.reactions?.length > 0 && (
          <div className={`-mt-1.5 flex flex-wrap gap-1 px-1 ${mine ? 'justify-end' : ''}`}>
            {m.reactions.map((r) => (
              <button key={r.emoji} onClick={() => onReact(m.id, r.emoji, !r.mine)} aria-pressed={r.mine} aria-label={`${r.emoji} ${r.count}`}
                className={`flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-sm shadow-sm ${r.mine ? 'border-acc bg-soft' : 'border-line bg-card'}`}>{r.emoji}<span className="text-xs font-semibold">{r.count}</span></button>
            ))}
          </div>
        )}
      </div>
      <div className="relative self-center">
        <button onClick={(e) => { setUp(e.currentTarget.getBoundingClientRect().top > 330); setMenu((x) => !x); }} aria-label="Message actions" aria-expanded={menu}
          className="grid size-8 cursor-pointer place-items-center rounded-full text-mut opacity-0 transition hover:bg-hover focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"><FiMoreHorizontal /></button>
        {menu && (
          <>
            <div className="fixed inset-0 z-20" onClick={close} />
            <div className={`absolute z-30 ${mine ? 'end-0' : 'start-0'} ${up ? 'bottom-full mb-1' : 'top-full mt-1'} w-60 rounded-xl border border-line bg-card p-1.5 shadow-lg`}>
              <div className="flex items-center justify-between px-1 pb-1">
                {QUICK.map((e) => <button key={e} onClick={() => react(e)} aria-label={`React ${e}`} className={`grid size-8 cursor-pointer place-items-center rounded-full text-xl hover:bg-hover ${m.reactions.find((r) => r.emoji === e)?.mine ? 'bg-soft' : ''}`}>{e}</button>)}
                <button onClick={() => setMore((x) => !x)} aria-label="More emoji" className="grid size-8 cursor-pointer place-items-center rounded-full hover:bg-hover"><FiPlus /></button>
              </div>
              {more && <EmojiPicker className="!w-full !border-0 !p-0 !shadow-none" onClose={() => {}} onPick={react} />}
              <button onClick={() => { close(); onReply(m); }} className="flex w-full cursor-pointer items-center gap-2 rounded-lg p-2 text-start text-sm hover:bg-hover"><FiCornerUpLeft aria-hidden /> Reply</button>
              {(m.text || m.plaintext) && <button onClick={copy} className="flex w-full cursor-pointer items-center gap-2 rounded-lg p-2 text-start text-sm hover:bg-hover"><FiCopy aria-hidden /> Copy text</button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function MessagePane({ conv, onBack, onLoadOlder, loadingOlder, onSendText, onSendImage, onReact }) {
  const [replyTo, setReplyTo] = useState(null);
  const [react_err, setReactErr] = useState('');
  const [dropped, setDropped] = useState(null);
  const [over, setOver] = useState(false);
  const box = useRef(null);
  const items = useMemo(() => (conv ? withSeparators(conv.messages) : []), [conv]);
  // Scroll the message box itself (not the page) to the newest message.
  const toEnd = (behavior) => box.current?.scrollTo({ top: box.current.scrollHeight, behavior });
  useLayoutEffect(() => { toEnd('auto'); }, [conv?.id]);
  useEffect(() => { setReplyTo(null); setReactErr(''); }, [conv?.id]);
  const doReact = async (id, emoji, on) => { setReactErr(''); try { await onReact(id, emoji, on); } catch (e) { setReactErr(e?.message || 'The reaction was not saved.'); } };
  const jump = (id) => { const el = box.current?.querySelector(`[data-mid="${CSS.escape(id)}"]`); el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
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

      <div ref={box} className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain bg-surface px-3 pb-3 sm:px-5" role="log" aria-label={`Messages with ${conv.buyer}`}>
        {conv.loading && <div className="grid place-items-center py-10 text-sm text-mut">Loading messages…</div>}
        {!conv.loading && conv.messages.length === 0 && <p className="py-10 text-center text-sm text-mut">No messages in this chat yet.</p>}
        {conv.hasOlder && <div className="flex justify-center pt-3"><Button onClick={onLoadOlder} disabled={loadingOlder}>{loadingOlder ? 'Loading…' : 'Load older messages'}</Button></div>}
        {items.map((it) => it.kind === 'day'
          ? <div key={it.key} className="flex justify-center py-2"><span className="rounded-full bg-card2 px-3 py-1 text-xs font-medium text-mut shadow-sm">{dayLabel(it.ts)}</span></div>
          : it.m.type === 'SystemMessage'
            ? <p key={it.key} className="my-3 text-center text-xs text-mut">{it.m.plaintext} · {clock(it.m.createdAt)}</p>
            : <Bubble key={it.key} m={it.m} mine={it.m.sender === 'me'} grouped={it.grouped} onReact={doReact} onReply={setReplyTo} onJump={jump} />)}
      </div>

      {react_err && <p role="alert" className="border-t border-line bg-err-bg px-4 py-2 text-sm text-err">{react_err}</p>}
      <Composer conv={conv} onSendText={onSendText} onSendImage={onSendImage} dropped={dropped} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} />
    </div>
  );
}

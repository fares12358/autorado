import { useMemo, useState } from 'react';
import { FiSearch } from 'react-icons/fi';
import { Avatar } from './Avatar.jsx';
import { KIND_FILTERS, kindOf, listTime } from './chatUtils.js';


export function ConversationList({ items, activeId, onPick, canLoadMore, onLoadMore }) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const shown = useMemo(() => items.filter((c) => (!unreadOnly || c.isUnread) && (kind === 'all' || kindOf(c) === kind) && `${c.buyer} ${c.subject} ${c.lastMessage?.plaintext || ''}`.toLowerCase().includes(q.trim().toLowerCase())), [items, q, kind, unreadOnly]);
  const unread = items.filter((c) => c.isUnread).length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="grid gap-3 border-b border-line p-3">
        <div className="flex items-center justify-between"><h2 className="text-lg">Chats</h2><span className="text-xs text-mut">{items.length} conversations</span></div>
        <label className="flex items-center gap-2 rounded-xl border border-line bg-card2 px-3 py-2 focus-within:border-acc-t">
          <FiSearch className="text-mut" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, service or message" aria-label="Search chats" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-mut" />
        </label>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Chat type">
          {KIND_FILTERS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition ${kind === k ? 'bg-acc text-ink' : 'bg-card2 text-mut hover:text-tx'}`}>{label}</button>
          ))}
          <button aria-pressed={unreadOnly} onClick={() => setUnreadOnly((u) => !u)} className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition ${unreadOnly ? 'border-acc bg-soft text-tx' : 'border-line text-mut hover:text-tx'}`}>Unread{unread > 0 ? ` (${unread})` : ''}</button>
        </div>
      </div>

      <ul className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain" role="listbox" aria-label="Conversations">
        {shown.map((c) => {
          const active = c.id === activeId;
          return (
            <li key={c.id} role="option" aria-selected={active}>
              <button onClick={() => onPick(c.id)} className={`flex w-full cursor-pointer items-center gap-3 border-s-4 px-3 py-3 text-start transition ${active ? 'border-acc bg-soft' : 'border-transparent hover:bg-hover'}`}>
                <Avatar name={c.buyer} src={c.photoUrl} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={`truncate ${c.isUnread ? 'font-bold' : 'font-semibold'}`}>{c.buyer}</span>
                    <span className={`shrink-0 text-xs ${c.isUnread ? 'font-semibold text-tx' : 'text-mut'}`}>{listTime(c.lastMessageAt)}</span>
                  </span>
                  {c.subject && c.subject !== c.buyer && <span className="block truncate text-xs text-mut">{c.subject}</span>}
                  <span className="mt-0.5 flex items-center justify-between gap-2">
                    <span className={`truncate text-sm ${c.isUnread ? 'text-tx' : 'text-mut'}`}>{c.lastMessage?.sender === 'me' && <span className="text-mut">You: </span>}{c.lastMessage?.plaintext || 'No messages yet'}</span>
                    {c.unreadMessageCount > 0 && <span className="grid min-w-5 shrink-0 place-items-center rounded-full bg-acc px-1.5 text-xs font-bold leading-5 text-ink" aria-label={`${c.unreadMessageCount} unread`}>{c.unreadMessageCount}</span>}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && <li className="p-8 text-center text-sm text-mut">{items.length ? 'No chats match.' : 'You have no chats yet.'}</li>}
        {canLoadMore && <li className="p-3 text-center"><button onClick={onLoadMore} className="cursor-pointer rounded-lg border border-line px-3 py-1.5 text-sm hover:border-acc-t">Load older chats</button></li>}
      </ul>
    </div>
  );
}

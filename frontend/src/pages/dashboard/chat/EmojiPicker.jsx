import { useEffect, useRef } from 'react';

// A small built-in emoji set (no library). Used in the message box and for "more" reactions.
export const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const GROUPS = [
  ['Smileys', '😀😃😄😁😆😅😂🤣😊😇🙂😉😍🥰😘😋😎🤩🥳😏😒😞😔😟😕🙁😣😖😫😩🥺😢😭😤😠😡🤬🤯😳🥵🥶😱😨😰😥😓🤔🤭🤫😶😐😑😬🙄😯😮😲🥱😴'],
  ['Hands', '👍👎👌✌️🤞🤟🤘🤙👈👉👆👇👋🤚✋🖖👏🙌🤝🙏💪'],
  ['Hearts & things', '❤️🧡💛💚💙💜🖤🤍💔💯✨🔥⭐🎉🎁✅❌⚠️❓❗💰💵🎮🏆👑'],
];

export function EmojiPicker({ onPick, onClose, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const out = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const key = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', out); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', key); };
  }, [onClose]);
  return (
    <div ref={ref} role="dialog" aria-label="Emoji" className={`z-30 w-72 rounded-xl border border-line bg-card p-2 shadow-lg ${className}`}>
      <div className="no-scrollbar max-h-60 overflow-y-auto">
        {GROUPS.map(([title, chars]) => (
          <div key={title} className="mb-2">
            <p className="px-1 pb-1 text-xs font-semibold text-mut">{title}</p>
            <div className="grid grid-cols-8 gap-0.5">
              {[...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(chars)].map(({ segment }) => (
                <button key={segment} onClick={() => onPick(segment)} aria-label={segment} className="grid size-8 cursor-pointer place-items-center rounded-lg text-xl hover:bg-hover">{segment}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

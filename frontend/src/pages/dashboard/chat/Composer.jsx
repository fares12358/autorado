import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FiAlertCircle, FiCornerUpLeft, FiImage, FiLock, FiPaperclip, FiSend, FiSmile, FiUpload, FiX } from 'react-icons/fi';
import { EmojiPicker } from './EmojiPicker.jsx';
import { api, errorCode } from '../../../api/client.js';
import { messageFor } from '../../../lib/messages.js';
import { fileSize } from './chatUtils.js';

const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MAX_BYTES = 10 * 1024 * 1024;
const SEND_ERRORS = { UNAUTHORIZED_TO_WRITE: 'Eldorado does not let you write in this chat.' };
const sendError = (e) => { const code = String(e?.code || e?.message || '').match(/[A-Z_]{6,}/)?.[0]; return SEND_ERRORS[code] ? `${SEND_ERRORS[code]} (${code})` : (e?.message || 'The message was not sent.'); };
const checkImage = (f) => (!TYPES.includes(f.type) ? 'Only PNG, JPG, WebP or GIF pictures can be sent.' : f.size > MAX_BYTES ? `The picture is too big (${fileSize(f.size)}). The limit is 10 MB.` : '');

// Saved chat pictures of this account (the ones the boost bot sends): "global" is the main one, "<game>:<type>" belongs to a request type.
const slotLabel = (k) => (k === 'global' ? 'Main picture' : `Request type ${k.replace(':', ' / ')}`);
function SavedPictures({ onPick, onClose }) {
  const [images, setImages] = useState(undefined);
  useEffect(() => { api.get('/api/me/chat-image').then((r) => setImages(r.data.images)).catch(() => setImages({})); }, []);
  const base = api.defaults.baseURL || '';
  return (
    <div className="absolute bottom-full start-0 z-20 mb-2 w-72 rounded-xl border border-line bg-card p-2 shadow-lg">
      <p className="px-2 pb-1 text-xs font-semibold text-mut">My saved pictures</p>
      {images === undefined && <p className="p-3 text-sm text-mut">Loading…</p>}
      {images && !Object.keys(images).length && <p className="p-3 text-sm text-mut">No saved pictures. You can add them under Messages.</p>}
      <ul className="max-h-60 overflow-auto">
        {images && Object.keys(images).map((k) => (
          <li key={k}><button onClick={() => onPick(k)} className="flex w-full cursor-pointer items-center gap-3 rounded-lg p-2 text-start hover:bg-hover">
            <img src={`${base}/api/me/chat-image/${encodeURIComponent(k)}/file`} alt="" className="size-10 rounded-md bg-card2 object-cover" />
            <span className="min-w-0 flex-1 truncate text-sm">{slotLabel(k)}</span>
          </button></li>
        ))}
      </ul>
      <button onClick={onClose} className="mt-1 w-full cursor-pointer rounded-lg p-2 text-sm text-mut hover:bg-hover">Close</button>
    </div>
  );
}

// Bottom bar. Text: Enter sends, Shift+Enter is a new line. Pictures: attach button, paste or drop a file; a preview shows before sending.
// A message holds text OR one picture, so with both the text goes first and the picture right after it.
export function Composer({ conv, onSendText, onSendImage, dropped, replyTo, onCancelReply }) {
  const [emoji, setEmoji] = useState(false);
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [menu, setMenu] = useState(false);
  const [saved, setSaved] = useState(false);
  const box = useRef(null); const input = useRef(null);

  useEffect(() => { setText(''); setErr(''); setFile(null); setMenu(false); setSaved(false); }, [conv.id]);
  useEffect(() => { if (!file) { setPreview(''); return undefined; } const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u); }, [file]);
  useLayoutEffect(() => { const t = box.current; if (t) { t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 140)}px`; } }, [text]);

  const take = (f) => { if (!f) return; const bad = checkImage(f); setErr(bad); if (!bad) setFile(f); };
  useEffect(() => { if (dropped) take(dropped.file); }, [dropped]); // eslint-disable-line react-hooks/exhaustive-deps

  if (conv.access === 'Read') return <footer className="flex items-center gap-2 border-t border-line bg-card2 px-4 py-3 text-sm text-mut"><FiLock aria-hidden /> You can read this chat but not write in it.</footer>;

  const pickSaved = async (key) => {
    setSaved(false); setMenu(false); setErr('');
    try {
      const r = await api.get(`/api/me/chat-image/${encodeURIComponent(key)}/file`, { responseType: 'blob' });
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[r.data.type] || 'png';
      take(new File([r.data], `${key === 'global' ? 'picture' : `picture-${key.replace(':', '-')}`}.${ext}`, { type: r.data.type }));
    } catch (e) { setErr(messageFor(errorCode(e))); }
  };

  const send = async () => {
    const t = text.trim();
    if ((!t && !file) || busy) return;
    setBusy(true); setErr('');
    try {
      if (t) { await onSendText(t, replyTo?.id); setText(''); }
      if (file) { try { await onSendImage(file, t ? undefined : replyTo?.id); setFile(null); } catch (e) { throw t ? Object.assign(new Error(`The text was sent, the picture was not: ${sendError(e)}`), { code: e?.code }) : e; } }
    if (replyTo) onCancelReply();
    } catch (e) { setErr(e.message?.startsWith('The text was sent') ? e.message : sendError(e)); } finally { setBusy(false); box.current?.focus(); }
  };
  const addEmoji = (e) => {
    const t = box.current; const a = t?.selectionStart ?? text.length; const b = t?.selectionEnd ?? text.length;
    setText((x) => x.slice(0, a) + e + x.slice(b));
    requestAnimationFrame(() => { t?.focus(); t?.setSelectionRange(a + e.length, a + e.length); });
  };
  const onPaste = (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); take(f); } };

  return (
    <footer className="relative border-t border-line bg-card px-3 py-3">
      {err && <p role="alert" className="mb-2 flex items-start gap-2 rounded-lg bg-err-bg px-3 py-2 text-sm text-err"><FiAlertCircle className="mt-0.5 shrink-0" aria-hidden />{err}</p>}
      {replyTo && (
        <div className="mb-2 flex items-center gap-3 rounded-xl border-s-4 border-acc bg-card2 px-3 py-2">
          <FiCornerUpLeft className="shrink-0 text-mut" aria-hidden />
          <div className="min-w-0 flex-1"><p className="truncate text-xs font-bold">Replying to {replyTo.sender === 'me' ? 'yourself' : replyTo.senderName || 'message'}</p><p className="line-clamp-1 text-sm text-mut">{replyTo.plaintext}</p></div>
          <button onClick={onCancelReply} aria-label="Cancel reply" className="grid size-8 cursor-pointer place-items-center rounded-lg hover:bg-hover"><FiX /></button>
        </div>
      )}
      {file && (
        <div className="mb-2 flex items-center gap-3 rounded-xl bg-card2 p-2">
          <img src={preview} alt="Picture to send" className="size-16 rounded-lg object-cover" />
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{file.name}</p><p className="text-xs text-mut">{fileSize(file.size)} · ready to send</p></div>
          <button onClick={() => setFile(null)} disabled={busy} aria-label="Remove picture" className="grid size-9 cursor-pointer place-items-center rounded-lg hover:bg-hover"><FiX /></button>
        </div>
      )}
      <div className="flex items-end gap-2">
        <div className="relative">
          <button onClick={() => { setMenu((m) => !m); setSaved(false); }} disabled={busy} aria-label="Attach a picture" aria-expanded={menu} className="grid size-11 cursor-pointer place-items-center rounded-xl border border-line hover:bg-hover"><FiPaperclip /></button>
          {menu && !saved && (
            <div className="absolute bottom-full start-0 z-20 mb-2 w-56 rounded-xl border border-line bg-card p-1 shadow-lg">
              <button onClick={() => { setMenu(false); input.current.click(); }} className="flex w-full cursor-pointer items-center gap-2 rounded-lg p-2.5 text-start text-sm hover:bg-hover"><FiUpload aria-hidden /> Upload a picture</button>
              <button onClick={() => setSaved(true)} className="flex w-full cursor-pointer items-center gap-2 rounded-lg p-2.5 text-start text-sm hover:bg-hover"><FiImage aria-hidden /> My saved pictures</button>
            </div>
          )}
          {saved && <SavedPictures onPick={pickSaved} onClose={() => { setSaved(false); setMenu(false); }} />}
        </div>
        <input ref={input} type="file" accept={TYPES.join(',')} hidden onChange={(e) => { take(e.target.files[0]); e.target.value = ''; }} />
        <textarea ref={box} rows={1} value={text} disabled={busy} maxLength={4000} aria-label="Message" placeholder="Write a message"
          onChange={(e) => setText(e.target.value)} onPaste={onPaste}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          className="no-scrollbar max-h-36 min-h-11 flex-1 resize-none rounded-xl border border-line bg-surface px-3 py-2.5 focus:border-acc-t disabled:opacity-60" />
        <div className="relative">
          <button onClick={() => setEmoji((x) => !x)} disabled={busy} aria-label="Emoji" aria-expanded={emoji} className="grid size-11 cursor-pointer place-items-center rounded-xl border border-line hover:bg-hover"><FiSmile /></button>
          {emoji && <EmojiPicker className="absolute bottom-full end-0 mb-2" onClose={() => setEmoji(false)} onPick={addEmoji} />}
        </div>
        <button onClick={send} disabled={busy || (!text.trim() && !file)} aria-label="Send message" className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl bg-acc text-ink transition enabled:hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-40"><FiSend /></button>
      </div>
    </footer>
  );
}

// A chat picture slot: "global" is the main one, "<game>:<category>" belongs to one request type.
import { Toast } from './ui/Toast.jsx';
import { useEffect, useRef, useState } from 'react';
import { api, errorCode } from '../api/client.js';
import { messageFor } from '../lib/messages.js';
import { Alert, Button } from './ui/index.js';

const fileToBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = reject;
  r.readAsDataURL(file);
});

export function ChatImage({ slot, title }) {
  const [info, setInfo] = useState(undefined); // undefined = loading, null = none
  const [err, setErr] = useState('');
  const [v, setV] = useState(0);
  const input = useRef(null);
  const load = async () => { const { data } = await api.get('/api/me/chat-image'); setInfo(data.images[slot] || null); };
  useEffect(() => { load().catch(() => setInfo(null)); }, [slot]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    setErr('');
    if (f.size > 1_500_000) return setErr(messageFor('image_too_big'));
    try { await api.put(`/api/me/chat-image/${encodeURIComponent(slot)}`, { data: await fileToBase64(f) }); setV((x) => x + 1); await load(); }
    catch (x) { setErr(messageFor(errorCode(x))); }
  };
  const remove = async () => { await api.delete(`/api/me/chat-image/${encodeURIComponent(slot)}`); setInfo(null); };
  const src = `${api.defaults.baseURL || ''}/api/me/chat-image/${encodeURIComponent(slot)}/file?v=${v}`;

  return (
    <div className="flex flex-wrap items-center gap-4 rounded-xl border border-line p-3">
      <div className="grid size-24 place-items-center overflow-hidden rounded-lg bg-card2 text-xs text-mut">
        {info ? <img src={src} alt={title} className="size-full object-cover" /> : 'No image saved'}
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="text-base">{title}</h3>
        <p className="mb-2 text-sm text-mut">PNG, JPG or WebP, up to 1.5 MB. Saved on your account.</p>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick} />
        <div className="flex gap-2"><Button size="sm" onClick={() => input.current.click()}>Choose image</Button>{info && <Button size="sm" variant="danger" onClick={remove}>Remove image</Button>}</div>
        {err && <div className="mt-2"><Toast tone="error">{err}</Toast></div>}
      </div>
    </div>
  );
}

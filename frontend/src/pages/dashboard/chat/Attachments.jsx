import { useEffect, useState } from 'react';
import { FiDownload, FiFile, FiX } from 'react-icons/fi';
import { fileSize } from './chatUtils.js';

// Full-size picture on a dark layer. Esc, the X or a click outside closes it.
function Lightbox({ a, onClose }) {
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={a.filename} className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-4" onClick={onClose}>
      <div className="flex max-h-full max-w-full flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
        <img src={a.url} alt={a.filename} className="max-h-[80vh] max-w-full rounded-lg object-contain" />
        <div className="flex flex-wrap items-center justify-center gap-3 text-sm text-white">
          <span className="max-w-[60vw] truncate">{a.filename}</span><span className="text-white/60">{fileSize(a.size)}</span>
          <a href={a.url} download={a.filename} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 rounded-lg bg-acc px-3 py-1.5 font-semibold text-ink"><FiDownload aria-hidden /> Download</a>
        </div>
      </div>
      <button onClick={onClose} aria-label="Close" className="absolute end-4 top-4 grid size-10 cursor-pointer place-items-center rounded-full bg-white/15 text-white hover:bg-white/25"><FiX /></button>
    </div>
  );
}

function ImageAttachment({ a }) {
  const [open, setOpen] = useState(false);
  const [bad, setBad] = useState(false);
  if (bad) return <FileAttachment a={a} />;
  // Keep the picture's shape while it loads so the chat does not jump.
  const ratio = a.width && a.height ? { aspectRatio: `${a.width} / ${a.height}` } : undefined;
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label={`Open picture ${a.filename}`} className="block cursor-zoom-in overflow-hidden rounded-xl bg-black/10">
        <img src={a.url} alt={a.filename} loading="lazy" onError={() => setBad(true)} style={ratio} className="max-h-72 w-full max-w-[320px] object-cover" />
      </button>
      <p className="mt-1 truncate text-xs opacity-70">{a.filename} · {fileSize(a.size)}</p>
      {open && <Lightbox a={a} onClose={() => setOpen(false)} />}
    </>
  );
}

function FileAttachment({ a }) {
  return (
    <a href={a.url} download={a.filename} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl bg-black/10 px-3 py-2 hover:bg-black/15">
      <FiFile className="shrink-0 text-xl" aria-hidden />
      <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{a.filename}</span><span className="text-xs opacity-70">{fileSize(a.size)}</span></span>
      <FiDownload aria-label="Download" />
    </a>
  );
}

export function Attachments({ list }) {
  return <div className="grid gap-2">{list.map((a) => (a.kind === 'image' ? <ImageAttachment key={a.url} a={a} /> : <FileAttachment key={a.url} a={a} />))}</div>;
}

import { useEffect } from 'react';
import toast from 'react-hot-toast';

const flat = (c) => (Array.isArray(c) ? c.map(flat).join('') : c == null || c === false || c === true ? '' : typeof c === 'object' ? flat(c.props?.children) : String(c));

// Shows its text as a toast when it appears or the text changes. Renders nothing.
// Use it where the page used to show a one-time message ("Saved.", an error after a click).
export function Toast({ tone = 'info', children }) {
  const text = flat(children).trim();
  useEffect(() => {
    if (!text) return;
    if (tone === 'error') toast.error(text, { duration: 6000, id: `e:${text}` });
    else if (tone === 'ok') toast.success(text, { id: `o:${text}` });
    else toast(text, { id: `i:${text}` });
  }, [text, tone]);
  return null;
}

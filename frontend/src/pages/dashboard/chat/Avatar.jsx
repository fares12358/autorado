import { useState } from 'react';
import { avatarColor, initials } from './chatUtils.js';

// Round picture, or initials on a steady colour when the buyer has no photo.
export function Avatar({ name, src, size = 44 }) {
  const [broken, setBroken] = useState(null);
  const bg = avatarColor(name);
  const dark = bg === '#f5b63a';
  return src && broken !== src
    ? <img src={src} alt="" onError={() => setBroken(src)} referrerPolicy="no-referrer" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
    : <span aria-hidden className="grid shrink-0 place-items-center rounded-full font-ui text-sm font-extrabold" style={{ width: size, height: size, background: bg, color: dark ? '#0a0a0a' : '#fff', fontSize: size * 0.34 }}>{initials(name)}</span>;
}

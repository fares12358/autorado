import { useState } from 'react';
import { FiImage } from 'react-icons/fi';

const BLOB = 'https://fileserviceusprod.blob.core.windows.net/offerimages/';
const url = (n) => (!n ? '' : /^https?:\/\//i.test(n) ? n : BLOB + String(n).replace(/^\/?(offerimages\/)?/, ''));

// Small picture of an Eldorado offer (the file name from the offer, or a full link). Grey icon when there is none or it does not load.
export function Thumb({ name, size = 44, className = '' }) {
  const [bad, setBad] = useState(false);
  const src = url(name);
  const box = { width: size, height: size };
  return src && !bad
    ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} style={box} className={`shrink-0 rounded-lg border border-line bg-bg object-cover ${className}`} />
    : <span style={box} className={`grid shrink-0 place-items-center rounded-lg border border-line bg-bg text-mut ${className}`} aria-hidden="true"><FiImage /></span>;
}

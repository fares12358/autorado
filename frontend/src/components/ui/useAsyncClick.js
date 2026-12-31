import { useCallback, useEffect, useRef, useState } from 'react';

// Wraps a click handler: if it returns a promise, `pending` is true until the promise settles (so the button can show a spinner
// and cannot be pressed twice). A handler that returns nothing behaves as before.
export function useAsyncClick(handler) {
  const [pending, setPending] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = useCallback((...args) => {
    const r = handler?.(...args);
    if (r && typeof r.then === 'function') {
      setPending(true);
      const done = () => { if (alive.current) setPending(false); };
      r.then(done, done);
    }
    return r;
  }, [handler]);
  return [pending, run];
}

// Shown over the app when a newer build is live: the person must update to continue (no way to close it).
// If updating keeps failing, it lets go (see applyUpdate) so nobody is locked out.
import { useLocation } from 'react-router-dom';
import { FiRefreshCw } from 'react-icons/fi';
import { Button } from './ui/index.js';
import { applyUpdate, dismissFailure, useUpdates } from '../lib/updates.js';

export function UpdateGate() {
  const u = useUpdates();
  const { pathname } = useLocation();
  if (!u.available || pathname === '/') return null; // the public landing page is never blocked
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="upd-t" className="fixed inset-0 z-[100] grid place-items-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-2xl border border-line bg-card p-6 text-center shadow-xl">
        <FiRefreshCw className="mx-auto mb-3 size-8 text-acc" />
        <h2 id="upd-t" className="mb-1 text-xl font-bold">Update needed</h2>
        <p className="mb-1 text-sm text-mut">A new version is ready ({u.current.version} → {u.latest.version}). You must update to continue.</p>
        <p className="mb-4 text-xs text-mut">Your settings and bots are not affected. It takes a few seconds.</p>
        {u.failed && <p className="mb-3 text-sm text-err">The update did not load. Close the page and open it again, or press Ctrl+F5.</p>}
        <div className="flex justify-center gap-2">
          <Button variant="primary" onClick={applyUpdate} disabled={u.updating}>{u.updating ? 'Updating…' : 'Update now'}</Button>
          {u.failed && <Button onClick={dismissFailure}>Continue anyway</Button>}
        </div>
      </div>
    </div>
  );
}

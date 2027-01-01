// Updates tab (user dashboard and admin): the version running now, the newest version, the Update button, and installing the app.
import { useState } from 'react';
import { Alert, Badge, Button } from '../components/ui/index.js';
import { PageTitle } from '../components/layout/PageTitle.jsx';
import { applyUpdate, checkForUpdate, installApp, useUpdates } from '../lib/updates.js';

const T = {
  upToDate: 'You are on the newest version.',
  available: 'A new version is ready. Press Update to continue using the app.',
  installHelp: 'Install the app for a window of its own and a home-screen icon.',
  iosHelp: 'On iPhone or iPad: open this site in Safari, press Share, then "Add to Home Screen".',
  installedNote: 'The app is installed on this device.',
};
const when = (s) => { try { return new Date(s).toLocaleString(); } catch { return ''; } };
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

export default function Updates() {
  const u = useUpdates();
  const [msg, setMsg] = useState('');
  const check = async () => { setMsg(''); await checkForUpdate(); };
  const install = async () => { const r = await installApp(); setMsg(r === 'accepted' ? 'Installed.' : ''); };
  return (
    <div className="grid gap-4">
      <PageTitle title="Updates">{u.available ? <Badge tone="warn">Update available</Badge> : <Badge tone="ok">Up to date</Badge>}</PageTitle>
      <section className="grid gap-4 rounded-xl border border-line bg-card p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-line p-3"><p className="text-sm text-mut">Current version</p><p className="text-xl font-bold">{u.current.version}</p><p className="text-sm text-mut">Build {u.current.build}</p></div>
          <div className="rounded-lg border border-line p-3"><p className="text-sm text-mut">{u.available ? 'New version' : 'Newest version'}</p><p className="text-xl font-bold">{u.latest ? u.latest.version : '–'}</p><p className="text-sm text-mut">{u.latest ? `Build ${u.latest.build}${u.latest.at ? `, ${when(u.latest.at)}` : ''}` : 'Not checked yet'}</p></div>
        </div>
        {u.available ? <Alert tone="info">{T.available}</Alert> : u.latest && <Alert tone="ok">{T.upToDate}</Alert>}
        {u.failed && <Alert tone="error">The update did not load. Close this page and open it again, or press Ctrl+F5 (on a phone, close the app and open it again).</Alert>}
        <div className="flex flex-wrap gap-2">
          {u.available && <Button variant="primary" onClick={applyUpdate} disabled={u.updating}>{u.updating ? 'Updating…' : 'Update now'}</Button>}
          <Button onClick={check} disabled={u.checking}>{u.checking ? 'Checking…' : 'Check for updates'}</Button>
        </div>
      </section>
      <section className="grid gap-3 rounded-xl border border-line bg-card p-4">
        <b>Install the app</b>
        {u.installed ? <Alert tone="ok">{T.installedNote}</Alert> : (
          <>
            <p className="text-sm text-mut">{T.installHelp}</p>
            {u.canInstall && <div><Button variant="primary" onClick={install}>Install app</Button></div>}
            {!u.canInstall && isIos() && <p className="text-sm">{T.iosHelp}</p>}
            {!u.canInstall && !isIos() && <p className="text-sm text-mut">If there is no Install button, use the install icon in the browser's address bar, or the browser menu, "Install Autorado".</p>}
          </>
        )}
        {msg && <p className="text-sm text-ok">{msg}</p>}
      </section>
    </div>
  );
}

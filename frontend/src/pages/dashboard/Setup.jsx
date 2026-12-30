import { useRef, useState } from 'react';
import { Toast } from '../../components/ui/Toast.jsx';
import { useBot } from '../../settings/SettingsContext.jsx';
import { api } from '../../api/client.js';
import { Alert, Badge, Button, Card, Input, PasswordInput } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { userAuth } from '../../auth/makeAuth.jsx';
import { fmtDate, useAction, useFetch } from '../../lib/hooks.js';

// What Eldorado's chat limit did to this account: every refusal (429/403) when the bot opened a chat, from the same log as the Limits tab.
function ChatLimit() {
  const { data } = useFetch('/api/me/limits');
  const hits = (data?.events || []).filter((e) => e.section === 'chat');
  const last = hits[0];
  const wait = Math.max(0, ...hits.map((e) => e.waitedS || 0));
  return (
    <Card title="Eldorado chat limit" className="lg:col-span-2">
      <p className="mb-2 text-sm text-mut">Eldorado limits how fast new chats can be opened. When it says "too many", the bot waits 60 seconds and tries again. Nothing is lost.</p>
      {!data ? <p className="text-mut">Loading…</p> : !hits.length ? <p>No chat limit hit yet.</p>
        : <p><b>{hits.length}</b> refusal{hits.length === 1 ? '' : 's'} so far. Last one: {fmtDate(last.at)}. The bot waited {wait} seconds each time. See Activity, Limits for the full list.</p>}
    </Card>
  );
}

function Backup() {
  const bot = useBot();
  const file = useRef(null);
  const [ask, setAsk] = useState(null); // 'import' | 'reset'
  const [pending, setPending] = useState(null);
  const [msg, setMsg] = useState('');
  const doExport = () => {
    const blob = new Blob([JSON.stringify(bot.saved, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `autorado-settings-${new Date().toISOString().slice(0, 10)}.json`; a.click();
    URL.revokeObjectURL(a.href); setMsg('Exported your last saved settings.');
  };
  const pick = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try { setPending(JSON.parse(await f.text())); setAsk('import'); setMsg(''); } catch { setMsg('That file is not valid JSON.'); }
  };
  const run = useAction(async () => {
    const { data } = ask === 'import' ? await api.post('/api/me/settings/import', { settings: pending }) : await api.post('/api/me/settings/reset');
    await bot.reload();
    setAsk(null); setPending(null);
    const sk = data?.skipped, left = [];
    if (sk?.notAllowed?.length) left.push(`Not allowed for your account, left out: ${sk.notAllowed.join(', ')}.`);
    if (sk?.unknown?.length) left.push(`Not supported here, left out: ${sk.unknown.join(', ')}.`);
    setMsg(ask === 'import' ? `Imported. The bot is Off. Check your prices, then turn it Live. ${left.join(' ')}` : 'Settings are back to the defaults. The bot is Off.');
    return data;
  });
  return (
    <Card title="Backup" className="lg:col-span-2">
      <p className="mb-3 text-sm text-mut">Export your games, prices and messages to a file. Import the same file (or one exported from the Chrome extension) later. Your Eldorado keys, item and top-up pricing, alerts and logs are not part of it.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={doExport}>Export settings</Button>
        <Button size="sm" onClick={() => file.current.click()}>Import settings</Button>
        <Button size="sm" variant="danger" onClick={() => { setAsk('reset'); setMsg(''); }}>Reset to defaults</Button>
        <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={pick} />
      </div>
      {bot.dirty && <p className="mt-2 text-xs text-mut">You have unsaved changes. Export uses the last saved version.</p>}
      {ask && (
        <div className="mt-4 grid gap-3 rounded-lg border border-line p-3 text-sm">
          <b>{ask === 'import' ? 'Replace your settings with this file?' : 'Reset all settings?'}</b>
          <span className="text-mut">{ask === 'import' ? 'Your games, prices and messages are replaced. The bot goes Off for safety.' : 'Games, prices and messages go back to the defaults. The bot goes Off.'}</span>
          <div className="flex gap-2"><Button size="sm" variant="primary" loading={run.loading} onClick={() => run.run()}>{ask === 'import' ? 'Import' : 'Reset'}</Button><Button size="sm" onClick={() => { setAsk(null); setPending(null); }}>Cancel</Button></div>
          <Toast tone="error">{run.error}</Toast>
        </div>
      )}
      {msg && <p className="mt-3 text-sm">{msg}</p>}
    </Card>
  );
}

export default function Setup() {
  const { account, reload } = userAuth.useAuth();
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [result, setResult] = useState(null);

  const save = useAction(async () => {
    const { data } = await api.post('/api/me/credentials', { clientId, clientSecret });
    setResult(data);
    setClientSecret('');
    await reload();
  });
  const remove = useAction(async () => { await api.delete('/api/me/credentials'); setResult(null); await reload(); });
  const { store, credentials, pendingClaim } = account;

  return (
    <>
      <PageTitle title="Setup: Eldorado keys" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Connection">
          <div className="grid gap-3 text-sm">
            <div className="flex items-center justify-between"><span className="text-mut">Store</span><b>{store?.name || '—'}</b></div>
            <div className="flex items-center justify-between"><span className="text-mut">Keys</span>
              {credentials ? <Badge tone={credentials.status === 'ok' ? 'ok' : 'err'}>{credentials.status === 'ok' ? 'saved' : credentials.status}</Badge> : <Badge>none</Badge>}</div>
            {credentials && <div className="flex items-center justify-between"><span className="text-mut">Client ID</span><span>…{credentials.clientIdLast4}</span></div>}
            {credentials && <div className="flex items-center justify-between"><span className="text-mut">Saved</span><span>{fmtDate(credentials.savedAt)}</span></div>}
            {pendingClaim && <Alert tone="info">Waiting for admin approval to use “{pendingClaim.storeName}”
              {pendingClaim.kind === 'store_taken' ? ' (this store belongs to another account).' : ' (your account already has another store).'} Your new keys wait, encrypted, until it is decided.</Alert>}
            {credentials && <Button variant="danger" size="sm" loading={remove.loading} onClick={() => remove.run()}>Remove my keys</Button>}
            <Toast tone="error">{remove.error}</Toast>
          </div>
        </Card>
        <Card title={credentials ? 'Replace your keys' : 'Add your keys'}>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.run(); }} autoComplete="off">
            <Input label="Client ID" required value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" />
            <PasswordInput label="Client secret" required value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="new-password" hint="Stored encrypted. It is never shown again." />
            <Toast tone="error">{save.error}</Toast>
            {result?.outcome === 'saved' && <Toast tone="ok">Saved. Your store is “{result.storeName}”.</Toast>}
            {result?.outcome === 'pending_approval' && <Alert tone="info">This needs admin approval first. We told the admin; you will see the result here.</Alert>}
            <Button variant="primary" loading={save.loading}>Check and save</Button>
          </form>
          <p className="mt-4 text-xs text-mut">We read your store name from Eldorado with these keys. One Eldorado store can belong to one account only.</p>
        </Card>
        <ChatLimit />
        <Backup />
      </div>
    </>
  );
}

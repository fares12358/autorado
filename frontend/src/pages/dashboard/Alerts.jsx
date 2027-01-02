import { useState } from 'react';
import { Toast } from '../../components/ui/Toast.jsx';
import { api } from '../../api/client.js';
import { Alert, Badge, Button, Card, Modal } from '../../components/ui/index.js';
import { PageTitle } from '../../components/layout/PageTitle.jsx';
import { useAction, useFetch } from '../../lib/hooks.js';
import { cls } from './service/fields.jsx';

// One channel (Telegram or Discord): a state tag, one input, Save / Test / Remove, and a result line.
function Channel({ title, state, help, input, onSave, onTest, onRemove, disabled, removeText }) {
  const [value, setValue] = useState('');
  const [msg, setMsg] = useState(null); // { text, ok }
  const [ask, setAsk] = useState(false);
  const run = useAction(async (fn, okText) => { await fn(); setMsg({ text: okText, ok: true }); });
  const go = async (fn, okText) => { setMsg(null); const r = await run.run(fn, okText); if (r === undefined && run.error) return; };
  return (
    <Card title={<span className="flex items-center gap-2">{title} {state}</span>} className="mb-4">
      <p className="mb-3 text-sm text-mut">{help}</p>
      <div className="mb-3">{input(value, setValue, disabled)}</div>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={disabled || !value.trim()} loading={run.loading} onClick={() => go(async () => { await onSave(value.trim()); setValue(''); }, 'Saved. Press "Send test message" to check it.')}>Save</Button>
        <Button disabled={disabled} loading={run.loading} onClick={() => go(async () => { if (value.trim()) { await onSave(value.trim()); setValue(''); } await onTest(); }, 'Sent. Check your chat.')}>Send test message</Button>
        <Button variant="danger" disabled={disabled} onClick={() => setAsk(true)}>Remove</Button>
      </div>
      <div className="mt-3" aria-live="polite">
        {run.error && <Toast tone="error">{run.error}</Toast>}
        {msg && !run.error && <Toast tone={msg.ok ? 'ok' : 'error'}>{msg.text}</Toast>}
      </div>
      <Modal open={ask} title={`Remove ${title}?`} onClose={() => setAsk(false)}>
        <p className="mb-4 text-mut">{removeText}</p>
        <div className="flex justify-end gap-2"><Button onClick={() => setAsk(false)}>Cancel</Button><Button variant="danger" onClick={async () => { setAsk(false); setMsg(null); await run.run(async () => { await onRemove(); setMsg({ text: 'Removed.', ok: true }); }); }}>Remove</Button></div>
      </Modal>
    </Card>
  );
}

export default function Alerts() {
  const { data, reload, loading } = useFetch('/api/me/alerts');
  if (loading || !data) return <p className="text-mut">Loading…</p>;
  const tg = data.telegram;
  const dc = data.discord;
  const call = (m, url, body) => async () => { await api[m](url, body); await reload(); };
  return (
    <>
      <PageTitle title="Alerts" />
      <p className="-mt-3 mb-4 text-mut">Every offer the bot really sends is also sent to your Telegram chat and to your Discord channel, whichever you set up. The Telegram bot belongs to the service: you only add your own chat id.</p>
      <Channel
        title="Telegram" removeText="Offer messages stop going to Telegram until you save a chat id again."
        state={tg.chatId ? <Badge tone={tg.serverOn ? 'ok' : 'warn'}>{tg.serverOn ? 'On' : 'Saved, Telegram is off at the server'}</Badge> : <Badge>Not set</Badge>}
        help={<>Open the bot{tg.botName ? <> <a className="underline" href={`https://t.me/${tg.botName}`} target="_blank" rel="noopener noreferrer">@{tg.botName}</a></> : ''} and press Start. It answers with your chat id. Paste it here and press Save.{tg.chatId && <> Saved chat id: <b>{tg.chatId}</b>.</>}</>}
        input={(v, set, dis) => <input aria-label="Telegram chat id" inputMode="numeric" name="alert-field" autoComplete="new-password" data-lpignore="true" data-1p-ignore="true" data-form-type="other" autoCorrect="off" autoCapitalize="off" spellCheck={false} placeholder={tg.chatId ? 'Paste a new chat id to replace it' : 'Your chat id'} value={v} disabled={dis} onChange={(e) => set(e.target.value)} className={`${cls} w-full`} />}
        onSave={(v) => call('put', '/api/me/alerts/telegram', { chatId: v })()} onTest={() => api.post('/api/me/alerts/telegram/test')} onRemove={call('delete', '/api/me/alerts/telegram')}
      />
      <Channel
        title="Discord" removeText="Offer messages stop going to Discord until you save a webhook link again."
        state={dc.masked ? <Badge tone="ok">On</Badge> : <Badge>Not set</Badge>}
        help={<>In Discord: channel settings, Integrations, Webhooks, New Webhook, Copy Webhook URL. Paste it here. The link is a secret: it is saved on your account and never shown again.{dc.masked && <> Saved: <b>{dc.masked}</b></>}</>}
        input={(v, set, dis) => <input aria-label="Discord webhook link" type="password" name="alert-field" autoComplete="new-password" data-lpignore="true" data-1p-ignore="true" data-form-type="other" autoCorrect="off" autoCapitalize="off" spellCheck={false} placeholder={dc.masked ? 'Paste a new link to replace it' : 'https://discord.com/api/webhooks/...'} value={v} disabled={dis} onChange={(e) => set(e.target.value)} className={`${cls} w-full`} />}
        onSave={(v) => call('put', '/api/me/alerts/discord', { webhookUrl: v })()} onTest={() => api.post('/api/me/alerts/discord/test')} onRemove={call('delete', '/api/me/alerts/discord')}
      />
    </>
  );
}

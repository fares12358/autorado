// Telegram and Discord senders. One Telegram bot for the whole service (token in env), each user has their own chat id
// and their own Discord webhook. Secrets (bot token, webhook link) are never logged and never put in an error.
const clip = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const CHAT_ID = /^-?\d{5,20}$/;
const WEBHOOK = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/(\d{15,25})\/([A-Za-z0-9_-]{30,120})$/;

export function parseWebhook(v) {
  const m = WEBHOOK.exec(String(v == null ? '' : v).trim());
  return m ? { url: m[0], id: m[1] } : null;
}
// What the page may show: enough to say "saved", never the secret part.
export function maskWebhook(url) {
  const m = WEBHOOK.exec(String(url || ''));
  return m ? `https://discord.com/api/webhooks/${m[1]}/…${m[2].slice(-4)}` : null;
}

// o = { game, request, price, delivery, buyer, details: [[label, value]], message, link }
export function formatOffer(o = {}) {
  const L = ['<b>New offer sent</b>'];
  const row = (k, v) => { if (v != null && String(v).trim() !== '') L.push(`<b>${esc(clip(k, 40))}:</b> ${esc(clip(v, 500))}`); };
  row('Game', o.game); row('Request', o.request); row('Price', o.price); row('Delivery', o.delivery); row('Buyer', o.buyer);
  (Array.isArray(o.details) ? o.details : []).slice(0, 30).forEach((p) => { if (Array.isArray(p)) row(p[0], p[1]); });
  if (o.message) L.push(`\n<b>Message:</b>\n${esc(clip(o.message, 1000))}`);
  if (typeof o.link === 'string' && /^https:\/\/[^\s"<>]{1,500}$/.test(o.link)) L.push(`\n<a href="${esc(o.link)}">Open request</a>`);
  return clip(L.join('\n'), 4000);
}

export function offerPayload(o = {}) {
  const fields = [];
  const add = (name, value, inline) => { if (value != null && String(value).trim() !== '' && fields.length < 25) fields.push({ name: clip(name, 80), value: clip(value, 900), inline: !!inline }); };
  add('Game', o.game, true); add('Request', o.request, true); add('Price', o.price, true); add('Delivery', o.delivery, true); add('Buyer', o.buyer, true);
  (Array.isArray(o.details) ? o.details : []).slice(0, 15).forEach((p) => { if (Array.isArray(p)) add(p[0], p[1], true); });
  if (o.message) add('Message', o.message, false);
  const e = { title: 'New offer sent', color: 0xF5B63A, fields };
  if (typeof o.link === 'string' && /^https:\/\/[^\s"<>]{1,500}$/.test(o.link)) { e.url = o.link; e.description = `[Open request](${o.link})`; }
  return { username: 'Autorado', allowed_mentions: { parse: [] }, embeds: [e] };
}

export const testText = (store) => `Test message from Autorado. Offers${store ? ' for ' + clip(String(store).replace(/[<>&@`*_~|]/g, ''), 60) : ''} will arrive here.`;

export function createNotifier(cfg, fetchImpl) {
  const f = fetchImpl || ((...a) => fetch(...a));
  const token = cfg.telegramToken || '';
  async function post(url, body, opts = {}) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    try {
      return await f(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, ...opts });
    } finally { clearTimeout(t); }
  }
  return {
    telegramEnabled: !!token,
    botName: cfg.telegramBotName || '',
    async telegram(chatId, text) {
      if (!token) return { ok: false, code: 'telegram_off' };
      try {
        const r = await post(`https://api.telegram.org/bot${token}/sendMessage`, { chat_id: String(chatId), text, parse_mode: 'HTML', disable_web_page_preview: true });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) return { ok: true };
        return { ok: false, code: 'telegram_failed', status: r.status, description: clip(j.description || '', 200).split(token).join('***') };
      } catch { return { ok: false, code: 'telegram_failed', status: 0, description: 'network' }; }
    },
    async discord(url, payload) {
      if (!parseWebhook(url)) return { ok: false, code: 'discord_failed', status: 0, description: 'bad webhook' };
      try {
        const r = await post(url, payload, { redirect: 'error' });
        if (r.ok) return { ok: true };
        return { ok: false, code: 'discord_failed', status: r.status, description: r.status === 404 ? 'webhook deleted' : r.status === 429 ? 'rate limited' : 'refused' };
      } catch { return { ok: false, code: 'discord_failed', status: 0, description: 'network' }; }
    },
  };
}

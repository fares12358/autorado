// Telegram calls this when someone writes to the bot. /start is answered with the person's chat id, so they can paste it on the Alerts page.
// Only active when TELEGRAM_WEBHOOK_SECRET is set; Telegram sends it back in a header and anything else is refused.
import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';

const same = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };

export function telegramHookRouter(ctx) {
  const r = Router();
  r.post('/', async (req, res) => {
    const secret = ctx.cfg.telegramWebhookSecret;
    if (!secret || !ctx.notifier.telegramEnabled) return res.status(404).json({ error: 'not_found' });
    if (!same(req.get('x-telegram-bot-api-secret-token') || '', secret)) return res.status(403).json({ error: 'forbidden' });
    const m = req.body && req.body.message;
    const chat = m && m.chat;
    if (chat && chat.type === 'private' && typeof m.text === 'string' && /^\/start(@\w+)?(\s|$)/.test(m.text)) {
      await ctx.notifier.telegram(chat.id, `Your chat id is <code>${String(chat.id).replace(/[^\d-]/g, '')}</code>\nCopy it, open the Alerts page on the website, paste it and press Save.`);
    }
    res.json({ ok: true });
  });
  return r;
}

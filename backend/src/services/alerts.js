// Per-user alert targets: Telegram chat id and Discord webhook. The webhook link is a secret, so it is stored encrypted
// and only a masked form is ever sent back.
import { bad } from '../lib/http.js';
import { decryptJson, encryptJson } from '../lib/secrets.js';
import { CHAT_ID, formatOffer, maskWebhook, offerPayload, parseWebhook, testText } from '../lib/notify.js';
import { noopTrace } from '../lib/trace.js';

async function row(store, userId) { return store.findOne('alerts', { userId }); }
async function put(store, userId, patch) {
  const r = await row(store, userId);
  if (r) await store.update('alerts', { id: r.id }, patch);
  else await store.insert('alerts', { userId, ...patch });
}

export async function alertStatus(ctx, userId) {
  const r = await row(ctx.store, userId);
  const hook = r && r.discordEnc ? decryptJson(ctx.ring, r.discordEnc).url : null;
  return {
    telegram: { serverOn: ctx.notifier.telegramEnabled, botName: ctx.notifier.botName, chatId: (r && r.telegramChatId) || '' },
    discord: { masked: hook ? maskWebhook(hook) : null },
  };
}

export async function saveTelegram(ctx, userId, chatId) {
  const v = String(chatId == null ? '' : chatId).trim();
  if (v && !CHAT_ID.test(v)) throw bad('invalid_chat_id');
  await put(ctx.store, userId, { telegramChatId: v });
  return alertStatus(ctx, userId);
}

export async function saveDiscord(ctx, userId, webhookUrl) {
  const v = String(webhookUrl == null ? '' : webhookUrl).trim();
  if (!v) await put(ctx.store, userId, { discordEnc: null });
  else {
    const w = parseWebhook(v);
    if (!w) throw bad('invalid_webhook');
    await put(ctx.store, userId, { discordEnc: encryptJson(ctx.ring, { url: w.url }) });
  }
  return alertStatus(ctx, userId);
}

// Sends one test message to what is saved. Real message to the user's own chat or channel, only when they press Test.
export async function testTelegram(ctx, user) {
  const r = await row(ctx.store, user.id);
  if (!ctx.notifier.telegramEnabled) throw bad('telegram_off');
  if (!r || !r.telegramChatId) throw bad('no_chat_id');
  const res = await ctx.notifier.telegram(r.telegramChatId, testText());
  if (!res.ok) throw bad('telegram_failed', res.description);
  return { ok: true };
}
export async function testDiscord(ctx, user) {
  const r = await row(ctx.store, user.id);
  if (!r || !r.discordEnc) throw bad('no_webhook');
  const res = await ctx.notifier.discord(decryptJson(ctx.ring, r.discordEnc).url, { username: 'Autorado', allowed_mentions: { parse: [] }, content: testText() });
  if (!res.ok) throw bad('discord_failed', res.description);
  return { ok: true };
}

// For the worker (phase 4): tell every saved target about a sent offer. Never throws.
export function notifyOffer(ctx, userId, offer) {
  const tr = ctx.trace || noopTrace; // timing only
  return tr.scope('alert', {}, async () => {
    const r = await row(ctx.store, userId);
    tr.mark('row');
    if (!r) return;
    if (r.telegramChatId) { const res = await ctx.notifier.telegram(r.telegramChatId, formatOffer(offer)); tr.mark('telegram', { ok: !!res?.ok }); }
    if (r.discordEnc) { const res = await ctx.notifier.discord(decryptJson(ctx.ring, r.discordEnc).url, offerPayload(offer)); tr.mark('discord', { ok: !!res?.ok }); }
  });
}

// A plain text note (for example "your bot was switched Off"). Never throws.
export async function notifyText(ctx, userId, text) {
  const r = await row(ctx.store, userId);
  if (!r) return;
  const clean = String(text).slice(0, 1500);
  if (r.telegramChatId) await ctx.notifier.telegram(r.telegramChatId, clean.replace(/[<>&]/g, ''));
  if (r.discordEnc) await ctx.notifier.discord(decryptJson(ctx.ring, r.discordEnc).url, { username: 'Autorado', allowed_mentions: { parse: [] }, content: clean });
}

// Small helpers for the Chat tab: time labels, day grouping, initials.
const DAY = 86400000;
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

// Time shown on the conversation list: clock today, "Yesterday", weekday this week, otherwise a short date.
export function listTime(ts, now = Date.now()) {
  const diff = startOfDay(now) - startOfDay(ts);
  if (diff <= 0) return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (diff === DAY) return 'Yesterday';
  if (diff < 7 * DAY) return new Date(ts).toLocaleDateString([], { weekday: 'short' });
  return new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export const clock = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// Label of a date separator inside a conversation.
export function dayLabel(ts, now = Date.now()) {
  const diff = startOfDay(now) - startOfDay(ts);
  if (diff <= 0) return 'Today';
  if (diff === DAY) return 'Yesterday';
  return new Date(ts).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
}

// Messages in order with a separator item before the first message of each day, and a flag for "same sender as the one above".
export function withSeparators(messages) {
  const out = [];
  let lastDay = null; let prev = null;
  for (const m of messages) {
    const day = startOfDay(m.createdAt);
    if (day !== lastDay) { out.push({ kind: 'day', key: `d${day}`, ts: m.createdAt }); lastDay = day; prev = null; }
    out.push({ kind: 'msg', key: m.id, m, grouped: !!prev && prev.sender === m.sender && prev.type === m.type && m.createdAt - prev.createdAt < 5 * 60000 });
    prev = m;
  }
  return out;
}

export const initials = (name = '') => name.replace(/[^A-Za-z0-9 _]/g, '').split(/[ _]+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';

// Steady colour per name for avatars without a picture.
const HUES = ['#f5b63a', '#0a0a0a', '#15803d', '#1d4ed8', '#9333ea', '#b3261e', '#0e7490'];
export const avatarColor = (name = '') => HUES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];

export const fileSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// Which list a conversation belongs to. The real field values are not known yet, so this is a tolerant guess (edit the patterns here):
//  boosting    = has a boosting request / offer / request state field
//  support     = any custom field name or value, or the subject, says support / ticket / dispute
//  prepurchase = says pre-purchase / inquiry, or it is not boosting/support and has no order field
export function kindOf(c) {
  const custom = c.custom || {};
  const keys = Object.keys(custom);
  if (keys.some((k) => /^(boostingRequestId|offerId|requestState|boostingOfferId)$/i.test(k) && custom[k])) return 'boosting';
  const words = `${c.subject || ''} ${keys.join(' ')} ${Object.values(custom).join(' ')}`;
  if (/support|ticket|dispute|help.?desk/i.test(words)) return 'support';
  if (/pre.?purchase|inquiry|enquiry/i.test(words)) return 'prepurchase';
  return keys.some((k) => /order/i.test(k) && custom[k]) ? 'order' : 'prepurchase';
}
export const KIND_FILTERS = [['all', 'All'], ['boosting', 'Boosting orders'], ['support', 'Support'], ['prepurchase', 'Pre-purchase']];

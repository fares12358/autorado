// MOCK DATA for the design preview only. Step 2 replaces this with the real TalkJS conversations.
// Field names follow the real ones: id, subject, photoUrl, isUnread, unreadMessageCount, lastMessageAt, lastMessage, custom, access.
const M = 60000; const H = 60 * M; const D = 24 * H;
const now = Date.now();
const mk = (id, cid, sender, ago, plaintext, type = 'UserMessage') => ({ id: `${cid}-${id}`, type, sender, createdAt: now - ago, plaintext });

export const ME = 'me';

const threads = [
  { id: 'c1', name: 'nova_77', subject: 'LoL · Rank Boost · Gold I → Platinum II', state: 'OfferAccepted', unread: 2, access: 'ReadWrite', msgs: [
    ['sys', 2 * D + 3 * H, 'Offer sent: 20 USD · 1 day'],
    ['me', 2 * D + 3 * H - M, 'Hi! Thanks for your request. I can start today, solo queue only, no duo.'],
    ['nova', 2 * D + H, 'Sounds good, when can you start?'],
    ['me', 2 * D + 50 * M, 'Right away once the order is paid. I will message you when I am done with the first games.'],
    ['sys', 2 * D + 40 * M, 'The buyer accepted your offer.'],
    ['nova', D + 5 * H, 'Just paid. Login details are in the order.'],
    ['me', D + 4 * H, 'Got it, starting now.'],
    ['me', 6 * H, 'Update: Gold I, 2 wins so far, 0 losses.'],
    ['nova', 40 * M, 'Nice! How many games are left?'],
    ['nova', 12 * M, 'Also please stay offline during school hours (8–15 CET) 🙏'],
  ] },
  { id: 'c2', name: 'Kyle_Hunter', subject: 'LoL · Net Wins · 5 wins · EUW', state: 'OfferSent', unread: 0, access: 'ReadWrite', msgs: [
    ['sys', 5 * H, 'Offer sent: 12 USD · 6 hours'],
    ['me', 5 * H - M, 'Hi! if you want an offer DM me.'],
    ['kyle', 3 * H, 'ok do you play on my account or duo?'],
    ['me', 2 * H + 30 * M, 'Account play, I keep it safe with a VPN from your region.'],
    ['kyle', 2 * H, 'perfect thx'],
  ] },
  { id: 'c3', name: 'Mira.Valorant', subject: 'Valorant · Rank Boost · Silver 2 → Gold 1', state: 'OfferSent', unread: 5, access: 'ReadWrite', msgs: [
    ['mira', D + 2 * H, 'Hello, is the price final?'],
    ['me', D + H, 'Yes, 18 USD final, delivery in 2 days.'],
    ['mira', 3 * H, 'can you do it in one day?'],
    ['mira', 2 * H, 'I need it before the weekend'],
    ['mira', 90 * M, '???'],
    ['mira', 70 * M, 'hello?'],
    ['mira', 55 * M, 'ok I will look for someone else then'],
  ] },
  { id: 'c4', name: 'Tomasz_K', subject: 'WoW · Power Leveling · 70 → 80', state: 'Completed', unread: 0, access: 'Read', msgs: [
    ['me', 6 * D, 'Done! Your character is level 80. Please confirm the order.'],
    ['tom', 6 * D - H, 'Confirmed, thank you very much 👍'],
    ['sys', 6 * D - 2 * H, 'The order is completed.'],
  ] },
  { id: 'c5', name: 'Aiko_San', subject: 'LoL · Custom · Emerald ranked games', state: 'Declined', unread: 0, access: 'Read', msgs: [
    ['aiko', 4 * D, 'Sorry, I found a cheaper offer.'],
    ['me', 4 * D - H, 'No problem, good luck with your climb!'],
  ] },
  { id: 'c6', name: 'DarkWolf99', subject: 'Diablo 4 · Power Leveling · 1 → 60', state: 'OfferSent', unread: 0, access: 'ReadWrite', msgs: [
    ['sys', 3 * D, 'Offer sent: 35 USD · 2 days'],
    ['me', 3 * D - M, 'Hi! if you want an offer DM me.'],
  ] },
  { id: 'c7', name: 'Sofia_R', subject: 'Valorant · Net Wins · 3 wins', state: 'OfferAccepted', unread: 0, access: 'ReadWrite', msgs: [
    ['sofia', 9 * D, 'Thanks, all done.'],
    ['me', 9 * D - H, 'You are welcome!'],
  ] },
  { id: 'c8', name: 'Liam.O', subject: 'LoL · Rank Boost · Bronze IV → Silver IV', state: 'OfferSent', unread: 1, access: 'ReadWrite', msgs: [
    ['liam', 20 * D, 'Hi, can you start tonight?'],
  ] },
];

// Enough older messages on one thread to show "Load older messages".
const older = (cid, buyer) => Array.from({ length: 6 }, (_, i) => mk(`old${i}`, cid, i % 2 ? 'me' : buyer, 12 * D - i * 40 * M, ['Hello!', 'Hi, how can I help?', 'I would like a quick boost.', 'Sure, which rank are you now?', 'Gold 4, want Gold 1.', 'Doable, sending you an offer.'][i])).reverse();

export const MOCK_CONVERSATIONS = threads.map((t) => {
  const key = t.name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 4);
  const msgs = t.msgs.map((l, i) => {
    const who = l[0] === 'me' ? 'me' : l[0] === 'sys' ? null : t.name;
    return mk(i, t.id, who, l[1], l[2], l[0] === 'sys' ? 'SystemMessage' : 'UserMessage');
  }).sort((a, b) => a.createdAt - b.createdAt);
  const last = msgs[msgs.length - 1];
  return {
    id: t.id, subject: t.subject, photoUrl: null, access: t.access, isUnread: t.unread > 0, unreadMessageCount: t.unread,
    buyer: t.name, lastMessageAt: last.createdAt, lastMessage: last, custom: { requestState: t.state, boostingRequestId: `req_${key}`, offerId: `off_${key}` },
    messages: t.id === 'c1' ? [...older('c1', t.name), ...msgs] : msgs, hasOlder: t.id === 'c1',
  };
}).sort((a, b) => b.lastMessageAt - a.lastMessageAt);

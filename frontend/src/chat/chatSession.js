// The live chat connection, VIEW ONLY. It only reads: it lists conversations and subscribes to messages.
// It never sends, never marks anything as read, never sets "typing". (Those calls are simply not used here.)
// The browser talks to TalkJS directly with the chat token our backend fetched from Eldorado with the seller keys.
import { api } from '../api/client.js';

const REFRESH_BEFORE_MS = 10 * 60_000; // ask for a new token 10 minutes before the old one ends (it lives about an hour)

// Reads the custom fields for a buyer name, in case Eldorado puts one there.
const NAME_KEYS = [/buyer.*name/i, /buyer.*user/i, /counterpart.*name/i, /^buyer$/i];
const customName = (custom = {}) => { for (const re of NAME_KEYS) { const k = Object.keys(custom).find((x) => re.test(x)); if (k && custom[k]) return custom[k]; } return null; };

// Text for a message: the plain text, else a short word for what it carries (picture, file).
export function textOfMessage(m) {
  if (m.plaintext) return m.plaintext;
  const kinds = (m.content || []).map((b) => b.type);
  if (kinds.includes('file')) {
    const f = m.content.find((b) => b.type === 'file');
    return /image/i.test(f.subtype || f.mimeType || '') || /\.(png|jpe?g|gif|webp)$/i.test(f.url || f.filename || '') ? 'Picture' : 'File';
  }
  return kinds.includes('location') ? 'Location' : 'Message';
}

// Pictures and files of a message (TalkJS "file" blocks). subtype "image" = picture.
export const attachmentsOf = (m) => (m.content || []).filter((b) => b.type === 'file' && b.url).map((b) => ({
  kind: b.subtype === 'image' ? 'image' : 'file', url: b.url, filename: b.filename || 'file', size: b.size || 0, width: b.width, height: b.height,
}));

export function mapMessage(m, meId) {
  const attachments = attachmentsOf(m);
  // For a picture TalkJS sets the plain text to the file name: show the text only when the person wrote something else.
  const typed = m.plaintext && !attachments.some((a) => a.filename === m.plaintext.trim()) ? m.plaintext : '';
  return { id: m.id, type: m.type, sender: m.sender ? (m.sender.id === meId ? 'me' : m.sender.id) : null, senderName: m.sender?.name || null, createdAt: m.createdAt, plaintext: textOfMessage(m), text: attachments.length ? typed : m.plaintext, attachments };
}

export function mapConversation(c, meId, names, photos = new Map()) {
  const last = c.lastMessage;
  const fromLast = last?.sender && last.sender.id !== meId ? last.sender.name : null;
  const buyer = names.get(c.id) || customName(c.custom) || fromLast || c.subject || 'Conversation';
  if (fromLast) names.set(c.id, fromLast);
  if (last?.sender && last.sender.id !== meId && last.sender.photoUrl) photos.set(c.id, last.sender.photoUrl);
  return {
    id: c.id, subject: c.subject || '', photoUrl: photos.get(c.id) || c.photoUrl || null, access: c.access, isUnread: c.isUnread, unreadMessageCount: c.unreadMessageCount,
    buyer, lastMessageAt: last?.createdAt || c.joinedAt || c.createdAt, lastMessage: last ? mapMessage(last, meId) : null, custom: c.custom || {},
  };
}

const imageSize = (file) => new Promise((resolve) => {
  const url = URL.createObjectURL(file); const img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); resolve({ width: img.naturalWidth, height: img.naturalHeight }); };
  img.onerror = () => { URL.revokeObjectURL(url); resolve({}); };
  img.src = url;
});

// Opens the session. Returns a handle with close(), openConversation(id, onMessages), and list loading. `talk` is the @talkjs/core module.
export async function openChat(talk, { onConversations, onStatus }) {
  const { data: info } = await api.get('/api/me/chat/token');
  const session = talk.getTalkSession({ appId: info.appId, userId: info.userId });
  const meId = info.userId;
  const names = new Map(); const photos = new Map(); // buyer name and profile picture per conversation
  let closed = false; let timer = null; let raw = []; let loadedAll = false;

  session.setToken(info.token);
  const scheduleRefresh = (expiresAt) => {
    clearTimeout(timer);
    timer = setTimeout(refresh, Math.max(30_000, expiresAt - Date.now() - REFRESH_BEFORE_MS));
  };
  async function refresh() {
    if (closed) return;
    try { const { data } = await api.get('/api/me/chat/token'); session.setToken(data.token); scheduleRefresh(data.expiresAt); }
    catch { if (!closed) timer = setTimeout(refresh, 60_000); } // try again in a minute; the old token keeps working until it ends
  }
  session.onNeedToken = refresh;
  scheduleRefresh(info.expiresAt);
  const errSub = session.onError?.((e) => { if (!closed) onStatus?.('error', e?.message || 'The chat connection stopped.'); });

  // Conversations whose buyer we do not know yet (no subject, no message from the buyer): read the participants once, take the other person.
  const asked = new Set();
  const learnName = (id) => {
    if (asked.has(id) || names.has(id)) return;
    asked.add(id);
    const sub = session.conversation(id).subscribeParticipants((snap) => {
      if (snap === null) { sub.unsubscribe(); return; }
      const other = snap.find((p) => p.user.id !== meId)?.user;
      if (other?.photoUrl) photos.set(id, other.photoUrl);
      if (other?.name) { names.set(id, other.name); push(); } else if (other?.photoUrl) push();
      sub.unsubscribe();
    });
  };
  const push = () => {
    const list = raw.map((c) => mapConversation(c, meId, names, photos));
    onConversations(list, loadedAll);
    raw.forEach((c) => { if (!names.has(c.id)) learnName(c.id); });
  };
  const listSub = session.subscribeConversations((snap, all) => { raw = snap; loadedAll = all; push(); });
  listSub.terminated?.then((s) => { if (!closed && s?.type === 'error') onStatus?.('error', s.error?.message || 'The chat list stopped.'); });
  await listSub.connected;

  let msgSub = null;
  return {
    meId,
    // Sends a text message in a conversation the seller may write in. Rejects with the TalkJS error (for example UNAUTHORIZED_TO_WRITE).
    async sendText(id, text) { await session.conversation(id).send({ text }); },
    // Uploads a picture to TalkJS, then sends it as a file message (the same two steps the boost bot uses for its chat picture).
    async sendImage(id, file) {
      const dims = await imageSize(file);
      const fileToken = await session.uploadImage(file, { filename: file.name || 'picture.png', ...dims });
      await session.conversation(id).send({ content: [{ type: 'file', fileToken }] });
    },
    loadMoreConversations: () => listSub.loadMore(20),
    // Subscribes to one conversation's messages (read only). onMessages(list, loadedAll).
    openConversation(id, onMessages) {
      try { msgSub?.unsubscribe(); } catch { /* ignore */ }
      const sub = session.conversation(id).subscribeMessages((snap, all) => {
        if (snap === null) return onMessages([], true);
        // TalkJS gives the newest message FIRST; the screen wants the oldest first and the newest at the bottom.
        const list = snap.slice().reverse().map((m) => mapMessage(m, meId));
        const other = snap.find((m) => m.sender && m.sender.id !== meId)?.sender;
        if (other && (names.get(id) !== other.name || (other.photoUrl && photos.get(id) !== other.photoUrl))) { names.set(id, other.name); if (other.photoUrl) photos.set(id, other.photoUrl); push(); }
        onMessages(list, all);
      });
      msgSub = sub;
      return { loadMore: () => sub.loadMore(30), close: () => { try { sub.unsubscribe(); } catch { /* ignore */ } } };
    },
    close() {
      closed = true; clearTimeout(timer);
      try { msgSub?.unsubscribe(); } catch { /* ignore */ }
      try { listSub.unsubscribe(); } catch { /* ignore */ }
      try { errSub?.unsubscribe?.(); } catch { /* ignore */ }
    },
  };
}

// Sends a chat message (and an optional picture) to a buyer through TalkJS from Node, with the chat token Eldorado gives
// the seller. Verified by fares on a real account: text from Node arrives in the Eldorado chat.
// Not verified live: the picture (uploadImage then a file block). If the picture fails, the text is already sent.
import { EldoradoError } from './client.js';

const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} timed out after ${ms / 1000} s`)), ms))]);

// The chat token is a JWT: issuer = TalkJS app id, subject = the seller's chat user id.
export function chatIdentity(token) {
  try {
    const c = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
    const appId = c.iss || c.tid || c.appId, userId = c.sub || c.userId;
    return appId && userId ? { appId, userId } : null;
  } catch { return null; }
}

let polyfilled = false;
export async function loadTalk() {
  const core = await import('@talkjs/core');
  if (!polyfilled && typeof WebSocket === 'undefined') {
    const ws = await import('ws');
    core.registerPolyfills({ WebSocket: ws.default || ws.WebSocket });
  }
  polyfilled = true;
  return core;
}

// talk = the @talkjs/core module (tests pass a fake). Returns { sent, confirmed, imageSent, steps }.
export async function sendChat(talk, { token, conversationId, text, image }) {
  const who = chatIdentity(token);
  if (!who) throw new Error('The chat token has no app id or user id');
  const steps = [];
  const t0 = Date.now();
  const mark = (l) => steps.push(`${l} (+${Date.now() - t0} ms)`);
  const session = talk.getTalkSession({ appId: who.appId, userId: who.userId });
  try {
    if (typeof session.setToken === 'function') session.setToken(token);
    const ref = session.conversation(conversationId);
    const snap = await withTimeout(new Promise((resolve) => {
      let sub;
      const fin = (v) => { try { sub?.unsubscribe?.(); } catch { /* ignore */ } resolve(v); };
      sub = ref.subscribe((s) => fin(s || { notParticipant: true }));
    }), 15000, 'reading the conversation');
    mark('conversation read');
    if (snap.notParticipant) throw new Error('You are not a participant of this conversation');
    if (snap.access !== 'ReadWrite') throw new Error(`The chat is not writable for you (access: ${snap.access || 'unknown'})`);
    if (text) {
      await withTimeout(Promise.resolve(ref.send(text)), 20000, 'chat send');
      mark('text sent');
    }
    let imageSent = false;
    if (image) {
      try {
        const blob = new Blob([image.bytes], { type: image.mime });
        const ext = image.mime === 'image/png' ? 'png' : image.mime === 'image/webp' ? 'webp' : 'jpg';
        const fileToken = await withTimeout(session.uploadImage(blob, { filename: `picture.${ext}` }), 30000, 'picture upload');
        await withTimeout(Promise.resolve(ref.send({ content: [{ type: 'file', fileToken }] })), 20000, 'picture send');
        imageSent = true;
        mark('picture sent');
      } catch (e) {
        steps.push(`picture failed: ${String(e?.message || e).slice(0, 160)}`);
        if (!text) throw e;
      }
    }
    return { sent: true, imageSent, steps };
  } finally {
    try { await session.destroy?.(); } catch { /* ignore */ }
  }
}

export { EldoradoError };

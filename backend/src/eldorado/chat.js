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

// One TalkJS session per account, kept open while the same chat token is valid (about an hour). Opening a session is the slow part of the
// first message; a warm one only has to read the conversation and send. A failed send drops the session, the next one opens a fresh one.
export function createChatPool(talk) {
  const pool = new Map(); // key -> { token, session, sub }
  const close = async (e) => { try { e.sub?.unsubscribe?.(); } catch { /* ignore */ } try { await e.session?.destroy?.(); } catch { /* ignore */ } };
  function get(key, token) {
    const hit = pool.get(key);
    if (hit && hit.token === token) return hit.session;
    if (hit) close(hit);
    const who = chatIdentity(token);
    if (!who) throw new Error('The chat token has no app id or user id');
    const session = talk.getTalkSession({ appId: who.appId, userId: who.userId });
    if (typeof session.setToken === 'function') session.setToken(token);
    const entry = { token, session, sub: null };
    pool.set(key, entry);
    return session;
  }
  // Opens the connection before the first message (fire and forget; a problem here is met again, and reported, by the real send).
  function warm(key, token) {
    try {
      const session = get(key, token), e = pool.get(key);
      if (!e.sub && session.currentUser && typeof session.currentUser.subscribe === 'function') e.sub = session.currentUser.subscribe(() => {});
      return true;
    } catch { return false; }
  }
  async function drop(key) { const e = pool.get(key); pool.delete(key); if (e) await close(e); }
  async function closeAll() { for (const k of [...pool.keys()]) await drop(k); }
  return { get, warm, drop, closeAll, has: (key, token) => pool.get(key)?.token === token };
}

// talk = the @talkjs/core module (tests pass a fake). With `pool` + `key` the session is reused. Returns { sent, confirmed, imageSent, steps }.
// A failure carries `step` (where it stopped) so the log can say it.
export async function sendChat(talk, { token, conversationId, text, image, pool, key }) {
  const who = chatIdentity(token);
  if (!who) throw Object.assign(new Error('The chat token has no app id or user id'), { step: 'chat token' });
  const steps = [];
  const t0 = Date.now();
  const mark = (l) => steps.push(`${l} (+${Date.now() - t0} ms)`);
  let step = 'open TalkJS';
  const warmSession = !!(pool && pool.has(key, token));
  const session = pool ? pool.get(key, token) : (() => { const x = talk.getTalkSession({ appId: who.appId, userId: who.userId }); if (typeof x.setToken === 'function') x.setToken(token); return x; })();
  if (pool) steps.push(warmSession ? 'session warm' : 'session new');
  let failed = false;
  try {
    // the picture is uploaded at the same time as the conversation is read, so it is ready when the text is out
    let upload = null;
    if (image) {
      const blob = new Blob([image.bytes], { type: image.mime });
      const ext = image.mime === 'image/png' ? 'png' : image.mime === 'image/webp' ? 'webp' : 'jpg';
      upload = withTimeout(session.uploadImage(blob, { filename: `picture.${ext}` }), 30000, 'picture upload').then((t) => ({ t }), (e) => ({ e }));
    }
    step = 'read the conversation';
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
      step = 'send the text';
      await withTimeout(Promise.resolve(ref.send(text)), 20000, 'chat send');
      mark('text sent');
    }
    let imageSent = false;
    if (upload) {
      step = 'send the picture';
      try {
        const up = await upload;
        if (up.e) throw up.e;
        await withTimeout(Promise.resolve(ref.send({ content: [{ type: 'file', fileToken: up.t }] })), 20000, 'picture send');
        imageSent = true;
        mark('picture sent');
      } catch (e) {
        steps.push(`picture failed: ${String(e?.message || e).slice(0, 160)}`);
        if (!text) throw e;
      }
    }
    return { sent: true, imageSent, steps };
  } catch (e) {
    failed = true;
    if (e && typeof e === 'object' && !e.step) e.step = step;
    throw e;
  } finally {
    if (!pool) { try { await session.destroy?.(); } catch { /* ignore */ } }
    else if (failed) await pool.drop(key);
  }
}

export { EldoradoError };

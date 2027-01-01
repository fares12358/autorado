// Reads the seller's store name from Eldorado with the user's own client id and secret.
//   off  : refuses (default).
//   fake : dev only, store name = "store-<clientId>". A client id starting with "bad" fails like a wrong key.
//   real : token call, then GET /api/users/me with the Bearer token: its `username` is the store name
//          (verified by fares on a real account, 2026-12-30; the token itself carries no name).
//          A name claim inside the token is only a fallback in case that call ever changes.
import { HttpError } from '../lib/http.js';
import { createEldoradoClient, EldoradoError } from './client.js';

const NAME_CLAIMS = ['username', 'user_name', 'userName', 'preferred_username', 'unique_name', 'sellerName', 'displayName', 'name'];

// The access token is a JWT. Its payload is readable without a key (we do not need to verify it: we just got it from Eldorado).
export function claimsOf(token) {
  try {
    return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}
const clean = (v) => (typeof v === 'string' && v.trim() && !v.includes('@') ? v.trim() : null);
export const storeNameFromClaims = (claims) => (claims ? NAME_CLAIMS.map((k) => clean(claims[k])).find(Boolean) || null : null);
export const storeNameFromProfile = (json) => (json ? ['username', 'userName', 'name'].map((k) => clean(json[k])).find(Boolean) || null : null);

function mapError(e) {
  if (!(e instanceof EldoradoError)) return e;
  if (e.kind === 'rejected') return new HttpError(401, 'eldorado_rejected', 'Eldorado did not accept these keys');
  if (e.kind === 'rate_limit') return new HttpError(429, 'eldorado_busy', 'Eldorado asked us to slow down, try again in a minute');
  return new HttpError(502, 'eldorado_unreachable', 'Could not reach Eldorado, try again later');
}

// Games the account is already subscribed to, plus games of its recent boosting requests (the same two reads the extension used).
export function gamesFrom(subs, received) {
  const found = {};
  const add = (id, name, catId, catName, subscribed) => {
    id = String(id);
    const g = found[id] || (found[id] = { id, name: '', categories: {}, subscribed: false });
    if (name && !g.name) g.name = String(name);
    if (catId != null) g.categories[String(catId)] = String(catName || g.categories[String(catId)] || `Category ${catId}`);
    if (subscribed) g.subscribed = true;
  };
  if (Array.isArray(subs)) subs.forEach((x) => x && x.gameId != null && add(x.gameId, x.gameName, x.boostingCategoryId, x.boostingCategoryName || x.gameCategoryTitle, !!x.isSubscribed));
  const list = Array.isArray(received) ? received : received?.results || received?.items || [];
  list.forEach((x) => x && x.gameId != null && add(x.gameId, x.gameName, x.boostingCategoryId, x.boostingCategoryTitle, false));
  return Object.values(found).map((g) => ({ ...g, categories: Object.entries(g.categories).map(([id, name]) => ({ id, name })) }));
}

// What the browser needs to open the chat: the chat token plus the ids inside it (TalkJS app id and the seller's chat user id).
function chatInfo(token) {
  const c = claimsOf(token) || {};
  const appId = c.iss || c.tid || c.appId, userId = c.sub || c.userId;
  if (!appId || !userId) throw new HttpError(502, 'chat_token_invalid', 'Eldorado gave a chat token we cannot use');
  return { token, appId: String(appId), userId: String(userId), expiresAt: Number(c.exp) ? Number(c.exp) * 1000 : Date.now() + 30 * 60_000 };
}

export function createEldorado(cfg, { client } = {}) {
  if (cfg.eldoradoMode === 'fake') {
    return {
      async readStoreName({ clientId }) {
        if (clientId.startsWith('bad')) throw new HttpError(401, 'eldorado_rejected', 'Eldorado rejected these keys');
        return `store-${clientId}`;
      },
      async chatToken({ clientId }) {
        if (clientId.startsWith('bad')) throw new HttpError(401, 'eldorado_rejected', 'Eldorado rejected these keys');
        const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
        return chatInfo(`h.${part({ iss: 'fake-app', sub: `chat-${clientId}`, exp: Math.floor(Date.now() / 1000) + 3599 })}.s`);
      },
      async findGames() { return gamesFrom([{ gameId: 17, gameName: 'League of Legends', boostingCategoryId: 5, boostingCategoryName: 'Rank Boost', isSubscribed: true }], []); },
    };
  }
  if (cfg.eldoradoMode === 'real') {
    const api = client || createEldoradoClient({ base: cfg.eldoradoBase });
    return {
      async readStoreName({ clientId, clientSecret }) {
        try {
          const { accessToken } = await api.getToken({ clientId, clientSecret });
          const fromProfile = storeNameFromProfile(await api.get(accessToken, '/api/users/me'));
          return fromProfile || storeNameFromClaims(claimsOf(accessToken));
        } catch (e) {
          throw mapError(e);
        }
      },
      // Read only: GET /api/v1/conversations/me/conversations/auth-token with the seller token.
      async chatToken({ clientId, clientSecret }) {
        try {
          const { accessToken } = await api.getToken({ clientId, clientSecret });
          const r = await api.getChatToken(accessToken);
          if (!r?.token) throw new HttpError(502, 'chat_token_invalid', 'Eldorado gave no chat token');
          return chatInfo(r.token);
        } catch (e) {
          throw mapError(e);
        }
      },
      async findGames({ clientId, clientSecret }) {
        try {
          const { accessToken } = await api.getToken({ clientId, clientSecret });
          const subs = await api.get(accessToken, '/api/boostingOffers/me/boostingSubscriptions').catch((e) => { if (e instanceof EldoradoError && e.kind === 'rate_limit') throw e; return null; });
          const rec = await api.get(accessToken, '/api/boostingOffers/me/boostingRequests/received?pageSize=20&pageDirection=Next&filter=ActiveRequests').catch((e) => { if (e instanceof EldoradoError && e.kind === 'rate_limit') throw e; return null; });
          return gamesFrom(subs, rec);
        } catch (e) {
          throw mapError(e);
        }
      },
    };
  }
  return {
    async readStoreName() {
      throw new HttpError(503, 'eldorado_disabled', 'Eldorado connection is not enabled yet');
    },
    async findGames() {
      throw new HttpError(503, 'eldorado_disabled', 'Eldorado connection is not enabled yet');
    },
    async chatToken() {
      throw new HttpError(503, 'eldorado_disabled', 'Eldorado connection is not enabled yet');
    },
  };
}

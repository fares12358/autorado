// Eldorado Seller API client.
// Reads (used since phase 2) and, since phase 4, the three writes the boost worker needs: send an offer, open the chat,
// get the chat token. Nothing here runs by itself: only the worker calls the writes, and only for a user whose bot is Live.
//
// Rules from the tests we ran: seller token only (Bearer), no cookie, no XSRF header. A 429 is not retried here:
// the caller waits 60 s and the event is reported through onLimit (so it lands in the Limits pages).
import { HttpError } from '../lib/http.js';

export const DEFAULT_BASE = 'https://www.eldorado.gg';

export class EldoradoError extends Error {
  constructor(kind, status, message) {
    super(message);
    this.kind = kind; // rejected | rate_limit | forbidden | blocked | unreachable | bad_answer | http
    this.status = status;
  }
}

// "/api/boostingOffers/boostingRequests/9f2c...-uuid/details?x=1" -> "/api/boostingOffers/boostingRequests/{id}/details"
export function normalizeEndpoint(path) {
  return path
    .split('?')[0]
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, '/{id}')
    .replace(/\/\d{2,}(?=\/|$)/g, '/{n}');
}

const scrub = (s, secrets) => secrets.filter((x) => x && x.length > 5).reduce((o, x) => o.split(x).join('***'), String(s ?? ''));

export function createEldoradoClient({ base = DEFAULT_BASE, fetchImpl = fetch, onLimit, onCall, timeoutMs = 30000 } = {}) {
  const root = base.replace(/\/+$/, '');

  async function send(method, path, { body, token, secrets = [] } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`; // never a cookie, never an XSRF header
    let res;
    try { onCall?.({ endpoint: `${method} ${normalizeEndpoint(path)}` }); } catch { /* counting only */ }
    try {
      res = await fetchImpl(root + path, { method, headers, redirect: 'manual', body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      throw new EldoradoError('unreachable', 0, scrub(e?.message, [token, ...secrets]));
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* html or empty */ }
    const retryAfter = res.headers.get('retry-after');
    const out = { status: res.status, json, retryAfter: retryAfter ? scrub(retryAfter, []) : null };
    if (res.status === 429 || res.status === 403) {
      onLimit?.({ endpoint: `${method} ${normalizeEndpoint(path)}`, status: res.status, retryAfter: out.retryAfter });
      const err = new EldoradoError(res.status === 429 ? 'rate_limit' : 'forbidden', res.status, `Eldorado answered ${res.status}`);
      err.retryAfter = out.retryAfter;
      throw err;
    }
    if (json === null && /^\s*<(!doctype|html)/i.test(text)) throw new EldoradoError('blocked', res.status, 'Eldorado answered with a web page (bot check?)');
    return out;
  }

  // Seller token from the user's client id and secret. Never logged; errors never contain them.
  async function getToken({ clientId, clientSecret }) {
    const r = await send('POST', '/api/authentication/seller/token', { body: { clientId, clientSecret }, secrets: [clientId, clientSecret] });
    if (r.status === 400 || r.status === 401) throw new EldoradoError('rejected', r.status, 'Eldorado rejected these keys');
    if (r.status >= 500) throw new EldoradoError('unreachable', r.status, `Eldorado answered ${r.status}`);
    if (r.status !== 200 || !r.json?.accessToken) throw new EldoradoError('bad_answer', r.status, 'The token answer had no access token');
    return { accessToken: r.json.accessToken, expiresInS: Number(r.json.expiresIn) || 900 };
  }

  async function get(token, path) {
    const r = await send('GET', path, { token });
    if (r.status === 401) throw new EldoradoError('rejected', 401, 'The token was not accepted');
    if (r.status >= 500) throw new EldoradoError('unreachable', r.status, `Eldorado answered ${r.status}`);
    if (r.status >= 400) throw new EldoradoError('http', r.status, `Eldorado answered ${r.status}`);
    return r.json;
  }

  // A write. One try, never retried here: the worker decides. A non-2xx answer becomes an EldoradoError with Eldorado's own words.
  async function post(token, path, body) {
    const r = await send('POST', path, { token, body });
    if (r.status === 401) throw new EldoradoError('rejected', 401, 'The token was not accepted');
    if (r.status >= 400) {
      const detail = scrub(typeof r.json === 'object' && r.json ? (r.json.message || r.json.title || r.json.detail || JSON.stringify(r.json)) : '', [token]).slice(0, 300);
      throw Object.assign(new EldoradoError(r.status >= 500 ? 'unreachable' : 'http', r.status, `Eldorado answered ${r.status}`), { detail });
    }
    return r.json;
  }

  const enc = encodeURIComponent;
  return {
    getToken,
    get,
    // Boost reads, same calls the extension and our tests use.
    listReceivedRequests: (token, { pageSize = 20, filter = 'ActiveRequests', gameId, cursorValue } = {}) =>
      get(token, `/api/boostingOffers/me/boostingRequests/received?pageSize=${pageSize}&pageDirection=Next&filter=${enc(filter)}${gameId != null ? `&gameId=${enc(gameId)}` : ''}${cursorValue ? `&cursorValue=${enc(cursorValue)}` : ''}`),
    getRequest: (token, id) => get(token, `/api/boostingOffers/boostingRequests/${enc(id)}`),
    // Writes (worker only)
    createOffer: (token, details) => post(token, '/api/boostingOffers', { details }),
    createConversation: (token, id) => post(token, `/api/boostingOffers/boostingRequests/${enc(id)}/createConversationForSeller`),
    getChatToken: (token) => get(token, '/api/v1/conversations/me/conversations/auth-token'),
    getRequestDetails: (token, id) => get(token, `/api/boostingOffers/boostingRequests/${enc(id)}/details`),
  };
}

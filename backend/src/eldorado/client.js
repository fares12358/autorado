// Eldorado Seller API client (phase 2: READ ONLY).
// The only POST is the token call. There is deliberately no method that creates an offer, opens a chat or changes
// anything: those arrive in phase 4 with the worker, and only after fares says so.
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

export function createEldoradoClient({ base = DEFAULT_BASE, fetchImpl = fetch, onLimit, timeoutMs = 30000 } = {}) {
  const root = base.replace(/\/+$/, '');

  async function send(method, path, { body, token, secrets = [] } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`; // never a cookie, never an XSRF header
    let res;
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
      throw new EldoradoError(res.status === 429 ? 'rate_limit' : 'forbidden', res.status, `Eldorado answered ${res.status}`);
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

  const enc = encodeURIComponent;
  return {
    getToken,
    get,
    // Boost reads, same calls the extension and our tests use.
    listReceivedRequests: (token, { pageSize = 20, filter = 'ActiveRequests', gameId, cursorValue } = {}) =>
      get(token, `/api/boostingOffers/me/boostingRequests/received?pageSize=${pageSize}&pageDirection=Next&filter=${enc(filter)}${gameId != null ? `&gameId=${enc(gameId)}` : ''}${cursorValue ? `&cursorValue=${enc(cursorValue)}` : ''}`),
    getRequest: (token, id) => get(token, `/api/boostingOffers/boostingRequests/${enc(id)}`),
    getRequestDetails: (token, id) => get(token, `/api/boostingOffers/boostingRequests/${enc(id)}/details`),
  };
}

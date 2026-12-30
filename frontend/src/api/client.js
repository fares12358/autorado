// One axios instance. Cookies carry the login; the custom header is the CSRF guard the backend expects.
import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '',
  withCredentials: true,
  headers: { 'X-Requested-With': 'autorado' },
});

const realmOf = (url = '') => (url.startsWith('/api/admin') ? 'admin' : 'user');
const refreshUrl = (realm) => (realm === 'admin' ? '/api/admin/auth/refresh' : '/api/auth/refresh');
const inflight = {};

// An expired access cookie (401) is renewed once with the refresh cookie, then the call is repeated.
api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const { response, config } = error;
    const url = config?.url || '';
    if (response?.status !== 401 || config._retried || /\/auth\/(login|refresh|logout|register)/.test(url)) throw error;
    const realm = realmOf(url);
    inflight[realm] ??= api.post(refreshUrl(realm)).finally(() => delete inflight[realm]);
    try {
      await inflight[realm];
    } catch {
      throw error;
    }
    return api({ ...config, _retried: true });
  },
);

// Turns an axios error into a short message code the screens can translate later.
export const errorCode = (e) => e?.response?.data?.error || (e?.response ? 'server_error' : 'network_error');

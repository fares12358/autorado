// Builds the login state for one realm ("user" or "admin"). The two areas never share a session.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from '../api/client.js';
import { Spinner } from '../components/ui/Spinner.jsx';

export function makeAuth(realm) {
  const base = realm === 'admin' ? '/api/admin/auth' : '/api/auth';
  const loginPath = realm === 'admin' ? '/admin/login' : '/dashboard/login';
  const Ctx = createContext(null);

  function Provider({ children }) {
    const [account, setAccount] = useState(null);
    const [loading, setLoading] = useState(true);

    const load = useCallback(async () => {
      try {
        const { data } = await api.get(realm === 'admin' ? `${base}/me` : '/api/me');
        setAccount(data[realm]);
      } catch {
        setAccount(null);
      } finally {
        setLoading(false);
      }
    }, []);
    useEffect(() => { load(); }, [load]);

    const value = useMemo(() => ({
      account, loading, reload: load,
      async login(email, password) {
        const { data } = await api.post(`${base}/login`, { email, password });
        setAccount(data[realm]);
      },
      async verifyRegistration(email, code) {
        const { data } = await api.post(`${base}/register/verify`, { email, code });
        setAccount(data.user);
      },
      async logout() {
        await api.post(`${base}/logout`).catch(() => {});
        setAccount(null);
      },
    }), [account, loading, load]);
    return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
  }

  const useAuth = () => useContext(Ctx);

  function Require({ children }) {
    const { account, loading } = useAuth();
    const loc = useLocation();
    if (loading) return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
    if (!account) return <Navigate to={loginPath} replace state={{ from: loc.pathname }} />;
    return children;
  }

  return { Provider, useAuth, Require, loginPath };
}

export const userAuth = makeAuth('user');
export const adminAuth = makeAuth('admin');

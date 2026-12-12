import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api } from './lib.js';

/** Signed-in user, loaded once from /api/auth/me. */
const AuthContext = createContext({ user: null, loading: true, refresh: async () => {}, signOut: async () => {} });

export function AuthProvider({ children }) {
  const [state, setState] = useState({ user: null, loading: true });
  const refresh = useCallback(async () => {
    try {
      const { user } = await api('/auth/me');
      setState({ user, loading: false });
      return user;
    } catch {
      setState({ user: null, loading: false });
      return null;
    }
  }, []);
  const signOut = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setState({ user: null, loading: false });
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  return <AuthContext.Provider value={{ ...state, refresh, signOut }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

export const ROLE_LABEL = { superadmin: 'Super admin', client: 'Client', senior: 'Senior dev', junior: 'Junior dev' };

/** Where each role lands after signing in. */
export function homeFor(user) {
  if (!user) return '/login';
  if (user.role === 'senior' || user.role === 'junior') return `/app/reviewers/${user.reviewerId}`;
  return '/app';
}

/** Gate a page to signed-in users with one of `roles`; others go to their own home or the login page. */
export function RequireRole({ roles, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="grid min-h-screen place-items-center text-sm text-ink/50">Loading…</div>;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user)} replace />;
  return children;
}

/**
 * Sign-in state for the whole app.
 *
 * signIn() calls POST /auth/login and keeps the returned token; every API request then
 * sends it. On reload the token is checked with GET /me. Any 401 from the API signs the
 * admin out, so an expired session lands back on the sign-in page.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useSWRConfig } from 'swr';
import { apiFetch, setUnauthorizedHandler } from '../api/client';
import { ENDPOINTS } from '../api/endpoints';
import { useMe } from '../api/hooks';
import { clearToken, getToken, saveToken } from '../api/session';
import type { AuthProviderProps, AuthStatus, AuthValue, LoginRequest, LoginResponse } from '../types';

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: AuthProviderProps) {
  const { mutate } = useSWRConfig();
  const [token, setToken] = useState<string | null>(getToken);
  const me = useMe(token !== null);

  const signOut = useCallback(() => {
    clearToken();
    setToken(null);
    // Drop every cached response so the next admin never sees the previous one's data.
    void mutate(() => true, undefined, { revalidate: false });
  }, [mutate]);

  useEffect(() => {
    setUnauthorizedHandler(signOut);
  }, [signOut]);

  const signIn = useCallback(
    async (credentials: LoginRequest) => {
      const { token: newToken, user } = await apiFetch<LoginResponse>(ENDPOINTS.login, {
        method: 'POST',
        body: credentials,
      });
      saveToken(newToken);
      await mutate(ENDPOINTS.me, user, { revalidate: false });
      setToken(newToken);
    },
    [mutate],
  );

  const value = useMemo<AuthValue>(() => {
    const user = token ? me.data ?? null : null;
    let status: AuthStatus = 'signed-out';
    if (token && user) status = 'signed-in';
    else if (token && me.error) status = 'error';
    else if (token) status = 'checking';
    const error = status === 'error' ? (me.error as Error).message : null;
    return { status, user, signIn, signOut, error, retry: () => void me.mutate() };
  }, [token, me, signIn, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>.');
  return value;
}

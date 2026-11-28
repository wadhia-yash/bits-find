import type { ReactNode } from 'react';
import type { AdminUser, LoginRequest } from './api';

/** 'error': there is a token but the server couldn't be reached to check it. */
export type AuthStatus = 'checking' | 'signed-in' | 'signed-out' | 'error';

/** What useAuth() gives every component. */
export interface AuthValue {
  status: AuthStatus;
  user: AdminUser | null;
  signIn: (credentials: LoginRequest) => Promise<void>;
  signOut: () => void;
  /** Why the session check failed, when status is 'error'. */
  error: string | null;
  /** Try the session check again. */
  retry: () => void;
}

export interface AuthProviderProps {
  children: ReactNode;
}

export interface RequireAuthProps {
  children: ReactNode;
}

/** Router state passed to /login: where to go back to after signing in. */
export interface LoginLocationState {
  from?: string;
}

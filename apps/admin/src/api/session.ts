/**
 * Keeps the sign-in token between page reloads.
 * Browser storage can be missing or blocked, so every access is wrapped; if it fails
 * the admin simply has to sign in again after a reload.
 */

import { TOKEN_STORAGE_KEY as TOKEN_KEY } from '../constants';

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Storage blocked: the session lasts until the tab is reloaded.
  }
}

export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing stored, nothing to clear.
  }
}

/**
 * REST client for the BTS Find API.
 *
 * Switched on by `expo.extra.apiBaseUrl` in app.json. Firebase still owns
 * sign-in: every request carries the signed-in user's ID token, and the server
 * verifies it and applies the same campus / ownership rules Firestore does today.
 *
 * Same shape as firebase/repo.ts so backend.ts can route to either one.
 */

import Constants from 'expo-constants';

import { CampusAlert, CampusId, Handover, Item, Match, User } from '../types';
import { firebaseAuth, firebaseEnabled } from './firebase/config';

function readBaseUrl(): string | null {
  const raw = (Constants.expoConfig?.extra as Record<string, unknown> | undefined)?.apiBaseUrl;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  return raw.trim().replace(/\/+$/, '');
}

const baseUrl = readBaseUrl();

/** The token comes from Firebase Auth, so the API needs both configured. */
export const apiEnabled = baseUrl !== null && firebaseEnabled;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function authHeader(): Promise<Record<string, string>> {
  const user = firebaseAuth().currentUser;
  if (!user) return {};
  return { Authorization: `Bearer ${await user.getIdToken()}` };
}

async function request<T>(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: unknown,
): Promise<T> {
  if (!baseUrl) throw new Error('apiBaseUrl is not set in app.json.');

  const isForm = body instanceof FormData;
  const headers: Record<string, string> = { Accept: 'application/json', ...(await authHeader()) };
  // Let fetch set the multipart boundary itself.
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });

  if (!res.ok) {
    let message = `Request failed (${res.status}).`;
    try {
      const data = (await res.json()) as { error?: string; message?: string };
      message = data.error ?? data.message ?? message;
    } catch {
      // Not JSON — keep the generic message.
    }
    throw new ApiError(message, res.status);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/* ------------------------------------------------------------------ items */

export const items = {
  byCampus(campusId: CampusId): Promise<Item[]> {
    return request('GET', `/campuses/${campusId}/items`);
  },

  async byId(id: string, campusId: CampusId): Promise<Item | undefined> {
    try {
      const item = await request<Item>('GET', `/items/${id}`);
      return item.campusId === campusId ? item : undefined;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return undefined;
      throw e;
    }
  },

  create(input: Omit<Item, 'id' | 'createdAt' | 'expiresAt' | 'status'>): Promise<Item> {
    return request('POST', '/items', input);
  },

  /** The server checks ownership against the token, so no actorId here. */
  update(id: string, patch: Partial<Item>): Promise<void> {
    return request('PATCH', `/items/${id}`, patch);
  },
};

/* ---------------------------------------------------------------- matches */

export const matches = {
  /** Matches on the caller's own requests plus the ones they sent as a finder. */
  forUser(): Promise<Match[]> {
    return request('GET', '/me/matches');
  },

  create(input: Omit<Match, 'id' | 'createdAt' | 'status'>): Promise<Match> {
    return request('POST', `/items/${input.itemId}/matches`, input);
  },

  update(itemId: string, matchId: string, patch: Partial<Match>): Promise<void> {
    return request('PATCH', `/items/${itemId}/matches/${matchId}`, patch);
  },
};

/* -------------------------------------------------------------- handovers */

export const handovers = {
  /** One round trip for the whole feed instead of a read per item. */
  async forItems(itemIds: string[]): Promise<Handover[]> {
    if (!itemIds.length) return [];
    return request('GET', `/handovers?itemIds=${itemIds.map(encodeURIComponent).join(',')}`);
  },

  forItem(itemId: string): Promise<Handover[]> {
    return request('GET', `/items/${itemId}/handovers`);
  },

  create(input: Omit<Handover, 'id' | 'submittedAt'>): Promise<Handover> {
    return request('POST', '/handovers', input);
  },

  update(id: string, patch: Partial<Handover>): Promise<void> {
    return request('PATCH', `/handovers/${id}`, patch);
  },
};

/* ----------------------------------------------------------------- alerts */

export const alerts = {
  byCampus(campusId: CampusId): Promise<CampusAlert[]> {
    return request('GET', `/campuses/${campusId}/alerts`);
  },

  markAllRead(campusId: CampusId): Promise<void> {
    return request('POST', `/campuses/${campusId}/alerts/read`);
  },
};

/* ------------------------------------------------------------------ users */

export const users = {
  update(uid: string, patch: Partial<User>): Promise<void> {
    // JSON drops undefined, so a cleared phone number has to go as null.
    const body = 'phoneOptional' in patch ? { ...patch, phoneOptional: patch.phoneOptional ?? null } : patch;
    return request('PATCH', `/users/${uid}`, body);
  },
};

/* ---------------------------------------------------------------- storage */

/** Uploads a picked photo and returns a URL every device can render. */
export async function uploadImage(localUri: string, campusId: CampusId): Promise<string> {
  const form = new FormData();
  form.append('campusId', campusId);
  // React Native's FormData takes a { uri, name, type } descriptor rather than a Blob.
  form.append('file', { uri: localUri, name: 'item.jpg', type: 'image/jpeg' } as unknown as Blob);
  const { url } = await request<{ url: string }>('POST', '/uploads/images', form);
  return url;
}

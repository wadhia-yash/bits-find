/**
 * Service account access token for the Google REST APIs (Firestore, Storage,
 * FCM). One token covers all three and lives about an hour, so it is cached
 * per isolate.
 */

import { importPKCS8, SignJWT } from 'jose';

import type { Env } from './env';

const SCOPES = [
  'https://www.googleapis.com/auth/datastore',
  'https://www.googleapis.com/auth/devstorage.read_write',
  'https://www.googleapis.com/auth/firebase.messaging',
].join(' ');

let cached: { token: string; expiresAt: number } | null = null;

async function accessToken(env: Env): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  // `wrangler secret put` keeps the JSON's literal \n escapes.
  const key = await importPKCS8(env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'), 'RS256');
  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: SCOPES })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(env.FIREBASE_CLIENT_EMAIL)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`Token exchange failed (${res.status}): ${await res.text()}`);

  const data = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return cached.token;
}

/** fetch() with the service account's bearer token attached. */
export async function google(env: Env, url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${await accessToken(env)}`);
  return fetch(url, { ...init, headers });
}

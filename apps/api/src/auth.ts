/**
 * Firebase ID token check without firebase-admin, which does not run on Workers.
 * Same checks the Admin SDK makes: RS256 against Google's securetoken keys, with
 * aud = project id and iss = securetoken.google.com/<project id>.
 */

import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

import type { Env } from './env';
import { HttpError } from './http';

// The keys rotate; jose caches them per isolate and refetches on an unknown kid.
const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

/** Same pattern as isBitsAccount() in firestore.rules. */
const BITS_EMAIL = /^.*@.*bits-pilani\.ac\.in$/;

export interface Caller {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export async function verifyCaller(request: Request, env: Env): Promise<Caller> {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) throw new HttpError(401, 'Sign in to continue.');

  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,
      audience: env.FIREBASE_PROJECT_ID,
      algorithms: ['RS256'],
    }));
  } catch {
    throw new HttpError(401, 'Your session has expired. Sign in again.');
  }

  const email = typeof payload.email === 'string' ? payload.email : '';
  if (!payload.sub || !BITS_EMAIL.test(email)) {
    throw new HttpError(403, 'Use your BITS email account.');
  }
  return { uid: payload.sub, email, emailVerified: payload.email_verified === true };
}

/**
 * BTS Find REST API, the server half of apps/mobile/src/services/api.ts.
 *
 * Every request carries a Firebase ID token. The Worker verifies it, then reads
 * and writes the same Firestore collections and Storage bucket the app used
 * directly. Contract: apps/mobile/docs/API.md.
 */

import { verifyCaller } from './auth';
import type { Env } from './env';
import { firestore, type Doc } from './firestore';
import { CORS_HEADERS, error, HttpError, ID_RE, json } from './http';
import * as r from './routes';

type Handler = (ctx: r.Ctx) => Promise<Response>;

const routes: [method: string, pattern: string, handler: Handler][] = [
  ['GET', '/campuses/:campusId/items', r.listItems],
  ['GET', '/items/:id', r.getItem],
  ['POST', '/items', r.createItem],
  ['PATCH', '/items/:id', r.updateItem],
  ['GET', '/me/matches', r.myMatches],
  ['POST', '/items/:itemId/matches', r.createMatch],
  ['PATCH', '/items/:itemId/matches/:matchId', r.updateMatch],
  ['GET', '/handovers', r.listHandovers],
  ['GET', '/items/:itemId/handovers', r.itemHandovers],
  ['POST', '/handovers', r.createHandover],
  ['PATCH', '/handovers/:id', r.updateHandover],
  ['GET', '/campuses/:campusId/alerts', r.listAlerts],
  ['POST', '/campuses/:campusId/alerts/read', r.markAlertsRead],
  ['PATCH', '/users/:uid', r.updateUser],
  ['POST', '/uploads/images', r.uploadImage],
];

/** Params for a matching pattern, or null. Ids are checked here, so no handler is ever fed a path. */
function matchRoute(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split('/');
  const got = path.split('/');
  if (want.length !== got.length) return null;

  const params: Record<string, string> = {};
  for (let i = 0; i < want.length; i++) {
    if (!want[i].startsWith(':')) {
      if (want[i] !== got[i]) return null;
      continue;
    }
    let value: string;
    try {
      value = decodeURIComponent(got[i]);
    } catch {
      return null;
    }
    if (!ID_RE.test(value)) return null;
    params[want[i].slice(1)] = value;
  }
  return params;
}

export default {
  async fetch(request, env, exec): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });

    const url = new URL(request.url);
    // Tolerate an apiBaseUrl that ends in /v1.
    const path = url.pathname.replace(/^\/v1(?=\/|$)/, '').replace(/\/+$/, '') || '/';
    if (path === '/health') return json({ ok: true });

    let handler: Handler | undefined;
    let params: Record<string, string> = {};
    let pathKnown = false;
    for (const [method, pattern, h] of routes) {
      const p = matchRoute(pattern, path);
      if (!p) continue;
      pathKnown = true;
      if (method === request.method) {
        handler = h;
        params = p;
        break;
      }
    }
    if (!handler) return pathKnown ? error('Method not allowed.', 405) : error('Not found.', 404);

    try {
      const caller = await verifyCaller(request, env);
      const db = firestore(env);
      let profile: Promise<Doc> | undefined;
      return await handler({
        request,
        url,
        params,
        env,
        exec,
        db,
        caller,
        profile: () =>
          (profile ??= db.get(`users/${caller.uid}`).then((doc) => {
            if (!doc) throw new HttpError(403, 'Finish setting up your profile first.');
            return doc;
          })),
      });
    } catch (e) {
      if (e instanceof HttpError) return error(e.message, e.status);
      console.error(`${request.method} ${path} failed`, e);
      return error('Something went wrong. Please try again.', 503);
    }
  },

  async scheduled(_controller, env, exec): Promise<void> {
    exec.waitUntil(r.expireStale(env));
  },
} satisfies ExportedHandler<Env>;

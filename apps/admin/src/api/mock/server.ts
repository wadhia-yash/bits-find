/**
 * Mock API: answers the admin panel's requests from the sample data in src/data/mock.ts,
 * the way the real server will. Same paths, same status codes, same `{ error }` bodies,
 * plus a short delay so loading states show up.
 *
 * Endpoints (documented for the backend in apps/admin/README.md):
 *   POST /auth/login                          { email, password } -> { token, user }
 *   GET  /me                                  -> AdminUser
 *   GET  /organizations/:orgId/items          ?branchId= optional -> AdminItem[], newest first
 *   GET  /organizations/:orgId/handovers      ?branchId= optional -> AdminHandover[]
 */

import { mockHandovers, mockItems } from '../../data/mock';
import { MOCK_DELAY_MS, MOCK_TOKEN_PREFIX as TOKEN_PREFIX } from '../../constants';
import type { AdminUser, LoginRequest, LoginResponse, MockRequest, MockResponse } from '../../types';
import { wait } from '../../utils';
import { ENDPOINTS } from '../endpoints';
import { MOCK_ACCOUNTS } from './accounts';
const ok = (body: unknown, status = 200): MockResponse => ({ status, body });
const fail = (status: number, error: string): MockResponse => ({ status, body: { error } });

/** The signed-in admin for this request, or null. */
function caller(headers: Record<string, string>): AdminUser | null {
  const token = /^Bearer\s+(.+)$/i.exec(headers.Authorization ?? '')?.[1];
  if (!token?.startsWith(TOKEN_PREFIX)) return null;
  const userId = token.slice(TOKEN_PREFIX.length).split('.')[0];
  return MOCK_ACCOUNTS.find((a) => a.user.id === userId)?.user ?? null;
}

function login(body: unknown): MockResponse {
  const { email, password } = (body ?? {}) as Partial<LoginRequest>;
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return fail(400, 'Enter your email and password.');
  }
  const account = MOCK_ACCOUNTS.find((a) => a.user.email === email.trim().toLowerCase());
  if (!account || account.password !== password) return fail(401, 'Wrong email or password.');

  const token = `${TOKEN_PREFIX}${account.user.id}.${Math.random().toString(36).slice(2)}`;
  const response: LoginResponse = { token, user: account.user };
  return ok(response);
}

function route(req: MockRequest): MockResponse {
  const url = new URL(req.path, 'http://mock.local');
  const parts = url.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  const branchId = url.searchParams.get('branchId');

  if (req.method === 'POST' && url.pathname === ENDPOINTS.login) return login(req.body);

  const user = caller(req.headers);
  if (!user) return fail(401, 'Your session has expired. Sign in again.');

  if (req.method === 'GET' && url.pathname === ENDPOINTS.me) return ok(user);

  // /organizations/:orgId/(items|handovers)
  if (req.method === 'GET' && parts.length === 3 && parts[0] === 'organizations') {
    const [, orgId, collection] = parts;
    if (!user.orgIds.includes(orgId)) return fail(404, 'Organization not found.');
    const inScope = <T extends { orgId: string; branchId: string }>(row: T) =>
      row.orgId === orgId && (!branchId || row.branchId === branchId);
    if (collection === 'items') return ok(mockItems.filter(inScope));
    if (collection === 'handovers') return ok(mockHandovers.filter(inScope));
  }

  return fail(404, 'Not found.');
}

export async function mockRequest(req: MockRequest): Promise<MockResponse> {
  await wait(MOCK_DELAY_MS.min + Math.random() * (MOCK_DELAY_MS.max - MOCK_DELAY_MS.min));
  // Copy the result so callers can't change the shared sample data by accident.
  const res = route(req);
  return { status: res.status, body: res.body === undefined ? undefined : structuredClone(res.body) };
}

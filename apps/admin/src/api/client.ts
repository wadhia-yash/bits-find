/**
 * The one place the admin panel talks to the API.
 *
 * - With VITE_API_BASE_URL set, requests go to that server over HTTP.
 * - Without it, the same requests are answered by the mock API in ./mock/server.ts,
 *   which serves the sample data with a short delay, like a real network call.
 *
 * Pages never import data directly. They use the SWR hooks in ./hooks.ts, which call
 * apiFetch(). Switching to the real backend later means setting one environment variable.
 *
 * Conventions match apps/api: JSON bodies, `Authorization: Bearer <token>`,
 * and errors as a non-2xx status with `{ "error": "message" }`.
 */

import type { ApiErrorBody, ApiRequestOptions } from '../types';
import { ENDPOINTS } from './endpoints';
import { getToken } from './session';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

/** True when no real API is configured and the mock API answers instead. */
export const USE_MOCK_API = BASE_URL === '';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Called whenever the API answers 401, so the app can sign the admin out. */
let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

export async function apiFetch<T>(path: string, { method = 'GET', body }: ApiRequestOptions = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let status: number;
  let data: unknown;

  if (USE_MOCK_API) {
    // Loaded only when needed, so a build pointed at the real API never downloads the sample data.
    const { mockRequest } = await import('./mock/server');
    ({ status, body: data } = await mockRequest({ method, path, headers, body }));
  } else {
    let response: Response;
    try {
      response = await fetch(`${BASE_URL}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
    }
    status = response.status;
    data = status === 204 ? undefined : await response.json().catch(() => undefined);
  }

  if (status === 401 && path !== ENDPOINTS.login) onUnauthorized();
  if (status < 200 || status >= 300) {
    const message = (data as ApiErrorBody | undefined)?.error ?? `Request failed (${status}).`;
    throw new ApiError(status, message);
  }
  return data as T;
}

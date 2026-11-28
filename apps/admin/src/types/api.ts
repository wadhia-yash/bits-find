/**
 * Shapes the admin panel sends to and gets back from the API.
 * Errors follow the same rule as apps/api: a non-2xx status with `{ "error": "message" }`.
 */

/** The signed-in admin. */
export interface AdminUser {
  id: string;
  email: string;
  name: string;
  /** Organizations this admin may see. The organization switcher only lists these. */
  orgIds: string[];
}

/** POST /auth/login body. */
export interface LoginRequest {
  email: string;
  password: string;
}

/** POST /auth/login response. */
export interface LoginResponse {
  /** Sent back on every request as `Authorization: Bearer <token>`. */
  token: string;
  user: AdminUser;
}

/** Body of every error response. */
export interface ApiErrorBody {
  error: string;
}

/** Options for apiFetch(). */
export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
}

/** A request as the mock API sees it. */
export interface MockRequest {
  method: string;
  /** Path with an optional query string, e.g. "/organizations/silverscreen/items?branchId=x". */
  path: string;
  headers: Record<string, string>;
  body?: unknown;
}

/** What the mock API answers. */
export interface MockResponse {
  status: number;
  body?: unknown;
}

/** An admin account the mock API accepts. */
export interface MockAccount {
  password: string;
  user: AdminUser;
}

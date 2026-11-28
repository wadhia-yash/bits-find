/** Thrown anywhere in a handler; index.ts turns it into `{ error }`. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Firestore auto-IDs, Firebase uids and campus ids all fit this, and no path does. */
export const ID_RE = /^[\w-]{1,128}$/;

// Bearer auth, no cookies, so a wildcard origin is safe and Expo web works too.
export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
  'Access-Control-Max-Age': '86400',
};

export function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store', ...CORS_HEADERS },
  });
}

export function noContent(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export function error(message: string, status: number): Response {
  return json({ error: message }, status);
}

// Items can carry an inline thumbnail when Storage is off, hence the headroom.
const MAX_JSON = 1024 * 1024;

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_JSON) {
    throw new HttpError(413, 'Request is too large.');
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, 'Send a JSON body.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Send a JSON object.');
  }
  return body as Record<string, unknown>;
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

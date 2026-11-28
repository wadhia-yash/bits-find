/**
 * Just enough of the Firestore REST API for the app's collections. Values map
 * to plain JSON; Timestamps (written by the old Cloud Function) come back as
 * ISO strings, which is what the domain types use everywhere else.
 */

import type { Env } from './env';
import { google } from './google';

export type Data = Record<string, unknown>;

export interface Doc {
  id: string;
  /** Relative to the database root, e.g. items/abc/matches/xyz. */
  path: string;
  data: Data;
}

export type Filter = [field: string, op: 'EQUAL' | 'IN' | 'LESS_THAN_OR_EQUAL', value: unknown];

type Value = Record<string, any>;

interface RawDoc {
  name: string;
  fields?: Record<string, Value>;
}

function toValue(v: unknown): Value {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (typeof v === 'object') return { mapValue: { fields: toFields(v as Data) } };
  throw new Error(`Unsupported Firestore value: ${typeof v}`);
}

/** Like the client SDK, undefined is never written; use null for "unset". */
function toFields(data: Data): Record<string, Value> {
  const fields: Record<string, Value> = {};
  for (const [k, v] of Object.entries(data)) if (v !== undefined) fields[k] = toValue(v);
  return fields;
}

function fromValue(v: Value): unknown {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return new Date(v.timestampValue).toISOString();
  if ('mapValue' in v) return fromFields(v.mapValue.fields ?? {});
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(fromValue);
  if ('referenceValue' in v) return v.referenceValue;
  return null;
}

function fromFields(fields: Record<string, Value>): Data {
  const data: Data = {};
  for (const [k, v] of Object.entries(fields)) data[k] = fromValue(v);
  return data;
}

export function firestore(env: Env) {
  const root = `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
  const base = `https://firestore.googleapis.com/v1/${root}`;

  const toDoc = (raw: RawDoc): Doc => {
    const path = raw.name.slice(root.length + 1);
    return { id: path.slice(path.lastIndexOf('/') + 1), path, data: fromFields(raw.fields ?? {}) };
  };

  const send = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  /** null on 404, so callers can turn "missing" into their own error. */
  async function call<T>(url: string, init?: RequestInit): Promise<T | null> {
    const res = await google(env, url, init);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Firestore ${res.status}: ${await res.text()}`);
    return (await res.json()) as T;
  }

  return {
    async get(path: string): Promise<Doc | null> {
      const raw = await call<RawDoc>(`${base}/${path}`);
      return raw ? toDoc(raw) : null;
    },

    /** One round trip for many paths; missing documents are skipped. */
    async getAll(paths: string[]): Promise<Doc[]> {
      if (!paths.length) return [];
      const rows = await call<{ found?: RawDoc }[]>(
        `${base}:batchGet`,
        send('POST', { documents: paths.map((p) => `${root}/${p}`) }),
      );
      return (rows ?? []).flatMap((r) => (r.found ? [toDoc(r.found)] : []));
    },

    /** Auto-ID create, like addDoc(). */
    async add(collectionPath: string, data: Data): Promise<Doc> {
      const raw = await call<RawDoc>(`${base}/${collectionPath}`, send('POST', { fields: toFields(data) }));
      if (!raw) throw new Error(`Firestore: cannot add to ${collectionPath}`);
      return toDoc(raw);
    },

    /** Like updateDoc(): only the given fields, and false if the document is missing. */
    async update(path: string, data: Data): Promise<boolean> {
      const mask = Object.keys(data)
        .filter((k) => data[k] !== undefined)
        .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
        .join('&');
      const raw = await call<RawDoc>(
        `${base}/${path}?${mask}&currentDocument.exists=true`,
        send('PATCH', { fields: toFields(data) }),
      );
      return raw !== null;
    },

    async query(q: {
      /** Document path the collection hangs off; the database root when omitted. */
      parent?: string;
      collection: string;
      /** Collection-group query, like collectionGroup(). */
      allDescendants?: boolean;
      where?: Filter[];
      orderBy?: [field: string, direction: 'ASCENDING' | 'DESCENDING'];
      limit?: number;
    }): Promise<Doc[]> {
      const filters = (q.where ?? []).map(([field, op, value]) => ({
        fieldFilter: { field: { fieldPath: field }, op, value: toValue(value) },
      }));
      const structuredQuery: Data = {
        from: [{ collectionId: q.collection, allDescendants: q.allDescendants ?? false }],
      };
      if (filters.length === 1) structuredQuery.where = filters[0];
      if (filters.length > 1) structuredQuery.where = { compositeFilter: { op: 'AND', filters } };
      if (q.orderBy) {
        structuredQuery.orderBy = [{ field: { fieldPath: q.orderBy[0] }, direction: q.orderBy[1] }];
      }
      if (q.limit) structuredQuery.limit = q.limit;

      const url = q.parent ? `${base}/${q.parent}:runQuery` : `${base}:runQuery`;
      const rows = await call<{ document?: RawDoc }[]>(url, send('POST', { structuredQuery }));
      return (rows ?? []).flatMap((r) => (r.document ? [toDoc(r.document)] : []));
    },
  };
}

export type Firestore = ReturnType<typeof firestore>;

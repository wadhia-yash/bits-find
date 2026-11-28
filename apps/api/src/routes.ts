/**
 * Route handlers. The service account bypasses firebase/firestore.rules, so
 * each handler re-applies the rule it replaces; the comments name which one.
 */

import type {
  AdminDropoffStatus,
  CampusAlert,
  CampusId,
  Handover,
  HandoverMode,
  Item,
  ItemStatus,
  Match,
  MatchStatus,
} from '../../mobile/src/types';
import { CATEGORIES, CONTACT_MODES } from '../../mobile/src/types';
import type { Caller } from './auth';
import type { Env } from './env';
import { firestore, type Doc, type Firestore } from './firestore';
import { HttpError, ID_RE, json, noContent, readJson, text } from './http';
import { buildAlertPreview, pushCampusAlert } from './notify';
import { sniffImage, uploadObject } from './storage';

export interface Ctx {
  request: Request;
  url: URL;
  params: Record<string, string>;
  env: Env;
  exec: ExecutionContext;
  db: Firestore;
  caller: Caller;
  /** The caller's users/{uid} document, read at most once per request. */
  profile(): Promise<Doc>;
}

const EXPIRY_DAYS = 14;
const MAX_IMAGE = 3 * 1024 * 1024;

const ITEM_STATUSES: ItemStatus[] = ['OPEN', 'CLAIM_PENDING', 'RETURNED', 'EXPIRED', 'HIDDEN'];
const MATCH_STATUSES: MatchStatus[] = ['PENDING', 'ACCEPTED', 'REJECTED', 'COMPLETED'];
const HANDOVER_MODES: HandoverMode[] = ['DIRECT', 'ADMIN'];
const DROPOFF_STATUSES: AdminDropoffStatus[] = ['NOT_APPLICABLE', 'SUBMITTED', 'COLLECTED'];
const HANDOVER_STATUSES: Handover['status'][] = ['PENDING', 'SUBMITTED', 'COLLECTED'];
const CONTACT_MODE_IDS = CONTACT_MODES.map((c) => c.id);

function nowIso(): string {
  return new Date().toISOString();
}

function addDays(iso: string, days: number): string {
  const d = new Date(iso);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.includes(value as T) ? (value as T) : undefined;
}

function isIso(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

/* ---------------------------------------------------------------- mappers */

// Same shapes as firebase/repo.ts: Firestore nulls become absent fields.

function toItem(doc: Doc): Item {
  const d = doc.data as Record<string, any>;
  return {
    id: doc.id,
    campusId: d.campusId,
    ownerId: d.ownerId,
    ownerName: d.ownerName,
    title: d.title,
    description: d.description,
    category: d.category,
    imageUrlOptional: d.imageUrlOptional ?? undefined,
    lastSeenZone: d.lastSeenZone,
    lostAt: d.lostAt,
    contactMode: d.contactMode,
    status: d.status,
    createdAt: d.createdAt,
    expiresAt: d.expiresAt,
  };
}

/** matches live at items/{itemId}/matches/{matchId} */
const itemIdOf = (match: Doc) => match.path.split('/')[1];

function toMatch(doc: Doc): Match {
  const d = doc.data as Record<string, any>;
  return {
    id: doc.id,
    itemId: itemIdOf(doc),
    finderId: d.finderId,
    finderName: d.finderName,
    matchText: d.matchText,
    handoverMode: d.handoverMode,
    adminDropoffStatus: d.adminDropoffStatus,
    status: d.status,
    createdAt: d.createdAt,
    completedAt: d.completedAt ?? undefined,
  };
}

function toHandover(doc: Doc): Handover {
  const d = doc.data as Record<string, any>;
  return {
    id: doc.id,
    itemId: d.itemId,
    matchId: d.matchId,
    finderId: d.finderId,
    mode: d.mode,
    adminLocationOptional: d.adminLocationOptional ?? undefined,
    submittedAt: d.submittedAt,
    collectedAt: d.collectedAt ?? undefined,
    status: d.status,
  };
}

function toAlert(doc: Doc, readAt: string): CampusAlert {
  const d = doc.data as Record<string, any>;
  const createdAt = typeof d.createdAt === 'string' ? d.createdAt : nowIso();
  return {
    id: doc.id,
    campusId: d.campusId,
    itemId: d.itemId,
    title: d.title,
    body: d.body,
    createdAt,
    read: !!readAt && createdAt <= readAt,
  };
}

/* ----------------------------------------------------------------- guards */

/** isVerified() in the rules. */
function requireVerified(ctx: Ctx): void {
  if (!ctx.caller.emailVerified) throw new HttpError(403, 'Verify your email to continue.');
}

/** myCampus() in the rules: always from the profile, never from the request. */
async function myCampus(ctx: Ctx): Promise<CampusId> {
  requireVerified(ctx);
  const campusId = (await ctx.profile()).data.campusId;
  if (typeof campusId !== 'string') throw new HttpError(403, 'Finish setting up your profile first.');
  return campusId as CampusId;
}

async function requireCampus(ctx: Ctx, campusId: string): Promise<void> {
  if (campusId !== (await myCampus(ctx))) {
    throw new HttpError(403, 'You can only see your own campus.');
  }
}

/** sameCampus(item.campusId). A foreign-campus item is a 404, so it never leaks. */
async function campusItem(ctx: Ctx, itemId: unknown): Promise<Doc> {
  const campusId = await myCampus(ctx);
  if (typeof itemId !== 'string' || !ID_RE.test(itemId)) throw new HttpError(400, 'Unknown request.');
  const doc = await ctx.db.get(`items/${itemId}`);
  if (!doc || doc.data.campusId !== campusId) throw new HttpError(404, 'Request not found.');
  return doc;
}

/** Owner of the item, or the finder on this match / handover. */
function isParty(ctx: Ctx, item: Doc, finderId: unknown): boolean {
  return item.data.ownerId === ctx.caller.uid || finderId === ctx.caller.uid;
}

/* ------------------------------------------------------------------ items */

/** The client-writable item fields, checked like the items create rule. `partial` for PATCH. */
function itemFields(body: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const has = (key: string) => key in body || !partial;

  if (has('title')) {
    const title = text(body.title);
    if (title.length <= 3 || title.length > 80) {
      throw new HttpError(400, 'The title needs 4 to 80 characters.');
    }
    out.title = title;
  }
  if (has('description')) {
    const description = text(body.description);
    if (description.length > 500) throw new HttpError(400, 'Keep the description under 500 characters.');
    out.description = description;
  }
  if (has('category')) {
    out.category = oneOf(body.category, CATEGORIES);
    if (!out.category) throw new HttpError(400, 'Pick a category.');
  }
  if (has('lastSeenZone')) {
    out.lastSeenZone = text(body.lastSeenZone);
    if (!out.lastSeenZone) throw new HttpError(400, 'Pick where you last saw it.');
  }
  if (has('lostAt')) {
    if (!isIso(body.lostAt)) throw new HttpError(400, 'Choose when you lost it.');
    out.lostAt = body.lostAt;
  }
  if (has('contactMode')) {
    out.contactMode = oneOf(body.contactMode, CONTACT_MODE_IDS);
    if (!out.contactMode) throw new HttpError(400, 'Pick how the finder should reach you.');
  }
  if (has('imageUrlOptional')) out.imageUrlOptional = text(body.imageUrlOptional) || null;
  return out;
}

export async function listItems(ctx: Ctx): Promise<Response> {
  await requireCampus(ctx, ctx.params.campusId);
  const docs = await ctx.db.query({
    collection: 'items',
    where: [['campusId', 'EQUAL', ctx.params.campusId]],
    orderBy: ['createdAt', 'DESCENDING'],
    limit: 200,
  });
  return json(docs.map(toItem));
}

export async function getItem(ctx: Ctx): Promise<Response> {
  return json(toItem(await campusItem(ctx, ctx.params.id)));
}

export async function createItem(ctx: Ctx): Promise<Response> {
  const campusId = await myCampus(ctx);
  const body = await readJson(ctx.request);
  if (body.campusId !== undefined && body.campusId !== campusId) {
    throw new HttpError(403, 'You can only post on your own campus.');
  }
  if (body.ownerId !== undefined && body.ownerId !== ctx.caller.uid) {
    throw new HttpError(403, 'You can only post as yourself.');
  }

  const createdAt = nowIso();
  const doc = await ctx.db.add('items', {
    ...itemFields(body, false),
    campusId,
    ownerId: ctx.caller.uid,
    ownerName: text(body.ownerName).slice(0, 80) || ctx.caller.email.split('@')[0],
    status: 'OPEN',
    createdAt,
    expiresAt: addDays(createdAt, EXPIRY_DAYS),
    // The Cloud Function, if it is still deployed, skips items that carry this.
    alertSentAt: createdAt,
  });
  const item = toItem(doc);

  // Rule 22: one alert per new request. A failed alert never fails the post.
  const preview = buildAlertPreview(item);
  try {
    await ctx.db.add('alerts', { campusId, itemId: item.id, ...preview, createdAt });
  } catch (e) {
    console.error('Alert write failed', e);
  }
  ctx.exec.waitUntil(pushCampusAlert(ctx.env, item, preview));

  return json(item, 201);
}

export async function updateItem(ctx: Ctx): Promise<Response> {
  const doc = await campusItem(ctx, ctx.params.id);
  const body = await readJson(ctx.request);

  if (doc.data.ownerId !== ctx.caller.uid) {
    // Rule 25 makes edits owner-only. The one exception: AppContext.submitMatch
    // flips the request to CLAIM_PENDING as the finder, so allow exactly that
    // while they have a live match on it. createMatch has already done it anyway.
    const claimOnly = Object.keys(body).length === 1 && body.status === 'CLAIM_PENDING';
    if (!claimOnly || !(await hasLiveMatch(ctx, doc))) {
      throw new HttpError(403, 'Only the owner can change this request.');
    }
    if (doc.data.status === 'OPEN') await ctx.db.update(doc.path, { status: 'CLAIM_PENDING' });
    return noContent();
  }

  // ownerId, campusId, createdAt and expiresAt stay as they are.
  const patch = itemFields(body, true);
  if ('status' in body) {
    patch.status = oneOf(body.status, ITEM_STATUSES);
    if (!patch.status) throw new HttpError(400, 'Unknown status.');
  }
  if (Object.keys(patch).length) await ctx.db.update(doc.path, patch);
  return noContent();
}

async function hasLiveMatch(ctx: Ctx, item: Doc): Promise<boolean> {
  const mine = await ctx.db.query({
    parent: item.path,
    collection: 'matches',
    where: [['finderId', 'EQUAL', ctx.caller.uid]],
  });
  return mine.some((m) => m.data.status === 'PENDING' || m.data.status === 'ACCEPTED');
}

/* ---------------------------------------------------------------- matches */

/** Matches on the caller's own requests, plus the ones they sent as a finder. */
export async function myMatches(ctx: Ctx): Promise<Response> {
  const campusId = await myCampus(ctx);
  const uid = ctx.caller.uid;

  const owned = await ctx.db.query({
    collection: 'items',
    where: [
      ['campusId', 'EQUAL', campusId],
      ['ownerId', 'EQUAL', uid],
    ],
  });
  const ownedMatches = (
    await Promise.all(owned.map((i) => ctx.db.query({ parent: i.path, collection: 'matches' })))
  ).flat();

  let found: Doc[] = [];
  try {
    found = await ctx.db.query({
      collection: 'matches',
      allDescendants: true,
      where: [['finderId', 'EQUAL', uid]],
    });
  } catch (e) {
    // Needs the matches.finderId collection-group index; owned matches still return.
    console.error('Finder matches query failed', e);
  }

  // The read rule also wants the parent request on the caller's campus.
  const parents = await ctx.db.getAll([...new Set(found.map(itemIdOf))].map((id) => `items/${id}`));
  const onCampus = new Set(parents.filter((p) => p.data.campusId === campusId).map((p) => p.id));

  const byPath = new Map<string, Match>();
  [...ownedMatches, ...found.filter((m) => onCampus.has(itemIdOf(m)))].forEach((m) =>
    byPath.set(m.path, toMatch(m)),
  );
  return json([...byPath.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
}

export async function createMatch(ctx: Ctx): Promise<Response> {
  const item = await campusItem(ctx, ctx.params.itemId);
  const body = await readJson(ctx.request);

  if (body.finderId !== undefined && body.finderId !== ctx.caller.uid) {
    throw new HttpError(403, 'You can only respond as yourself.');
  }
  if (item.data.ownerId === ctx.caller.uid) {
    throw new HttpError(403, "You can't respond to your own request.");
  }
  if (item.data.status !== 'OPEN' && item.data.status !== 'CLAIM_PENDING') {
    throw new HttpError(409, 'This request is no longer open.');
  }
  const matchText = text(body.matchText);
  if (matchText.length < 12 || matchText.length > 400) {
    throw new HttpError(400, 'Describe the item in 12 to 400 characters.');
  }
  const handoverMode = oneOf(body.handoverMode, HANDOVER_MODES);
  if (!handoverMode) throw new HttpError(400, 'Choose a handover option.');

  const doc = await ctx.db.add(`${item.path}/matches`, {
    finderId: ctx.caller.uid,
    finderName: text(body.finderName).slice(0, 80) || ctx.caller.email.split('@')[0],
    matchText,
    handoverMode,
    adminDropoffStatus:
      oneOf(body.adminDropoffStatus, DROPOFF_STATUSES) ??
      (handoverMode === 'ADMIN' ? 'SUBMITTED' : 'NOT_APPLICABLE'),
    status: 'PENDING',
    createdAt: nowIso(),
  });

  if (item.data.status === 'OPEN') await ctx.db.update(item.path, { status: 'CLAIM_PENDING' });
  return json(toMatch(doc), 201);
}

export async function updateMatch(ctx: Ctx): Promise<Response> {
  const item = await campusItem(ctx, ctx.params.itemId);
  const match = await ctx.db.get(`${item.path}/matches/${ctx.params.matchId}`);
  if (!match) throw new HttpError(404, 'Match not found.');
  if (!isParty(ctx, item, match.data.finderId)) throw new HttpError(403, "You can't change this match.");

  const body = await readJson(ctx.request);
  const patch: Record<string, unknown> = {};
  if ('status' in body) {
    patch.status = oneOf(body.status, MATCH_STATUSES);
    if (!patch.status) throw new HttpError(400, 'Unknown match status.');
  }
  if ('adminDropoffStatus' in body) {
    patch.adminDropoffStatus = oneOf(body.adminDropoffStatus, DROPOFF_STATUSES);
    if (!patch.adminDropoffStatus) throw new HttpError(400, 'Unknown drop-off status.');
  }
  if ('handoverMode' in body) {
    patch.handoverMode = oneOf(body.handoverMode, HANDOVER_MODES);
    if (!patch.handoverMode) throw new HttpError(400, 'Choose a handover option.');
  }
  if ('completedAt' in body) {
    if (body.completedAt !== null && !isIso(body.completedAt)) throw new HttpError(400, 'Bad completedAt.');
    patch.completedAt = body.completedAt;
  }

  // The finder may move the drop-off along but never the match status.
  if (
    item.data.ownerId !== ctx.caller.uid &&
    patch.status !== undefined &&
    patch.status !== match.data.status
  ) {
    throw new HttpError(403, 'Only the owner can accept, reject or close a match.');
  }

  if (Object.keys(patch).length) await ctx.db.update(match.path, patch);
  return noContent();
}

/* -------------------------------------------------------------- handovers */

export async function listHandovers(ctx: Ctx): Promise<Response> {
  const campusId = await myCampus(ctx);
  const ids = [
    ...new Set(
      (ctx.url.searchParams.get('itemIds') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  if (ids.length > 200 || ids.some((id) => !ID_RE.test(id))) {
    throw new HttpError(400, 'Send up to 200 item ids.');
  }
  if (!ids.length) return json([]);

  const items = await ctx.db.getAll(ids.map((id) => `items/${id}`));
  const visible = new Map(items.filter((i) => i.data.campusId === campusId).map((i) => [i.id, i]));

  // Firestore caps an IN filter at 30 values.
  const keys = [...visible.keys()];
  const chunks: string[][] = [];
  for (let i = 0; i < keys.length; i += 30) chunks.push(keys.slice(i, i + 30));
  const docs = (
    await Promise.all(
      chunks.map((chunk) => ctx.db.query({ collection: 'handover', where: [['itemId', 'IN', chunk]] })),
    )
  ).flat();

  return json(
    docs
      .filter((h) => {
        const item = visible.get(h.data.itemId as string);
        return !!item && isParty(ctx, item, h.data.finderId);
      })
      .map(toHandover),
  );
}

export async function itemHandovers(ctx: Ctx): Promise<Response> {
  const item = await campusItem(ctx, ctx.params.itemId);
  const docs = await ctx.db.query({ collection: 'handover', where: [['itemId', 'EQUAL', item.id]] });
  return json(docs.filter((h) => isParty(ctx, item, h.data.finderId)).map(toHandover));
}

export async function createHandover(ctx: Ctx): Promise<Response> {
  const body = await readJson(ctx.request);
  if (body.finderId !== undefined && body.finderId !== ctx.caller.uid) {
    throw new HttpError(403, 'You can only hand over as yourself.');
  }
  const item = await campusItem(ctx, body.itemId);
  const matchId = text(body.matchId);
  const match = ID_RE.test(matchId) ? await ctx.db.get(`${item.path}/matches/${matchId}`) : null;
  // Only the finder who sent the match books its handover.
  if (!match || match.data.finderId !== ctx.caller.uid) {
    throw new HttpError(403, 'You can only hand over items you responded to.');
  }
  const mode = oneOf(body.mode, HANDOVER_MODES);
  if (!mode) throw new HttpError(400, 'Choose a handover option.');

  const doc = await ctx.db.add('handover', {
    itemId: item.id,
    matchId,
    finderId: ctx.caller.uid,
    mode,
    adminLocationOptional: text(body.adminLocationOptional) || null,
    status: oneOf(body.status, HANDOVER_STATUSES) ?? (mode === 'ADMIN' ? 'SUBMITTED' : 'PENDING'),
    submittedAt: nowIso(),
    collectedAt: null,
  });
  return json(toHandover(doc), 201);
}

export async function updateHandover(ctx: Ctx): Promise<Response> {
  const doc = await ctx.db.get(`handover/${ctx.params.id}`);
  if (!doc) throw new HttpError(404, 'Handover not found.');
  const item = await campusItem(ctx, doc.data.itemId);
  if (!isParty(ctx, item, doc.data.finderId)) throw new HttpError(403, "You can't change this handover.");

  const body = await readJson(ctx.request);
  const patch: Record<string, unknown> = {};
  if ('status' in body) {
    patch.status = oneOf(body.status, HANDOVER_STATUSES);
    if (!patch.status) throw new HttpError(400, 'Unknown handover status.');
  }
  if ('collectedAt' in body) {
    if (body.collectedAt !== null && !isIso(body.collectedAt)) throw new HttpError(400, 'Bad collectedAt.');
    patch.collectedAt = body.collectedAt;
  }
  if ('adminLocationOptional' in body) {
    patch.adminLocationOptional = text(body.adminLocationOptional) || null;
  }

  if (Object.keys(patch).length) await ctx.db.update(doc.path, patch);
  return noContent();
}

/* ----------------------------------------------------------------- alerts */

export async function listAlerts(ctx: Ctx): Promise<Response> {
  await requireCampus(ctx, ctx.params.campusId);
  const readAt = text((await ctx.profile()).data.alertsReadAt);
  const docs = await ctx.db.query({
    collection: 'alerts',
    where: [['campusId', 'EQUAL', ctx.params.campusId]],
    orderBy: ['createdAt', 'DESCENDING'],
    limit: 50,
  });
  // The Cloud Function wrote Timestamps and this Worker writes strings, and
  // Firestore orders the two types apart, so sort once more by the ISO value.
  return json(
    docs.map((d) => toAlert(d, readAt)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  );
}

/** Read state is per user: one timestamp on the profile instead of a row per alert. */
export async function markAlertsRead(ctx: Ctx): Promise<Response> {
  await requireCampus(ctx, ctx.params.campusId);
  await ctx.db.update(`users/${ctx.caller.uid}`, { alertsReadAt: nowIso() });
  return noContent();
}

/* ------------------------------------------------------------------ users */

/**
 * Self only, and not gated on email verification, the same pre-verification
 * exception the users rule makes. campusId and email are fixed at sign-up;
 * like firebase/repo.ts, anything outside these fields is ignored.
 */
export async function updateUser(ctx: Ctx): Promise<Response> {
  if (ctx.params.uid !== ctx.caller.uid) throw new HttpError(403, 'You can only edit your own profile.');
  const body = await readJson(ctx.request);

  const patch: Record<string, unknown> = {};
  if ('name' in body) {
    const name = text(body.name);
    if (!name || name.length > 80) throw new HttpError(400, 'Enter a name up to 80 characters.');
    patch.name = name;
  }
  if ('notificationPrefs' in body) {
    const prefs = body.notificationPrefs as Record<string, unknown> | null;
    if (typeof prefs?.campusAlerts !== 'boolean' || typeof prefs?.matchUpdates !== 'boolean') {
      throw new HttpError(400, 'Bad notification preferences.');
    }
    patch.notificationPrefs = { campusAlerts: prefs.campusAlerts, matchUpdates: prefs.matchUpdates };
  }
  if ('phoneOptional' in body) {
    // Stored as null when cleared, as the client SDK path does.
    const phone = text(body.phoneOptional);
    if (phone.length > 25) throw new HttpError(400, 'Enter a valid phone number.');
    patch.phoneOptional = phone || null;
  }

  if (!Object.keys(patch).length) return noContent();
  if (!(await ctx.db.update(`users/${ctx.caller.uid}`, patch))) {
    throw new HttpError(404, 'Profile not found.');
  }
  return noContent();
}

/* ---------------------------------------------------------------- storage */

/** storage.rules: own uid, own campus, under 3 MB, JPEG / PNG / WebP. */
export async function uploadImage(ctx: Ctx): Promise<Response> {
  const campusId = await myCampus(ctx);
  if (Number(ctx.request.headers.get('content-length') ?? 0) > MAX_IMAGE + 64 * 1024) {
    throw new HttpError(413, 'Use a photo under 3 MB.');
  }

  let form: FormData;
  try {
    form = await ctx.request.formData();
  } catch {
    throw new HttpError(400, 'Send the photo as multipart form data.');
  }
  // workers-types narrows get() to string; uploads arrive as File at runtime.
  const file: unknown = form.get('file');
  if (!(file instanceof File)) throw new HttpError(400, 'Attach a photo.');
  if (text(form.get('campusId')) !== campusId) {
    throw new HttpError(403, 'You can only upload to your own campus.');
  }
  if (file.size >= MAX_IMAGE) throw new HttpError(413, 'Use a photo under 3 MB.');

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type) throw new HttpError(400, 'Use a JPG, PNG or WebP photo.');

  const ext = type === 'image/jpeg' ? 'jpg' : type.slice('image/'.length);
  const path = `items/${campusId}/${ctx.caller.uid}/${Date.now()}.${ext}`;
  return json({ url: await uploadObject(ctx.env, path, bytes, type) }, 201);
}

/* ------------------------------------------------------------------ cron */

/** Rule 26: unresolved requests expire 14 days after they were created. */
export async function expireStale(env: Env): Promise<void> {
  const db = firestore(env);
  const stale = await db.query({
    collection: 'items',
    where: [
      ['status', 'IN', ['OPEN', 'CLAIM_PENDING']],
      ['expiresAt', 'LESS_THAN_OR_EQUAL', nowIso()],
    ],
  });
  await Promise.all(stale.map((doc) => db.update(doc.path, { status: 'EXPIRED' })));
  console.log(`Expired ${stale.length} request(s).`);
}

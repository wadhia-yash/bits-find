# REST API contract (mobile)

Set `expo.extra.apiBaseUrl` in `app.json` to move the mobile data layer off Firestore/Storage.
Firebase Auth is still used for sign-in; every request sends
`Authorization: Bearer <Firebase ID token>`. Leave it empty to keep the current Firebase /
on-device pilot behaviour.

The server is the Cloudflare Worker in [`apps/api`](../../api) (setup and secrets in its
README). Once it is deployed, paste the URL `wrangler deploy` prints into
`expo.extra.apiBaseUrl`, with no trailing slash, e.g.
`https://bits-find-api.<your-subdomain>.workers.dev`, and restart Metro. For a local Worker
(`npm run dev` in `apps/api`) use your machine's LAN address, e.g. `http://192.168.1.20:8787`;
`localhost` on a phone is the phone.

Bodies and responses use the types in `src/types.ts` (ISO-8601 strings for timestamps).
Errors: non-2xx with `{ "error": "message" }`. Updates may return `204`.

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/campuses/:campusId/items` | | `Item[]`, newest first |
| GET | `/items/:id` | | `Item` (404 if missing) |
| POST | `/items` | `Omit<Item, id/createdAt/expiresAt/status>` | `201` `Item` (server sets status `OPEN`, `expiresAt` = +14 days) |
| PATCH | `/items/:id` | `Partial<Item>` | 204 — owner only |
| GET | `/me/matches` | | `Match[]` on the caller's items + the ones they sent as finder |
| POST | `/items/:itemId/matches` | `Omit<Match, id/createdAt/status>` | `201` `Match` (status `PENDING`) |
| PATCH | `/items/:itemId/matches/:matchId` | `Partial<Match>` | 204 |
| GET | `/handovers?itemIds=a,b,c` | | `Handover[]` |
| GET | `/items/:itemId/handovers` | | `Handover[]` |
| POST | `/handovers` | `Omit<Handover, id/submittedAt>` | `201` `Handover` |
| PATCH | `/handovers/:id` | `Partial<Handover>` | 204 |
| GET | `/campuses/:campusId/alerts` | | `CampusAlert[]` |
| POST | `/campuses/:campusId/alerts/read` | | 204 |
| PATCH | `/users/:uid` | `Partial<User>` | 204 — self only |
| POST | `/uploads/images` | multipart: `file` (jpeg), `campusId` | `201` `{ "url": string }` |

Campus alerts are written server-side when an item is created, as the Cloud Function does today.
If the upload endpoint fails the app falls back to an inline thumbnail on the item.

## Where the Worker goes beyond firestore.rules

- `POST /items/:itemId/matches` also moves an `OPEN` request to `CLAIM_PENDING`. A finder's
  `PATCH /items/:id` with exactly `{ "status": "CLAIM_PENDING" }` is accepted while they have a
  live match on it, because `AppContext.submitMatch` still sends it. Every other item edit is
  owner only.
- `POST /handovers` requires the caller to be the finder on the given match.
- `PATCH /items/:id` can't change `expiresAt`; the 14-day sweep runs on the Worker's daily cron.
- Alert read state is per user. `POST …/alerts/read` stores `alertsReadAt` on `users/{uid}`, and
  an alert's `read` is true when it was created at or before that time.
- A request on another campus is a `404`, not a `403`, so its existence doesn't leak.

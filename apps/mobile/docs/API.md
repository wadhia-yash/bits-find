# REST API contract (mobile)

Set `expo.extra.apiBaseUrl` in `app.json` (e.g. `https://api.example.com/v1`) to move the
mobile data layer off Firestore/Storage. Firebase Auth is still used for sign-in; every
request sends `Authorization: Bearer <Firebase ID token>`, which the server should verify
with the Admin SDK. Leave it empty to keep the current Firebase / on-device pilot behaviour.

Bodies and responses use the types in `src/types.ts` (ISO-8601 strings for timestamps).
Errors: non-2xx with `{ "error": "message" }`. Updates may return `204`.

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/campuses/:campusId/items` | | `Item[]`, newest first |
| GET | `/items/:id` | | `Item` (404 if missing) |
| POST | `/items` | `Omit<Item, id/createdAt/expiresAt/status>` | `Item` (server sets status `OPEN`, `expiresAt` = +14 days) |
| PATCH | `/items/:id` | `Partial<Item>` | 204 — owner only |
| GET | `/me/matches` | | `Match[]` on the caller's items + the ones they sent as finder |
| POST | `/items/:itemId/matches` | `Omit<Match, id/createdAt/status>` | `Match` (status `PENDING`) |
| PATCH | `/items/:itemId/matches/:matchId` | `Partial<Match>` | 204 |
| GET | `/handovers?itemIds=a,b,c` | | `Handover[]` |
| GET | `/items/:itemId/handovers` | | `Handover[]` |
| POST | `/handovers` | `Omit<Handover, id/submittedAt>` | `Handover` |
| PATCH | `/handovers/:id` | `Partial<Handover>` | 204 |
| GET | `/campuses/:campusId/alerts` | | `CampusAlert[]` |
| POST | `/campuses/:campusId/alerts/read` | | 204 |
| PATCH | `/users/:uid` | `Partial<User>` | 204 — self only |
| POST | `/uploads/images` | multipart: `file` (jpeg), `campusId` | `{ "url": string }` |

Campus alerts are written server-side when an item is created, as the Cloud Function does today.
If the upload endpoint fails the app falls back to an inline thumbnail on the item.

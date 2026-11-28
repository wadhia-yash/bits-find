# BTS Find API

Cloudflare Worker behind the mobile app's REST data layer
([`apps/mobile/src/services/api.ts`](../mobile/src/services/api.ts), contract in
[`apps/mobile/docs/API.md`](../mobile/docs/API.md)).

Firebase stays the system of record. The Worker verifies the caller's Firebase ID token
against Google's public keys, then reads and writes the same Firestore collections
(`users`, `items`, `items/{id}/matches`, `handover`, `alerts`) and Storage paths
(`items/{campusId}/{uid}/…`) the app used directly. Workers can't run `firebase-admin`, so it
talks to the Firestore, Storage and FCM REST APIs with a service account. That account
bypasses `firestore.rules`, so every handler in `src/routes.ts` re-applies the rule it
replaces.

It also takes over the two Cloud Function jobs from `firebase/functions.example.ts`: the
campus alert (Firestore row + FCM topic push) when a request is posted, and the 14-day
expiry sweep on a daily cron.

## Setup

1. Firebase console → Project settings → Service accounts → **Generate new private key**.
   Keep the JSON out of the repo.
2. Install and log in:

   ```bash
   cd apps/api
   npm install
   npx wrangler login
   ```

3. Store the two secrets from that JSON:

   ```bash
   npx wrangler secret put FIREBASE_CLIENT_EMAIL   # client_email
   npx wrangler secret put FIREBASE_PRIVATE_KEY    # private_key, \n escapes are fine
   ```

   `FIREBASE_PROJECT_ID` and `FIREBASE_STORAGE_BUCKET` are plain vars in `wrangler.jsonc`.

4. Deploy the collection-group index `GET /me/matches` needs (from `apps/mobile`):
   `firebase deploy --only firestore:indexes`.
5. `npm run deploy`. Wrangler prints the URL, e.g.
   `https://bits-find-api.<your-subdomain>.workers.dev`. `GET /health` should return `{"ok":true}`.
6. Paste that URL into `expo.extra.apiBaseUrl` in `apps/mobile/app.json` and restart Metro.

Photo uploads need Firebase Storage, which is a paid-plan feature on newer projects. Without it
`POST /uploads/images` fails and the app falls back to an inline thumbnail, as it does today.

## Local development

```bash
cp .dev.vars.example .dev.vars   # fill in the two values
npm run dev                      # http://localhost:8787
```

From a phone, set `apiBaseUrl` to your machine's LAN address, e.g. `http://192.168.1.20:8787`.
Local dev still talks to the real Firebase project.

`npm run typecheck` checks the Worker. The domain types are imported from
`apps/mobile/src/types.ts`, so both sides stay in step.

# LnF – Admin Panel

A web dashboard for a venue operator (a cinema chain, a theme park, a campus…). It shows how well lost items are being recovered, which branches, screens and categories see the most reports, and the status of items handed in to staff.

It currently runs on **sample data**, for a made-up cinema chain called *Silverscreen Cinemas*, served by a built-in **mock API**. Pages fetch everything through [SWR](https://swr.vercel.app) hooks, so pointing the panel at the real backend later is one environment variable.

## Run it

```bash
npm install
npm run dev      # opens at http://localhost:5173
npm run build    # type-check + production build
```

Sign in with the demo account: **admin@silverscreen.demo** / **demo1234** (the sign-in page has a button that fills it in).

## Pages

| Page | What it shows |
| --- | --- |
| **Overview** | Reported, returned, recovery rate, pending matches; a chart by branch (or by screen/area once one branch is picked); items by category; items by screen format; recent items |
| **Lost items** | Every request, filterable by status, searchable by item, category or place |
| **Handovers** | Items handed in to the venue's staff desk, how many are waiting, and the average time until the owner collects |

The branch dropdown at the top filters every page.

Everything except **/login** needs a signed-in admin. Anyone else is sent to the sign-in page, and brought back to the page they wanted after signing in.

## Data: SWR + API

Pages never import data. The flow is:

```
page  →  SWR hook (src/api/hooks.ts)  →  apiFetch (src/api/client.ts)  →  real API  or  mock API (src/api/mock/server.ts)
```

- `useItems(orgId, branchId)` and `useHandovers(orgId, branchId)` give `{ data, error, isLoading, mutate }`. SWR caches per organization and branch, removes duplicate requests and refreshes in the background.
- `apiFetch` sends `Authorization: Bearer <token>` and turns any `{ "error": "message" }` response into an error, the same conventions as [`apps/api`](../api). A `401` signs the admin out.
- With **no** `VITE_API_BASE_URL`, the mock API answers instead: same paths, same status codes, sample data from `src/data/mock.ts`, and a 250–650 ms delay so loading states show.

To use a real server, copy `.env.example` to `.env.local` and set `VITE_API_BASE_URL` (no trailing slash). The "Sample data" labels and the demo-account hint disappear by themselves.

### Endpoints the admin panel expects

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| POST | `/auth/login` | `{ email, password }` | `{ token, user: AdminUser }`; `401 { error }` on a wrong password |
| GET | `/me` | | `AdminUser` (`401` if the token is invalid or expired) |
| GET | `/organizations/:orgId/items?branchId=` | | `AdminItem[]`, newest first. `branchId` is optional |
| GET | `/organizations/:orgId/handovers?branchId=` | | `AdminHandover[]`. `branchId` is optional |

Shapes are in `src/types/api.ts` and `src/types/domain.ts`. `AdminUser.orgIds` decides which organizations the admin can see; an organization outside that list is a `404`. These admin endpoints don't exist in `apps/api` yet.

## How it adapts to different businesses

Everything that differs between businesses lives in one **organization config**: its name, its own words ("Branch", "Screen / area", "Guest services"), its branches, the screens/areas inside each branch (with an optional format such as 2D / 3D / IMAX / 4DX / Dolby Atmos), and its item categories.

To add a theme park, for example:

1. Copy `src/config/organizations/silverscreen.ts` to `themepark.ts` and change the names, branches, areas and categories (leave out `terms.format` and the area `format`s if there is no such idea).
2. Add it to the list in `src/config/organizations/index.ts`.

No screen needs to change. When two or more organizations exist, an organization switcher appears in the sidebar by itself.

## Folder guide

```
src/
  config/organizations/   One file per business + the list of all of them
  api/client.ts           apiFetch: the one place requests are made (real API or mock)
  api/endpoints.ts        Every API path, in one place
  api/hooks.ts            SWR hooks: useItems, useHandovers, useMe
  api/session.ts          Keeps the sign-in token between reloads
  api/mock/               Mock API (server.ts) and the demo admin account (accounts.ts)
  auth/                   AuthProvider / useAuth (sign in, sign out) and RequireAuth
  data/mock.ts            Sample data generated from each config, served by the mock API
  types/                  Data shapes: domain, organization, stats, component props, navigation, api, auth
  utils/                  Reusable helpers: formatHours, shortDate, branchName, areaName, makeRandom, wait
  components/             StatCard, LocationChart, BarList, ItemsTable, StatusBadge, Sidebar, DataState
  pages/                  Login, Overview, LostItems, Handovers
  routes.tsx              All navigation in one place (plus LOGIN_PATH)
  stats.ts                The dashboard maths
  constants.ts            Product name, filter lists, limits
  App.tsx                 /login vs. signed-in routes
  Dashboard.tsx           Layout, organization/branch state, data loading, route rendering
```

## Privacy

The admin panel shows only counts, statuses, categories and places. It never shows phone numbers, emails, guest names or private match text.

## Going live with real data (later)

1. Add the four endpoints above to the API (the Worker in `apps/api` already verifies Firebase ID tokens for the mobile app; admin accounts need their own role, e.g. an `admin` custom claim plus the organizations they belong to).
2. Set `VITE_API_BASE_URL` in Vercel's environment variables and redeploy.

If admins should sign in through Firebase Auth like the mobile app, only `signIn` in `src/auth/AuthContext.tsx` changes: it would get a Firebase ID token instead of calling `/auth/login`. Everything else already sends the token as a Bearer header.

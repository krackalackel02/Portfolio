# Admin panel

`/admin/` is a private page where the owner signs in with Clerk and manages the site: uploads, gig text, alt text and photo ratings, added by later PRs. This first part is the foundation: the sign-in, an empty shell, and an API Worker that checks who's signed in.

It's off until the steps below are done (`features.admin.enabled` in `config/features.ts`). While it's off, `/admin/` isn't built at all and nothing on the site loads Clerk.

## How it works

```
/admin/ (static page) ──Clerk sign-in──▶ Clerk (email code)
   │
   └──GET /me, Authorization: Bearer <session token>──▶ admin-api Worker
                                                          1. Origin on ALLOWED_ORIGINS, else 403
                                                          2. token signed by the Clerk instance (CLERK_JWT_KEY),
                                                             right issuer, not expired, azp = the site origin, else 401
                                                          3. user id on ADMIN_USER_IDS, else 403
                                                          4. the route; anything unknown is 404
```

- **The site stays static.** The admin page is plain HTML plus a script. Clerk runs in the browser, and everything that needs trust happens in the Worker (see `DECISIONS.md`).
- **The page:** `src/admin/AdminPage.astro`, added to the build by `astro.config.ts` only when the flag is on. It's `noindex`, left out of the sitemap and not linked from the nav. `@clerk/clerk-js` is pinned in `package.json` and loads only on this page. Clerk's sign-in form (`@clerk/ui`, pinned to the version clerk-js expects) loads from the Clerk instance's own host.
- **Sign-in:** an email code only. There's no password, and no sign-up: sign-ups are off in Clerk and the page hides the link.
- **The Worker:** `admin-api/`, its own npm package, served at `admin-api.paulkallarackel.com`. It checks the session token with `jose`, using the instance's public key (no call to Clerk), or the instance's JWKS URL if the key isn't set. Failed checks get a bare `401`/`403` with no reason. After 10 failures a minute from one IP it answers `429`. Nothing is stored, and invocation logs are off.
- **Sessions:** Clerk's session lifetime is set to 7 days, so the owner signs in again at least weekly. Session tokens themselves last 60 seconds, and Clerk refreshes them in the background.

## Owner setup

Everything here is done by the owner. None of it is in the repo, and none of it costs money.

### 1. Clerk (done for the Development instance)

1. Create a Clerk application on the free plan (no card needed) at [dashboard.clerk.com](https://dashboard.clerk.com).
2. **User & authentication:** email address on, sign in with an email verification code, password off.
3. **Restrictions:** sign-up mode **Restricted** (invite only), so nobody else can make an account.
4. **Users → Create user:** `admin@paulkallarackel.com`. Copy its user id (`user_…`).
5. **Sessions:** maximum lifetime 7 days.
6. **Sessions → Customize session token:** add the claim `{ "email": "{{user.primary_email_address}}" }`, so `GET /me` can return the email. Without it, `/me` returns `email: null` and everything else still works.
7. **API keys:** copy the **publishable key** (`pk_test_…`), the **Frontend API URL** (`https://….clerk.accounts.dev`) and the **JWT public key** (PEM).

**Production instance (later, needs your OK).** The Development instance works on any domain but shows a "development mode" badge and has usage limits. A Production instance for `paulkallarackel.com` needs Clerk's DNS records (CNAMEs such as `clerk.paulkallarackel.com`) added in Cloudflare. It gets a new publishable key (`pk_live_…`), a new Frontend API URL (`https://clerk.paulkallarackel.com`), a new JWT key, and **a new user id** for the admin user. Redo steps 2 to 7 there, then update every value below.

### 2. The Worker

In your own Terminal, from `admin-api/`:

```bash
npm ci
npx wrangler secret put CLERK_JWT_KEY     # paste the PEM, all lines
npx wrangler secret put ADMIN_USER_IDS    # paste the user id, e.g. user_… (comma-separate if ever more than one)
```

Then set `CLERK_ISSUER` in `admin-api/wrangler.jsonc` to the Frontend API URL (it's public, so it goes through a PR), and deploy with `npx wrangler deploy`. Until `CLERK_ISSUER`, a key and `ADMIN_USER_IDS` are all set, every request fails closed with `500`.

Deploying creates the KV namespace and attaches the custom domain `admin-api.paulkallarackel.com`.

### 3. The site (Vercel)

Set these for Production and Preview, then set `features.admin.enabled` to `true` in a PR:

| Name                           | Value                                   |
| ------------------------------ | --------------------------------------- |
| `PUBLIC_CLERK_PUBLISHABLE_KEY` | the publishable key                     |
| `PUBLIC_ADMIN_API`             | `https://admin-api.paulkallarackel.com` |

With the flag on, a build without both fails. A production build also fails if `PUBLIC_ADMIN_API` isn't https.

## Configuration

| Name                                                | Kind               | Where                                  | Value                                                                                               |
| --------------------------------------------------- | ------------------ | -------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `CLERK_JWT_KEY`                                     | secret             | `wrangler secret put`                  | The instance's JWT public key (PEM). Preferred: verification makes no network call.                 |
| `CLERK_JWKS_URL`                                    | variable, optional | `wrangler.jsonc` or `.dev.vars`        | `<Frontend API URL>/.well-known/jwks.json`. Used only when `CLERK_JWT_KEY` isn't set. Cached.       |
| `ADMIN_USER_IDS`                                    | secret             | `wrangler secret put`                  | Comma-separated Clerk user ids. Changes with the Production instance.                               |
| `CLERK_ISSUER`                                      | variable           | `wrangler.jsonc`                       | The Frontend API URL, the token's `iss`.                                                            |
| `ALLOWED_ORIGINS`                                   | variable           | `wrangler.jsonc` (`.dev.vars` locally) | `https://portfolio.paulkallarackel.com,https://dev.portfolio.paulkallarackel.com`. Also `azp`.      |
| `AUTH_RATE_LIMIT`                                   | `ratelimits`       | `wrangler.jsonc`                       | Failed auth only: 10 per IP per 60 seconds, `namespace_id` `1002`.                                  |
| `IMAGES`                                            | R2 binding         | `wrangler.jsonc`                       | `portfolio-images`. Unused until the upload PR.                                                     |
| `ADMIN_KV`                                          | KV binding         | `wrangler.jsonc`                       | Created on first deploy. Unused for now.                                                            |
| `AI`                                                | Workers AI         | `wrangler.jsonc`                       | Free allowance. Unused until the AI drafts PR.                                                      |
| `GITHUB_APP_ID`, `…PRIVATE_KEY`, `…INSTALLATION_ID` | secrets (reserved) | `wrangler secret put`                  | For the save-to-repo PR: admin saves open a small PR that auto-merges when CI passes. Not read yet. |

## API contract

Base URL: `PUBLIC_ADMIN_API`. Every request sends `Authorization: Bearer <Clerk session token>` and no cookies. Responses are JSON with `Cache-Control: no-store`.

| Request       | Response                                                 |
| ------------- | -------------------------------------------------------- |
| `GET /me`     | `200 { "userId": "user_…", "email": "admin@…" \| null }` |
| `OPTIONS *`   | `204` with CORS headers for an allowed origin            |
| anything else | `404 { "error": "not_found" }` (after auth)              |

Errors: `401 unauthorized` (no token, bad signature, expired, wrong issuer or `azp`, pending session), `403 forbidden` (not on `ADMIN_USER_IDS`), `403 origin` (origin not allowed, no CORS headers), `429 rate_limited` (with `Retry-After: 60`), `500 server_error` (misconfigured).

In the page, don't call `fetch` yourself. Use the signed-in context:

```ts
import { whenSignedIn } from '../admin/session';

const { api, me } = await whenSignedIn(); // after sign-in and a successful GET /me
const res = await api('/photos', { method: 'GET' }); // adds the bearer token
```

Sections mount inside `<section data-admin-section="library|upload|ratings">` in `src/admin/AdminPage.astro`. A new route in the Worker goes in `admin-api/src/handler.ts`, after the auth check, and its method in `ALLOWED_METHODS` (`admin-api/src/origin.ts`).

## Local testing

1. `cp admin-api/.dev.vars.example admin-api/.dev.vars` and fill in the Development instance's values (gitignored). Then `cd admin-api && npm run dev` serves it at `http://localhost:8788`.
2. In the repo root, a gitignored `.env` with `PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_…` and `PUBLIC_ADMIN_API=http://localhost:8788`, then `TEST_ADMIN_ON=true npm run dev` (builds `/admin/` with the real Clerk while the flag stays off) and open `http://localhost:4321/admin/`.

Tests never use a real key: the Worker's tests generate a 3072-bit RSA key per run, and Playwright runs against a third build (`TEST_ADMIN_ON=true TEST_CLERK_STUB=true`, `dist-admin/`) where `@clerk/clerk-js` is replaced by `tests/e2e/support/clerk-stub.ts`.

## Content Security Policy

`/admin/` has its own report-only Content Security Policy in `vercel.json` (docs/SECURITY.md): the site policy plus the Clerk Frontend API hosts (`https://*.clerk.accounts.dev` for Development, `https://clerk.paulkallarackel.com` for Production) in `script-src` and `connect-src`, `https://img.clerk.com` in `img-src`, `worker-src 'self' blob:`, and the admin API (`https://admin-api.paulkallarackel.com`) in `connect-src`. Turnstile (`https://challenges.cloudflare.com`, for Clerk's bot protection) is already in the site policy. If `PUBLIC_ADMIN_API` moves to another host, change `ADMIN_API_ORIGIN` in `scripts/csp.ts` and run `npm run csp:write`.

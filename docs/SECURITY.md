# Security headers

Vercel sends these headers on every page. They're set in `vercel.json` (the `source: "/(.*)"` rule), and `tests/unit/security-headers.test.ts` checks each one.

| Header                                | What it does                                                                                                                                                                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Strict-Transport-Security`           | For two years, browsers only use HTTPS for `portfolio.paulkallarackel.com` and hosts under it, such as `dev.portfolio.`. It doesn't cover `gallery.` or `contact.`, which are siblings, not subdomains. Not `preload`, which is hard to undo. |
| `X-Content-Type-Options`              | `nosniff`: browsers trust the file type the server sends and never guess, so an image can't be run as a script.                                                                                                                               |
| `Referrer-Policy`                     | Other sites see only `https://portfolio.paulkallarackel.com` when someone follows a link out, never the full page address.                                                                                                                    |
| `X-Frame-Options`                     | `DENY`: no other site can show these pages in a frame (stops clickjacking). Older browsers read this one.                                                                                                                                     |
| `Content-Security-Policy`             | Only `frame-ancestors 'none'`, the modern, enforced version of `X-Frame-Options`.                                                                                                                                                             |
| `Permissions-Policy`                  | Turns off the camera, microphone, location, payments, USB and other device features. Only autoplay and encrypted media are allowed, for the Spotify player's frame.                                                                           |
| `Content-Security-Policy-Report-Only` | The full allow-list of where scripts, styles, images, frames and requests may come from. Report-only: browsers log what would be blocked in the console, but block nothing.                                                                   |

## The Content Security Policy

| Directive         | Allows                                                                                                                                                                                       |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `default-src`     | `'self'`: anything not listed below comes from the site itself.                                                                                                                              |
| `script-src`      | The site, the Spotify IFrame API (`open.spotify.com` serves the loader, which injects the real script from `embed-cdn.spotifycdn.com`), Turnstile (`challenges.cloudflare.com`), and hashes. |
| `style-src`       | The site's stylesheet and the inline `@font-face` rule, by hash.                                                                                                                             |
| `style-src-attr`  | `'none'`: no `style="…"` attributes (see below).                                                                                                                                             |
| `img-src`         | The site and `gallery.paulkallarackel.com`.                                                                                                                                                  |
| `font-src`        | The site.                                                                                                                                                                                    |
| `connect-src`     | The site, the contact Worker (`contact.`) and analytics (`stats.`).                                                                                                                          |
| `frame-src`       | The Spotify player and the Turnstile widget.                                                                                                                                                 |
| `object-src`      | `'none'`: no plugins.                                                                                                                                                                        |
| `base-uri`        | `'self'`: a page can't be tricked into loading its links from elsewhere.                                                                                                                     |
| `form-action`     | The site and the contact Worker, the only place a form posts to.                                                                                                                             |
| `frame-ancestors` | `'none'`: no framing, same as above.                                                                                                                                                         |

There's no `'unsafe-inline'` or `'unsafe-eval'` anywhere. The two inline blocks in `BaseLayout.astro`, the theme script and the `@font-face` style, are allowed by their SHA-256 hashes. Bundled scripts and CSS are never inlined (`vite.build.assetsInlineLimit: 0` and `build.inlineStylesheets: 'never'` in `astro.config.ts`), so they load from the site as files and need no hash.

### `/admin/` has its own policy

`/admin/` gets a second report-only policy from its own `vercel.json` rule (`source: "/admin(/.*)?"`), so Clerk's hosts are never allowed on the public pages. It's the site policy plus:

| Directive     | Adds                                                                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `script-src`  | The Clerk Frontend API, which serves Clerk's UI script: `https://*.clerk.accounts.dev` (Development instance) and `https://clerk.paulkallarackel.com` (Production, later). |
| `connect-src` | The same Clerk hosts and the admin API, `https://admin-api.paulkallarackel.com`.                                                                                           |
| `img-src`     | `https://img.clerk.com` (profile pictures).                                                                                                                                |
| `worker-src`  | `'self' blob:`, which Clerk's CSP guide asks for.                                                                                                                          |

Vercel applies every header rule whose `source` matches, in order, and the later rule wins for the same header, so the admin rule must stay after the site-wide one; a unit test checks that. The admin policy is generated from the site policy (`adminPolicy()` in `scripts/csp.ts`): `npm run csp:write` rewrites both, and `npm run csp:check` fails if the admin one drifts. Clerk's UI injects its own `<style>` blocks, which this policy reports; check the console on `/admin/` before enforcing, and if Clerk's styles are the only reports, consider Clerk's `nonce` support rather than `'unsafe-inline'`.

### Keeping the hashes right

Changing an inline block changes its hash. After `npm run build`:

- `npm run csp:check` compares every inline `<script>` and `<style>` in `dist/**/*.html` with `vercel.json`. It fails on a missing or stale hash, on an inline event handler (`onclick="…"`), and on any `unsafe-` source. CI runs it after the build.
- `npm run csp:write` rewrites the hashes in `vercel.json` from the build, in both the site and the `/admin/` policy. Commit the result.

`tests/e2e/security.spec.ts` serves each built page with the real `vercel.json` headers (`astro preview` doesn't send them) and fails if the browser reports a violation, in Chromium and WebKit.

Astro also writes some inline blocks itself, and they need hashes too: the `<style>` that scopes a `transition:name` or `transition:persist` element (the music player), and the `astro-island` loader script if a framework component is ever hydrated. Astro generates these, so their text, and so their hash, can change when Astro is upgraded or a transition is added. CI's `csp:check` then fails with "inline style … isn't in style-src": run `npm run build && npm run csp:write` and commit `vercel.json`. The same applies when two PRs that both change inline blocks merge: whichever merges second refreshes the hashes.

An inline block must be the same in every build. Don't put the version, commit or an environment value in one, or its hash changes on every deploy.

### Style attributes (follow-up before enforcing)

A `style="…"` attribute is blocked by `style-src-attr 'none'` once the policy is enforced. `npm run csp:check` and the e2e test show them as warnings for now, not failures. The hero and `ResponsiveImage`'s `position` prop (`object-position`) and the placeholder `background-image` use them.

Before enforcing, move them off attributes, rather than weakening the policy with `'unsafe-hashes'` or `style-src-attr 'unsafe-inline'`:

- Crop points: a small set of utility classes (`object-[50%_30%]`, or named ones like `crop-top`) chosen from the content value.
- Per-photo values such as the placeholder URL: set a CSS custom property from a class, or from a script with `element.style.setProperty()`, which CSP allows.

## Switching the policy on after launch

1. Deploy and browse every page (gallery, a gig, the player, the contact form) with the console open. Fix every `[Report Only]` message, or add the source it names if it's genuinely needed.
2. Clear the style attribute warnings above.
3. In `vercel.json`, delete the small `Content-Security-Policy` (`frame-ancestors 'none'`) header, then rename `Content-Security-Policy-Report-Only` to `Content-Security-Policy` in both rules (site and `/admin/`). The full policy already has `frame-ancestors 'none'`.
4. Update the `is report-only until launch` test in `tests/unit/security-headers.test.ts` to expect `Content-Security-Policy`.
5. Test on a preview deployment first. Vercel's preview toolbar loads scripts from `vercel.live`, which the policy blocks there; that's expected, and production has no toolbar.

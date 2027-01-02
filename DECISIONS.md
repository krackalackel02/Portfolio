# Decisions

## Vercel plan: Hobby

The site is a personal, non-commercial portfolio, so it runs on Vercel's free Hobby plan. Pro was rejected because there are no sales or paid commissions through the site. If that changes (for example, selling prints), revisit the plan before launch, because Hobby is for non-commercial use.

## Production branch: main

Production deploys from `main`, and `master` is never used. This replaces the original brief's `master` so the repo keeps GitHub's default. `dev` is the dev branch, and everything reaches `main` by pull request.

## Cloudflare R2 enabled on the free allowance

The owner approved enabling R2 (2027-01-01) to host `gallery.paulkallarackel.com`. The expected usage (WebP sizes plus full JPGs) stays within R2's free allowance. Any paid upgrade or spend beyond it needs fresh approval.

## Slugs are the Drive folder names

A gig or series slug is its Drive `Photography/` folder name, lowercased and hyphenated (for example `2026-11-30-concert-lumen-kid`). Including the date keeps repeat gigs by the same artist apart, and matching the folder names means no separate naming step. Short artist-only slugs were rejected because they clash on a second gig.

## Artist pages

`/gallery/artists/<artist>` gathers every gig with that `artist` value, newest first, and each gig page links to it. It's built at build time from the content YAML, so images stay in their per-gig R2 folders and never move. Per-artist subdomains were rejected because each would need its own DNS record and certificate. This is an addition to the original brief (a minor bump), approved 2027-01-01.

## Image sync and content are separate skills

`portfolio-image-sync` only moves Drive TIFFs into R2. `portfolio-content` only turns what's in R2 into `content/` YAML. They share one thing: a `<file>.meta.json` per photo in R2 (dimensions, sizes, camera specs, never GPS). The site itself never reads these files, so the build still has no manifest or image processing.

## Photo source: the Exports JPEGs

The site publishes every JPEG in an event's Drive `Exports/` folder: the finished edits, the same as on Instagram. Each JPEG is one photo, and its file name (made URL-safe) is its name on the site, so `-Edit-2` and `-Duplicate` exports are separate photos. The download is the export itself, and WebPs are made from it. TIFF masters in `Edits/` were dropped for now, because not every concert has them and it avoids guessing which version is final (owner's decision, 2027-01-01). The 4 earlier TIFF-based uploads were deleted from R2.

## A 400px size for phone grids

The owner approved a fourth WebP size, 400px wide, on 2027-01-02, so phone grids load a file about a third the size of the 800. `sync.py` now makes 400, 800, 1600 and 2400 (only sizes no wider than the photo; one below 800 also gets its own width). Photos already in R2 get it with `sync.py add-size 400`: a dry run by default, it shrinks each photo's 1600 WebP, uploads only the new `-400.webp` with `--ignore-existing`, and adds 400 to that photo's meta.json. Re-converting from the Drive JPEGs was rejected because it needs Drive and would re-upload every size. The content YAML only lists 400 once the backfill has run, through `content.py refresh-sizes`, because the site must never ask for a file that isn't in R2. Going from 1600 to 400 re-encodes an already-compressed WebP, which is invisible at 400px.

## Protecting main with free rulesets

The repo is public, so GitHub Free rulesets can enforce the CI gate: "Protect main" requires a PR, the CI checks, and an up-to-date branch, with no force pushes, deletion or bypass, not even for the admin. Required approvals are 0 because GitHub doesn't let you approve your own PR. "Protect release tags" lets only admins create, move or delete `v*` tags. Going private was rejected, because enforcing this there needs GitHub Pro. The workflow layout copies the owner's Plane repo.

## Static output, no SSR adapter

The site builds with Astro's `static` output: every route is pre-rendered HTML at build time and served from Vercel's CDN. Nothing on the site needs per-request rendering (the contact form posts to a separate Cloudflare Worker), so static is faster, cheaper and works with JavaScript disabled. An SSR adapter (`@astrojs/vercel`) was rejected because it adds a dependency and serverless functions for no benefit; this is how the spec's "server-rendered HTML per route" is met.

## Version injection

`astro.config.ts` reads `version` from `package.json` and defines `import.meta.env.PUBLIC_APP_VERSION` through Vite's `define`, so the label is baked into the HTML at build time. The choice between `X.Y.Z` and `X.Y.Z-dev.<shortsha>` is a pure function in `src/lib/version.ts` that takes `APP_ENV`, `VERCEL_ENV`, `VERCEL_GIT_COMMIT_REF` and the commit SHA as inputs, so it's unit-tested without touching the environment. Reading the version at runtime or from a generated file was rejected as needing more moving parts.

## Test environments

Pure-logic tests run in Vitest's Node environment. Component tests (`*.dom.test.ts`) render through Astro's container API and run in jsdom with Vite's SSR transforms (a small custom environment), because Astro components only compile for the server while Testing Library and `vitest-axe` need a DOM. happy-dom was rejected as less complete for axe, and Vitest browser mode as heavier than needed; colour contrast, which jsdom can't compute, is checked by `@axe-core/playwright` in the e2e suite.

## Husky + lint-staged pre-commit

Husky + lint-staged pre-commit, matching the Plane repo; replaced the hand-rolled `.githooks` hook. `npm ci` installs it through the `prepare` script, so nobody has to remember `git config core.hooksPath`. The hook formats and lints staged files, then runs `check.py`, the skill tests and the unit tests.

## TypeScript pinned to ~6.0

`typescript` is pinned to `~6.0.3` although 7.x is out, because typescript-eslint supports only `<6.1` and `@astrojs/check` only 5.x and 6.x. Taking 7.x now would break `npm run lint` and `npm run check`. Lift the pin once both packages list TypeScript 7 in their peer dependencies (`npm view typescript-eslint peerDependencies`).

## Phase 8: contact worker

The contact Worker (`worker/`) is its own npm package with `wrangler`, `typescript`, `vitest` and `@cloudflare/workers-types`, all on the approved list. It has its own CI job ("Worker": typecheck, tests, and a `wrangler deploy --dry-run` that uploads nothing). The root `tsconfig.json` excludes `worker/`, so `astro check` doesn't type-check Worker code against the site's types. The logic lives in pure modules, with `fetch` and the bindings passed in, and it's tested with plain Vitest in Node. `@cloudflare/vitest-pool-workers` was rejected as unnecessary, because nothing needs the real runtime.

- **Sending:** the structured `env.EMAIL.send({ from, to, replyTo, subject, text })` API, so there's no MIME builder and no dependency. The binding is restricted to `no-reply@paulkallarackel.com`. The recipient is the `CONTACT_TO_EMAIL` secret, never committed. The Workers Free plan allows sending only to verified destinations, and that's the only recipient here.
- **Rate limit:** the Workers rate-limiting binding, 3 per IP per 60 seconds. Its period can only be 10 or 60 seconds, so it covers the per-minute limit only.
- **Daily limits (owner's rules, 2027-01-02):** at most 5 sent messages per visitor network per UTC day, 10 attempts (submissions that reach Turnstile), and 50 sent messages a day in total. They're counters in a KV namespace (`CONTACT_STORE`), keyed by HMAC-SHA256 of the network key with a random daily salt that expires after 48 hours, the same approach as the analytics Worker, so no IP is stored. A Durable Object would be exact, but KV is simpler and enough here; its eventual consistency can let one or two extra through in a burst, which the per-minute binding bounds. Only successful sends count towards the 5; the attempt cap (10, not the suggested 20) keeps each network to 10 KV writes a day, so the account's 1,000 free writes (shared with analytics) can't be used up by a few attackers. Any KV failure before sending fails closed with 503 and the email link. The handler runs cheap checks first, so junk costs no KV operations.
- **Nothing else stored or logged:** no message content in KV, D1 or Durable Objects, and invocation logs are off. Failures log an event name and an Email Service error code only.
- **Responses:** JSON for the enhanced form. A plain HTML page with the same status code goes to a form post without JavaScript (`Accept: text/html`), per spec section 9. Turnstile itself needs JavaScript, though, so a no-JS submission always fails the Turnstile check and gets the error page. The site should show the `hello@` email link as the no-JS path. This is a conflict in the spec for the owner to settle.
- **Hardening:** the body is read with a streamed 16 KB cap. IPv6 visitors are rate-limited by /64. Turnstile tokens must come from an allowed hostname. Names lose control, bidi and zero-width characters and `< > "`. Emails must be printable ASCII, so internationalised addresses are rejected, and those visitors can use the email link.
- **Deploy later:** nothing was deployed and no secrets were created. `docs/CONTACT.md` lists the owner's steps. The spec §14 deploy-on-merge job is deferred to Phase 12 (deploy and domains), because it needs a Cloudflare API token stored as a GitHub secret. That token needs the owner's approval.

## Phase 3: content model

### Collections and loaders

Five collections in `src/content.config.ts`, all on Astro's built-in `glob()` loader: `series` (`content/series/*.yaml`, series and gigs in one collection with a `kind` discriminator), `artists` (`content/artists/<artist-slug>.yaml`, optional), `events` (`content/events/*.yaml`), `site` (the single `content/site.yaml`, entry id `site`) and `pages` (`content/pages/*.md`, licensing for now). The `file()` loader was rejected for `site.yaml` because it treats a top-level object's keys as separate entries, not one singleton. Entry ids are always the file name: Astro's default id would come from a `slug` field and hide a slug/file-name mismatch.

### Schemas live in src/lib

The Zod schemas are in `src/lib/content-schema.ts` (imported from `astro/zod`), so Vitest tests them directly without the Astro runtime, and the config just wires them to loaders. Gigs and series are a discriminated union, so a gig must have `artist` and `date`. `venue` and `city` are optional (owner's decision, 2027-01-02). `year` is always required: `content.py` writes `year: "TODO"` for a folder with no date. Objects are strict (a misspelt field fails instead of vanishing), and every string rejects the word `TODO` (`/\bTODO\b/`), the marker `portfolio-content` writes for the owner's missing info. A contract test runs the real `content.py` and checks that its drafts fail only on TODOs and pass once they're filled in.

### Cross-entry checks run in the loader

Slug = file name, "an event's `series` must exist" and "an artist file's name is `artistSlug(name)`" can't be expressed in a per-entry schema. They're pure functions in `src/lib/content-links.ts`, run by a thin wrapper around `glob()` in `config/content-loaders.ts` after each collection loads, so a broken link fails `astro sync`, `astro check` and `astro build`. The events loader reads series slugs from the `content/series` file names, and the artists loader reads the gigs' `artist` values from the series files, because loaders can't see other collections. An artist file no gig uses is only a warning, since it may be written before the gig. In `astro dev`, glob's watcher re-syncs a changed file without the wrapper, so these checks run again on restart or build. The wrapper lives in `config/` because it uses `node:fs`, which src/ forbids. Rejected: `reference('series')` (Astro doesn't check the target exists at build), checking in a page (only runs if that page renders it), and a separate validation script (one more thing CI and the hook must remember).

### Helpers take plain data

`src/lib/images.ts`, `specs.ts`, `sort.ts`, `artists.ts` and `filters.ts` work on entry data (`entry.data`), not Astro entries, so pages and tests share them. Image URLs only use sizes listed in the YAML, matching what `portfolio-image-sync` uploads. The artist slug drops accents and lowercases and hyphenates the name, independently of the R2 folder.

### Music lives per artist

Spotify tracks live in `content/artists/<artist-slug>.yaml` (`music: { tracks, playlist }`), not in the gig file (owner's decision, 2027-01-02). A gig finds its artist file by `artistSlug(artist)`, and `musicForGig()` returns that file's music or nothing. `music` was removed from the gig schema rather than kept as a per-gig override, so there's one source of truth and a repeat gig by the same artist needs no copy. The artist file's `name`, when present, is also the display name on the artist page and in filters; otherwise the newest gig's spelling is used. Artist files are optional.

### Tags

Series, gigs, events and artists have optional `tags`, stored lowercase, de-duplicated by slug, at most 10. URLs and the gallery filter (`?tag=`) use the slug form (`toSlug`, shared with artist slugs). It adds no route: tag pages can come later if wanted.

### Filter values come from the content

`parseFilters(params, options)` keeps only the values `filterOptions()` found in the content, so a stale or hand-edited link can't show an empty grid.

### YAML in tests goes through Astro's public API

Tests parse fixtures with `parseYamlFile()` in `config/content-loaders.ts`, which runs Astro's public `file()` loader from `astro/loaders` with a minimal context, so dates and other YAML types come out exactly as in the build. Importing `@astrojs/internal-helpers/yaml` or `yaml` directly was rejected because neither is a declared dependency (both only arrive through Astro), and adding one needs approval. Running the whole content layer per test was rejected as slow. The same function reads gig artists for the artist-file check.

## Phase 2: design system

### Font: Geist Mono, one face for everything

The wordmark, nav and body text all use Geist Mono (`@fontsource-variable/geist-mono`, OFL). It's a clean, evenly spaced variable monospace (weights 100–900 in one file) that reads as editorial rather than "code" at large sizes, and stays legible for short prose and captions. One face keeps the page sparse and means a single ~23 KB download. Only the latin subset is declared, with `font-display: swap`, and that one file is preloaded. The `@font-face` rule is inlined in `BaseLayout.astro`, not `global.css`, so the preload and the rule share the same hashed URL. JetBrains Mono and IBM Plex Mono were rejected as more "developer" in tone (Plex also has no variable package), and a second text face was rejected as unnecessary weight for a site that is mostly images.

### Colour tokens

Light: paper `#ffffff`, ink `#111111` (18.9:1), muted `#666666` (5.7:1), image block `#f2f1ee`, hairline `#e6e6e6`. Dark: paper `#111111`, ink `#ececec` (16.0:1), muted `#9e9e9e` (7.1:1), block `#1c1c1c`, hairline `#2a2a2a`. There's no accent colour: the photos supply the colour. Muted text also passes AA on the image block in both themes (5.1:1 light, 6.4:1 dark), and `tests/unit/tokens.test.ts` checks every pair so a later tweak can't quietly break contrast. Radii are left at 0 by convention (square images and blocks); Tailwind's default radius scale stays available for the round music button in Phase 7.

### Theme mechanism

An inline script in `<head>` (`THEME_INIT_SCRIPT` in `src/lib/theme.ts`) reads `localStorage.theme` in try/catch, falls back to `prefers-color-scheme`, and sets `data-theme` on `<html>` before the body is parsed, so there's no flash. The CSS overrides the colour variables for `[data-theme='dark']`, and for `prefers-color-scheme: dark` when no `data-theme` is set (JavaScript off, or the `themeToggle` flag off, in which case the script isn't emitted and the site simply follows the system). The toggle is a real button with a fixed name ("Dark theme") and `aria-pressed`; its `title` names the next mode ("Switch to light theme"). A changing name combined with `aria-pressed` was rejected because screen readers would announce contradictory states. The icon is chosen by CSS from `data-theme`, so it's right from first paint, and the toggle is hidden without JavaScript. The head script and the toggle also set both `theme-color` metas to the resolved theme's paper colour (`THEME_COLOR`), so the browser UI matches a stored choice that differs from the system; the media-query pair stays as the no-JavaScript default. The toggle's script (`src/lib/theme-toggle.ts`) is already safe for Phase 7's `ClientRouter`: clicks are delegated from the document, and the theme is re-applied on `astro:after-swap`, because a swap resets `<html>`'s attributes. The toggle lives in the header (spec §10 and the owner's brief); spec §7 also lists it in the footer, but one control is simpler than two kept in sync.

### Navigation: two header links, the rest in the footer

Spec §7 lists four nav items (About me, Events, Gallery, Contact); the owner's brief asks for a header with two text links (About, Gallery) and two icons (Instagram, theme). The header follows the brief; Events and Contact sit in the footer nav with Licensing and Instagram, so all four spec items are on every page. `src/lib/nav.ts` keeps the spec's list and order with a `header` flag per item, and links are labelled "about"/"gallery" in lowercase to match the wordmark. This is a deviation from §7 the owner should confirm.

### Mobile nav: inline, no menu button

With only two links and two icons, the nav fits inline down to 320px. Below the `lg` breakpoint (1024px) the header is stacked: the wordmark row, then the nav at full width with links left and icons right. From `lg` up it's one row. The layout is set by the breakpoint, not by where flexbox happens to wrap, so it doesn't jump around between widths; Playwright checks it at 320, 640, 768, 820, 1023, 1024 and 1440px. Every control is at least 44×44px. A menu button was rejected because it would hide just two links behind an extra tap and needs JavaScript; inline works with JavaScript off.

### Titles and voice

Every `<title>` is `<Page> · Paul Kallarackel`, and the home page is `Paul Kallarackel · Concert photography` (owner's choice). `BaseLayout` takes the page name as `title` and builds the full title with `pageTitle()` in `src/lib/title.ts`, so pages can't drift from the pattern. Site copy is written in the first person. The footer privacy line is "Visits are counted anonymously. No cookies, and your IP address is never stored.", matching the owner's choice of first-party, cookie-free analytics (added by a separate stream); the layout adds no analytics script itself.

### Cascade layers

Every rule the dark theme or reduced motion overrides lives in `@layer theme` in `global.css`, with the overrides in the same layer (higher specificity) or in `base` (a later layer). An unlayered rule beats every layered rule whatever its specificity, so an unlayered `:root` block had stopped dark mode setting `color-scheme: dark` and reduced motion zeroing `--duration-*`. `tests/unit/tokens.test.ts` fails if a `:root` rule appears outside a layer, and Playwright checks both computed values.

### Safe areas

The viewport is `width=device-width, initial-scale=1, viewport-fit=cover` (`src/lib/head.ts`), with zoom never disabled. The header, main and footer pad with `px-page-safe`, `pt-page-safe` and `pb-page-safe`, which use `max(var(--spacing-page), env(safe-area-inset-*))`, so content clears the notch and rounded corners in landscape. The focused skip link is offset the same way. Leaving `viewport-fit` at its default was rejected, because the fixed music button (Phase 7) needs the insets anyway.

### Analytics: first-party, not Cloudflare Web Analytics

Spec §10 named Cloudflare Web Analytics. The owner has since chosen a first-party, cookie-free setup built by a separate stream, which adds an `<Analytics />` component to the layout later. The footer's privacy line reflects that choice, and Phase 2 adds no analytics script.

### Content Security Policy

The two inline blocks in `BaseLayout.astro`, the theme init script and the `@font-face` style, are allowed by their SHA-256 hashes in `script-src` and `style-src`, never by `'unsafe-inline'`. See the security headers section below.

## Security headers and a report-only CSP

`vercel.json` sends HSTS (two years, subdomains, no `preload`, which is slow to undo), `nosniff`, `strict-origin-when-cross-origin`, `X-Frame-Options: DENY` with an enforced `frame-ancestors 'none'`, and a `Permissions-Policy` that turns off device features and delegates only autoplay and encrypted media to `open.spotify.com`. The full Content Security Policy is sent as `Content-Security-Policy-Report-Only` until launch, so a missed source logs a console message instead of breaking the site. docs/SECURITY.md explains each header and how to enforce it.

- **Not Astro's built-in CSP.** Astro 7 has `security.csp`, but it writes the policy into a `<meta>` tag, which is always enforced, can't be report-only, can't set `frame-ancestors`, and doesn't support `<ClientRouter />`, which Phase 7 plans to add. One header in `vercel.json` has none of those limits.
- **Hashes from the build.** `scripts/csp-hashes.ts` (logic in `scripts/csp.ts`, unit-tested) hashes every inline `<script>` and `<style>` in `dist/**/*.html`. `npm run csp:check` in CI fails on a missing or stale hash or an inline event handler, and `npm run csp:write` updates `vercel.json`. It uses Node's built-in TypeScript support, so no new dependency. Astro's own generated inline blocks (the transition-scope `<style>`) are hashed the same way, and can change on an Astro upgrade.
- **Nothing bundled is inlined.** `vite.build.assetsInlineLimit: 0` and `build.inlineStylesheets: 'never'` keep Astro's bundled scripts (such as the theme toggle's) and CSS as files under `'self'`. Otherwise Vite inlines small ones, and their hashes would change with every code edit. The cost is one small extra request.
- **`style-src-attr 'none'`.** `style="…"` attributes would be blocked once enforced, so they're warnings for now and must move to classes before launch, rather than allowing `'unsafe-hashes'` or `'unsafe-inline'`.
- **No report endpoint.** Violations only show in the browser console. A `report-to` collector can be added later if needed.

## Phase 7: music player core

**Base music: shuffled tracks from Spotify's "lofi beats".** The owner asked for "any lofi beats playlist", then for the site-wide music to shuffle rather than play a playlist in order. `features.music.base` holds 25 tracks (URI, title, artist) taken from Spotify's own editorial "lofi beats" playlist (`spotify:playlist:37i9dQZF1DWWQRwui0ExPn`), with the playlist kept as the fallback when `tracks` is empty. The list came from the first 25 entries of the public embed page (`https://open.spotify.com/embed/playlist/37i9dQZF1DWWQRwui0ExPn`, its embedded `__NEXT_DATA__` JSON), with no API key. Verified on 2027-01-02: the playlist's oEmbed returned `"title":"lofi beats"`, and the track oEmbed for 4 of the tracks (derby, Reminisce, apricity, cooked) returned matching titles. Spotify's playlist changes over time; the copied list doesn't, so refresh it by hand if tracks disappear.

**Song lists are per artist.** Artists' `music` (tracks, or a playlist) lives in `content/artists/<slug>.yaml`, so every gig by an artist shares one list. Opening a photo switches to its artist's music unless a track by that artist is already playing. If the artist has no tracks, the player uses their playlist, and if they have neither, the base music.

**Matches the content schema.** The player's `MusicSource` and `MusicTrack` have the same shape as `Music` in `src/lib/content-schema.ts`, with `title` and `artist` optional. `parseMusic` returns an artist file's `music` unchanged, and a type-level and unit test check this. A track with no title shows its artist, or the artist's name. The player only accepts real 22-character base62 Spotify IDs, and the content schema checks the same rule, so an ID the player would skip fails the build with a clear message instead of quietly falling back to the base music.

**Rotation.** The player starts a list (an artist's, or the base) on a random track, then plays the rest in a shuffled order, one after another, wrapping around. Because it's a fixed order with unique URIs, nothing repeats back-to-back. Next follows the same order. A track counts as finished when the embed's `playback_update` goes from playing to paused at the track's end. It also counts when it pauses at 30 seconds, where signed-out visitors' previews stop, or when it resets to 0 straight after the end. A pause mid-track isn't an end, and neither is a pause the visitor asked for. A single-track list just stops. The logic is pure (`src/music/rotation.ts`: `shuffleOrder`, `nextInRotation`, `trackAfter`, `isTrackEnd`) and tested with the fake controller.

**Modules in `src/music/`, side effects injected.** Track choice, rotation, URI validation, stored state, the autostart policy and the Spotify IFrame API wrapper are separate modules. `player.ts` wires them to the markup, with storage, the API loader, randomness and the document passed in. Tests use the in-memory storage and fake IFrame API in `src/music/testing.ts`, so no test touches the network. Music from the page or from events is validated (`parseMusic`), so malformed data falls back to the base music.

**Limits of the IFrame API.** It can't list a playlist's tracks (that needs the signed-in Web API), so a fallback playlist plays from the embed's own start, and Next is disabled for it. It has no volume or mute control, so the stored "mute state" is `pausedByUser`: once the visitor presses Pause, nothing autostarts on later pages. Stored state is version 2. It dropped v1's unused `wasPlaying` and keys selections by artist; v1 data keeps its view and pause state, and its selection is dropped.

**Playback across navigation depends on the browser.** `transition:persist` keeps the player element. In browsers with `Element.prototype.moveBefore()` (Chromium), the iframe moves without reloading and music carries on. Elsewhere (Safari, including every iOS browser, and Firefox) Astro falls back to `replaceWith()`, which reloads the iframe. On `astro:after-swap` the player detects this, recreates the embed at the saved track and position, and tries to resume if music was playing and the visitor hadn't paused. Safari will usually refuse that play (no user gesture since the iframe reloaded), so the player shows "play" and, as on the first page, the next click or Enter anywhere resumes it. This falls short of spec §8's "keeps playing across navigations" on those browsers, and is listed in the PR for the owner's OK. Playwright checks both paths: the Spotify stub refuses `play()` after a swap until the next gesture, and the test expects playing on Chromium and paused-then-resumed-on-click on WebKit. A back/forward-cache restore (`pageshow` with `persisted`) also shows the paused state and resumes on the next gesture.

**Autostart ignores the player's own controls.** The first click or Enter anywhere starts music, except inside the player: expanding it doesn't start music, and the play button starts it itself. A refused play resolves to the paused state after a timeout and never throws. "Now playing" is announced once per track, and only once it's actually playing.

**Flag check: `musicEnabled()`.** `music` is a settings group, so `isEnabled('music')` doesn't type-check. `src/music/config.ts` exports `musicEnabled()`, which reads `features.music.enabled`, and `MusicPlayer.astro` uses it as the `enabled` default.

**Integration contract.**

- Put the player in the base layout once; `transition:persist="music-player"` is already on its root.
- Gig and artist pages add `<script type="application/json" data-music>{"artist": "<slug>", "title": "<name>", "music": {...}}</script>`. It's read on load and on each `astro:page-load`, and `gig` is accepted in place of `artist`.
- The maximised view calls `dispatchMusicEvent(document, { type: 'photo-open', artist, title, music })` with the photo's artist's music.

## `@claude review` bot

Pull requests get an on-demand review from Anthropic's `anthropics/claude-code-action` (v1), started by the owner commenting `@claude review`. It authenticates with the owner's Claude subscription token (`CLAUDE_CODE_OAUTH_TOKEN` from `claude setup-token`), so it uses the plan's allowance and adds no billing; an API key was rejected because it bills separately. The model is Sonnet (`--model claude-sonnet-5-5`, with `--max-turns 30`) to keep usage low. The review rules live in `REVIEW.md`, read from `main` so a PR can't rewrite its own rules.

- **Who can start it:** the job runs only when the comment starts with `@claude review`, is on a pull request, and comes from `author_association == 'OWNER'` and the login `krackalackel02`. `pull_request_target` is never used, the comment text never reaches a `run:` step, and pull requests from forks are skipped (the action's `allow_fork_prs` default).
- **What it can do:** `--permission-mode default` makes `--allowedTools` a strict list: reading files, `git diff`/`log`/`show`, `gh pr view`/`diff`/`comment` and the inline-comment tool. Edits, commits, pushes, `gh pr review`, `gh pr merge` and `gh api` are denied. The action's default auto mode was rejected because its safety review can allow commands outside the list.
- **Prompt mode, not tag mode:** giving the action a `prompt` runs it in agent mode, which has no tracking comment or commit wrappers, so the workflow checks out the PR head itself (`refs/pull/<n>/head`, credentials not persisted).
- **Permissions:** `contents: read`, `pull-requests: write`, and `id-token: write`, which the action needs to get the Claude GitHub App token. Both actions are pinned to full commit SHAs. `scripts/tests/test_claude_review_workflow.py` checks all of this.

## Phase 7: music player on every page

**On hold: music is off by default.** The owner (2027-01-02) doesn't want cookies on the portfolio and wants a working site first, so `features.music.enabled` is `false`. With it off, `BaseLayout` renders no player, no music script, no autostart listeners and no `pb-player` padding, and nothing contacts a Spotify host; `tests/e2e/music-off.spec.ts` checks that on every device project. Everything below is built and tested, ready to switch on. Playwright keeps testing it through a second build made with `TEST_MUSIC_ON=true` (`dist-music/`, served next to the normal build by `tests/e2e/support/serve.mjs`); `musicEnabled()` honours that variable only for that test build. Still open for the owner: whether Spotify should load only when the visitor presses play (the cookie question).

**Gestures that start music, and why not a fake click.** Autostart and resume listen in the capture phase for `pointerup`, `touchend`, `click` and `keydown` (Enter or Space), plus a passive `wheel` as a best effort. `pointerdown` and `touchstart` aren't used, because browsers don't count them as user activation on touch screens. The listeners stay armed until playback actually starts, so a refused gesture (a wheel scroll, or Safari after the embed reloads) just waits for the next one; a tap that fires `pointerup`, `touchend` and `click` starts music once. A synthetic "phantom" click on page load can't unlock audio: browsers ignore untrusted (script-created) events for autoplay, so waiting for a real gesture is the most that's possible.

**Mounted once, with the ClientRouter.** `BaseLayout.astro` renders `<MusicPlayer />` as the last child of `<body>`, outside `<main>`, and adds Astro's `<ClientRouter fallback="swap" />` so `transition:persist` keeps the same player element (and its embed) between pages. View transitions are only there for the player: `transition:animate="none"` on `<html>` turns off the page animation, and `fallback="swap"` swaps in place in browsers without the View Transitions API rather than reloading. The theme toggle already re-applies the theme on `astro:after-swap`, and the skip link is a same-page hash link the router hands to the browser, so both keep working; Playwright checks them after a client navigation.

**Focus after navigation.** The router doesn't move focus, so `src/lib/router-focus.ts` runs on `astro:after-swap`, as spec §11 asks: focus inside a persisted element (the music player) stays put; a URL hash that names a focusable element focuses it; otherwise `<main id="main">` gets focus (with `preventScroll`). `after-swap` only fires on navigations, so a first load never has focus taken away.

**Page scripts use `onPage()`.** Module scripts run once per full load, but the router swaps pages without one. Any page-scoped script (the gallery, the maximised view, GSAP reveals, filters) must set itself up through `onPage()` in `src/lib/lifecycle.ts`. `init` runs at once for the current document, because Astro fires the first `astro:page-load` only on window `load`, after every image, which is far too late on a photo site. That first page-load is skipped; after each `astro:before-swap` (which runs the cleanup `init` returned, so listeners, `gsap.context()`s and ScrollTriggers go before the old DOM does) the next page-load runs `init` again. The bundled script runs on every page, so each `init` must be a no-op off its own page: use the root-scoped form, `onPage('[data-gallery]', (root) => cleanup)`, which only calls `init` when the root exists, or check for the root and return early. Site-wide code outside `<main>` (the player, the theme toggle) binds once, as it does now.

**Look.** The player is one hairline (`--color-line`) box on paper, bottom-right. Collapsed, it holds only the bar: the Spotify icon with the word "music" (the toggle; its accessible name stays "Music: show player", which contains the visible word) and "play"/"pause", both 44px tall. Expanded, the box grows to 20rem (full width minus the page margins below 40rem): the track and artist from the YAML with "hide", then "next" and "spotify ↗", the preview note, the 80px embed on the block colour, and the bar as the bottom row. Visible labels are short and lowercase; each button or link keeps the spec's longer accessible name ("Hide player", "Next track", "Open in Spotify"), which contains the visible word. Spec §8 asked for a round button with the Spotify icon; the owner chose the Spotify icon plus the word "music" in the bar instead (resolved 2027-01-02). The indicator is three thin bars that move only while music plays, and stand still under reduced motion. There's no expand or collapse animation.

**Spotify icon.** The collapsed bar and the no-JS "Listen on Spotify" link use the official Spotify icon, following Spotify's design guidelines (developer.spotify.com/documentation/design, read 2027-01-02):

- The path is copied unchanged from Spotify's 2024 icon kit (`2024-spotify-logo-icon.zip`, `Primary_Logo_Black_RGB.svg`) into `src/components/SpotifyIcon.astro`. It is never rotated, stretched, filled differently, combined with other shapes or used inside a sentence.
- Colour: only the monochrome versions, since the background isn't always pure black or white. Pure black (`#000`) on the light theme, pure white (`#fff`) on dark, never the site's ink or a custom colour.
- Size: 23px tall, over the 21px minimum for digital use.
- Clear space: at least half the icon's height (11.5px) on every side. There's 12px of padding before it and a 12px gap to the word "music", and the bar is 48px tall, which leaves 12.5px above and below.
- The icon may stand alone in tight spaces. Here it sits next to "music", which also attributes the music to Spotify (the guidelines ask for Spotify content to be attributed with the logo or icon).

Playwright checks the size, the clear space and the colour in both themes on every device project. The word "music" stays visible, and the accessible name stays "Music: show player".

**Clearance and forms.** `BaseLayout` adds a `pb-player` utility (in `global.css`) to `<body>` when music is on: bottom padding of the bar's height plus its bottom offset (which includes the safe-area inset) plus 1rem. At the bottom of any page the footer's last line and any submit button end above the bar; Playwright checks this on every device project. A class was chosen over `body:has()` so older browsers get it too; full-bleed pages get the strip on purpose, since the bar sits in it. Below 40rem the player is hidden (`visibility: hidden`) while a text field has focus (text-like inputs, textarea, select; not checkboxes, radios or buttons), so it never covers the contact form while the keyboard is up. `player.ts` sets `data-form-focus` on the player from `focusin`/`focusout`, rather than relying on `:has()`.

**Dark embed.** Spotify's public IFrame API docs list only `uri`, `url`, `width` and `height` for `createController`, and three arguments for `loadUri`. Reading the API's own code (checked 2027-01-02: `https://open.spotify.com/embed/iframe-api/v1` loads `iframe_api.e464acc495fccc01143e.js`) shows it also reads a `theme` create option: `if (this.options.theme === 'dark') embedURL.searchParams.append('theme', '0')`, applied to every embed URL the controller builds, for the first item and every later `loadUri`. `loadUri` takes no theme argument. So in dark mode (`data-theme="dark"`, or no stored theme and a dark system setting) the player passes `theme: 'dark'` when it creates the embed, and nothing else. The option is undocumented, so Spotify could drop it; the worst case is a light embed in a dark page. The theme is fixed for the controller's lifetime, so switching the site theme mid-visit applies the next time the embed is created (a reload, or after a navigation in Safari and Firefox). Re-creating it on toggle was rejected because it would stop the music. The embed container uses the block colour in both themes.

**Content IDs match the player.** The content schema now requires the same 22-character base62 Spotify IDs as `src/music/uri.ts`, for tracks and playlists.

**Tests never reach Spotify.** `tests/e2e/support/spotify-stub.ts` routes every `spotify.com`/`scdn.co` request: the IFrame API gets a fake script whose embed is a grey placeholder iframe, and everything else is aborted. The e2e tests check that nothing is requested before the first click.

## Phase 4A: home hero and About

### About has a portrait

Spec §7 says `/about` has no portrait. The owner has since chosen one: the STRAAT bench photo (`2026-11-07-straat-museum/DSC00191`). Its folder has no series YAML, so the hero and the portrait are optional `hero` and `portrait` fields on `content/site.yaml` (`siteImageSchema`: slug, file, width, height, sizes, alt). The welcome line is there too, as `welcome`.

### Image contract

Every photo goes through `src/components/ResponsiveImage.astro`, and the gallery reuses it:

- One `<img>` for the photo with `srcset` (the listed WebP widths), `sizes`, `width`, `height`, alt text (or `alt=""` with `decorative`) and `decoding="async"`. No `<picture>` and no other formats.
- **Three breakpoints, site-wide:** mobile below 768px, tablet 768–1023px and laptop 1024px and up. They match Tailwind's `md` and `lg` (`BREAKPOINTS` in `src/lib/images.ts`). Each named layout (`full-bleed`, `hero`, `content`, `split`, `grid-2`, `grid-3`) gives a width per breakpoint (`LAYOUT_WIDTHS`), and `sizesAttr(layout)` builds the `sizes` value from it. Between breakpoints a photo just scales with CSS; crossing one is where the browser may pick another file. Pages never hand-write `sizes`, and a test checks that no layout uses any other breakpoint.
- **`<picture>` isn't used** (spec §6 and the checklist forbid it). Every breakpoint shows the same photo, and the crop is CSS (`object-fit: cover` and the `position` prop), so `<source media>` per breakpoint would only repeat the same `srcset`. One `<img>` with the three-breakpoint `sizes` gives the same file choices.
- **A photo never shows as broken.** If the file the browser picked fails (missing from R2 or the local cache, or a network error), `src/lib/image-fallback.ts` retries with only the smaller listed widths. If none loads, it hides the image (`data-failed`), leaving the colour block and placeholder. Alt text is `color: transparent`, so it's never painted over the photo box, but screen readers still get it. Without JavaScript only that last part applies. This is what the owner saw locally: a desktop window at 2× picked the 2400px file, which the photo cache didn't have, and the alt text showed. Production has every size. `npm run gallery:cache` now copies the 2400s too, so local previews pick the same files as production.
- **Resizing keeps the photo.** Browsers keep the loaded image on screen while a new candidate loads (and don't fetch a smaller one after shrinking), and nothing in the CSS hides it. `pages.spec.ts` resizes from 1440 to 820 to 393 with the 2400 file missing and checks that a photo is showing at each step.
- Only the page's first visible photo passes `priority` (`loading="eager"` and `fetchpriority="high"` together). Every other photo is lazy.
- With `fill` the component doesn't position its box: the caller's `class` must size it (it throws without one).
- While a photo loads, its box shows the flat `--color-block` colour. With the `placeholders` flag on, the 24px `-placeholder.webp` sits under the photo as a hidden `<img>` (`alt=""`, `aria-hidden`, lazy, `fetchpriority="low"`), blurred by CSS. So the spec's "one `<img>` per photo" still holds for the photo itself, and off-screen placeholders aren't fetched early. It was rejected as a CSS background because that gets fetched for every photo on the page, and it needs an inline style. No JavaScript, so no fade: the photo paints over the placeholder as it arrives.
- Pages with photos pass `images` to `BaseLayout`, which adds `<link rel="preconnect">` to the gallery origin. It has no `crossorigin`, because `<img>` requests are no-CORS and couldn't use a CORS connection.
- With `fill`, the hero's crop point is an inline `object-position` style. A future CSP needs `style-src-attr` for it, or the crop moves into a class.

### Hero sizing

On portrait screens below 1024px the hero is at least 66% of the viewport tall. On landscape phones, and on every screen from 1024px up, it fills the screen below the header exactly (`calc(100svh - var(--header-h))`). It only grows past that if its text needs the room. `--header-h` in `global.css` is worked out from the header's own tokens (padding, wordmark size, 44px rows), and `pages.spec.ts` checks it against the rendered header. The Enter link is therefore on screen without scrolling on every device project, 320×568 and landscape phones included.

The `hero` sizes layout is tied to that box. The 3:2 photo is cropped to cover it, so it's drawn wider than the screen in portrait:

- portrait from 1024px up: about 150vh − 11rem
- other portrait screens: 99vh
- landscape: full width

In practice phones at 2–3× pixel density (most iPhones and Pixels) fetch the 2400px file, and 1.75× phones (Lighthouse's test phone) fetch 1600px. Lying in `sizes` to force a smaller file was rejected, because the photo would look soft.

The crop point is `85% 40%`. At 320–430px that keeps the two masked figures on the right whole, instead of cutting the nearest one in half.

The text sits on two black gradients: one over the lower photo, and one on the text block itself. It also has a soft text shadow. Measured against the brightest 2% of pixels behind each line of text (with the shadow off), contrast is at least 8.2:1 from 320×568 to 1440×900, and 9.4:1 on a landscape phone. It's white in both themes.

The entrance (text only, never the photo, so LCP isn't delayed) runs once per session inside `gsap.matchMedia('(prefers-reduced-motion: no-preference)')`. The script runs through `onPage('[data-hero]', …)` from `src/lib/lifecycle.ts`, so it runs again after a view-transition navigation, and GSAP's `matchMedia` revert runs before the page is swapped out.

### SEO

`BaseLayout` renders a canonical URL, Open Graph and Twitter card tags, and with `noindex` a robots noindex tag instead of the canonical and `og:url` (for the 404 page).

- Canonical URLs end in a slash (`/about/`), matching the sitemap and Astro's directory build format (`about/index.html`). `trailingSlash: 'never'` with `build.format: 'file'` was rejected, because it would change every URL the site builds. Repeated slashes collapse, so a path can't turn into another host.
- The OG image is a page's own photo at 1600px, falling back to the site hero. It's the WebP, because the only JPEG in R2 is the full-size download (14–38 MB, served as an attachment), far over crawler limits. Most link previews (Facebook, iMessage, Slack, X, LinkedIn) accept WebP. If one that matters doesn't, the sync skill can add a `-1600.jpg`.
- Descriptions over 155 characters fail the build (`checkDescription` in `src/lib/seo.ts`).

## Phase 4B: events, contact, licensing and 404

### Contact form config and the Turnstile test key

`config/features.ts` has a `contact` group with the Worker `endpoint` (`https://contact.paulkallarackel.com/send`) and the Turnstile `turnstileSiteKey`. The on/off switches stay the spec's `contactForm` (the form) and `contactTypes` (the enquiry type select), so there's one flag per feature rather than a second `contact.enabled`. **The site key is Cloudflare's documented always-pass test key `1x00000000000000000000AA`. Swap it for the real widget's site key at deploy** (docs/CONTACT.md, step 2). Site keys are public, so it lives in the repo; the secret key only ever goes in the Worker.

### Progressive enhancement and the no-JavaScript path

The form is a plain `<form method="post" action=<endpoint>>`, so it posts without JavaScript, and the Worker answers a form post with a small HTML page. But Turnstile needs JavaScript, so a no-JS post always fails the spam check: the real no-JS path is the `mailto:` link, and a note next to the form says so (the script hides it). It's a normal element that the script hides, not `<noscript>`, because browsers with scripts blocked by an extension or policy may still treat `<noscript>` as hidden. With JavaScript, `src/lib/contact-form.ts` preselects the type from `?type=`, runs the counter, loads Turnstile with explicit rendering (only on `/contact`), checks the fields, sends with `fetch` (`Accept: application/json`) and shows the result inline. The rules (validation mirror, `?type=` parsing, response mapping) are pure functions in `src/lib/contact.ts`, and `tests/unit/contact.test.ts` checks them against the Worker's own `validate.ts`, so the two can't drift.

### Form states

The visitor sees the site's own copy, not the Worker's sentences, except the per-field messages: success ("Thanks, your message is on its way. I'll reply to the email you gave."), field errors between each field's label and its box, so a phone keyboard can't cover them (focus moves to the first), 429 ("Too many messages. Please try again in a minute.", or, when the Worker's daily cap answers `daily_limit`, "You've sent the most messages allowed for today. Please try again tomorrow, or email hello@paulkallarackel.com." with a link), a rejected Turnstile token (the widget is reset), and everything else (500, 502, 503, network errors) points to `hello@paulkallarackel.com` with a link. Every answer from the Worker resets the widget, because a token works once. The status line is a live region, so it's announced without moving focus (focusing it as well would announce it twice); it's scrolled into view instead, and only the first invalid field takes focus. Once the fields pass, the focused field is blurred so the phone keyboard closes and the status is visible. A send that takes longer than 15 seconds is abandoned and shows the email link. If Turnstile's script or widget fails, the form keeps saying so and pointing to email when someone tries to send. The counter is always visible ("12 / 500"), and the live region speaks only as the count reaches 50, 25, 10 and 0 characters left, so typing doesn't announce every key (spec §9 says within 50). On phones narrower than the 300px widget, Turnstile renders its compact size so the page doesn't scroll sideways, and the box reserves the widget's height (65px, or 140px compact) before the script loads, so the layout doesn't jump. The widget's theme follows the site's `data-theme`. Errors are red (the `--color-error` token below), with an "Error:" prefix and a thicker border, so colour is never the only cue.

### Events page

`EventList.astro` takes plain entries and sorts them with `sortEvents`, so it's tested with made-up fixtures. With no events (today) it says "No events yet.". An event with a `series` links to `/gallery/<series>` with "See the photos", named in full for screen readers.

### Turnstile across page swaps

Music across pages brings Astro's ClientRouter, so `/contact` can be entered and left without a full load. The Turnstile script is added once per document (the loader's promise is shared), the widget is removed on `astro:before-swap`, and a widget whose page went away while the script loaded is never rendered. `ContactForm.astro` runs `initContactForms` through `onPage('form[data-contact-form]', …)` from `src/lib/lifecycle.ts`, so it sets up once on first load (no second run on Astro's first `astro:page-load`) and its cleanup removes the widget on swap.

### Build guard for the test key

`astro.config.ts` fails a Vercel production build (`VERCEL_ENV=production`) while `features.contact.turnstileSiteKey` is a Cloudflare test key (`1x`, `2x` or `3x`), like the `PUBLIC_GALLERY_BASE` guard. So the first production release needs the real key. `PUBLIC_CONTACT_ENDPOINT` points the form at a local Worker (`wrangler dev`) for testing, and the same guard refuses it in production.

### Events and licensing flags

With the `events` or `licensing` flag off, the page isn't built, so its URL is the 404 page, and its footer link is dropped (spec §4). Each is a one-path dynamic route (`src/pages/[events].astro`, `src/pages/[licensing].astro`) whose `getStaticPaths` returns nothing when the flag is off (`src/lib/flagged-route.ts`). Rendering a "not available" page at the URL was rejected because it would still be a live, indexable page.

### Honeypot and autofill

The honeypot is a text input named `website`, hidden off-screen, `aria-hidden`, `tabindex="-1"` and `autocomplete="off"`. The risk is a browser or password manager autofilling it for a real visitor: the Worker would then report success and silently drop the message. Chrome and Safari don't autofill `autocomplete="off"` fields with no matching saved data, and "website" isn't a field they fill from a contact card by default, so the risk is low, but it isn't zero. If messages go missing, rename the field to something no autofill recognises (both the form and the Worker's `FIELDS.honeypot`).

### Error colour token

`global.css` adds one colour beyond the monochrome palette, `--color-error`, used only for form errors: the field error text, the error status line, and the invalid field's border (with the thicker border and the "Error:" prefix, so colour isn't the only cue). Light `#b3261e` is 6.5:1 on paper and 5.8:1 on the image block; dark `#ff8a80` is 8.3:1 on paper and 7.5:1 on the block. `tests/unit/tokens.test.ts` checks both against AA (4.5:1). It's still "no accent colour" for the design itself: nothing decorative uses it.

### Instagram as the second way to get in touch

Every line that offers an alternative to the form (the fallback under the form, the no-JavaScript note, the spam check failing, the daily limit and the generic failure) offers email and Instagram ("…, or DM me on Instagram @kalla.snaps"), both as links. The Instagram profile comes from `social` in `content/site.yaml` (the first instagram.com link), and `DEFAULT_INSTAGRAM` in `src/lib/contact.ts` is a fallback that a test keeps equal to it. `ContactForm.astro` passes the URL to the script in `data-instagram`, so the browser messages use the same account.

## Phase 5A: gallery index

### Every photo, not covers (owner's feedback, 2027-01-02)

`/gallery` is a grid of every photo from every series and gig (`galleryPhotos`): newest entry first, YAML order within each. Each photo is cropped to 4:5 (`fill`, centred, since the schema has no per-photo crop point yet), in two columns on phones, three from md and four from lg (the new `grid-4` sizes layout). The box has its aspect ratio before the photo loads, so nothing shifts. Only the first photo is eager and high priority. The rest are native `loading="lazy"`. `content-visibility: auto` was left out: 43 small `<li>`s are cheap to lay out, lazy images already skip the expensive part, and a placeholder `contain-intrinsic-size` would have to track a 4:5 box at every column width, or the scrollbar would jump. Under each photo a small muted caption reads "<who> · <date>". Hover dims the photo slightly. There are no cards or shadows.

Each photo links to its gig page, the no-JavaScript path. It carries the same `data-photo-*` hooks as the gig pages (#19), so the maximised view can open it here too. The hooks sit on `a[data-photo]` inside the `[data-gallery-photos]` root: `index` is its position in this grid, then `slug`, `file`, `full` (largest WebP), `width`, `height`, `download` (JPEG URL, when allowed), `specs` (JSON). Two more: `data-photo-gig` is the gig slug, and `data-photo-artists` is a JSON array of the slugs of the people in it.

The covers index moved to `/gallery/gigs/`, linked as "all gigs" from `/gallery`, and `gigs` is now a reserved slug. Putting it on the artists index was rejected, because a series has no artist.

### Per-photo artists and support acts

A photo may list `artists`, defaulting to the gig's headliner (`photoArtists`). A gig may list `support` acts, the same field as #19. The artist filter keeps the photos whose `artists` include that person. So "Jahson Paynter" shows his two photos, not the whole Elmiene gig, and "Elmiene" no longer includes them. Every support act gets a button even before any photo is tagged, and then the result says "No photos of <name> tagged yet". The support sets were tagged by capture time (EXIF `DateTimeOriginal` in each R2 JPEG, read only): the support act plays first, then there's a gap before the headliner. They were never tagged by face. Outfit and the approved alt text were the checks. The PR lists the gaps and the borderline photos.

### Cover photo

Series and gigs take an optional `cover` (a listed `file`), defaulting to the first photo (`coverImage` in `src/lib/gallery.ts`). A `cover` that isn't one of the listed images fails the build. A separate cover export was rejected: it would be one more file per entry in R2.

### Filters

Artist, type, year and place are buttons with `aria-pressed`; tags, the longest list, are a native `<select>`, kept at 16px at every width so iPad Safari doesn't zoom on focus. A group with a single value is left out, since it can't narrow anything (today every entry is a 2026 gig in Amsterdam, so only artist and tag show). One value per group; pressing an active button clears it. State is the query string from `filtersToQuery`. A button press pushes a history entry, so Back and Forward step through filter changes and a link opens filtered. The tag select replaces the entry instead, because some browsers fire `change` on every arrow key. The values a URL may set are read from the page's own controls (`optionsFromControls`). On load, values the page can't show (unknown, or for a group with no control) are dropped and the URL is tidied with `replaceState`, so a shared link never holds state the visitor can't see or undo. A visible count sits under the controls. A separate, visually hidden `role="status"` region is written only when the result changes, and not on load, so a screen reader hears each change once and nothing on arrival. "clear filters" appears when something is set, and in the empty-results message. Below md the controls fold behind a "filter" button with `aria-expanded`.

Every `pushState`/`replaceState` passes the entry's existing `history.state`, never `null`, because Astro's ClientRouter (#14) keeps its own data there and ignores popstate for entries without it. Filter entries therefore share the router's state for that page. Under the router, Back between two filter entries may make it re-fetch and swap the same page rather than just firing popstate. That's acceptable: the swap re-runs the init, which reads the filters from the URL, so the result is the same. An e2e test checks Back from a gig page under the router restores the filtered grid.

Without JavaScript every photo shows and the controls stay `hidden`, since they couldn't do anything. Each `<li>` carries `data-filter-*` attributes (`filterAttrs`, with the photo's artists), and `src/lib/gallery-filter.ts` reads them back and matches per photo (`matchesEntry`), so there's no JSON copy of the content in the page. The filter script is about 5 KB (2.2 KB gzipped). The meta description only names the filters the page shows (`describeFilters`).

The page script is `onPage('[data-gallery]', (root) => initGalleryFilters(root))` (`src/lib/lifecycle.ts`): set up at once, torn down on `astro:before-swap`, and set up again after each swap. No `data-analytics` hooks yet, because there's no analytics contract on this branch.

## Analytics: first-party, cookie-free

The owner chose option 1 (2027-01-02): his own analytics, so he can follow each visit end to end (pages, which photos are opened and for how long, downloads, shares, filters, music, contact sends) with device, browser, OS, screen size, country and referrer, without cookies or a consent banner. A small page script (`src/lib/analytics.ts`, about 1.7 KB gzipped) sends allow-listed events with `sendBeacon` to a new Worker (`analytics/`, `stats.paulkallarackel.com`). The Worker derives a visit ID as `HMAC-SHA256(daily salt, IP network | user agent | host)` and writes one Workers Analytics Engine data point per event. It honours Global Privacy Control and Do Not Track, drops bots, and keeps no request logs. The same Worker serves a server-rendered dashboard behind HTTP Basic auth that queries the Analytics Engine SQL API with a read-only token.

- **Random daily salt (the Plausible model):** 32 random bytes per UTC day, created on first use in KV with a 48-hour expiry; after a concurrent first write every isolate reads the key back and uses what's stored. A fixed secret in the hash was rejected in review: whoever holds it could recompute any visitor's ID from an IP, so "your IP is never stored" would be true in letter only. With the salt deleted, nobody can reverse or link IDs across days, including the owner.
- **Abuse limits:** 10 requests a minute per network (IPv4 address or IPv6 /64, salted hash) with the rate-limiting binding, and a 50,000-a-day write cap counted in KV in steps of 200 (at most about 250 KV writes a day, well under the free 1,000). Rate-limiting by visit ID was rejected, because a script can change its user agent to get a fresh ID.
- **Why Analytics Engine:** it's on the Workers Free plan with no card (100,000 data points written and 10,000 read queries a day, three months' retention), it needs no database to run, and it's queried with SQL. D1 would mean managing storage and deleting old rows ourselves.
- **Rejected:** PostHog, a third-party script and service that by default sets cookies or local storage, so it needs a consent banner and sends visitor data to another company. Cloudflare Web Analytics alone (the original spec), because it only gives aggregate pageviews and Core Web Vitals, not per-visit paths or photo-level events. Cloudflare Access for the dashboard, because Zero Trust sign-up can ask for a payment method, so the dashboard uses a 20+ character password with a rate limit instead.
- **Data minimised:** only the country is kept from Cloudflare's location data (the owner's call, 2027-01-02: country only, no city or coordinates). The dashboard's map plots each country at a fixed Natural Earth label point. City, region, continent, timezone and network owner are not collected.
- **Dashboard charts:** inline SVG built in the Worker (line and area, donuts, bars, a world map with a Europe inset, a Sankey page flow, a photo gallery), no JavaScript and no chart library, so it stays under `default-src 'none'`; only thumbnails load, from the gallery domain. Colours are the dataviz reference palette; every chart has a table fallback.
- **Send spacing:** the page script sends at most once every 10 seconds (hiding the tab waits for that too); only closing the page sends at once. That keeps a page at 6 requests a minute plus one, inside the 10-a-minute limit, which a review found the tab-hidden flush could break.
- **Trade-offs:** a visit is one browser on one network per UTC day, so a network change or midnight UTC splits it. People sharing one address share the rate limit. The user-agent parser is hand-written (families only), so rare browsers show as "Other". `cf.botManagement` is Enterprise-only, so bot filtering is by user agent plus the script's `webdriver` check.
- **Not yet done:** nothing is deployed and no token, secret, KV namespace or dataset exists. `features.analytics.enabled` is `false` until the Worker is live. `<Analytics />` is in the base layout and renders nothing while the flag is off; the footer's privacy line follows the same flag. The data-attribute contract for later phases is in `docs/ANALYTICS.md`.

## Admin panel: the site stays static

The owner's admin panel (`/admin/`, docs/ADMIN.md) is a static page plus a script, and the site keeps Astro's `static` output. Clerk runs in the browser for sign-in, and everything that needs trust lives in a separate Worker, `admin-api/`, which checks the Clerk session token on every request. Later PRs add uploads (to R2), saves (a small PR to this repo through the GitHub API, auto-merged when CI passes, so there's no database) and AI drafts (Workers AI), all behind that Worker. An SSR adapter with Clerk's Astro middleware was rejected: it would turn every page into a serverless function (or need a hybrid setup) for one private page, and add `@clerk/astro` and `@astrojs/vercel`. A Vercel-hosted API was rejected because the photos, R2 and Workers AI are already on Cloudflare.

- **Off by default.** `features.admin.enabled` is `false`, and then `/admin/` isn't built (it's injected by `astro.config.ts`, not in `src/pages/`), so nothing loads Clerk. With it on, the page fails the build unless `PUBLIC_CLERK_PUBLISHABLE_KEY` and `PUBLIC_ADMIN_API` are set and well-formed, and a production build needs an https API. The page is `noindex`, left out of the sitemap and not in the nav.
- **Clerk in the browser.** `@clerk/clerk-js` is pinned exactly (6.50.6) and imported lazily by the admin page only. Since v6 the prebuilt sign-in form is `@clerk/ui`, which needs React; rather than bundle React, the form loads from the Clerk instance's own host at the version this clerk-js expects (`CLERK_UI_VERSION`, 1.48.0), the same file Clerk's own script-tag install uses. Sign-in is an email code only, sign-ups are off in Clerk (restricted) and the page passes `withSignUp: false` and hides the footer link.
- **Verification in the Worker.** `jose` (in `admin-api/` only) verifies RS256 tokens against the instance's PEM public key (`CLERK_JWT_KEY`), so there's no call to Clerk; the JWKS URL (`CLERK_JWKS_URL`, cached 10 minutes) is a fallback. It checks the signature, `iss` (`CLERK_ISSUER`), `exp`/`nbf` with 5 seconds of skew, `azp` against `ALLOWED_ORIGINS`, and Clerk's `sts`, then authorizes: `sub` must be on `ADMIN_USER_IDS`. `@clerk/backend` was rejected as a much larger dependency for the same checks. Failures are a bare 401/403 with a one-word error; the reason is logged as an event name only.
- **Fail closed.** No allowed `Origin`: 403 without CORS headers. Missing issuer, key or admin list, or a bad PEM: 500. Auth runs before routing, so an unauthenticated caller can't probe which routes exist.
- **Rate limit: the Workers rate-limiting binding, on failures only.** 10 failed checks per IP (IPv6 by /64) per 60 seconds, then 429. The KV/HMAC counters from the contact Worker were rejected here: KV's free plan allows 1,000 writes a day, so an attacker's failed attempts could use up the quota the admin's own saves need later. A valid token can't be guessed, so the limit only cuts noise.
- **Bindings ahead of use.** R2 `portfolio-images` (`IMAGES`), a KV namespace (`ADMIN_KV`) and Workers AI (`AI`) are declared now so later PRs don't change the deploy shape. The GitHub App secrets for saves are reserved names in docs/ADMIN.md, not read yet.
- **Tests never touch Clerk.** The Worker's tests generate a 3072-bit RSA key per run (Clerk's size). Playwright runs a third build (`TEST_ADMIN_ON=true TEST_CLERK_STUB=true`, `dist-admin/`) where Vite aliases `@clerk/clerk-js` to `tests/e2e/support/clerk-stub.ts`, serves a fake UI script, and answers `/me` with `page.route`. Both switches fail a Vercel production build.

## Phase 5B: gig and artist pages

### Gig page

`/gallery/<slug>/` (`src/pages/gallery/[slug].astro`) renders every series and gig. At the top is a meta line that doubles as the breadcrumb, a `<nav aria-label="Breadcrumb">` reading "gallery / gigs / 29 November 2026 · Melkweg, Amsterdam". It goes through `/gallery/gigs/` because, since #18, `/gallery` is every photo and the covers index is the page that lists gigs, so "gigs" is the gig's real parent and "gallery" the section. Then the title (the one `h1`), the full description, and a small `<dl>`: artist (linked to the artist page), "support", "with" (the band) and tags. The tags are plain links to `/gallery/?tag=<slug>`, the photo grid filtered by that tag. Every link there is at least 44×44px. The meta description is the series description cut to 155 characters at a word boundary with "…" (`trimDescription` in `src/lib/seo.ts`). The OG image is the cover at 1600px, like /gallery.

### Support acts and band (approved 2027-01-02, option b)

Gigs take an optional `support: [Name, …]` (from #18) and `band: [{ name, role? }, …]` (e.g. backing singers), both above `images:`; series reject them. `lineup()` in `src/lib/gallery.ts` returns everyone on a gig, headliner first, then the support acts, then the band, each once, and `billOf()` (#18's filter list) is built on it. Everyone in a lineup or in a photo's `artists` gets an artist page and appears in the /gallery artist filter. On the gig page each support act and band member links to their artist page; the band reads "with Rebecca McCartney and Aaron Wesly (backing vocals)", grouped by role (`bandGroups`). The gig itself stays keyed to its headliner (`artist`) for data handling: the slug and R2 folder, the title, the music (`musicForGig` and the page's `data-music`), previous/next and any analytics all use the headliner, and the others are only extra associations. The artist-file check (`config/content-loaders.ts`) counts all of them, so their artist files aren't flagged as unused. A name's spelling comes from the artist file, else the newest headline gig, else the newest spelling anywhere. No artist files are created automatically.

### Unique titles

Every `<title>` is unique. A gig is "<title>, <date>" (`gigPageTitle`, e.g. "Elmiene, 29 November 2026"), an artist page "<name>: all gigs" (`artistPageTitle`), and a series keeps its title. An e2e check reads every URL in the sitemap and fails on a repeated title.

### Photo rhythm

`photoRows` (`src/lib/gig-page.ts`) decides the layout from width and height alone, in YAML order. A landscape or square photo gets a full-width row. Two portraits in a row share one. A portrait with no portrait after it sits alone, as wide as it would be in a pair. Photos keep their natural aspect ratio and are never cropped. Each row is capped so its photos fit about 85% of the screen height: `--row-ratio` is the sum of width/height, and each `<figure>` has its own `--ratio`. In a pair, each photo's width is proportional to its ratio, so both photos are the same height. Below md everything stacks. Rows sit 3rem apart on phones and 6rem from md, for the whitespace. `sizes` comes from `rowSizes(kind, ratio)` in `src/lib/images.ts`, so it matches the height cap: a full row is `min(94vw, ratio × 85vh)`, and a pair or lone portrait is `min(46vw, ratio × 85vh)` from md and the column below. It uses `vh`, because `svh` isn't read everywhere in `sizes`. `ResponsiveImage` takes the value as `sizesValue`, which must come from a helper in `images.ts` and is never hand-written. The cap is one number: `ROW_CAP_VH` in `images.ts` and `--row-cap` in the page's CSS. The ratio variables are inline `style` attributes, so a future CSP needs `style-src-attr` (as the hero's crop point does). The first photo alone has `priority`.

The specs line under a photo is `specsLine()` (`src/lib/specs.ts`): focal · aperture · shutter · iso, e.g. "72mm · f/4.5 · 1/250 · iso 3200". It leaves out the camera and lens, drops a fractional shutter's "s", and is hidden when none of the four fields is present or when `hoverSpecs` is off. The full hover/tap specs panel stays with the maximised-view stream.

### Maximised-view hooks

Each photo is `GalleryPhoto.astro`: a `<figure data-photo-figure>` holding an `<a data-photo>` around the `<img>`, and a `<figcaption>` with `[data-photo-caption]` and `[data-photo-specs-line]` when present. Without JavaScript the link opens the largest listed WebP (usually 2400) in the same tab, as spec §7 says. The link carries:

- `data-photo-index`: the position in the YAML `images` list, from 0 (the page order).
- `data-photo-slug`, `data-photo-file`: the R2 folder and base name, for `?photo=<file>`.
- `data-photo-full`: the largest WebP (the same as `href`).
- `data-photo-width`, `data-photo-height`: the photo's pixel size.
- `data-photo-download`: the JPEG URL, only when `download` is on for the photo and the flag.
- `data-photo-specs`: the photo's full `specs` as JSON, only when it has some.

- `data-photo-gig`: the gig (or series) slug, the same as `data-photo-slug` here.
- `data-photo-artists`: a JSON array of the slugs of the people in it (`photoArtists`: its `artists`, else the headliner).

These are exactly the /gallery grid's hooks (DECISIONS "Phase 5A"), so one maximised view serves the grid, the artist pages and the gig pages. The photo list is `[data-gallery-photos]`, with `data-slug` and, for gigs, `data-artist` (the headliner's slug). The view should call `preventDefault()` on the link's click and open the modal from these values. It gets the artist's music from the page's `data-music` JSON (`readPageMusic`).

### Previous and next

`prevNext` uses /gallery's order (`sortSeries`). The links are labelled "← older gig" and "newer series →", each named from its target's own kind (`neighbourLabel`), under `<nav aria-label="More from the gallery">`. They keep `rel="prev"` (older) and `rel="next"` (newer), and the ends don't wrap.

### Artist pages

`/gallery/artists/<slug>/` shows the artist's name, a breadcrumb ("gallery / artists / 4 photos"), their links, and the gigs they were on, each marked "support" or with their band role. Below that are only the photos they are in, in the /gallery grid (`GalleryGrid` with `only=<slug>` and no filters), each linking to its gig and carrying the same hooks. So a support act's page shows their own set, not the headliner's, and a headliner's page leaves out the support set. `artistPages()` (`src/lib/artist-pages.ts`) builds every page from the lineups and photo tags. Someone billed but not yet tagged gets "No photos of <name> tagged yet." The page also carries the artist's `data-music` JSON. `/gallery/artists/` is a plain list of artists with gig counts. Gig pages and artist pages both emit `{"artist": "<slug>", "title": "<name>", "music"?: {…}}` through `musicJson()`, which escapes `<`, `>` and `&` so a title can't end the script early. `music` is left out when the artist file has none.

### Artist links

Artist files take an optional `links` block: `instagram` (a profile on instagram.com), `website` (any https URL) and `spotify` (an `open.spotify.com/artist/<id>` page). Each is checked for the right host and page type (`artistLinksSchema`). They show on the artist page under the name, and next to the headliner and each support act on gig pages (band members, listed as running text, have theirs on their artist pages), through `ArtistLinks.astro` and `artistLinks()` in `src/lib/artist-links.ts`. The visible text is short ("instagram", "website", "spotify") and the accessible name names the artist ("Elmiene on Instagram"), so the links stay clear when a headliner and a support act sit side by side. They open in the same tab with `rel="noopener"`. Only official accounts are listed, each confirmed from the artist's own site, label, agency or a maintained music database, or given by the photographer (the two backing singers' Instagram handles); the sources are in PR #19. A support act's or band member's artist file may hold just `name` and `links`. TikTok, X and YouTube were left out to keep the row short; they can be added to the schema later.

### Shared pieces

`countLabel(n, one, many)` (`src/lib/count.ts`) words every count: the cover photo count, the artist breadcrumb and description, and the artists list. `Breadcrumb.astro` is the meta line on gallery pages: an `<ol>` in `<nav aria-label="Breadcrumb">`, whose last item has `aria-current="page"`. `trimDescription` and `checkDescription` count code points, so an emoji is never split.

### No page script

The gig and artist pages ship no JavaScript of their own. The player reads `data-music` itself, and the maximised view will add its own script through `onPage()` (#14).

## Back-to-top button

Owner's request: a floating "back to top" button once you've scrolled down, mostly for `/gallery` and gig pages. `BackToTop.astro` is in `BaseLayout`, so every page has it, and `src/lib/back-to-top.ts` decides when it shows.

- **When.** It only exists on pages taller than 2 viewports. It fades in after 1.5 viewports of scrolling and fades out again above that point. An IntersectionObserver watches a 1px sentinel at the top of the document, with the root grown 150% upwards, so there's no scroll handler. It's set up with `onPage()` and torn down before each swap.
- **Footer: hide, not lift.** It fades out while the footer is on screen. The footer now has a plain "back to top" link (`#top`), so the footer still has a way up, and the button can never cover the footer's links whatever their height on each device. Lifting it by the footer's height was rejected: that needs a scroll-linked position, and it would float over the copyright lines on phones.
- **Music player.** With music on (`body.pb-player`), it sits 0.5rem above the player's bar, and it hides while the expanded card is open. It also hides behind an open `<dialog>` and in print.
- **Click.** It focuses `<main>` with `preventScroll` (no focus ring, since main has no outline), then scrolls to the top: smoothly, or instantly under reduced motion. Focus moves first because the button goes inert as it fades out.
- **No JS.** The button is rendered `hidden` and `inert`, so without JavaScript only the footer link is there.

## Releases: release-please

Releases use Google's release-please Action (v5, pinned by commit) with a manifest config: one root `node` package, plain `vX.Y.Z` tags, and changelog sections for feat, fix, perf, content, refactor, docs and revert (chore, ci, test, build and style are hidden). `content:` and `refactor:` commits bump the patch version, as the spec asks, because release-please bumps the patch version for every shown type other than `feat`. `CHANGELOG.md` is in `.prettierignore` so Prettier doesn't rewrite release-please's output and fail `format:check` on the Release PR.

`bootstrap-sha` is the `main` commit this was set up on. There's no earlier release to count from, so without it the first changelog would list every commit since the repo began. With it, the first changelog starts from the release setup. The launch version (v1.0.0, spec section 16) comes from a one-off empty commit with a `Release-As: 1.0.0` footer, not a `release-as` config value. A pinned config value would make every later Release PR ask for 1.0.0 again until someone deleted it. The launch commit needs a shown type such as `docs:`, because release-please skips a release whose changelog would be empty.

Tags and PRs created with the default `GITHUB_TOKEN` don't trigger other workflows, so the Release PR would never get its required checks and the tag would never deploy. release-please therefore runs with `RELEASE_PLEASE_TOKEN`, a fine-grained personal access token from the owner's account (Portfolio only; Contents and Pull requests read/write; renewed before it expires, see README). Its PR runs CI like any other, and its tag passes "Protect release tags" through the admin-role bypass. Rejected: adding the GitHub Actions app as a bypass actor (GitHub refuses app bypass actors on a personal repo, 422) with `workflow_dispatch` CI and a `workflow_call` deploy, because the Release PR then needed "Allow GitHub Actions to create and approve pull requests" and the tag still couldn't be created. **One deploy path:** a tag pushed with a PAT does start `on: push: tags`, so `deploy.yml` runs only from the tag push and the release workflow never calls it; calling it too would deploy twice. `deploy.yml` checks the tag is `vX.Y.Z` and on `main`, re-runs CI on the tag, and uses Node 22 like `engines`. Without the secret the release job skips with a notice.

## CI: build once, fewer duplicate runs

The Build job uploads `dist/` and the two Playwright test builds (`dist-music/` and `dist-admin/`, made by `npm run build:e2e` after the bundle budget runs on the real `dist/`), and the four e2e shards test those same builds (`CI_PREBUILT=1` makes Playwright's web server only serve them). The shards don't `needs: build`: installing Playwright's OS packages takes longer than the build, so waiting would add the whole Build job to the slowest path. Instead each shard downloads the site when it gets there, with two retries 30 seconds apart in case Build is still running. Polling the artifacts API was rejected because it needs `actions: read` on the token, which every caller of the reusable workflow (deploy and release) would also have to grant. Tests tagged `@once` (the header breakpoint loop, which sets its own viewports, and the head-order check on the built HTML) run only in the `laptop` project; overflow, axe, touch-target and theme tests still run on every device. The ~190 .deb files Playwright's OS packages need are cached per runner image, because the apt mirror is sometimes very slow (one main run spent 13 minutes there, and a test run here downloaded at ~130 KB/s). apt verifies every cached file and downloads any that changed. A stop-and-retry after a timeout was tried and dropped: the timeout doesn't kill the `sudo apt-get` child, so the retry hit the dpkg lock, and a slow mirror is still slow the second time. The Playwright Docker image was rejected because pulling it costs about as much as the install. Node comes from `.nvmrc` (`22`, the major `engines` pins with `22.x`) in every workflow, deploy included. `scripts/bundle_size.py` fails the build when the gzip total of the built JS is over 60 KB or the CSS over 20 KB (spec section 13, "minimal JavaScript"); raise a budget on purpose in its own PR. A shared `node_modules` cache filled by the `install` job was rejected: every job would have to wait for it, which costs more than the ~6 s `npm ci` each job saves.

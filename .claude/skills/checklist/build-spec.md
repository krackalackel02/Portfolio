# Build: premium minimal photography portfolio for Paul Kallarackel

You are building a premium, minimal, image-led photography website, with a separate contact service. Read `portfolio-brief/` (design direction and written content) before writing code. Treat it as read-only input.

## 1. Fixed decisions (do not change without asking)

### Domains and hosting
- Root: `paulkallarackel.com`. Registered at Namecheap. DNS at Cloudflare. It permanently redirects to `https://portfolio.paulkallarackel.com`.
- Portfolio site: `portfolio.paulkallarackel.com`, an Astro site on Vercel, deployed from GitHub.
- Dev site: `dev.portfolio.paulkallarackel.com`, Vercel, built from the `dev` branch.
- Images: `gallery.paulkallarackel.com`, Cloudflare R2 bucket `portfolio-images`, attached as a custom domain. Every image on every site under the domain is served from here. Never host images elsewhere.
- Contact service: `contact.paulkallarackel.com`, a Cloudflare Worker (folder `worker/`).
- Analytics: `stats.paulkallarackel.com`, a Cloudflare Worker (folder `analytics/`) that collects cookie-free events into Workers Analytics Engine and serves a password-protected dashboard.
- Mail: `hello@paulkallarackel.com` is a Cloudflare Email Routing address that forwards to the owner's personal inbox. Outgoing contact messages are sent from `no-reply@paulkallarackel.com` through Cloudflare Email Service.
- Vercel's DNS records (A for `@` and CNAME for `portfolio`, `dev.portfolio`) must be DNS only (grey cloud). Gallery and contact records may be proxied.

### Stack
- Astro (latest stable), TypeScript strict, multi-page output with server-rendered HTML per route.
- Tailwind CSS v4 through `@tailwindcss/vite`. Do NOT use `@astrojs/tailwind`. Theme in CSS with `@theme`.
- GSAP with ScrollTrigger.
- Fonts: `@fontsource-variable/*` or self-hosted woff2. No runtime Google Fonts.
- `@astrojs/sitemap`.
- Astro view transitions (`ClientRouter`) with `transition:persist` on the music player. This is the only place view transitions are used. All other pages remain real HTML documents.
- Testing: Vitest, `@testing-library/dom`, Astro's container API, `vitest-axe`, Playwright (`@playwright/test`), `@axe-core/playwright`.
- Quality: ESLint, Prettier, `astro check`.
- Worker: Wrangler, with TypeScript and Vitest for tests.
- Approved dependencies are only those listed here. Ask before adding any other dependency, analytics script, or third-party script.

### Versioning and releases
- Conventional Commits. `feat:` → minor, `fix:` → patch, `content:` → patch (configure as a custom type), `feat!:` or a `BREAKING CHANGE:` footer → major.
- Bump rules:
  - **Major:** a removed or renamed URL; a removed or renamed content field; any change that requires editing existing content.
  - **Minor:** a new feature users can notice, such as a new page, component, or capability.
  - **Patch:** fixes, content-only changes (a new event, photo, or copy), and internal refactors.
- Use release-please (GitHub Action). It opens a release PR with the new version and `CHANGELOG.md`. Merging creates the `vX.Y.Z` tag and GitHub release.
- The version lives in `package.json`. Inject it at build time as `PUBLIC_APP_VERSION` and show it in the footer.
- Dev builds are labelled `X.Y.Z-dev.<shortsha>`.
- Every production deploy corresponds to a tag.

### Environments
| Environment | Source | Deploy |
|---|---|---|
| Production | `main` | Vercel production, only from a `vX.Y.Z` tag on `main` after CI passes (`deploy.yml`) |
| Dev | `dev` | Vercel, `dev.portfolio.paulkallarackel.com`, on push |
| Preview | Each pull request | Vercel preview URL, automatic |

The production branch is `main`. Never create or use a `master` branch.

Branch protection on `main`: pull requests required, no direct pushes, CI must pass, branch must be up to date. The repo is public, so GitHub Free rulesets enforce this: "Protect main" (PR required, required CI checks, up to date, no force push or deletion, no bypass) and "Protect release tags" (only admins create, move or delete `v*` tags). The Husky pre-commit hook runs the quick tests locally, and production deploys are gated on a full CI pass from a tag on `main`. Vercel's own auto-deploys for `main` are off (`vercel.json`). PR previews still deploy.

## 2. How to work
1. **Phase 0, plan only.** Read `portfolio-brief/` and summarise your understanding in five bullets. Ask up to five questions. Propose a phase-by-phase plan, then STOP and wait for my approval.
2. **One phase at a time.** After each phase: run the relevant checks, commit with a Conventional Commit message, and stop for my review.
3. **Keep `DECISIONS.md`.** For each significant choice, write two or three sentences on what you chose, why, and what you rejected. I want to be able to explain this project to someone else.
4. Prefer the simplest solution that meets the brief. No speculative features.

## 3. Repository layout
```
portfolio/
├── src/
│   ├── pages/          # one file per route
│   ├── components/
│   ├── layouts/
│   ├── lib/            # pure functions: srcset, specs, sorting, filters, random track
│   ├── music/          # Spotify player modules
│   ├── styles/global.css
│   └── data/           # generated nothing; content is read from content/
├── content/
│   ├── site.yaml
│   ├── pages/licensing.md
│   ├── series/*.yaml   # kind: series | gig
│   └── events/*.yaml
├── config/features.ts
├── worker/             # Cloudflare Worker for the contact form
├── analytics/          # Cloudflare Worker: cookie-free analytics collector and dashboard
├── tests/              # unit, component, e2e, a11y
├── docs/PHOTOS.md
├── docs/CONTACT.md
├── docs/ANALYTICS.md
├── README.md
├── DECISIONS.md
└── CHANGELOG.md
```

## 4. Feature flags (`config/features.ts`)
Create this file first. It's the single source of truth for optional features. Every flagged component checks its flag and renders nothing when the flag is off.

```ts
export const features = {
  hero: true,
  heroEntrance: true,          // one-time GSAP entrance on first load
  events: true,
  gigs: true,
  galleryFilters: true,
  hoverSpecs: true,            // camera settings panel on photos
  download: true,              // download button in maximised view
  sharePhoto: true,
  shortcuts: true,
  placeholders: true,          // blurred tiny preview while full image loads
  themeToggle: true,
  licensing: true,
  contactForm: true,
  contactTypes: true,
  analytics: {                 // first-party, cookie-free (analytics/ Worker); on once deployed
    enabled: false,
    endpoint: 'https://stats.paulkallarackel.com/e',
  },
  versionLabel: true,
  music: {
    enabled: true,
    alwaysVisible: true,
    defaultState: 'collapsed', // 'collapsed' | 'expanded'
    trigger: 'photo',          // 'site' | 'event' | 'photo'
    base: 'spotify:playlist:<lofi-id>',
    autostartOnFirstClick: true,
  },
} as const;
```

## 5. Content model
Content lives in `content/`. Validation fails the build if any required field is missing.

**Series or gig** (`content/series/<slug>.yaml`)
```yaml
kind: series               # or: gig
title: Tidal Light
slug: tidal-light          # also the R2 folder name
year: 2026
location: Zeeland, NL
description: A study of low-tide reflections over three seasons.
# gig only:
artist: Artist Name
venue: Venue name
city: Amsterdam, NL
date: 2026-03-12
music:                     # gig only, optional
  tracks:
    - uri: spotify:track:xxxxxxxx
      title: Track title
      artist: Artist Name
  playlist: spotify:playlist:zzzzzzzz   # used if tracks is empty
images:
  - file: IMG_0412         # base name, no size suffix or extension
    width: 2400
    height: 1600
    sizes: [800, 1600, 2400]
    download: true         # default true; set false to hide the button
    alt: Flat sand reflecting a pale sky at dusk, a single figure far off
    caption: Low tide, March
    specs:                 # optional; every field optional
      camera: Fujifilm X-T5
      lens: XF 35mm F1.4
      focal: 35mm
      aperture: f/2.8
      shutter: 1/250s
      iso: 200
```
- `alt` is required unless `decorative: true`, which sets `alt=""`. File names are never used as alt text.
- `width`, `height`, and at least one entry in `sizes` are required.
- Only listed images are published.

**Event** (`content/events/<slug>.yaml`)
```yaml
title: Tidal Light, opening night
date: 2026-03-12
location: Middelburg, NL
description: Opening of the Tidal Light series.
series: tidal-light     # optional link to /gallery/tidal-light
```

**Site** (`content/site.yaml`): name, bio, about text, email (`hello@paulkallarackel.com`), social links, copyright line.

## 6. Image delivery
> **Superseded in part.** The Drive layout, export steps and upload commands below are replaced by the `portfolio-image-sync` and `portfolio-content` skills. See `DECISIONS.md` ("Photo source: the Exports JPEGs", "Image sync and content are separate skills") and `docs/PHOTOS.md`. The URL and rendering rules still hold.

Images are prepared by the owner, not the build. Do NOT write any image processing script. Do not add `sharp`, a manifest, a cache, or a hashing step.

**Owner's export layout (synced Google Drive folder):**
```
Photography/
├── <YYYY-MM-DD event>/Export/          # series and events
└── Gigs/<Artist>/<YYYY-MM-DD>/Export/  # gigs
    ├── IMG_0412-800.webp
    ├── IMG_0412-1600.webp
    ├── IMG_0412-2400.webp
    ├── IMG_0412-placeholder.webp       # ~24px wide, for the blurred preview
    └── IMG_0412.jpg                    # full export for downloads
```
RAWs and the Lightroom catalogue are never in `Photography/`.

**Upload (owner runs rclone, never `sync`):**
```bash
rclone copy "<Export folder>" r2:portfolio-images/<slug> --include "*.webp"
rclone copy "<Export folder>" r2:portfolio-images/<slug> --include "*.jpg" \
  --header-upload "Content-Disposition: attachment"
```

**URLs the site builds:**
- WebP: `https://gallery.paulkallarackel.com/<slug>/<file>-<size>.webp` for each size in `sizes`
- Placeholder: `https://gallery.paulkallarackel.com/<slug>/<file>-placeholder.webp`
- Download: `https://gallery.paulkallarackel.com/<slug>/<file>.jpg`, only when `download` is true

**Rendering:** a single `<img>` per photo, with a `srcset` built from `sizes`, a `sizes` attribute, explicit `width` and `height`, and alt text. Lazy-load below the fold, with the first visible image eager and high priority. No `<picture>` or AVIF/JPEG fallbacks. Placeholders are shown blurred and fade out once the full image loads, using CSS. Respect `prefers-reduced-motion`.

Write `docs/PHOTOS.md` covering the folder layout, the export steps (including the 24px placeholder export), and the rclone commands.

## 7. Pages (multi-page site)
Each route is a real server-rendered page with its own URL. Navigation uses view transitions, so the page content swaps in place. The music player persists across pages.

- **`/` (hero):** full-viewport splash with the owner's name, one welcome line, and a featured image. One "Enter" button leads to `/gallery`. The button is also the first user gesture, so it starts the music. The hero entrance runs once.
- **`/about`:** bio and about text, with exhibitions and press as a list. No portrait.
- **`/events`:** events newest first. Each entry is an `<article>` with its date in a `<time>` element, and links to its series or gig page when set.
- **`/gallery`:** a grid of covers (`ul` and `li`) for all series and gigs. Filters (year, location, type) are buttons with `aria-pressed`. Filters are stored in the URL query string, and a live region announces the result count, for example "Showing 4 series". Without JavaScript, the full gallery shows.
- **`/gallery/[slug]`:** title, meta line (year and location, or artist, venue, and date for gigs), description, and the photo grid.
  - Each photo is a `<figure>` with a caption and, when `hoverSpecs` is on, a specs panel. The panel appears on hover on desktop, on tap on touch, and on focus for keyboard users. It shows only the fields present.
  - Previous and next navigation between series.
- **Maximised view (on any photo in the grid or a series page):**
  - Opens as a modal over a dimmed, blurred background. The focus is trapped inside and the underlying page is inert.
  - Shows the full photo, caption, and specs. Buttons for previous, next, close, and download (when `download` is on), share (when `sharePhoto` is on), and a link "Go to the gig page" or "Go to the series page".
  - Updates the URL with `?photo=<file>`, so the back button closes the view and the link reopens it. Closing returns focus to the photo that opened it.
  - Without JavaScript, a photo link goes to its full-size WebP.
  - Keyboard shortcuts when `shortcuts` is on: left and right arrows to move, Escape to close, `i` to toggle specs, `d` to download, `s` to share, `?` to show the list.
  - The download button links to the JPEG. The `Content-Disposition` header set at upload makes it save as a file. Do not use JavaScript to fetch and save files.
  - Share uses the Web Share API when available. Otherwise it copies the link, and the result is announced in a live region.
- **`/gallery/artists/[artist]`** (added 2027-01-01): every gig whose `artist` matches, newest first, as cover cards linking to each gig page. The artist slug is the artist name, lowercased and hyphenated. A gig page's artist name links here. Images stay in each gig's own R2 folder.
- **`/contact`:** short form (section 9), with the email link as a fallback.
- **`/licensing`:** how images can be used, how licences are granted, and how to order prints. Its print and licence sections link to `/contact?type=print` or `/contact?type=licence`. Linked from the footer, not the main nav.
- **404:** custom page in the same design, with links back to the gallery and home.

**Navigation (every page):** About me, Events, Gallery, Contact, in that order. The current page is marked.

**Footer:** copyright, links to Licensing and Contact, privacy line, the version label (`versionLabel`), and theme toggle (`themeToggle`).

**SEO for every page:** unique `<title>`, meta description, canonical URL, and Open Graph image. The sitemap is generated with `@astrojs/sitemap`. Include `robots.txt`.

## 8. Music player (always present, two states)
Music is a Spotify embed, played through the Spotify IFrame API (`https://open.spotify.com/embed/iframe-api/v1`). Load the API only after the first user interaction. No audio files are hosted.

**Track choice**
- `trigger: 'site'`: a random track from the base playlist, chosen once per visit.
- `trigger: 'event'`: a random track from the gig's `music.tracks` when its page opens.
- `trigger: 'photo'` (default): when the maximised view opens, play a random track from that gig. If a track from the same gig is already playing, keep it. Closing the view keeps the track playing.
- If a gig has no tracks, use its playlist. If neither exists, use the base playlist.
- Clicking into another gig's photo switches to that gig's track, because the click is deliberate.

**Autostart:** the first click or Enter press anywhere on the site starts playback, including the hero's Enter button. Never autoplay on page load without a prior interaction. Never autoplay on hover. If playback is refused, show the paused state with a "Play" label and no error.

**Two states**
- **Collapsed** (`defaultState: 'collapsed'`): a small round button with the Spotify icon, bottom-right. It shows a subtle animated indicator while music plays. Accessible name: "Music: show player", with `aria-expanded="false"`.
- **Expanded:** a compact bar, about 320px wide on desktop and full-width minus margins on mobile. It shows the track title and artist from the YAML (never from the API), play/pause, next, collapse, and a link to open the track in Spotify. Accessible name: "Music player", with `aria-expanded="true"`.
- Collapsing or expanding never stops playback.
- Show a short line when expanded: "Full tracks play when you're signed in to Spotify; otherwise you'll hear a 30-second preview."

**Iframe rules**
- Keep the Spotify iframe mounted at all times. Never use `display: none` on it. When collapsed, hide it with clipping.
- Both states call the same embed controller methods.
- The iframe has a descriptive `title`, such as "Spotify player: <track title>".

**Persistence:** the player element has `transition:persist`, so it keeps playing across view-transition navigations. Store the collapsed or expanded state and mute state in `sessionStorage`, inside try/catch. Invalid stored values fall back to `defaultState`.

**Fallback:** if the IFrame API fails to load, show a link to the track on Spotify.

## 9. Contact form (Cloudflare Worker)
**Architecture**
- `/contact` posts to `https://contact.paulkallarackel.com/send`.
- The Worker is the only component that sends mail. No mail credentials appear in the repo or the browser.
- The Worker has:
  - an Email Service `send_email` binding;
  - secrets and variables: `CONTACT_TO_EMAIL` (the owner's verified inbox), `TURNSTILE_SECRET`, and `ALLOWED_ORIGINS` (production and dev portfolio origins);
  - the rate-limiting binding (per minute) and a KV namespace for the daily counters.
- Mail is sent from `no-reply@paulkallarackel.com`, with the visitor's address as reply-to. The destination is a verified address, so sending is free on the Workers Free plan. Email Service is in beta, so confirm it's available on the account before building.
- Messages are never stored. KV holds only a random daily salt and counters under salted hashes, expiring within 48 hours.

**Form**
- Fields: name (optional), email (required), enquiry type (Commission, Print sale, Licence, Press, Other; preselected from `?type=`), and message (required, max 500 characters).
- Enforce the 500-character limit in the browser and again in the Worker.
- A live counter is announced only within 50 characters of the limit.
- The subject line is `[<type>] from <name or email>`.

**Bot protection and limits (in the Worker)**
- Verify the Cloudflare Turnstile token on every submission before sending.
- Honeypot field: if filled, report success and discard.
- Limits per visitor network (IPv4 address or IPv6 /64): at most 3 messages a minute, 5 sent messages and 10 attempts per UTC day. Over a limit, return HTTP 429 with a clear message and `Retry-After`.
- At most 50 sent messages per UTC day in total. Over that, return HTTP 503 and point to the email link.
- Cheap checks first (path, method, origin, content type, size, honeypot, validation), so floods cost no KV operations or mail. If KV fails, fail closed: send nothing and point to the email link.
- Reject requests from origins not on the allow-list. Set CORS for those origins only.

**Progressive enhancement and accessibility**
- Without JavaScript, the form posts to the Worker, which returns a plain confirmation or error page.
- With JavaScript, errors and success appear inline in a live region (`role="status"` or `role="alert"`). The first invalid field receives focus on submit.
- Every field has a visible label. Errors are linked with `aria-describedby`.
- The Turnstile widget is labelled. If it fails to load, show the email link as a fallback.

**Privacy:** one line under the form: messages are used only to reply, and nothing is stored. No third-party scripts on this page except Turnstile.

Document the mailbox and sending setup in `docs/CONTACT.md`: the Email Routing address, the verified destination, the sending domain, and the DNS records Cloudflare adds.

## 10. Theme and analytics
- **Theme:** follow the system setting by default. A header toggle overrides it, with a real button that names the next mode and shows its state with `aria-pressed`. Store the choice in `localStorage` in try/catch. Read it in an inline script in `<head>`, before first paint, so there's no flash.
- **Analytics:** first-party and cookie-free, so no consent banner is needed. The page script (`src/lib/analytics.ts`, under 2 KB gzipped, via `src/components/Analytics.astro` in the layout, only when `analytics.enabled` is on) sends allow-listed events (pageviews, photo open/close with dwell time, downloads, shares, filters, music, contact sends, outbound links) to the analytics Worker at `stats.paulkallarackel.com`. The Worker derives a daily visit ID server-side as `HMAC(random daily salt, IP network | user agent | host)`; the salt is 32 random bytes per UTC day, kept in KV for 48 hours and then deleted, so IDs can't be recomputed or linked across days, even by the owner. It adds the country (no city or coordinates) plus device, browser and OS, and writes to Workers Analytics Engine (three months' retention). It never stores the IP, uses no cookies or browser storage, honours Global Privacy Control and Do Not Track, drops bots, rate-limits each network (salted hash) to 10 requests a minute and stops writing above 50,000 events a day. A password-protected dashboard on the same Worker shows visits over time, top pages and sources, device/browser/OS donuts, a country map, a page-flow chart, a gallery of the most opened photos and each visit's timeline, as server-rendered SVG with no JavaScript. The footer privacy line reads "Visits are counted anonymously. No cookies, and your IP address is never stored." The flag stays off until the Worker is deployed. Details in `docs/ANALYTICS.md`. Add no other tracking.

## 11. Accessibility (target WCAG 2.2 AA)
- Every page has a skip link (the first focusable element), a `lang` attribute, landmarks (`header`, `nav`, `main`, `footer`), one `h1`, and logical heading order.
- Every page has a meaningful `<title>`, and focus moves to `<main>` after view-transition navigation.
- Images: alt text describes the photo, and file names are never used. Captions use `<figure>` and `<figcaption>`. Decorative images use `alt=""`. An optional `longDescription` may be added for complex images.
- All controls are keyboard operable with visible focus. Nothing essential is hover-only. Touch targets are at least 44×44px.
- The hover panel, the maximised view, and the music player all have keyboard and touch paths.
- Maximised view: focus trap, Escape to close, focus returned on close, background inert.
- `prefers-reduced-motion` disables all animation: hero entrance, placeholder fade, music indicator, expand and collapse.
- Layout reflows at 200% zoom and at 400% zoom without horizontal scrolling.
- Link text is descriptive. "Read more" alone is not acceptable.
- Status messages use live regions and are announced once. Track changes are announced once, not on progress updates.
- Contrast meets AA in both light and dark themes. Focus states meet contrast requirements too.

## 12. Motion (GSAP)
- Hero: one gentle entrance on first load only. Skipped under reduced motion.
- Pages: a gentle fade and rise on headings. A one-time ScrollTrigger reveal for gallery images.
- Content is fully visible with JavaScript disabled. Hide elements with JS only after GSAP initialises.
- Animate only transform and opacity.
- Clean up with `gsap.context()`, and kill ScrollTriggers when leaving a page.
- Put GSAP in small modules. Re-initialise page scripts after each view-transition swap (`astro:page-load`).
- Backdrop blur applies only to the panels and the maximised overlay, never to the grid.

## 13. Performance and quality targets
- Lighthouse mobile Performance 95 or higher, and Accessibility 100. Report the measured scores.
- Minimal JavaScript. The site works with JavaScript disabled.
- Images: explicit dimensions, `srcset`, lazy loading, placeholders.
- Test the gallery scroll on a mid-range phone, since backdrop blur is expensive.
- Responsive check at 375, 768, 1440, and 2560px. Take screenshots and list any issues fixed.

## 14. Testing and CI
**Unit tests (Vitest, Testing Library, Astro container API)**
- Content validation: missing `alt`, `width`, `height`, or `sizes` fails the build with a clear message.
- `srcset` builder: correct URLs, widths, and formats from the gallery base URL.
- Specs panel: shows only present fields; hidden when `specs` is missing.
- Event ordering: newest first; missing dates handled.
- Navigation: four items in order; current page marked.
- Filters: URL state, live region count, full list without JavaScript.
- Random track selection: uses an injected random source, so tests are deterministic. Covers empty lists, playlist fallback, and trigger scope.
- Music autostart: called on first click or Enter, not on load or hover. Refused play shows the paused state.
- Player: iframe stays mounted in both states; both states call the same controller methods; track info falls back correctly; stored state is applied; invalid stored values fall back.
- Theme: applied before paint; choice persists.
- Shortcuts: act only while the maximised view is open.
- Share: falls back to copying the link.
- Worker: validation, 500-character limit, honeypot, origin check, Turnstile check (mocked), rate limit (the fourth message in an hour returns 429), and the `send_email` binding (mocked, so tests never send real mail).
- Flags: every flagged component renders with its flag on and renders nothing with it off.

**Accessibility tests**
- `vitest-axe` on components in each state.
- `@axe-core/playwright` on every built route, failing on any serious or critical violation.
- Keyboard-only tests for the nav, filters, maximised view, music player, and contact form.

**End-to-end (Playwright)**
- Every route returns 200 and renders its main heading.
- Nav links work from every page.
- Gallery filter, maximised view, download, share, and shortcuts work.
- Contact form submits (with the Worker stubbed in CI) and shows the success message.
- The site works with JavaScript disabled.
- Light and dark themes render with no flash.

**CI (GitHub Actions)**
- Triggers: pull requests into `main`, pushes to `dev`, and (via `workflow_call`) the tag deploy.
- Steps, in order: install, lint, `astro check`, unit and component tests, Worker tests, build, content validation, then Playwright and axe against `astro preview`.
- The Worker deploys with `wrangler deploy` on merge to `main`, only when `worker/` changed.
- Branch protection blocks merging when any step fails. Never skip a test to pass the build. If a test is flaky, fix it or tell me.

## 15. Deploy and domains
Follow this order, and confirm each step before moving on.
1. Push the repo to GitHub (ask me for the repo name, or use `portfolio`).
2. In Vercel, import the repo with the Astro preset. Keep default build settings unless the build fails.
3. Ask me to confirm the Vercel plan. Hobby is intended for non-commercial use. If the site will sell prints or take commissions, Pro may be needed. Record the decision in `DECISIONS.md`.
4. In Vercel, add `portfolio.paulkallarackel.com` as primary and `paulkallarackel.com` with a redirect to it. Add `dev.portfolio.paulkallarackel.com` and assign it to the `dev` branch.
5. Read the DNS records Vercel shows. Expected values are an A record for `@` pointing to `76.76.21.21`, and CNAMEs for `portfolio` and `dev.portfolio` pointing to `cname.vercel-dns.com`. Vercel's dashboard is the authority. If they differ, use Vercel's values and tell me.
6. In Cloudflare, give me these steps:
   - Add the zone `paulkallarackel.com` and review the imported records. Remove conflicting records such as parking-page records.
   - Add the Vercel records as DNS only.
   - Attach the R2 bucket `portfolio-images` to `gallery.paulkallarackel.com`.
   - Deploy the Worker and attach it to `contact.paulkallarackel.com`.
   - Set up Email Routing for `hello@paulkallarackel.com`, forwarding to the verified owner inbox.
   - Enable Email Service for `paulkallarackel.com` as a sending domain.
   - Create the Turnstile widget and store its secret.
   - Deploy the analytics Worker to `stats.paulkallarackel.com`, after creating its read-only Account Analytics API token and setting its secrets, then turn on `analytics.enabled` (`docs/ANALYTICS.md`).
7. Give me the Namecheap steps: Domain List → Manage → Nameservers → Custom DNS. Enter the two nameservers Cloudflare assigns. Do not edit Namecheap's DNS records, because they'll be ignored.
8. Wait for Cloudflare to confirm the zone is active, and Vercel to verify all domains. Report the status. Do not assume propagation is complete.
9. Confirm HTTPS on `portfolio`, `dev.portfolio`, and the root redirect. Confirm `gallery` serves a test image, and `contact` responds to a test request.
10. Document everything in `README.md`: DNS records, the R2 bucket name, the API token scope (Object Read & Write, limited to that bucket), the rclone remote `r2`, the Worker secrets, and the Email Routing and Email Service setup.

Do not guess DNS values. Read them from Vercel.

## 16. Release process
- Configure release-please with the custom `content` type mapped to patch.
- The first release is `v1.0.0`, created when the site first goes live.
- Every production deploy has a matching tag and changelog entry.
- Show the version in the footer. Dev builds show `-dev.<shortsha>`.

## 17. Phase plan (stop for my review after each phase)
1. **Scaffold:** Astro, TypeScript, Tailwind, GSAP, tooling, lint, tests, CI skeleton, `config/features.ts`, `README.md`, `DECISIONS.md`.
2. **Design system:** tokens, type, spacing, light and dark themes, base layout, header, footer, skip link.
3. **Content model:** schemas for series, gigs, events, site, and licensing. Validation tests.
4. **Static pages:** home hero, about, events, contact (without the form), licensing, 404.
5. **Gallery:** covers grid, filters, series and gig pages, artist pages, `srcset`, placeholders, specs panel, download links in the grid.
6. **Maximised view:** modal, focus trap, URL state, shortcuts, share, download, links back to the series or gig.
7. **Music player:** IFrame API, two states, autostart, track selection, persistence.
8. **Contact Worker:** Turnstile, rate limit, honeypot, origin check, send binding, enquiry types, form states.
9. **Analytics and theme:** first-party cookie-free analytics (collector Worker, client script, dashboard), theme toggle with no flash.
10. **Quality pass:** accessibility, performance, SEO, responsive checks, Lighthouse.
11. **Release and environments:** release-please, tags, dev branch, branch protection, preview deploys.
12. **Deploy and domains:** section 15.

## 18. Definition of done
- `npm run build` and all tests pass in CI, and branch protection blocks merges when they fail.
- Every page renders at its own URL and works with JavaScript disabled.
- Every image has alt text, width, height, and at least one WebP size, and loads from `gallery.paulkallarackel.com`.
- Maximised view, download, share, shortcuts, filters, specs panel, and theme toggle all work, and are covered by tests.
- The music player starts after the first click or Enter press, persists across pages, and shows a paused state with no error when playback is refused.
- The contact form sends to the owner's inbox with the visitor's address as reply-to, and the rate limit and Turnstile check work in production. No message content is stored.
- Analytics loads with no cookies set.
- `/licensing` is live, and its print and licence links open the form with the right type selected.
- axe reports no serious or critical violations on any route, in light and dark themes.
- Lighthouse mobile Performance is 95 or higher, and Accessibility is 100. Report the scores.
- A release is tagged `v1.0.0`, with a changelog entry, and the footer shows the version.
- `dev.portfolio.paulkallarackel.com` shows a `-dev` version.
- `README.md`, `DECISIONS.md`, `docs/PHOTOS.md`, and `docs/CONTACT.md` are complete and accurate.
- List anything you could not verify, and why.

## 19. Open items (I'll confirm before you start)
- The owner's inbox address (`CONTACT_TO_EMAIL`). The inbox must be verified in Cloudflare.
- The base lofi Spotify playlist ID (`music.base`).
- The repository name.
- The R2 bucket name (`portfolio-images`), if different.
- Whether Cloudflare Email Service is available on the account.

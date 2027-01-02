# Review rules

How to review a pull request in this repo, for people and for the `@claude review` bot. The full rules
are in [`.claude/skills/checklist/build-spec.md`](.claude/skills/checklist/build-spec.md), the checklist
skill and [`DECISIONS.md`](DECISIONS.md). A decision recorded there is not a finding.

Rank every finding: 🔴 **must-fix** (bug, broken rule, security, privacy or accessibility regression),
🟡 **nit** (worth fixing, not blocking), 🟣 **pre-existing** (real, but not introduced by this PR).
Point to the line, say why it matters and give the fix. Don't pad the review.

## What to check, in order

1. **Correctness first.** Logic errors, wrong edge cases (empty lists, missing optional fields, missing
   dates), unhandled promise rejections, scripts not re-run on `astro:page-load`, GSAP contexts or
   ScrollTriggers not cleaned up, `localStorage`/`sessionStorage` without try/catch.
2. **Accessibility (WCAG 2.2 AA).** Real alt text (never a file name), one `h1` and logical headings,
   labelled controls, visible focus, 44×44px touch targets, nothing essential hover-only, keyboard and
   touch paths, focus trap and return in modals, live regions that announce once, AA contrast in light
   and dark. `prefers-reduced-motion` turns off every animation added. It must work with JS disabled.
3. **Mobile and iOS Safari.** No horizontal overflow at 375px or 400% zoom, safe-area insets
   (`px-page-safe` etc.), no fixed pixel heights that break reflow, `svh`/`dvh`/`lvh` chosen deliberately, never bare `100vh`, inputs at
   16px or more (no zoom on focus), zoom never disabled.
4. **Performance budget.** One eager, high-priority image per page; the rest lazy. Every `<img>` has
   `width`, `height`, `srcset` and `sizes`; no `<picture>` or AVIF/JPEG fallbacks. Images only from
   `https://gallery.paulkallarackel.com/`. Minimal client JS (no oversized `client:*` islands); animate
   only transform and opacity; no image processing in the build.
5. **Security.** No `innerHTML` (or `set:html`) with strings from content, URLs, storage or the network
   (build-time constants, like the theme init script, are fine).
   No secrets, tokens or `.env`/`.dev.vars` in the repo. In workflows: no `pull_request_target`, no
   `${{ github.event.* }}` text (titles, bodies, comments, branch names) inside `run:` (pass it through
   `env:`), least-privilege `permissions`, third-party actions pinned. Inline scripts and styles are
   allowed by SHA-256 hashes in the CSP, never `'unsafe-inline'`.
6. **Privacy.** The repo is public: no personal email, phone, home address, local paths or private names
   beyond what's in `content/`. No raw IPs stored or logged, no cookies, no tracking beyond the
   cookie-free analytics. Image metadata never includes GPS.
7. **R2 and money.** Scripts never write, sync or delete in R2 (uploads are the owner's skill run, and
   rclone uses `copy`, never `sync`). No paid service, plan upgrade or trial, and no dependency outside
   the approved list in `check.py`.
8. **Content schema.** Every image has `alt` (or `decorative: true`), `width`, `height` and at least one
   `sizes` entry. Slugs are the Drive folder names. A removed or renamed URL or content field needs
   `feat!:`. Optional features sit behind `config/features.ts` and render nothing when off.
9. **Tests.** New logic comes with tests: pure functions in `src/lib/` or `src/music/` with unit tests,
   components with DOM/axe tests, new routes in the Playwright smoke and axe runs, skill and script logic
   in tested Python (stdlib only). No skipped tests, no real network or time in tests.
10. **Process.** Conventional Commit title (`feat:`, `fix:`, `content:`, `ci:`, `chore:` …) with the right
    bump. The PR body follows the template: What this does, Try it, Before / after (for anything
    visible), What changed, Choices I made, Needs your OK, Checks. Significant choices get a
    `DECISIONS.md` entry.

## Skip

- Formatting and whitespace (Prettier and ESLint run in CI and the pre-commit hook).
- `package-lock.json` and other lockfiles, `dist/`, `.astro/`, and other generated files.
- The `pr-assets` branch, screenshots and images under `test-results/` or `playwright-report/`.
- Style preferences that no rule above backs.

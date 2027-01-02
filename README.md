# Portfolio

A minimal, image-led photography portfolio for Paul Kallarackel, served at
[portfolio.paulkallarackel.com](https://portfolio.paulkallarackel.com). It's a static Astro site: every
route is pre-rendered HTML, styled with Tailwind CSS v4, with photos served from Cloudflare R2 at
`gallery.paulkallarackel.com`.

The build spec is [`.claude/skills/checklist/build-spec.md`](.claude/skills/checklist/build-spec.md), and
significant choices are recorded in [`DECISIONS.md`](DECISIONS.md).

## Requirements

- Node.js 22 (`engines` in `package.json` is `22.x`, so Vercel builds on Node 22 too; CI reads `22` from `.nvmrc`)
- npm
- Python 3 (for the project skills and their tests)

## Setup

```bash
npm ci                                  # installs dependencies and the Husky pre-commit hook
npx playwright install chromium webkit  # browsers for the e2e tests
```

The pre-commit hook (`.husky/pre-commit`) runs lint-staged (Prettier and ESLint on staged files), the
checklist guardrails (`check.py`), the skill unit tests and the site unit tests. The commit-msg hook
(`.husky/commit-msg`) checks the subject is a Conventional Commit. Never bypass either with `--no-verify`.

Working in a git worktree: hooks live in `.husky/` on `main` (they replaced `.githooks/`). After the
scaffold PR merges, rebase every other worktree branch onto `main` and run `npm ci` in it, or its commits
won't run any hooks.

## Scripts

| Script                  | What it does                                                           |
| ----------------------- | ---------------------------------------------------------------------- |
| `npm run dev`           | Local dev server                                                       |
| `npm run dev:photos`    | Dev server showing real photos from the local cache (see below)        |
| `npm run gallery:cache` | Copy the site's photos from R2 into `.gallery-cache/` (see below)      |
| `npm run gallery:serve` | Serve `.gallery-cache/` at `http://127.0.0.1:4330` (see below)         |
| `npm run build`         | Static build into `dist/`                                              |
| `npm run preview`       | Serve the built `dist/`                                                |
| `npm run lint`          | ESLint (typescript-eslint and eslint-plugin-astro)                     |
| `npm run format`        | Prettier, writing changes                                              |
| `npm run format:check`  | Prettier check only (CI runs this)                                     |
| `npm run check`         | `astro check` (TypeScript and Astro diagnostics)                       |
| `npm test`              | Vitest unit and component tests (`tests/unit`)                         |
| `npm run test:unit`     | Same as `npm test`, used by the pre-commit hook                        |
| `npm run test:e2e`      | Playwright across the device matrix (`tests/e2e`), builds and previews |

Run one device project with `npx playwright test --project=pixel-8`. Projects are listed in
`playwright.config.ts`. Tests tagged `@once` don't depend on the device (they set their own viewport
or only read the built HTML), so they run in the `laptop` project only. Playwright builds the site and the
two test builds (`npm run build:e2e`: `dist-music/` and `dist-admin/`) first. With `CI_PREBUILT=1` it serves
the existing folders instead; CI uses this so each is built once.

After a build, `npm run perf:bundle-size` prints the gzip size of the built JS and CSS and fails
above the budget in `scripts/bundle_size.py`. CI runs it in the Build job.

Skill and script tests: `for d in .claude/skills/*/tests scripts/tests; do python3 -m unittest discover -s "$d"; done`.

## See real photos locally

Photos are served from `gallery.paulkallarackel.com`. Until that domain is live (or when offline), local
previews can show real photos from a local copy instead:

```bash
npm run gallery:cache   # copy the photos the site uses from R2 (needs the rclone remote r2), once
npm run gallery:serve   # serve them at http://127.0.0.1:4330, leave this running
npm run dev:photos      # in a second terminal: the dev server, pointed at that local server
```

`gallery:cache` copies the 400, 800, 1600 and 2400 WebPs (every size the site asks for, so a sharp screen picks the same file as in production; 400 only exists once `sync.py add-size 400` has run), the placeholder and `meta.json` for each photo listed in
`content/series/*.yaml` (plus the About portrait) into `.gallery-cache/` (git-ignored). It skips files it
already has, so run it again after adding photos. Add `-- --dry-run` to see what it would copy. It only
ever copies from R2, never writes to it. Download JPGs aren't copied (they're 10–40 MB each), so download
links stay broken locally. Use `-- --sizes 800,1600` for a smaller cache; a missing size then falls back to
the next smaller one.

`dev:photos` just sets `PUBLIC_GALLERY_BASE=http://127.0.0.1:4330`. Any build can use the same variable,
e.g. `PUBLIC_GALLERY_BASE=http://127.0.0.1:4330 npm run build`. It must be an http(s) URL, and the build
fails if it's set on a Vercel production build (`src/lib/gallery-base.ts`).

## Layout

- `src/pages/` one file per route, `src/layouts/`, `src/components/`, `src/lib/` (pure functions),
  `src/styles/global.css` (Tailwind and `@theme` tokens)
- `config/features.ts` feature flags, the single source of truth for optional features
- `content/` site copy, series, gigs and events (YAML), validated at build by `src/content.config.ts`; see
  [docs/PHOTOS.md](docs/PHOTOS.md) for how photos get from Drive to the site
- `tests/unit/` Vitest (`*.test.ts` in Node, `*.dom.test.ts` in jsdom), `tests/e2e/` Playwright
- `vercel.json` security headers and the Content Security Policy; see [docs/SECURITY.md](docs/SECURITY.md).
  After changing an inline script or style, run `npm run build && npm run csp:write`

## Version

The version lives in `package.json` and is injected at build time as `PUBLIC_APP_VERSION`, shown by
`src/components/VersionLabel.astro` (behind the `versionLabel` flag). Production builds, and local builds,
show `X.Y.Z`. Vercel preview and development builds, or any build with `APP_ENV=dev`, show
`X.Y.Z-dev.<shortsha>`. A Vercel production build is never labelled `-dev`, whatever ref it was built from.
The logic is in `src/lib/version.ts`.

## Branching, PRs and releases

- `main` is production. Never commit to it directly, and never use `master`.
- Work on a branch (`feat/…`, `fix/…`, `content/…`, `chore/…`) and open a pull request into `main`.
  Commits follow Conventional Commits.
- The "Protect main" ruleset requires a PR, passing CI (`.github/workflows/ci.yml`) and an up-to-date branch.
- Required checks on "Protect main": `Skill scripts`, `Detect site`, `install`, `Lint and type check`, `Unit tests`,
  `Build` and `E2E (shard 1/4)` to `E2E (shard 4/4)`. The two Worker jobs, `Worker` and `Admin API`, should be added
  too (the owner changes the ruleset; they only run when their folder exists).
- Every pull request gets a Vercel preview deploy. Vercel's own deploys for `main` are off (`vercel.json`).
- Production deploys only from a `vX.Y.Z` tag on `main`: `.github/workflows/deploy.yml` re-runs the full
  CI, then deploys to Vercel. Only admins can create `v*` tags (release-please makes them with the owner's token).

### Releasing

Day to day: **merge the Release PR, and the site deploys.**

**One-time setup (Paul): the release token.** release-please needs its own token, because pull requests and
tags made with the default `GITHUB_TOKEN` don't start other workflows: the Release PR would never get its
required checks, and the tag would never deploy. Until the secret exists, the Release workflow on `main` skips
with a notice: no PR, no tag and no deploy.

1. GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new
   token. Resource owner: you. Repository access: **Only select repositories → Portfolio**.
2. Repository permissions: **Contents: Read and write** (tags and releases) and **Pull requests: Read and
   write** (the Release PR and its labels). Metadata: Read-only is added automatically. Nothing else.
3. Expiration: pick a date (GitHub allows up to a year), and put a reminder in your calendar a week before.
4. Save it as the repository secret **`RELEASE_PLEASE_TOKEN`** (Settings → Secrets and variables → Actions).

The Release PR and the tag then come from your account, so the PR runs CI like any other PR and the tag passes
the "Protect release tags" ruleset through the admin-role bypass. No Actions setting or ruleset change is
needed. **Renewing:** before it expires, regenerate the token (same page, "Regenerate token") and paste the
new value into the same secret. If it lapses, the Release workflow fails on `main` until it's replaced; nothing
deploys by accident. Deploying also needs the `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` secrets.

**How a release works:**

1. Merge pull requests into `main` as usual. After each merge, release-please
   (`.github/workflows/release-please.yml`) opens or updates one pull request called
   "chore(main): release X.Y.Z". It bumps `package.json`, `.release-please-manifest.json` and
   `CHANGELOG.md`. CI runs on it like on any pull request.
2. When you want the live site updated, merge that Release PR.
3. release-please creates the `vX.Y.Z` tag and GitHub release. The tag push starts `deploy.yml`, the only deploy
   path: it checks the tag is `vX.Y.Z` and on `main`, runs the full CI on the tagged commit, and deploys that
   commit to Vercel production. Deploys run one at a time.

The version comes from commit messages since the last release: `feat:` bumps the minor version, `fix:`,
`perf:`, `refactor:` and `content:` bump the patch version, and `feat!:` or a `BREAKING CHANGE:` footer bumps
the major version. Only `feat`, `fix`, `perf`, `content`, `refactor`, `docs` and `revert` commits appear in the
changelog and start a release. `chore`, `ci`, `test`, `build` and `style` are hidden. The config is
`release-please-config.json`, checked by `scripts/tests/test_release_config.py`.

**Launch (v1.0.0, once).** The version is 0.1.0 now, so the first Release PR would say 0.2.0. To launch as
v1.0.0, merge a PR with an empty commit whose type is shown in the changelog, with a `Release-As` footer:

```sh
git commit --allow-empty -m "docs: launch the site" -m "Release-As: 1.0.0"
```

Keep the footer in the merge message. The Release PR then says 1.0.0, and merging it is the launch. Later
releases go back to normal version bumps.

An admin can also deploy by pushing a `vX.Y.Z` tag on `main` by hand; it's the same `deploy.yml` run with the
same checks. There's no `production` environment policy yet. If you add one, allow `v*` tags.

## Reviews

Comment `@claude review` on a pull request (in the conversation, or as a reply on a line of code) and
Claude reviews it: inline comments ranked 🔴 must-fix, 🟡 nit or 🟣 pre-existing, plus one summary comment.
It follows [`REVIEW.md`](REVIEW.md), runs Sonnet with read-only tools, and never approves, requests
changes, pushes or merges. Only the repo owner's comments start it. The workflow is
[`.github/workflows/claude-review.yml`](.github/workflows/claude-review.yml).

One-time setup (the owner does this; nothing in the repo holds the token):

1. Install the Claude GitHub App on this repo only: run `/install-github-app` in Claude Code, or install
   it from [github.com/apps/claude](https://github.com/apps/claude) and pick just this repository.
2. In your own Terminal, run `claude setup-token` and copy the token it prints.
3. Add it as a repo secret, pasting the token when prompted:
   `gh secret set CLAUDE_CODE_OAUTH_TOKEN -R krackalackel02/Portfolio`
4. Comment `@claude review` on a pull request.

It signs in with your Claude subscription, not an API key, so there's no separate bill: each review uses
your plan's usage allowance. Sonnet and a 30-turn cap keep that low.

## Admin panel

`/admin/` is the owner's private panel, signed in with Clerk and backed by the `admin-api/` Worker. It's off
(`features.admin.enabled`) until the setup in [docs/ADMIN.md](docs/ADMIN.md) is done.

## Project skills and agents

Claude Code skills live in `.claude/skills/` (`checklist`, `portfolio-image-sync`, `portfolio-content`),
and review agents in `.claude/agents/` (`code-reviewer`, `e2e-tester`, `mobile-web-expert`). Run the
checklist before any change: `python3 .claude/skills/checklist/check.py`.

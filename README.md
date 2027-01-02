# Portfolio

A minimal, image-led photography portfolio for Paul Kallarackel, served at
[portfolio.paulkallarackel.com](https://portfolio.paulkallarackel.com). It's a static Astro site: every
route is pre-rendered HTML, styled with Tailwind CSS v4, with photos served from Cloudflare R2 at
`gallery.paulkallarackel.com`.

The build spec is [`.claude/skills/checklist/build-spec.md`](.claude/skills/checklist/build-spec.md), and
significant choices are recorded in [`DECISIONS.md`](DECISIONS.md).

## Requirements

- Node.js 22.23.4 or later (`engines` in `package.json`; CI uses the current LTS)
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

| Script                 | What it does                                                           |
| ---------------------- | ---------------------------------------------------------------------- |
| `npm run dev`          | Local dev server                                                       |
| `npm run build`        | Static build into `dist/`                                              |
| `npm run preview`      | Serve the built `dist/`                                                |
| `npm run lint`         | ESLint (typescript-eslint and eslint-plugin-astro)                     |
| `npm run format`       | Prettier, writing changes                                              |
| `npm run format:check` | Prettier check only (CI runs this)                                     |
| `npm run check`        | `astro check` (TypeScript and Astro diagnostics)                       |
| `npm test`             | Vitest unit and component tests (`tests/unit`)                         |
| `npm run test:unit`    | Same as `npm test`, used by the pre-commit hook                        |
| `npm run test:e2e`     | Playwright across the device matrix (`tests/e2e`), builds and previews |

Run one device project with `npx playwright test --project=pixel-8`. Projects are listed in
`playwright.config.ts`.

Skill tests: `for d in .claude/skills/*/tests; do python3 -m unittest discover -s "$d"; done`.

## Layout

- `src/pages/` one file per route, `src/layouts/`, `src/components/`, `src/lib/` (pure functions),
  `src/styles/global.css` (Tailwind and `@theme` tokens)
- `config/features.ts` feature flags, the single source of truth for optional features
- `content/` site copy, series, gigs and events (YAML), validated at build by `src/content.config.ts`; see
  [docs/PHOTOS.md](docs/PHOTOS.md) for how photos get from Drive to the site
- `tests/unit/` Vitest (`*.test.ts` in Node, `*.dom.test.ts` in jsdom), `tests/e2e/` Playwright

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
- Every pull request gets a Vercel preview deploy. Vercel's own deploys for `main` are off (`vercel.json`).
- Production deploys only from a `vX.Y.Z` tag on `main`: `.github/workflows/deploy.yml` re-runs the full
  CI, then deploys to Vercel. Only admins can create `v*` tags.

## Project skills and agents

Claude Code skills live in `.claude/skills/` (`checklist`, `portfolio-image-sync`, `portfolio-content`),
and review agents in `.claude/agents/` (`code-reviewer`, `e2e-tester`, `mobile-web-expert`). Run the
checklist before any change: `python3 .claude/skills/checklist/check.py`.

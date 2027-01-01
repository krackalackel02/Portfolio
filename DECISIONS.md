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

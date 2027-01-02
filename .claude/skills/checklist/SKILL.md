---
name: checklist
description: Pre-change checklist for the Paul Kallarackel photography portfolio repo. Use BEFORE making any change to this repo (starting a phase, adding a page/component/dependency, editing content, config, CI, DNS or deploy steps), and whenever the user asks "what's missing", "are we ready", or "check the checklist". Verifies the owner's context is collected and that the change respects the fixed decisions in the build spec.
---

# Checklist: run before changing the repo

Run this before any change, not after. Work through the three parts in order and
report the result as a short table: item, status (done / missing / conflict / n/a),
and where you found it. If anything in Part 2 or Part 3 fails, stop and ask before
changing code.

Start by running the automated checks, then do the judgment checks by hand:

```bash
python3 .claude/skills/checklist/check.py --message "<planned commit message>"
```

It checks dependencies against the approved list, image hosts, Google Fonts, `rclone sync`,
committed secrets and `.env`/`.dev.vars`, the branch, and the Conventional Commit format.
Any ERROR is a stop. A WARN needs the owner's decision. If a new guardrail can be checked
mechanically, add it to `check.py` with a test in `tests/test_check.py`, rather than
adding another line for a human to remember.

The full build spec is in [build-spec.md](build-spec.md). It is the source of truth
for every fixed decision. Read the relevant section before touching that area.

## Part 1: Context collected from the owner

Look for answers in `portfolio-brief/`, `content/site.yaml`, `content/series/`,
`DECISIONS.md` and the conversation. Mark an item done only if the answer is
written down somewhere in the repo. Items marked *(spec)* are already settled by the
build spec. Confirm they still hold, but don't ask again.

### Identity and copy
- [ ] Site name and your name as it should appear *(spec: Paul Kallarackel)*
- [ ] One-line tagline (optional)
- [ ] Short bio (50 to 80 words) and a longer about text (150 to 250 words)
- [ ] Contact email and where it should appear *(spec: hello@paulkallarackel.com, contact page and footer)*
- [ ] Social links (Instagram, etc.), or confirmation you want none
- [ ] Exhibitions, publications, or awards, if you want a CV section

### Work and series
- [ ] List of series or projects, in the order you want them shown
- [ ] For each series: title, year(s), location, short description, medium or camera notes if relevant
- [ ] Chosen cover image for each series and for the homepage
- [ ] Final selection of images per series (cut the weakest ones now)
- [ ] Image captions or titles, and alt text for each image (alt text describes what's visible, not "photo 3")

### Aesthetic direction
- [ ] 5 to 10 reference sites with a note on what you like about each
- [ ] Three to five adjectives for the feel (for example: quiet, warm, architectural)
- [ ] Background preference: dark, light, or both *(spec: both, with a theme toggle)*
- [ ] Type preference: serif, sans, or let Claude propose options
- [ ] Colour preference: one or two accent colours at most, or none
- [ ] Things to avoid (for example: carousels, heavy animation, stock-photo feel)
- [ ] Motion level: none, subtle, or expressive *(spec: subtle GSAP, off under reduced motion)*

### Technical and legal
- [ ] Domain name chosen and purchased on Namecheap *(spec: paulkallarackel.com)*
- [ ] GitHub account ready, with a private or public repo name decided
- [ ] Vercel account connected to GitHub
- [ ] Node.js LTS installed, and Claude Code working locally (check with `node -v`)
- [ ] Copyright line for the footer (for example: © 2027 Your Name. All rights reserved.)
- [ ] Decision on watermarking and image downloads *(spec: downloads on, per-image `download: false` to hide)*
- [ ] Decision on analytics *(spec: first-party, cookie-free analytics Worker + Analytics Engine, docs/ANALYTICS.md)*
- [ ] Contact method *(spec: form via Cloudflare Worker, email link as fallback)*

### Open items from the spec (section 19)
- [ ] Owner's inbox address for `CONTACT_TO_EMAIL`, verified in Cloudflare
- [ ] Base lofi Spotify playlist ID (`music.base`)
- [ ] Repository name
- [ ] R2 bucket name, if not `portfolio-images`
- [ ] Cloudflare Email Service available on the account

## Part 2: Guardrails for the change you're about to make

Check each one that applies. Any "no" means stop and ask.

**Process**
- [ ] The change belongs to the current approved phase (spec section 17). Don't start the next phase without the owner's go-ahead.
- [ ] You're on the right branch. Production is `main` (never `master`). Every change goes on its own branch (`feat/…`, `fix/…`, `content/…`, `chore/…`) and reaches `main` only through a pull request. Never commit straight to `main`.
- [ ] The pre-commit hook is active (Husky installs it on `npm ci`/`npm install` through the `prepare` script). It runs lint-staged, `check.py`, the skill tests and the quick unit tests, and the commit-msg hook runs `check.py --message-only`. Never bypass them with `--no-verify`.
- [ ] Before opening the PR, run the **code-reviewer** agent. For anything visible on screen, also run **mobile-web-expert** (while building or reviewing) and **e2e-tester** (after building, across the device matrix), and fix what they find.
- [ ] Merge only when CI is green on the PR. GitHub enforces this with the "Protect main" ruleset (PR required, required checks must pass, branch up to date, no force push or deletion, no bypass). Only admins can create `v*` tags ("Protect release tags"). Production deploys only from a `vX.Y.Z` tag on `main`, and `deploy.yml` re-runs the full CI before deploying. When the site's Playwright suite exists, add the four `E2E (shard n/4)` checks to the required list.
- [ ] The commit message will be a Conventional Commit (`feat:`, `fix:`, `content:`, `feat!:` …) with the right version bump (major: removed/renamed URL or content field; minor: new visible feature; patch: fixes, content, refactors).
- [ ] If this is a significant choice, it gets an entry in `DECISIONS.md`: what, why, what was rejected.
- [ ] It's the simplest solution that meets the brief. No speculative features.

**Stack and dependencies**
- [ ] No new dependency, analytics script or third-party script outside the approved list (spec section 1, Stack). Ask first.
- [ ] Tailwind v4 via `@tailwindcss/vite`, never `@astrojs/tailwind`. Theme in CSS with `@theme`.
- [ ] No runtime Google Fonts. Use `@fontsource-variable/*` or self-hosted woff2.
- [ ] View transitions are used only to persist the music player. Every other page stays a real HTML document.

**Images**
- [ ] Every image URL points to `https://gallery.paulkallarackel.com/…`. Images are never hosted anywhere else.
- [ ] No image processing in the site build: no `sharp`, manifest, cache or hashing step.
- [ ] One `<img>` per photo with `srcset`, `sizes`, `width`, `height` and real alt text. No `<picture>` and no AVIF/JPEG fallbacks.
- [ ] rclone uploads use `copy`, never `sync`.

**Features and content**
- [ ] Anything optional is behind a flag in `config/features.ts` and renders nothing when the flag is off.
- [ ] Content changes validate: `alt` (or `decorative: true`), `width`, `height` and at least one `sizes` entry on every image.
- [ ] No removed or renamed URL or content field unless the change is marked breaking (`feat!:`).

**Accessibility and quality**
- [ ] Works with JavaScript disabled.
- [ ] Keyboard and touch paths exist for anything interactive, with visible focus and 44×44px targets.
- [ ] `prefers-reduced-motion` turns off any animation added.
- [ ] Tests are added or updated for the change, and no test is skipped to make CI pass.

**Skill scripts and automation**
- [ ] Skill logic that can be code is code: a script in the skill folder, with the decisions in pure functions, paths and external calls overridable, and unit tests in the skill's `tests/` (`python3 -m unittest discover -s .claude/skills/<skill>/tests`). `SKILL.md` describes when and why. The script does the how.
- [ ] Skill tests pass before the change is committed.

**Providers (MCP first)**
- [ ] Cloudflare, Vercel and GitHub work goes through the project MCP servers in `.mcp.json` (`cloudflare`, `cloudflare-bindings`, `cloudflare-docs`, `vercel`, `github`), then the provider CLI (`gh`, `wrangler`, `vercel`). Only send the owner to a web portal when neither can do the step, and say exactly what to click.
- [ ] Changes made through MCP to live accounts (DNS, domains, R2, Workers, secrets, branch protection) are confirmed with the owner step by step, as in spec section 15.

**Money**
- [ ] Nothing in the change charges money, upgrades a plan, starts a paid trial, buys a domain or credits, or needs card details. If it does, stop and get the owner's explicit approval for that specific action, with the cost stated. This applies to MCP tools, CLIs, and instructions sent to the owner.

**Secrets and infrastructure**
- [ ] No secrets, tokens or mail credentials in the repo or the browser. Worker secrets go through `wrangler secret`.
- [ ] DNS values come from the Vercel dashboard, never guessed. Vercel records are DNS only (grey cloud).
- [ ] Nothing is deployed, pushed, or changed in Cloudflare, Vercel, Namecheap or GitHub settings without the owner confirming that step.

## Part 3: Known conflicts to resolve

These are cases where the spec and the owner's real setup disagree. Flag any that
affect the change, and don't silently pick one.

- **Drive layout.** The spec expects `Photography/<YYYY-MM-DD event>/Export/` and
  `Photography/Gigs/<Artist>/<YYYY-MM-DD>/Export/`. The real Drive uses
  `Photography/YYYY-MM-DD Event Name/` with `Edits/` (RAW sidecars, TIFF and DNG
  masters) and `Exports/` (Instagram-sized JPGs). Concerts are
  `YYYY-MM-DD Concert - <Artist>`, not under `Gigs/`. `docs/PHOTOS.md` must describe
  whichever layout the owner confirms.
- **Namecheap.** It has no MCP server, and its API needs an IP allow-list. The one
  manual portal step is setting the custom nameservers.
- **Image sizes.** The site needs `-400/-800/-1600/-2400.webp`, `-placeholder.webp` and a
  full `.jpg` per photo. The `portfolio-image-sync` skill produces these. Check that
  what's in R2 matches the `sizes` listed in the YAML.

## Finishing a change

After the change: run `npm run lint`, `npx astro check`, the tests, and `npm run build`
if they exist yet. Then commit with a Conventional Commit message and stop for the
owner's review at the end of each phase.

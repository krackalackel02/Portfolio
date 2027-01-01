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

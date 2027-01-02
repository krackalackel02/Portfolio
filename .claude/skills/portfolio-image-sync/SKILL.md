---
name: portfolio-image-sync
description: Upload finished photos, the JPEGs in each Google Drive "Photography/<event>/Exports" folder, to the Cloudflare R2 bucket portfolio-images. It asks which event folders to upload, converts each JPEG to the portfolio's WebP sizes, placeholder, download JPG and a meta.json sidecar, and tracks SHA-256 hashes so nothing is converted or uploaded twice. Drive → R2 only. Use when the user has finished edits, exported new photos, or asks to sync, upload or publish photos to R2 or the gallery. Adding the photos to the site is the portfolio-content skill's job.
---

# Portfolio image sync: Drive Exports JPEGs → R2

**Scope:** Google Drive `Photography/` and the R2 bucket only. This skill never edits site
code or `content/`. When the upload is done, hand over to the **`portfolio-content`** skill,
which reads what's in R2 and adds it to the site.

Everything goes through [sync.py](sync.py) (Python 3 stdlib, plus `sips`, `cwebp`, `mdls` and
`rclone`). Tests are in `tests/`:
`python3 -m unittest discover -s .claude/skills/portfolio-image-sync/tests`.

## What it does

- **Source.** `~/Library/CloudStorage/GoogleDrive-<account>/My Drive/Photography/YYYY-MM-DD <Event>/Exports/*.jpg|*.jpeg`. The Drive folder is found automatically. Set `PORTFOLIO_PHOTOGRAPHY_DIR` to override it.
  Every JPEG there is a finished photo (the same edits as on Instagram). TIFFs, DNGs, PNGs, RAWs and everything in `Edits/` are
  ignored. This is the owner's decision (2027-01-01), "for now".
- **Slug = folder name.** The folder name, lowercased, with each run of spaces or punctuation turned into one hyphen:
  `2026-11-30 Concert - Lumen Kid` → `2026-11-30-concert-lumen-kid`. This is automatic. The slug is the R2 folder,
  and `portfolio-content` uses it as the page URL and the content file name. Renaming a Drive folder after upload
  changes the slug, so warn the user first. `set-slug "<folder>" <slug>` is only for fixing a `SLUG CLASH` or keeping
  an old slug after a rename.
- **One JPEG = one photo.** There's no version merging. `DSC02597-Edit.jpg` and `DSC02597-Edit-2.jpg` are two photos, and so are
  `DSC04120.jpg` and `DSC04120-Duplicate.jpg`. The published name is the JPEG's name without the extension, with anything other than
  letters, digits, `_` and `-` turned into a hyphen (`20260315_140210(1)` → `20260315_140210-1`). If two JPEGs in one folder end up
  with the same name, both are skipped and reported. Ask the owner to rename one.
- **Output per photo** (all uploaded to `r2:portfolio-images/<slug>/`):
  - `<file>.jpg`: the export itself, byte for byte, for downloads (`Content-Disposition: attachment`)
  - `<file>-400/800/1600/2400.webp`: only sizes ≤ the original width. 400 is for phone grids. A photo narrower
    than 800px also gets one at its own width (a 640px export gives `-400` and `-640`)
  - `<file>-placeholder.webp`: 24px wide
  - `<file>.meta.json`: width, height, sizes, source folder and camera specs. It never includes GPS. This is the only thing passed to `portfolio-content`.
- **Browser caching.** Every file is uploaded with `Cache-Control: public, max-age=2592000` (30 days), so visitors
  don't re-download photos. It isn't `immutable`, because `--replace` re-uploads under the same name. A replaced photo
  can still show its old version for up to 30 days; see "Stale photos after `--replace`".
- **Never overwrites.** Uploads use `rclone copy --ignore-existing`, never `sync`. A re-edited photo is only
  replaced with an explicit `--replace <slug>/<file>`.
- **No repeated work.** State lives in `~/Library/Application Support/portfolio-image-sync/`:
  `hashcache.json` (re-hashed only when size or mtime changes), `ledger.json` (`slug/file` → uploaded hash),
  `slugs.json` (overrides, normally empty) and `out/` (converted files, reused if an upload fails).
  This is outside the repo on purpose, because the site build must not have a manifest, cache or hashing step.

## Process

1. **Check setup.** `rclone listremotes` should include `r2:`. If not, see Setup. Don't install or configure anything without asking.
2. **List the folders.**
   ```bash
   python3 .claude/skills/portfolio-image-sync/sync.py events --json
   ```
   Each row is an event folder with counts of `new`, `changed` and `done` photos, or `clash: true`.
3. **Ask which folders to upload.** Use AskUserQuestion with `multiSelect: true`. Offer only folders with `new` or `changed` photos, and put the counts in each option's description. If there are more than 4, ask in batches, or list them and let the user type their choice. For any folder with `changed` photos, also ask whether to replace the live versions, because `--replace` overwrites what's public. If you want to show the per-photo detail, including which older versions are skipped, run `sync.py plan`.
4. **Upload the chosen folders.** Large folders take a while, so run it in the background:
   ```bash
   python3 .claude/skills/portfolio-image-sync/sync.py apply --only <slug>[,<slug>...] [--replace <slug>/<file> ...]
   ```
   `apply` refuses to run without `--only` or `--all`. Only use `--all` when the user asked for everything. Check the disk space first (`df -h ~`). Drive may download files locally while hashing.
5. **Verify.** `rclone lsf r2:portfolio-images/<slug>` should list 7 files per photo (4 WebP sizes, placeholder, JPG, meta.json). Once the gallery domain is live, also run `curl -sI https://gallery.paulkallarackel.com/<slug>/<file>-800.webp` and expect a 200. If `apply` warns that a JPG contains GPS data, tell the user.
6. **Hand over.** Report what was uploaded, then offer to add it to the site with the **`portfolio-content`** skill.

## Statuses

| Status | Meaning | On `apply` |
|---|---|---|
| `NEW` | Not in the ledger or R2 | Converted and uploaded |
| `CHANGED` | The JPEG differs from the uploaded one (re-exported) | Skipped unless `--replace slug/file` |
| `IN-R2-UNTRACKED` | Files are in R2 but not in the ledger (for example, the ledger was lost) | Skipped. `sync.py adopt` records them as done |
| `DONE` | Hash matches the ledger | Nothing |
| `SLUG CLASH` | Two folders turn into the same slug | Skipped until a folder is renamed or overridden |

## Setup (one time, ask before doing any of it)

- `brew install rclone`
- Create the remote without keys: `rclone config create r2 s3 provider=Cloudflare endpoint=https://<account-id>.r2.cloudflarestorage.com acl=private no_check_bucket=true`.
- The user creates an R2 Account API token with **Object Read & Write on `portfolio-images` only** (dashboard → R2 → Manage API tokens). Then they add the keys **in their own Terminal**, never through `!`, so the secret stays out of the chat: `rclone config update r2 access_key_id=... secret_access_key=...`.
- Check it with `rclone lsf r2:portfolio-images`.

## Adding the cache header to photos uploaded before it existed (owner's OK first)

Photos uploaded before the cache header was added don't have it. Uploading again won't fix them, because uploads skip
files already in R2. Two ways to fix it:

1. **Preferred: a Cloudflare Cache Rule** on the gallery domain (edge and browser TTL 30 days). It covers old and new
   photos without touching the bucket. The owner sets it up when the custom domain is attached.
2. **`sync.py set-cache-headers`** rewrites the header on objects already in R2, in place:
   ```bash
   python3 .claude/skills/portfolio-image-sync/sync.py set-cache-headers [--only <slug>[,<slug>...]]   # dry run: lists files
   python3 .claude/skills/portfolio-image-sync/sync.py set-cache-headers --apply [--only <slug>]       # changes live objects
   ```
   It is a dry run unless `--apply` is given, and `--dry-run` always wins. Each file is server-side copied onto itself
   with `rclone copy` (never `sync`), so nothing is downloaded, re-uploaded or deleted, and the existing Content-Type and
   Content-Disposition are kept. **Never run `--apply` without the owner's explicit OK**, because it changes live data.
   `--only` must be followed by plain slugs. An empty, missing or odd value is refused rather than treated as "everything".
   Try it on one slug first, then run `rclone lsjson -M r2:portfolio-images/<slug>` and confirm each file shows:
   - `cache-control`: `public, max-age=2592000`
   - `content-type`: unchanged (`image/webp`, `image/jpeg` or `application/json`)
   - `content-disposition`: still `attachment` on the `.jpg` download files

## Stale photos after `--replace`

Because photos are cached for 30 days, after `--replace` visitors' browsers and Cloudflare's edge can keep showing the
old version of that photo for up to 30 days. When replacing a live photo, tell the owner to **purge those URLs** in
Cloudflare (dashboard → Caching → Configuration → Custom Purge, one URL per replaced file: every WebP size, the
placeholder, the `.jpg` and the `.meta.json`). That clears the edge. Browsers that already have the photo keep it until
it expires, so if a replacement must show immediately everywhere, upload it under a new name instead (for example, export
it as `DSC02597-Edit-2`) and update the content file. That's a cache-busting name.

## Adding a new size to photos already in R2 (owner's OK first)

New uploads get every size in `SIZES`. Photos uploaded before a size was added (the 400px size was added on
2027-01-02) don't have it. `add-size` makes it for them:

```bash
python3 .claude/skills/portfolio-image-sync/sync.py add-size 400 [--only <slug>[,<slug>...]]   # dry run: prints every command
python3 .claude/skills/portfolio-image-sync/sync.py add-size 400 --apply [--only <slug>]       # changes R2
```

It is a dry run unless `--apply` is given, and `--dry-run` always wins. The dry run only lists the bucket and reads
meta.json files. `--only` must be followed by plain slugs; an empty, missing or odd value is refused rather than
treated as "everything". The size must be one of `SIZES`. For each photo without `<file>-400.webp` it:

1. downloads `<file>-1600.webp` (or the smallest listed size wider than 400) to a temp folder,
2. shrinks it to 400px wide with `cwebp` at the usual quality,
3. uploads only `<file>-400.webp` with `rclone copyto --ignore-existing`, so it can never replace a file,
4. uploads that photo's `<file>.meta.json` with 400 added to `sizes` (nothing else in it changes).

Both uploads carry `Cache-Control: public, max-age=2592000`. Nothing else in the bucket is touched, and a second run
does nothing. A photo whose 400 WebP is there but whose meta.json doesn't list it (a run that stopped halfway) only gets
its meta.json fixed. Photos narrower than 400px are skipped. **Never run `--apply` without the owner's explicit OK.**
Check one slug first with `rclone lsjson -M r2:portfolio-images/<slug>`.

**Afterwards, refresh the site content.** The YAML lists each photo's sizes, and the site only asks for listed sizes, so
the new files aren't used until the YAML lists them. Run `portfolio-content`'s
`content.py refresh-sizes` and commit the result in its own PR.

## Don'ts

- Never run `rclone sync`, `delete` or `purge` against the bucket.
- Never delete or rename anything in the Drive folder.
- Never edit `content/` or site code here. That's `portfolio-content`.
- Don't change `SIZES` without checking the `checklist` skill, because existing content lists its sizes. Adding a
  size needs `add-size` for older photos, then `content.py refresh-sizes`.

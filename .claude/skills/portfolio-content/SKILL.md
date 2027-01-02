---
name: portfolio-content
description: Add photos and events that are already uploaded to Cloudflare R2 to the portfolio site's content files (content/series/<slug>.yaml, and content/events/ when asked). It checks R2 for photos not yet on the site, takes the owner's details from the prompt (title, venue, city, description, captions), drafts alt text from the images for approval, and validates the result. Use when the user wants to add, publish or update a gig, series, event or specific photos on the site, or after portfolio-image-sync finishes. It never touches Google Drive and never uploads.
---

# Portfolio content: R2 → site

**Scope:** R2 (read-only) and the repo's `content/` folder. Photos get into R2 through the
**`portfolio-image-sync`** skill. If the photos the user means aren't in R2 yet, run that first.

Everything mechanical goes through [content.py](content.py) (Python 3 stdlib plus `rclone` and `sips`).
Tests: `python3 -m unittest discover -s .claude/skills/portfolio-content/tests`.
Run it from the repo root. Follow the content model in `.claude/skills/checklist/build-spec.md` §5.

## How it knows what's in R2

`portfolio-image-sync` uploads a `<file>.meta.json` next to every photo, holding the slug, source folder, file name, width,
height, sizes and camera specs (never GPS). A photo counts as "in R2" when its meta.json is there. The slug
is the R2 folder and becomes `/gallery/<slug>` and `content/series/<slug>.yaml`.

## Process

1. **See what's new.**
   ```bash
   python3 .claude/skills/portfolio-content/content.py status
   ```
   It shows, for each slug, the photos in R2, the photos on the site, and which ones aren't on the site yet. It also warns about anything listed on the site but missing from R2.
2. **Confirm scope.** Confirm which slugs, and which photos, to add. If the user named specific photos, use `--files`. Otherwise ask, offering the unlisted ones. The owner decides what gets published. Don't add every photo by default.
3. **Draft the file.**
   ```bash
   python3 .claude/skills/portfolio-content/content.py draft <slug> [--files DSC1,DSC2]
   ```
   This creates `content/series/<slug>.yaml`, or appends only photos not listed yet. It never touches existing fields or alt text. It fills in what the folder name and meta.json provide: `kind` (`gig` for `Concert - <Artist>` folders), title, artist, date, year, width, height, sizes and specs. Everything else is a `"TODO"`.
4. **Fill in the TODOs from the user's information.** This covers venue, city or location, description, captions, and the year when the folder name had no date. A gig's `venue` and `city` are optional: if the user doesn't know or doesn't want them, delete those lines rather than guessing. Add `tags` (lowercase, at most 10, e.g. `[live, portrait]`) only from what the user says. Use what the user said in the prompt, and ask for anything missing. Don't invent venues, places or facts.
5. **Alt text.** For each photo, run `content.py preview <slug> <file>`, read the PNG it prints, and write alt text that describes what's visible (not "photo 3" or the file name). Show the user all the drafted alt texts together for approval before saving. Use `decorative: true` with `alt: ""` only if the user says so.
6. **Optional extras, only when asked.** These are Spotify `music:` tracks for an artist (in `content/artists/<artist-slug>.yaml`, never in the gig file; see `docs/PHOTOS.md`), `download: false` on a photo, a new `content/events/<slug>.yaml` entry linking `series: <slug>`, and reordering photos (the order in the YAML is the display order).
7. **Validate.**
   ```bash
   python3 .claude/skills/portfolio-content/content.py check <slug>
   ```
   It must report 0 problems: no TODOs left, and every listed file is in R2. Once the site exists, also run the site's content validation or build.
8. **Refreshing sizes.** When `portfolio-image-sync` adds a size to photos already in R2 (`sync.py add-size`), run
   `python3 .claude/skills/portfolio-content/content.py refresh-sizes [<slug>]`. For every listed photo it rewrites
   only the `sizes:` line, from that photo's meta.json, and leaves every other line alone. Then run `check` and commit
   it as `content: refresh image sizes`.
9. **Commit** with the `checklist` skill: `content: add <slug>` (a patch release), on a branch, never straight to `main`.

## Don'ts

- Never upload, delete or rename anything in R2 or Drive.
- Never list a photo that isn't in R2, because the site would show a broken image.
- Never overwrite the owner's existing text or alt text. Only append. The one exception is `refresh-sizes`, which
  rewrites `sizes:` lines from R2's meta.json and nothing else.
- Don't rename a slug or remove a content field without a `feat!:` breaking-change commit and the owner's approval.

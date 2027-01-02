# Photos: from Drive to the site

Photos reach the site in three steps. Each step has one owner, and the site build never touches an image file.

```
Google Drive                 Cloudflare R2                     Repo                         Site
Photography/<event>/Exports  →  portfolio-images/<slug>/   →  content/series/<slug>.yaml  →  /gallery/<slug>
        portfolio-image-sync             portfolio-content                  astro build
```

1. **Drive → R2: the `portfolio-image-sync` skill.** It converts the finished JPEGs and uploads them.
2. **R2 → content YAML: the `portfolio-content` skill.** It writes the content file that lists the photos.
3. **Content YAML → site: `astro build`.** It validates the YAML and builds the pages. Image URLs point
   straight at `https://gallery.paulkallarackel.com`.

## 1. Drive folder layout

```
Photography/
└── YYYY-MM-DD <Event name>/          e.g. "2026-11-30 Concert - Lumen Kid" (made-up example)
    ├── Edits/                         masters and sidecars: never published
    └── Exports/                       finished JPEGs: every one here is a photo on the site
        ├── DSC04120-Edit.jpg
        └── DSC04120-Edit-2.jpg
```

- Concerts are named `YYYY-MM-DD Concert - <Artist>`. That makes them gigs (`kind: gig`, with the artist filled in).
  Any other dated folder becomes a series.
- RAWs and the Lightroom catalogue never go in `Photography/`.
- The **slug** is the folder name, lowercased, with each run of spaces and punctuation turned into one hyphen:
  `2026-11-30 Concert - Lumen Kid` → `2026-11-30-concert-lumen-kid`. It's the R2 folder, the content file name and
  the page URL. Renaming a Drive folder after upload changes the slug, so don't.
- Each JPEG's **file name** (without `.jpg`) is its name on the site. Anything other than letters, digits, `_` and
  `-` becomes a hyphen: `20260315_140210(1).jpg` → `20260315_140210-1`.

## 2. Upload to R2 (`portfolio-image-sync`)

Ask Claude to "sync photos" or run the script yourself:

```bash
python3 .claude/skills/portfolio-image-sync/sync.py events            # what's new, per folder
python3 .claude/skills/portfolio-image-sync/sync.py apply --only <slug>
```

For each JPEG it uploads to `r2:portfolio-images/<slug>/`:

| File                      | What it is                                                                       |
| ------------------------- | -------------------------------------------------------------------------------- |
| `<file>-400.webp` etc.    | One WebP per size in 400, 800, 1600, 2400, only sizes no wider than the original |
| `<file>-placeholder.webp` | 24px wide, shown blurred while the photo loads                                   |
| `<file>.jpg`              | The export itself, served with `Content-Disposition: attachment` (download)      |
| `<file>.meta.json`        | Width, height, sizes and camera settings (never GPS), for step 3                 |

The 400px size is for phone grids. A photo narrower than 800px also gets a WebP at its own width. Every file is uploaded with
`Cache-Control: public, max-age=2592000` (30 days), so browsers keep photos instead of downloading them again. Photos
uploaded before this was added don't have the header. The simplest fix is a Cloudflare Cache Rule on the gallery domain;
there is also an opt-in `sync.py set-cache-headers` command (see `SKILL.md`).

**Replacing a live photo:** because of the 30-day cache, after `--replace` browsers and Cloudflare's edge can show the old
version for up to 30 days. Purge the replaced file's URLs in Cloudflare (Caching → Custom Purge) to clear the edge, or,
if it must change immediately for everyone, upload it under a new file name and update the content file.

Uploads use `rclone copy --ignore-existing` and never
mirror or delete, so nothing in the bucket is overwritten or removed. See the skill's `SKILL.md` for setup and the
`--replace` option for re-edited photos.

**Photos uploaded before the 400px size.** `sync.py add-size 400` makes the missing `-400.webp` for them and adds 400
to their meta.json. It's a dry run unless `--apply` is given, and it never overwrites any other file (see `SKILL.md`).
After it has run, refresh the sizes in the content files and commit that:

```bash
python3 .claude/skills/portfolio-content/content.py refresh-sizes   # rewrites only the sizes: lines
```

## 3. Add to the site (`portfolio-content`)

```bash
python3 .claude/skills/portfolio-content/content.py status              # photos in R2 that aren't on the site
python3 .claude/skills/portfolio-content/content.py draft <slug> [--files A,B]
python3 .claude/skills/portfolio-content/content.py check <slug>         # must report 0 problems
```

`draft` creates or extends `content/series/<slug>.yaml` from the meta.json files. It fills in everything the
folder name and R2 know, and writes `"TODO"` for the rest (venue, city or location, description, alt text, and the
year when the folder name has no date). It also writes `tags: []` to fill in. A gig's `venue` and `city` are optional:
fill them in or delete the lines. Replace every TODO, then run `npm run build` (or `npm test`). **Any value containing
the word `TODO` fails the build.**
Commit as `content: add <slug>` on a branch.

## 4. The content files

The schemas are in `src/lib/content-schema.ts` and the collections in `src/content.config.ts`. A file that doesn't
match fails `astro build` with the file, field and reason.

### `content/series/<slug>.yaml`

| Field         | Required                   | Notes                                                                           |
| ------------- | -------------------------- | ------------------------------------------------------------------------------- |
| `kind`        | yes                        | `series` or `gig`                                                               |
| `title`       | yes                        |                                                                                 |
| `slug`        | yes                        | Must equal the file name, and be lowercase words joined by hyphens              |
| `year`        | yes                        | Must match `date` when both are set                                             |
| `tags`        | no                         | Lowercase, at most 10, e.g. `[live, blue light]`. URLs use the hyphenated form  |
| `description` | yes                        |                                                                                 |
| `cover`       | no                         | The `file` of one of `images`, shown on `/gallery/gigs/`. Defaults to the first |
| `location`    | series: yes, gig: optional | e.g. `Zeeland, NL`                                                              |
| `artist`      | gig only, required         | Also makes the artist page `/gallery/artists/<artist-slug>`                     |
| `support`     | gig only, optional         | Support acts, e.g. `['Opening Act']`. Each gets a `/gallery` artist filter      |
| `band`        | gig only, optional         | Musicians with the headliner, each `name` and optional `role`. See below        |
| `venue`       | gig only, optional         |                                                                                 |
| `city`        | gig only, optional         | Used as the gig's place in filters (else `location`, else `venue`)              |
| `date`        | gig: yes, series: optional | `"YYYY-MM-DD"`, quoted, no time                                                 |
| `images`      | yes, at least one          | In display order. Only listed photos are published                              |

Keep `images:` as the last field, with `cover`, `support`, `band` (and any other top-level field) above it. `portfolio-content` (`content.py merge_yaml`) adds new photos by appending them to the end of the file, so a field written below `images:` would end up between photos.

`support` and `band` add people to a gig without changing whose gig it is. Support acts show as "support" on the gig
page; band members as "with Sam Example and Alex Sample (backing vocals)", grouped by `role`:

```yaml
support: ['Opening Act']
band:
  - name: 'Sam Example'
    role: 'backing vocals'
```

Everyone named in `artist`, `support`, `band` or a photo's `artists` gets an artist page (`/gallery/artists/<slug>`)
and a `/gallery` artist filter. The page lists their gigs (with "support" or the band role) and shows only the photos
they are in, so tag each photo they appear in with `artists`, listing everyone in it, the headliner included. The gig
stays keyed to its headliner (`artist`): its title, folder, music and previous/next links never use the others. No
artist file is needed for them; add `content/artists/<slug>.yaml` only for a display name, music or links.

Each entry in `images`:

| Field        | Required               | Notes                                                                                |
| ------------ | ---------------------- | ------------------------------------------------------------------------------------ |
| `file`       | yes                    | Base name, no size suffix or extension. Unique within the file                       |
| `width`      | yes                    | Pixels, as in meta.json (the largest WebP's width)                                   |
| `height`     | yes                    | Pixels                                                                               |
| `sizes`      | yes, at least one      | WebP widths in R2, e.g. `[400, 800, 1600, 2400]`. None wider than `width`            |
| `alt`        | yes, unless decorative | See below                                                                            |
| `decorative` | no, default `false`    | `true` means the photo adds nothing for screen readers. Then `alt` must be `""`      |
| `download`   | no, default `true`     | `false` hides the download button                                                    |
| `caption`    | no                     | Shown under the photo                                                                |
| `artists`    | no                     | Who is in it, e.g. `['Opening Act']` for a support-set photo. Default: the headliner |
| `specs`      | no                     | Any of `camera`, `lens`, `focal`, `aperture`, `shutter`, `iso`                       |

Unknown fields are rejected, so a typo like `descripton` fails instead of being silently dropped. Music is not set
here: it lives in the artist's file (below).

**Quote dates you write by hand:** `date: "2026-11-30"`, as `content.py` does. Unquoted dates also work, because YAML
reads them as dates, but quoting keeps every file the same and avoids YAML's other date and time forms.

### `content/artists/<artist-slug>.yaml` (optional)

One file per artist, only when needed. The file name must be the artist slug of `name` (lowercase, hyphenated,
accents dropped: `Lumen Kid` → `lumen-kid.yaml`). A gig whose `artist` has the same slug uses it. A gig with no
artist file still works.

| Field   | Required | Notes                                                                                             |
| ------- | -------- | ------------------------------------------------------------------------------------------------- |
| `name`  | yes      | Display name on the artist page. Needs at least one latin letter or digit                         |
| `tags`  | no       | As for series                                                                                     |
| `music` | no       | `tracks:` (each `uri: spotify:track:…`, optional `title`, `artist`) and optional `playlist:`      |
| `links` | no       | Official accounts: `instagram`, `website` (https), `spotify` (an `open.spotify.com/artist/` page) |

The tracks play on every gig by that artist. Spotify IDs are exactly 22 letters and digits: copy them from
the track's "Share → Copy Song Link" URL (`https://open.spotify.com/track/<id>`). For example:

```yaml
name: 'Lumen Kid'
music:
  tracks:
    - uri: spotify:track:6lo9RZlnRcTkCRulpVcxdu
      title: 'derby'
      artist: 'le gronk'
  playlist: spotify:playlist:37i9dQZF1DWWQRwui0ExPn # used if tracks is empty
```

`links` show under the name on the artist page and next to the name on gig pages. Only add accounts you have
confirmed are the artist's own, e.g. linked from their website, label or agency:

```yaml
links:
  instagram: 'https://www.instagram.com/lumenkid/'
  website: 'https://lumenkid.example/'
  spotify: 'https://open.spotify.com/artist/0123456789abcdefghijkl'
```

An artist file that nobody on a gig or in a photo uses is a build warning, not an error.

### `content/events/<name>.yaml`

`title` is required. `date` (`"YYYY-MM-DD"`), `location`, `description` and `tags` are optional; events without a date are
listed last. `series` optionally links to `/gallery/<slug>` and must name an existing `content/series/<slug>.yaml`,
or the build fails. The file name must be a slug. The series slug `artists` is reserved (it's `/gallery/artists`).

### `content/site.yaml`

`name`, `bio`, `about`, `email` and `copyright` are required. `tagline`, `social` (a list of `label` and `https://`
`url`), `exhibitions` and `press` (lists of `title` with optional `year`, `detail` and `url`) are optional.

### `content/pages/licensing.md`

Markdown with `title` and `description` front matter.

## 5. Alt text

- Describe what's visible, as you'd tell someone who can't see the photo: who or what, doing what, and the light or
  mood if it matters. One sentence, usually 8 to 20 words.
- Never use the file name, "photo 3", "image of" or "picture of".
- Don't repeat the caption. The caption can add what the photo can't show (the song, the moment).
- Name people only when they're clearly the subject AND the owner has confirmed who they are (the gig's artist,
  support acts, band members). Never guess a name. Don't guess at things you can't see.
- `decorative: true` with `alt: ""` is only for photos that add nothing for someone using a screen reader. On a
  photography site that's rare, so use it only when the owner asks.

`portfolio-content` drafts alt text from the 800px preview for the owner to approve before it's saved.

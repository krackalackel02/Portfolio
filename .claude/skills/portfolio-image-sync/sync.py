#!/usr/bin/env python3
"""Find new finished JPEGs in each event's Exports/ folder in the Photography Drive folder,
convert them to the portfolio's web sizes, and upload them to Cloudflare R2 without overwriting.

Drive and R2 only: it knows nothing about the site code. Adding uploaded photos to the
site is the portfolio-content skill's job. It reads the <file>.meta.json sidecars this uploads.

Usage:
  sync.py events [--json]               folders with photos to upload, one line each (read-only)
  sync.py plan                          per-photo report (read-only, default)
  sync.py apply --only SLUG[,SLUG...] [--replace SLUG/FILE ...]
  sync.py apply --all [--replace ...]
  sync.py set-slug "<event folder>" <slug>
  sync.py adopt                         record photos already in R2 as done
  sync.py set-cache-headers [--only SLUG[,SLUG...]] [--dry-run | --apply]
                                        add the cache header to photos already in R2
                                        (dry run unless --apply; needs the owner's OK)
  sync.py add-size 400 [--only SLUG[,SLUG...]] [--dry-run | --apply]
                                        make a missing size for photos already in R2
                                        (dry run unless --apply; needs the owner's OK)

State (hash cache, ledger, slug map, converted files) lives outside the repo in
~/Library/Application Support/portfolio-image-sync/.
"""
import datetime
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

def find_photography_dir(home=None, env=None):
    """PORTFOLIO_PHOTOGRAPHY_DIR if set, else the single Google Drive account folder's My Drive/Photography.
    Google Drive names that folder after the account, so it's found by pattern rather than written here."""
    env = os.environ if env is None else env
    if env.get("PORTFOLIO_PHOTOGRAPHY_DIR"):
        return Path(env["PORTFOLIO_PHOTOGRAPHY_DIR"])
    home = Path.home() if home is None else Path(home)
    found = sorted(p for p in (home / "Library/CloudStorage").glob("GoogleDrive-*/My Drive/Photography") if p.is_dir())
    if len(found) == 1:
        return found[0]
    if len(found) > 1:
        sys.exit("Several Google Drive accounts have a Photography folder; set PORTFOLIO_PHOTOGRAPHY_DIR.")
    return home / "Library/CloudStorage/GoogleDrive-<account>/My Drive/Photography"


PHOTOGRAPHY = find_photography_dir()
STATE = Path(os.environ.get("PORTFOLIO_SYNC_STATE_DIR") or
             Path.home() / "Library/Application Support/portfolio-image-sync")
REMOTE = "r2:portfolio-images"
SLUG_RE = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
GALLERY = "https://gallery.paulkallarackel.com"
SIZES = [400, 800, 1600, 2400]  # 400 is for phone grids
FULL_MIN = 800  # a photo narrower than this also gets a WebP at its own width
PLACEHOLDER_WIDTH = 24
WEBP_QUALITY = "82"
EVENT_RE = re.compile(r"^\d{4}-\d{2}-\d{2}")
SOURCE_DIR = "Exports"
SOURCE_EXT = {".jpg", ".jpeg"}


def load(name, default):
    p = STATE / name
    try:
        return json.loads(p.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def save(name, data):
    STATE.mkdir(parents=True, exist_ok=True)
    tmp = STATE / (name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, sort_keys=True))
    tmp.replace(STATE / name)


def sha256(path, cache):
    """Hash a file, reusing the cached hash while its size and mtime are unchanged."""
    st = path.stat()
    key = str(path)
    hit = cache.get(key)
    if hit and hit["size"] == st.st_size and hit["mtime"] == st.st_mtime:
        return hit["sha256"]
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(8 * 1024 * 1024), b""):
            h.update(chunk)
    cache[key] = {"size": st.st_size, "mtime": st.st_mtime, "sha256": h.hexdigest()}
    save("hashcache.json", cache)
    return cache[key]["sha256"]


def slugify(folder):
    """The slug is the Drive folder name: lowercase, every run of spaces/punctuation becomes one hyphen.
    '2026-11-30 Concert - Lumen Kid' -> '2026-11-30-concert-lumen-kid'."""
    return re.sub(r"[^a-z0-9]+", "-", folder.lower()).strip("-")


def safe_name(stem):
    """File name used in R2 and the YAML: the export's name, with anything other than letters,
    digits, '_' and '-' turned into one hyphen. 'DSC04120-Duplicate' stays; '20260315_140210(1)' -> '20260315_140210-1'."""
    return re.sub(r"[^A-Za-z0-9_-]+", "-", stem).strip("-")


def scan():
    """Return ({event folder: {file: jpeg path}}, [(folder, file, [names])] for names that collide)."""
    events, collisions = {}, []
    for ev in sorted(PHOTOGRAPHY.iterdir()):
        src = ev / SOURCE_DIR
        if not (ev.is_dir() and EVENT_RE.match(ev.name) and src.is_dir()):
            continue
        by_name = {}
        for f in sorted(src.iterdir()):
            if f.is_file() and f.suffix.lower() in SOURCE_EXT and not f.name.startswith("."):
                by_name.setdefault(safe_name(f.stem), []).append(f)
        photos = {}
        for name, files in by_name.items():
            if len(files) == 1:
                photos[name] = files[0]
            else:
                collisions.append((ev.name, name, [f.name for f in files]))
        if photos:
            events[ev.name] = photos
    return events, collisions


def have_rclone():
    if not shutil.which("rclone"):
        return False
    out = subprocess.run(["rclone", "listremotes"], capture_output=True, text=True).stdout
    return "r2:" in out.split()


def remote_files(slug):
    r = subprocess.run(["rclone", "lsf", f"{REMOTE}/{slug}"], capture_output=True, text=True)
    return set(r.stdout.split()) if r.returncode == 0 else set()


def r2_name_belongs_to(name, base):
    """Exact match on this photo's uploaded names, so 'DSC1-Edit' never claims 'DSC1-Edit-2-800.webp'."""
    return re.fullmatch(re.escape(base) + r"(?:-\d+\.webp|-placeholder\.webp|\.jpg|\.meta\.json)", name) is not None


def classify(ledger_entry, digest, base, in_r2):
    """Decide what to do with one photo. Pure, so it is unit tested."""
    if ledger_entry and ledger_entry["sha256"] == digest:
        return "done"
    if ledger_entry:
        return "changed"
    if any(r2_name_belongs_to(name, base) for name in in_r2):
        return "in-r2-untracked"
    return "new"


def target_sizes(width):
    """Web sizes to generate: the standard sizes not wider than the original. A photo narrower than
    FULL_MIN also gets one at its own width, so its sharpest version isn't thrown away."""
    sizes = [s for s in SIZES if s <= width]
    if width < FULL_MIN and width not in sizes:
        sizes.append(width)
    return sizes


def build_plan(cache, verbose=True):
    slugs = load("slugs.json", {})
    ledger = load("ledger.json", {})  # "slug/file" -> {sha256, source, uploaded_at}
    rclone = have_rclone()
    plan, clashes = [], []
    events, collisions = scan()
    by_slug = {}
    for folder in events:
        by_slug.setdefault(slugs.get(folder) or slugify(folder), []).append(folder)
    for folder, photos in events.items():
        slug = slugs.get(folder) or slugify(folder)
        if len(by_slug[slug]) > 1:
            clashes.append((folder, slug, by_slug[slug]))
            continue
        in_r2 = remote_files(slug) if rclone else set()
        for base, src in sorted(photos.items()):
            if verbose:
                print(f"  hashing {folder}/{src.name} …", file=sys.stderr)
            digest = sha256(src, cache)
            status = classify(ledger.get(f"{slug}/{base}"), digest, base, in_r2)
            plan.append({"folder": folder, "slug": slug, "file": base, "src": str(src),
                         "sha256": digest, "status": status})
    for folder, name, names in collisions:
        print(f"! {folder}: {', '.join(names)} all become '{name}'; rename one in Drive. Skipped.", file=sys.stderr)
    return plan, clashes, rclone


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd)}\n{r.stderr.strip()}")
    return r.stdout


def mdls(path):
    keys = ["kMDItemAcquisitionModel", "kMDItemLensModel", "kMDItemFocalLength", "kMDItemFNumber",
            "kMDItemExposureTimeSeconds", "kMDItemISOSpeed", "kMDItemLatitude"]
    out = run(["mdls", *sum([["-name", k] for k in keys], []), str(path)])
    vals = {}
    for line in out.splitlines():
        k, _, v = line.partition("=")
        v = v.strip().strip('"')
        if v and v != "(null)":
            vals[k.strip()] = v
    return vals


def specs_from_exif(exif):
    """Turn mdls values into the spec fields the content model uses. Only fields that are present. Never GPS."""
    specs = {}
    if "kMDItemAcquisitionModel" in exif:
        specs["camera"] = exif["kMDItemAcquisitionModel"]
    if "kMDItemLensModel" in exif:
        specs["lens"] = exif["kMDItemLensModel"]
    if "kMDItemFocalLength" in exif:
        specs["focal"] = f"{round(float(exif['kMDItemFocalLength']))}mm"
    if "kMDItemFNumber" in exif:
        specs["aperture"] = f"f/{float(exif['kMDItemFNumber']):g}"
    if "kMDItemExposureTimeSeconds" in exif:
        t = float(exif["kMDItemExposureTimeSeconds"])
        specs["shutter"] = f"1/{round(1 / t)}s" if t < 1 else f"{t:g}s"
    if "kMDItemISOSpeed" in exif:
        specs["iso"] = int(float(exif["kMDItemISOSpeed"]))
    return specs


def build_meta(item, width, height, sizes, exif):
    """The public <file>.meta.json sidecar: everything portfolio-content needs, nothing private."""
    largest = max(sizes)
    return {"slug": item["slug"], "folder": item["folder"], "file": item["file"],
            "width": largest, "height": round(height * largest / width), "sizes": sizes,
            "specs": specs_from_exif(exif)}


def convert(item):
    """Create <file>.jpg, <file>-<size>.webp, <file>-placeholder.webp and <file>.meta.json.
    Reuses earlier output for the same hash. Returns (out_dir, meta, has_gps)."""
    out = STATE / "out" / item["slug"] / item["file"]
    marker = out / ".sha256"
    meta_path = out / f"{item['file']}.meta.json"
    if marker.exists() and marker.read_text().strip() == item["sha256"] and meta_path.exists():
        internal = json.loads((out / ".convert.json").read_text())
        return out, json.loads(meta_path.read_text()), internal["gps"]
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    jpg = out / f"{item['file']}.jpg"
    shutil.copyfile(item["src"], jpg)  # the export itself is the download; no re-encoding
    w = h = None
    for line in run(["sips", "-g", "pixelWidth", "-g", "pixelHeight", str(jpg)]).splitlines():
        if "pixelWidth" in line:
            w = int(line.split()[-1])
        if "pixelHeight" in line:
            h = int(line.split()[-1])
    sizes = target_sizes(w)
    for s in sizes:
        run(["cwebp", "-quiet", "-q", WEBP_QUALITY, "-resize", str(s), "0", str(jpg), "-o", str(out / f"{item['file']}-{s}.webp")])
    run(["cwebp", "-quiet", "-q", "40", "-resize", str(PLACEHOLDER_WIDTH), "0", str(jpg),
         "-o", str(out / f"{item['file']}-placeholder.webp")])
    exif = mdls(item["src"])
    meta = build_meta(item, w, h, sizes, exif)
    meta_path.write_text(json.dumps(meta, indent=2))
    gps = "kMDItemLatitude" in exif
    (out / ".convert.json").write_text(json.dumps({"gps": gps, "original": [w, h]}))
    marker.write_text(item["sha256"])
    return out, meta, gps


# 30 days. Not "immutable": --replace re-uploads under the same file name.
CACHE_CONTROL = "public, max-age=2592000"


def upload(out, slug, overwrite):
    extra = [] if overwrite else ["--ignore-existing"]
    cache = ["--header-upload", f"Cache-Control: {CACHE_CONTROL}"]
    run(["rclone", "copy", str(out), f"{REMOTE}/{slug}", "--include", "*.webp", *cache, *extra])
    run(["rclone", "copy", str(out), f"{REMOTE}/{slug}", "--include", "*.jpg",
         "--header-upload", "Content-Disposition: attachment", *cache, *extra])
    run(["rclone", "copy", str(out), f"{REMOTE}/{slug}", "--include", "*.meta.json", *cache, *extra])


def cache_header_cmds(slugs=None, apply=False):
    """rclone commands that add Cache-Control to objects already in R2, in place.

    Each photo file is server-side copied onto itself: R2 rewrites the object's metadata
    without the bytes passing through this machine. `copy` never deletes anything.
    - the second remote name ("r2,no_check_bucket=true:") stops rclone treating source and
      destination as the same file and skipping it; --server-side-across-configs keeps the
      copy server-side between the two names.
    - --ignore-times forces the copy even though the file is unchanged.
    - --metadata keeps the existing Content-Type, Content-Disposition and mtime;
      --metadata-set adds Cache-Control.
    Without apply, rclone runs with --dry-run and only lists what it would do.
    """
    remote, bucket = REMOTE.split(":", 1)
    if slugs is not None and (not slugs or not all(SLUG_RE.fullmatch(s) for s in slugs)):
        raise ValueError(f"bad slugs: {sorted(slugs)}")  # never fall back to the whole bucket
    paths = [""] if slugs is None else [f"/{s}" for s in sorted(slugs)]
    cmds = []
    for path in paths:
        cmd = ["rclone", "copy", f"{REMOTE}{path}", f"{remote},no_check_bucket=true:{bucket}{path}",
               "--server-side-across-configs", "--ignore-times", "--metadata",
               "--metadata-set", f"cache-control={CACHE_CONTROL}",
               "--include", "*.webp", "--include", "*.jpg", "--include", "*.meta.json", "-v"]
        if not apply:
            cmd.append("--dry-run")
        cmds.append(cmd)
    return cmds


def print_plan(plan, missing, rclone):
    if not rclone:
        print("! rclone or the 'r2' remote is not set up: R2 was not checked, and apply will refuse to run.\n")
    for folder, slug, folders in missing:
        print(f"SLUG CLASH  {folder} -> {slug} (also: {', '.join(f for f in folders if f != folder)}); rename a folder or use set-slug")
    by_status = {}
    for p in plan:
        by_status.setdefault(p["status"], []).append(p)
    for slug in sorted({p["slug"] for p in plan}):
        print(f"EVENT  {slug}")
    for status in ["new", "changed", "in-r2-untracked", "done"]:
        for p in by_status.get(status, []):
            print(f"{status.upper():16} {p['slug']}/{p['file']}  <- {Path(p['src']).name}")
    print(f"\n{len(by_status.get('new', []))} new, {len(by_status.get('changed', []))} changed, "
          f"{len(by_status.get('in-r2-untracked', []))} in R2 but untracked, {len(by_status.get('done', []))} done, "
          f"{len(missing)} events skipped for a slug clash.")


def summarize_events(plan, clashes):
    """One row per event folder, for asking the owner which folders to upload."""
    rows = {}
    for p in plan:
        r = rows.setdefault(p["slug"], {"slug": p["slug"], "folder": p["folder"], "new": 0, "changed": 0,
                                         "in-r2-untracked": 0, "done": 0})
        r[p["status"]] += 1
    out = sorted(rows.values(), key=lambda r: r["slug"])
    for folder, slug, _ in clashes:
        out.append({"slug": slug, "folder": folder, "clash": True})
    return out


# ---------- add-size: backfill a new size for photos already in R2 ----------

ADD_SIZE_FROM = 1600  # shrink from this WebP when the photo has it


def add_size_source(sizes, size):
    """The listed WebP to shrink from: ADD_SIZE_FROM when listed, else the smallest listed size
    wider than `size`. None when no listed size is wider (the photo is too small for it)."""
    if ADD_SIZE_FROM in sizes and ADD_SIZE_FROM > size:
        return ADD_SIZE_FROM
    wider = sorted(s for s in sizes if s > size)
    return wider[0] if wider else None


def add_size_plan(names, metas, size):
    """Decide the work for every photo. Pure, so it is unit tested.
    names: every object path in scope ("slug/name"); metas: {"slug/file": meta dict}.
    Returns (todo, skipped): todo rows say whether the WebP and/or the meta.json still need doing."""
    todo, skipped = [], []
    for key in sorted(metas):
        meta = metas[key]
        slug, file = key.split("/", 1)
        has_webp = f"{slug}/{file}-{size}.webp" in names
        listed = size in meta.get("sizes", [])
        if has_webp and listed:
            continue
        source = add_size_source(meta.get("sizes", []), size)
        if not has_webp and source is None:
            skipped.append((key, f"narrower than {size}px"))
            continue
        if not has_webp and f"{slug}/{file}-{source}.webp" not in names:
            skipped.append((key, f"{file}-{source}.webp is missing in R2"))
            continue
        new_meta = meta if listed else {**meta, "sizes": sorted({*meta["sizes"], size})}
        todo.append({"slug": slug, "file": file, "source": None if has_webp else source,
                     "meta": None if listed else new_meta})
    return todo, skipped


def add_size_cmds(row, size, tmp):
    """The commands for one photo, in order. Downloads are read-only; the only uploads are the new
    <file>-<size>.webp (--ignore-existing, so it can never replace a file) and that photo's meta.json."""
    slug, file = row["slug"], row["file"]
    cache = ["--header-upload", f"Cache-Control: {CACHE_CONTROL}"]
    src, dst = tmp / f"{file}-{row['source']}.webp", tmp / f"{file}-{size}.webp"
    cmds = []
    if row["source"] is not None:
        cmds += [["rclone", "copyto", f"{REMOTE}/{slug}/{file}-{row['source']}.webp", str(src)],
                 ["cwebp", "-quiet", "-q", WEBP_QUALITY, "-resize", str(size), "0", str(src), "-o", str(dst)],
                 ["rclone", "copyto", str(dst), f"{REMOTE}/{slug}/{file}-{size}.webp", "--ignore-existing", *cache]]
    if row["meta"] is not None:
        cmds.append(["rclone", "copyto", str(tmp / f"{file}.meta.json"), f"{REMOTE}/{slug}/{file}.meta.json", *cache])
    return cmds


def run_text(cmd):
    """Run a command, return its stdout, exit on failure. Replaced by a fake in tests."""
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"failed: {' '.join(cmd)}\n{r.stderr.strip()}")
    return r.stdout


def show(cmd):
    return "$ " + " ".join(f'"{a}"' if any(ch in a for ch in ' ,*') else a for a in cmd)


def add_size(argv, runner=None):
    runner = runner or run_text
    apply = "--apply" in argv and "--dry-run" not in argv  # dry run is the default and wins
    only = strict_only(argv)
    if len(argv) < 3 or not argv[2].isdigit() or int(argv[2]) not in SIZES:
        sys.exit(f"usage: sync.py add-size <size> [--only SLUG,...] [--dry-run | --apply]; size is one of {SIZES}")
    size = int(argv[2])
    if runner is run_text and not have_rclone():
        sys.exit("rclone with an 'r2' remote is required. See SKILL.md, Setup.")
    print(f"APPLY: adding {size}px WebPs to R2." if apply else
          "DRY RUN: nothing in R2 changes. Rerun with --apply, only with the owner's OK.")
    # Read-only: list the objects and read each photo's meta.json.
    names, metas = set(), {}
    for path in ([""] if only is None else [f"/{s}" for s in sorted(only)]):
        prefix = path.lstrip("/") + "/" if path else ""
        listing = json.loads(runner(["rclone", "lsjson", "-R", "--files-only", f"{REMOTE}{path}"]) or "[]")
        names.update(prefix + o["Path"] for o in listing)
    for name in sorted(names):
        slug, _, rest = name.partition("/")
        if name.endswith(".meta.json") and SLUG_RE.fullmatch(slug) and "/" not in rest:
            metas[name[: -len(".meta.json")]] = json.loads(runner(["rclone", "cat", f"{REMOTE}/{name}"]))
    todo, skipped = add_size_plan(names, metas, size)
    for key, why in skipped:
        print(f"skip {key}: {why}")
    tmp_root = Path(tempfile.mkdtemp(prefix="portfolio-add-size-"))
    try:
        for row in todo:
            tmp = tmp_root / row["slug"]
            tmp.mkdir(exist_ok=True)
            if apply and row["meta"] is not None:
                (tmp / f"{row['file']}.meta.json").write_text(json.dumps(row["meta"], indent=2))
            if row["meta"] is not None:
                before = metas[f"{row['slug']}/{row['file']}"]["sizes"]
                print(f"# {row['slug']}/{row['file']}: meta.json sizes {before} -> {row['meta']['sizes']}")
            for cmd in add_size_cmds(row, size, tmp):
                print(show(cmd), flush=True)
                if apply:
                    runner(cmd)
    finally:
        shutil.rmtree(tmp_root, ignore_errors=True)
    webps = sum(r["source"] is not None for r in todo)
    jsons = sum(r["meta"] is not None for r in todo)
    print(f"\n{len(metas)} photos checked: {webps} new {size}px WebPs and {jsons} meta.json updates "
          f"{'done' if apply else 'would be made'}, {len(skipped)} skipped. Nothing else "
          f"{'was' if apply else 'would be'} touched.")
    if apply and jsons:
        print("Next: refresh the sizes in the site's content with the portfolio-content skill "
              "(content.py refresh-sizes).")


def parse_only(argv):
    """--only a,b --only c -> {'a', 'b', 'c'}. None when not given."""
    vals = [argv[i + 1] for i, a in enumerate(argv) if a == "--only" and i + 1 < len(argv)]
    if not vals:
        return None
    return {v.strip() for group in vals for v in group.split(",") if v.strip()}


def strict_only(argv):
    """Like parse_only, but refuses anything that could silently widen to the whole bucket:
    a trailing --only, an empty value, a flag as the value, or a value that isn't a plain slug
    (leading '-', '/', '..'). None only when --only isn't given at all."""
    if "--only" not in argv:
        return None
    slugs = set()
    for i, a in enumerate(argv):
        if a != "--only":
            continue
        if i + 1 >= len(argv) or argv[i + 1].startswith("-"):
            sys.exit("--only needs a value: --only SLUG[,SLUG...]")
        parts = [v.strip() for v in argv[i + 1].split(",")]
        for v in parts:
            if not SLUG_RE.fullmatch(v):
                sys.exit(f"--only: {v!r} is not a slug (lowercase letters, digits and hyphens).")
        slugs.update(parts)
    return slugs


def set_cache_headers(argv):
    apply = "--apply" in argv and "--dry-run" not in argv  # dry run is the default and wins
    only = strict_only(argv)
    if not have_rclone():
        sys.exit("rclone with an 'r2' remote is required. See SKILL.md, Setup.")
    print("APPLY: changing live objects in R2." if apply else
          "DRY RUN: nothing in R2 changes. Rerun with --apply, only with the owner's OK.")
    for cmd in cache_header_cmds(only, apply=apply):
        print("$ " + " ".join(f'"{a}"' if any(ch in a for ch in ' ,*') else a for a in cmd), flush=True)
        r = subprocess.run(cmd)
        if r.returncode != 0:
            sys.exit(r.returncode)


def main(argv):
    if argv[1:2] == ["add-size"]:
        add_size(argv)  # R2 only: no Drive needed
        return
    cmd = argv[1] if len(argv) > 1 else "plan"
    if cmd == "set-cache-headers":
        set_cache_headers(argv)  # R2 only: no Drive needed
        return
    if not PHOTOGRAPHY.is_dir():
        sys.exit(f"Photography folder not found: {PHOTOGRAPHY}. Is Google Drive running?")
    cache = load("hashcache.json", {})

    if cmd == "set-slug":
        folder, slug = argv[2], argv[3]
        if not SLUG_RE.fullmatch(slug):
            sys.exit("Slug must be lowercase letters, digits and hyphens.")
        slugs = load("slugs.json", {})
        if slug in slugs.values() and slugs.get(folder) != slug:
            sys.exit(f"Slug '{slug}' is already used by another event.")
        slugs[folder] = slug
        save("slugs.json", slugs)
        print(f"{folder} -> {slug}")
        return

    plan, missing, rclone = build_plan(cache)

    if cmd == "plan":
        print_plan(plan, missing, rclone)
        return

    if cmd == "events":
        rows = summarize_events(plan, missing)
        if "--json" in argv:
            print(json.dumps(rows, indent=2))
            return
        for r in rows:
            if r.get("clash"):
                print(f"{r['slug']:40} SLUG CLASH  ({r['folder']})")
            else:
                print(f"{r['slug']:40} new {r['new']}, changed {r['changed']}, done {r['done']}  ({r['folder']})")
        return

    if not rclone:
        sys.exit("rclone with an 'r2' remote is required. See SKILL.md, Setup.")
    ledger = load("ledger.json", {})

    if cmd == "adopt":
        for p in plan:
            if p["status"] == "in-r2-untracked":
                ledger[f"{p['slug']}/{p['file']}"] = {"sha256": p["sha256"], "source": p["src"],
                                                     "uploaded_at": "adopted " + datetime.date.today().isoformat()}
                print(f"adopted {p['slug']}/{p['file']}")
        save("ledger.json", ledger)
        return

    if cmd == "apply":
        only = parse_only(argv)
        if only is None and "--all" not in argv:
            sys.exit("apply needs --only SLUG[,SLUG...] (the folders the owner picked) or --all.")
        replace = {argv[i + 1] for i, a in enumerate(argv) if a == "--replace"}
        uploaded = {}
        for p in plan:
            key = f"{p['slug']}/{p['file']}"
            if only is not None and p["slug"] not in only:
                continue
            if p["status"] == "changed" and key not in replace:
                print(f"skip {key}: TIFF changed since upload; rerun with --replace {key} to overwrite")
                continue
            if p["status"] not in ("new", "changed"):
                continue
            print(f"convert {key} …", flush=True)
            out, meta, gps = convert(p)
            print(f"upload  {key} …", flush=True)
            upload(out, p["slug"], overwrite=(p["status"] == "changed"))
            ledger[key] = {"sha256": p["sha256"], "source": p["src"],
                           "uploaded_at": datetime.datetime.now().isoformat(timespec="seconds")}
            save("ledger.json", ledger)
            if gps:
                print(f"! {key}: the downloadable JPG contains GPS location data")
            uploaded.setdefault(p["slug"], []).append(p["file"])
        if not uploaded:
            print("Nothing to upload.")
            return
        print("\nUploaded to R2:")
        for slug, files in uploaded.items():
            print(f"  {slug}: {', '.join(files)}")
        print("Next: use the portfolio-content skill to add these to the site.")
        return

    sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv)

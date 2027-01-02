#!/usr/bin/env python3
"""Copy the photos the site uses from R2 into .gallery-cache/, so local previews show real photos.

Usage: gallery_cache.py [--out DIR] [--remote REMOTE] [--sizes 400,800,1600,2400] [--dry-run]

Reads every slug and file listed in content/series/*.yaml (plus any slug/file image refs in
content/site.yaml, and the About portrait) and copies, per photo, <file>-<size>.webp for each size,
<file>-placeholder.webp and <file>.meta.json into <out>/<slug>/. Files already in the cache are
skipped, so running it again only fetches what's new.

Read-only on R2: the only rclone command it runs is `rclone copy <remote> <local dir>`.
Serve the cache with scripts/gallery_serve.py and run `npm run dev:photos` (see README).
"""
import argparse
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
DEFAULT_OUT = ROOT / ".gallery-cache"
DEFAULT_REMOTE = "r2:portfolio-images"
# Every size the site asks for, so local previews pick the same files as production.
DEFAULT_SIZES = (400, 800, 1600, 2400)  # 400 only exists once sync.py add-size 400 has run
# Used by the About page but not listed in any series YAML.
EXTRA_REFS = (("2026-11-07-straat-museum", "DSC00191"),)

KEY_RE = re.compile(r"""^(\s*)(?:-\s+)?(slug|file):\s*['"]?([^'"#\s]+)['"]?\s*(?:#.*)?$""")
SAFE_PART_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._\-]*$")


def series_refs(yaml_text):
    """(slug, file) pairs from one series YAML: the top-level slug and every `file:` in it."""
    slug, files = None, []
    for line in yaml_text.splitlines():
        m = KEY_RE.match(line)
        if not m:
            continue
        indent, key, value = m.groups()
        if key == "slug" and not indent:
            slug = value
        elif key == "file":
            files.append(value)
    return [(slug, f) for f in files] if slug else []


def site_refs(yaml_text):
    """(slug, file) pairs from site.yaml: any top-level block that has both a slug and a file."""
    refs, slug, files = [], None, []

    def flush():
        if slug:
            refs.extend((slug, f) for f in files)

    for line in yaml_text.splitlines():
        if line and not line[0].isspace() and not line.startswith("#"):
            flush()
            slug, files = None, []
        m = KEY_RE.match(line)
        if not m:
            continue
        _, key, value = m.groups()
        if key == "slug":
            slug = value
        else:
            files.append(value)
    flush()
    return refs


def collect_refs(content_dir):
    """Every (slug, file) the site shows, sorted, without repeats. Unsafe names are dropped."""
    refs = set(EXTRA_REFS)
    for path in sorted((content_dir / "series").glob("*.yaml")):
        refs.update(series_refs(path.read_text(encoding="utf-8")))
    site = content_dir / "site.yaml"
    if site.exists():
        refs.update(site_refs(site.read_text(encoding="utf-8")))
    return sorted((s, f) for s, f in refs if SAFE_PART_RE.match(s) and SAFE_PART_RE.match(f))


def wanted_files(refs, sizes=DEFAULT_SIZES):
    """Relative paths (slug/name) to cache for each ref."""
    out = []
    for slug, file in refs:
        names = [f"{file}-{size}.webp" for size in sizes] + [f"{file}-placeholder.webp", f"{file}.meta.json"]
        out.extend(f"{slug}/{name}" for name in names)
    return out


def missing_files(paths, out_dir):
    """The paths not yet in the cache (an empty file counts as missing)."""
    return [p for p in paths if not ((out_dir / p).is_file() and (out_dir / p).stat().st_size > 0)]


def filter_rule(path):
    """An anchored rclone include rule for one exact path, with glob characters escaped."""
    return "+ /" + re.sub(r"([\\*?\[\]{}])", r"\\\1", path)


def rclone_command(remote, out_dir, filter_file):
    """The one rclone call: copy FROM R2 TO the local cache. Never sync, move, delete or purge."""
    return ["rclone", "copy", remote, str(out_dir), "--filter-from", str(filter_file),
            "--ignore-existing", "--no-update-modtime"]


def parse_sizes(text):
    sizes = tuple(int(s) for s in text.split(",") if s.strip())
    if not sizes or any(s <= 0 for s in sizes):
        raise argparse.ArgumentTypeError("sizes must be positive integers, e.g. 800,1600")
    return sizes


def main(argv=None, content_dir=CONTENT, run=subprocess.run):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT, help="cache folder (default: .gallery-cache)")
    ap.add_argument("--remote", default=DEFAULT_REMOTE, help=f"rclone source (default: {DEFAULT_REMOTE})")
    ap.add_argument("--sizes", type=parse_sizes, default=DEFAULT_SIZES, help="WebP widths (default: 400,800,1600,2400)")
    ap.add_argument("--dry-run", action="store_true", help="list what would be copied and stop")
    args = ap.parse_args(argv)
    if not args.remote.split(":", 1)[0] or ":" not in args.remote:
        ap.error("--remote must be an rclone remote like r2:portfolio-images")

    refs = collect_refs(content_dir)
    todo = missing_files(wanted_files(refs, args.sizes), args.out)
    print(f"{len(refs)} photos, {len(todo)} files to copy into {args.out}")
    if args.dry_run:
        for p in todo:
            print(f"  would copy {p}")
        return 0
    if not todo:
        print("cache is up to date")
        return 0
    args.out.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as fh:
        fh.write("\n".join(filter_rule(p) for p in todo) + "\n- **\n")
        filter_file = Path(fh.name)
    try:
        result = run(rclone_command(args.remote, args.out, filter_file))
    finally:
        filter_file.unlink(missing_ok=True)
    if result.returncode != 0:
        print("rclone copy failed", file=sys.stderr)
        return result.returncode
    still = missing_files(todo, args.out)
    print(f"copied {len(todo) - len(still)} files")
    if still:
        # Usually a size the photo doesn't have (e.g. no 1600 for a small export, or no 400 before add-size).
        print(f"{len(still)} not in R2:", *still, sep="\n  ")
    return 0


if __name__ == "__main__":
    sys.exit(main())

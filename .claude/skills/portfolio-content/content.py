#!/usr/bin/env python3
"""Add photos that are already in R2 to the site's content files.

Reads the <file>.meta.json sidecars that portfolio-image-sync uploads. Writes
content/series/<slug>.yaml. Never touches Drive and never uploads anything.

Usage (run from the repo root):
  content.py status [--json]                 R2 vs site: which photos aren't on the site yet
  content.py draft <slug> [--files A,B]      create or extend content/series/<slug>.yaml (TODOs for the owner's info)
  content.py check [<slug>]                  list TODOs and photos missing from R2 (exit 1 if any)
  content.py refresh-sizes [<slug>]          update listed photos' sizes: from their meta.json (e.g. after add-size)
  content.py preview <slug> <file>           download the 800px WebP as PNG, for writing alt text
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

REMOTE = "r2:portfolio-images"
SERIES_DIR = Path("content/series")
TODO = "TODO"
FOLDER_RE = re.compile(r"^(?P<date>\d{4}-\d{2}-\d{2})(?:[–-]\d{2})?\s+(?P<name>.+)$")
CONCERT_RE = re.compile(r"^concert\s*-\s*(?P<artist>.+)$", re.I)
FILE_LINE_RE = re.compile(r"^\s*-\s*file:\s*['\"]?([^'\"\s#]+)")
SIZES_LINE_RE = re.compile(r"^(?P<indent>\s+)sizes:\s*\[[^\]]*\]\s*$")


# ---------- pure functions ----------

def describe_folder(folder):
    """'2026-11-30 Concert - Lumen Kid' -> {'kind': 'gig', 'date': '2026-11-30', 'year': 2026, 'artist': 'Lumen Kid', 'title': 'Lumen Kid'}"""
    m = FOLDER_RE.match(folder.strip())
    if not m:
        return {"kind": "series", "date": None, "year": None, "title": folder.strip()}
    date, name = m.group("date"), m.group("name").strip()
    info = {"date": date, "year": int(date[:4])}
    c = CONCERT_RE.match(name)
    if c:
        artist = c.group("artist").strip()
        return {**info, "kind": "gig", "artist": artist, "title": artist}
    return {**info, "kind": "series", "title": name}


def q(value):
    """YAML scalar. JSON strings are valid YAML, so quote anything that isn't a plain number."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    return json.dumps(str(value), ensure_ascii=False)


def header_yaml(slug, folder):
    d = describe_folder(folder)
    # year is always written: a folder with no date gets a TODO, so the build asks for it.
    # Dates are quoted so YAML keeps them as text; the site schema parses "YYYY-MM-DD".
    lines = [f"kind: {d['kind']}", f"title: {q(d['title'])}", f"slug: {slug}", f"year: {q(d['year'] or TODO)}"]
    if d["kind"] == "gig":
        # venue and city are optional on the site: fill them in or delete the lines.
        lines += [f"artist: {q(d['artist'])}", f"venue: {q(TODO)}", f"city: {q(TODO)}", f"date: {q(d['date'])}"]
    else:
        lines.append(f"location: {q(TODO)}")
    lines += [f"description: {q(TODO)}", "tags: []"]
    return "\n".join(lines) + "\n"


def image_yaml(meta):
    lines = [f"  - file: {meta['file']}", f"    width: {meta['width']}", f"    height: {meta['height']}",
             f"    sizes: {sizes_yaml(meta['sizes'])}", f"    alt: {q(TODO)}"]
    if meta.get("specs"):
        lines.append("    specs:")
        lines += [f"      {k}: {q(v)}" for k, v in meta["specs"].items()]
    return "\n".join(lines) + "\n"


def site_files(yaml_text):
    """File names listed under images: in a series YAML."""
    return [m.group(1) for line in yaml_text.splitlines() if (m := FILE_LINE_RE.match(line))]


def merge_yaml(existing, slug, folder, metas):
    """Return (new_text, added_files). Keeps existing text and images; appends only photos not listed yet."""
    text = existing if existing is not None else header_yaml(slug, folder)
    have = set(site_files(text))
    new = [m for m in metas if m["file"] not in have]
    if not new:
        return text, []
    if not re.search(r"^images:\s*$", text, re.M):
        text = text.rstrip("\n") + "\nimages:\n"
    elif not text.endswith("\n"):
        text += "\n"
    return text + "".join(image_yaml(m) for m in new), [m["file"] for m in new]


def sizes_yaml(sizes):
    return f"[{', '.join(str(s) for s in sizes)}]"


def refresh_sizes(yaml_text, sizes_by_file):
    """Return (new_text, changed_files). Rewrites only the `sizes:` line of each listed photo found in
    sizes_by_file ({file: [sizes]}), and only when it differs. Every other line stays byte for byte."""
    out, changed, current = [], [], None
    for line in yaml_text.splitlines(keepends=True):
        if (m := FILE_LINE_RE.match(line)):
            current = m.group(1)
        elif line.strip() and not line[0].isspace():
            current = None  # a top-level key: no longer inside an image entry
        elif current in sizes_by_file and (s := SIZES_LINE_RE.match(line.rstrip("\n"))):
            new = f"{s.group('indent')}sizes: {sizes_yaml(sizes_by_file[current])}"
            if new != line.rstrip("\n"):
                changed.append(current)
                line = new + ("\n" if line.endswith("\n") else "")
            current = None  # one sizes line per photo
        out.append(line)
    return "".join(out), changed


def find_todos(yaml_text):
    return [f"line {n}: {line.strip()}" for n, line in enumerate(yaml_text.splitlines(), 1) if TODO in line]


def diff_status(r2, site):
    """r2: {slug: [files]}, site: {slug: [files]} -> rows with what's missing on each side."""
    rows = []
    for slug in sorted(set(r2) | set(site)):
        in_r2, on_site = set(r2.get(slug, [])), set(site.get(slug, []))
        rows.append({"slug": slug, "in_r2": len(in_r2), "on_site": len(on_site),
                     "not_on_site": sorted(in_r2 - on_site), "missing_in_r2": sorted(on_site - in_r2)})
    return rows


# ---------- I/O ----------

def rclone(*args):
    r = subprocess.run(["rclone", *args], capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"rclone {' '.join(args)}\n{r.stderr.strip()}")
    return r.stdout


def r2_slugs():
    return [d.rstrip("/") for d in rclone("lsf", REMOTE, "--dirs-only").split() if not d.startswith("_")]


def r2_files(slug):
    """Photo base names that have a meta sidecar in R2."""
    return sorted(f[: -len(".meta.json")] for f in rclone("lsf", f"{REMOTE}/{slug}", "--include", "*.meta.json").split())


def r2_meta(slug, file):
    return json.loads(rclone("cat", f"{REMOTE}/{slug}/{file}.meta.json"))


def site_index(series_dir):
    return {p.stem: site_files(p.read_text()) for p in sorted(series_dir.glob("*.yaml"))}


# ---------- commands ----------

def cmd_status(argv, series_dir):
    rows = diff_status({s: r2_files(s) for s in r2_slugs()}, site_index(series_dir))
    if "--json" in argv:
        print(json.dumps(rows, indent=2))
        return 0
    for r in rows:
        extra = f"  not on site: {', '.join(r['not_on_site'])}" if r["not_on_site"] else ""
        warn = f"  ! listed but not in R2: {', '.join(r['missing_in_r2'])}" if r["missing_in_r2"] else ""
        print(f"{r['slug']:40} R2 {r['in_r2']}, site {r['on_site']}{extra}{warn}")
    return 0


def cmd_draft(argv, series_dir):
    slug = argv[2]
    wanted = None
    if "--files" in argv:
        wanted = {f for f in argv[argv.index("--files") + 1].split(",") if f}
    files = [f for f in r2_files(slug) if wanted is None or f in wanted]
    if wanted and wanted - set(files):
        sys.exit(f"Not in R2 for {slug}: {', '.join(sorted(wanted - set(files)))}")
    if not files:
        sys.exit(f"No photos in R2 for {slug}. Run portfolio-image-sync first.")
    metas = [r2_meta(slug, f) for f in files]
    path = series_dir / f"{slug}.yaml"
    existing = path.read_text() if path.exists() else None
    text, added = merge_yaml(existing, slug, metas[0].get("folder", slug), metas)
    if not added:
        print(f"{path}: all {len(files)} photos are already listed.")
        return 0
    series_dir.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    print(f"{'Updated' if existing else 'Created'} {path}: added {', '.join(added)}")
    todos = find_todos(text)
    if todos:
        print("Fill in:\n  " + "\n  ".join(todos))
    return 0


def cmd_check(argv, series_dir):
    slugs = [argv[2]] if len(argv) > 2 else [p.stem for p in sorted(series_dir.glob("*.yaml"))]
    problems = 0
    for slug in slugs:
        path = series_dir / f"{slug}.yaml"
        text = path.read_text()
        for t in find_todos(text):
            print(f"{path} {t}")
            problems += 1
        missing = set(site_files(text)) - set(r2_files(slug))
        for f in sorted(missing):
            print(f"{path}: {f} is listed but not in R2")
            problems += 1
    print(f"{problems} problems")
    return 1 if problems else 0


def cmd_refresh_sizes(argv, series_dir):
    slugs = [argv[2]] if len(argv) > 2 else [p.stem for p in sorted(series_dir.glob("*.yaml"))]
    total = 0
    for slug in slugs:
        path = series_dir / f"{slug}.yaml"
        text = path.read_text()
        in_r2 = set(r2_files(slug))
        sizes = {f: r2_meta(slug, f)["sizes"] for f in site_files(text) if f in in_r2}
        new, changed = refresh_sizes(text, sizes)
        if changed:
            path.write_text(new)
            total += len(changed)
            print(f"{path}: sizes updated for {', '.join(changed)}")
    print(f"{total} photos' sizes updated")
    return 0


def cmd_preview(argv, _series_dir):
    slug, file = argv[2], argv[3]
    tmp = Path(tempfile.gettempdir()) / "portfolio-content-preview"
    tmp.mkdir(exist_ok=True)
    webp = tmp / f"{slug}-{file}-800.webp"
    rclone("copyto", f"{REMOTE}/{slug}/{file}-800.webp", str(webp))
    png = webp.with_suffix(".png")
    subprocess.run(["sips", "-s", "format", "png", str(webp), "--out", str(png)], check=True, capture_output=True)
    print(png)
    return 0


COMMANDS = {"status": cmd_status, "draft": cmd_draft, "check": cmd_check, "refresh-sizes": cmd_refresh_sizes,
            "preview": cmd_preview}


def main(argv, series_dir=SERIES_DIR):
    cmd = argv[1] if len(argv) > 1 else "status"
    if cmd not in COMMANDS:
        sys.exit(__doc__)
    return COMMANDS[cmd](argv, series_dir)


if __name__ == "__main__":
    sys.exit(main(sys.argv))

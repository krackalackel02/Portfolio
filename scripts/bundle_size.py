"""Bundle size budget for the built site (spec section 13: minimal JavaScript).

Adds up the gzip size of every .js and .css file under dist/ and fails when either total is over
its budget. Inline scripts and styles in the HTML aren't counted; they're small and ship with
the page itself.

Run after `npm run build`:
    python3 scripts/bundle_size.py            # checks dist/ with the default budgets
    python3 scripts/bundle_size.py --js-kb 80 --css-kb 25 path/to/dist
"""

import argparse
import gzip
import os
import sys
from pathlib import Path

# Budgets in KB of gzip. Raise them on purpose, in a reviewed PR, never to make CI pass quietly.
DEFAULT_JS_KB = 60
DEFAULT_CSS_KB = 20
KINDS = {".js": "js", ".mjs": "js", ".css": "css"}


def gzip_size(data: bytes) -> int:
    # mtime=0 keeps the size stable from run to run.
    return len(gzip.compress(data, compresslevel=9, mtime=0))


def measure(dist: Path) -> dict[str, list[tuple[str, int]]]:
    """Returns {"js": [(path, gzip bytes), ...], "css": [...]}, largest first."""
    sizes: dict[str, list[tuple[str, int]]] = {"js": [], "css": []}
    for path in sorted(dist.rglob("*")):
        kind = KINDS.get(path.suffix)
        if kind and path.is_file():
            sizes[kind].append((path.relative_to(dist).as_posix(), gzip_size(path.read_bytes())))
    for files in sizes.values():
        files.sort(key=lambda item: (-item[1], item[0]))
    return sizes


def check(sizes: dict[str, list[tuple[str, int]]], budgets_kb: dict[str, float]) -> list[str]:
    """Returns one message per kind that is over budget (empty when everything fits)."""
    errors = []
    for kind, files in sizes.items():
        total = sum(size for _, size in files)
        budget = budgets_kb[kind] * 1024
        if total > budget:
            errors.append(f"{kind.upper()} is {total / 1024:.1f} KB gzip, over the {budgets_kb[kind]:g} KB budget")
    return errors


def report(sizes: dict[str, list[tuple[str, int]]], budgets_kb: dict[str, float]) -> str:
    lines = []
    for kind, files in sizes.items():
        total = sum(size for _, size in files)
        lines.append(f"{kind.upper()}: {total / 1024:.1f} KB gzip of {budgets_kb[kind]:g} KB ({len(files)} files)")
        lines.extend(f"  {size / 1024:7.1f} KB  {name}" for name, size in files)
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("dist", nargs="?", default="dist", type=Path)
    parser.add_argument("--js-kb", type=float, default=DEFAULT_JS_KB)
    parser.add_argument("--css-kb", type=float, default=DEFAULT_CSS_KB)
    args = parser.parse_args(argv)

    if not args.dist.is_dir():
        print(f"{args.dist} not found. Run `npm run build` first.", file=sys.stderr)
        return 2
    budgets = {"js": args.js_kb, "css": args.css_kb}
    sizes = measure(args.dist)
    print(report(sizes, budgets))
    errors = check(sizes, budgets)
    for error in errors:
        print(f"::error::{error}" if "GITHUB_ACTIONS" in os.environ else error, file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())

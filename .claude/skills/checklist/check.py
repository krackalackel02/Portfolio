#!/usr/bin/env python3
"""Automated part of the checklist skill: the guardrails a script can verify.

Usage: check.py [--repo PATH] [--message "feat: ..."] [--message-only]
--message-only validates only the commit message (used by the commit-msg hook); git's own
merge and autosquash messages ("Merge ...", "fixup! ...") are allowed there.
Exits 1 if any ERROR is found. WARN items need a human decision, not a fix.
"""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

GALLERY_HOST = "gallery.paulkallarackel.com"
APPROVED = {
    "astro", "@astrojs/sitemap", "@astrojs/check", "typescript", "tailwindcss", "@tailwindcss/vite", "gsap",
    "vitest", "@testing-library/dom", "vitest-axe", "@playwright/test", "@axe-core/playwright",
    "eslint", "prettier", "wrangler", "eslint-plugin-astro", "typescript-eslint", "prettier-plugin-astro",
    "@cloudflare/workers-types", "@cloudflare/vitest-pool-workers",
    # Approved by the owner for Phase 1 (2027-01-02): DOM test environment, Node types, pre-commit tooling.
    "jsdom", "@types/node", "husky", "lint-staged",
    # The owner asked for a Clerk-authenticated admin panel (2027-01-02): the browser SDK, admin page only.
    "@clerk/clerk-js",
}
APPROVED_PREFIXES = ("@fontsource-variable/",)
FORBIDDEN = {"@astrojs/tailwind": "use @tailwindcss/vite", "sharp": "no image processing in the build"}
COMMIT_RE = re.compile(r"^(feat|fix|content|docs|test|refactor|chore|ci|build|perf|style|revert)(\([\w\-./]+\))?!?: \S")
IMAGE_URL_RE = re.compile(r"https?://([^/\s\"'`)]+)/[^\s\"'`)]*\.(?:webp|jpe?g|png|avif|gif)\b", re.I)
SECRET_RE = re.compile(r"(?:(?:TURNSTILE_SECRET|CLOUDFLARE_API_TOKEN|CF_API_TOKEN|DASHBOARD_PASSWORD|R2_SECRET_ACCESS_KEY|VERCEL_TOKEN)\s*[=:]\s*['\"]?[A-Za-z0-9_\-]{16,}"
                       r"|gh[pousr]_[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)")
SCAN_DIRS = ("src", "content", "config", "worker", "analytics", "admin-api", "docs", "tests", "public")
SKIP_PARTS = {"node_modules", "dist", ".astro", ".wrangler", ".git"}
TEXT_EXT = {".ts", ".tsx", ".js", ".mjs", ".astro", ".css", ".md", ".yaml", ".yml", ".json", ".html", ".toml"}


def check_dependencies(package_json):
    findings = []
    pkg = json.loads(package_json)
    for section in ("dependencies", "devDependencies"):
        for name in pkg.get(section, {}):
            if name in FORBIDDEN:
                findings.append(("ERROR", f"forbidden dependency {name}: {FORBIDDEN[name]}"))
            elif name not in APPROVED and not name.startswith(APPROVED_PREFIXES):
                findings.append(("WARN", f"dependency {name} is not on the approved list: ask the owner"))
    return findings


def check_commit_message(message):
    first = message.strip().splitlines()[0] if message.strip() else ""
    if not COMMIT_RE.match(first):
        return [("ERROR", f"not a Conventional Commit: {first!r}")]
    return []


GIT_GENERATED_PREFIXES = ("Merge ", "fixup! ", "squash! ", "amend! ")


def check_message_only(message):
    """The commit-msg hook: only the message, and git-generated merge/autosquash subjects pass."""
    first = message.strip().splitlines()[0] if message.strip() else ""
    if first.startswith(GIT_GENERATED_PREFIXES):
        return []
    return check_commit_message(message)


def check_branch(branch, all_branches=()):
    findings = []
    if branch == "main":
        findings.append(("ERROR", "on main (production): work on a feature branch or dev and merge by pull request"))
    if branch == "master" or "master" in all_branches:
        findings.append(("ERROR", "a master branch exists: production is main, never use master"))
    return findings


def check_text(rel_path, text):
    findings = []
    for n, line in enumerate(text.splitlines(), 1):
        where = f"{rel_path}:{n}"
        for m in IMAGE_URL_RE.finditer(line):
            if m.group(1).lower() != GALLERY_HOST:
                findings.append(("ERROR", f"{where}: image served from {m.group(1)}, must be {GALLERY_HOST}"))
        if "fonts.googleapis.com" in line or "fonts.gstatic.com" in line:
            findings.append(("ERROR", f"{where}: runtime Google Fonts"))
        if re.search(r"\brclone\s+sync\b", line) and not re.search(r"\bnever\b", line, re.I):
            findings.append(("ERROR", f"{where}: rclone sync (use rclone copy)"))
        if SECRET_RE.search(line):
            findings.append(("ERROR", f"{where}: looks like a secret"))
        if "@astrojs/tailwind" in line and not rel_path.endswith(".md"):
            findings.append(("ERROR", f"{where}: @astrojs/tailwind"))
    return findings


def iter_files(repo):
    for d in SCAN_DIRS:
        base = repo / d
        if not base.is_dir():
            continue
        for p in base.rglob("*"):
            if p.is_file() and p.suffix in TEXT_EXT and not SKIP_PARTS.intersection(p.parts):
                yield p


def clean_git_env(environ=None):
    """The environment without GIT_* variables. Git hooks export GIT_INDEX_FILE (and in some
    runners GIT_DIR/GIT_WORK_TREE); left in place, `git -C <repo>` would read or write the
    hook's repo instead of <repo>. Worktrees make this visible because the index path is absolute."""
    environ = os.environ if environ is None else environ
    return {k: v for k, v in environ.items() if not k.startswith("GIT_")}


def git(repo, *args):
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, env=clean_git_env())
    return r.stdout.strip() if r.returncode == 0 else ""


def run_checks(repo, message=None):
    findings = []
    pkg = repo / "package.json"
    if pkg.exists():
        findings += check_dependencies(pkg.read_text())
    for p in iter_files(repo):
        findings += check_text(str(p.relative_to(repo)), p.read_text(errors="ignore"))
    for f in (".dev.vars", ".env"):
        if git(repo, "ls-files", f):
            findings.append(("ERROR", f"{f} is tracked by git"))
    branch = git(repo, "branch", "--show-current")
    if branch:
        findings += check_branch(branch, git(repo, "branch", "--format=%(refname:short)").split())
    if message is not None:
        findings += check_commit_message(message)
    if not (repo / "config/features.ts").exists() and (repo / "src").exists():
        findings.append(("WARN", "config/features.ts is missing"))
    return findings


def main(argv):
    repo = Path(argv[argv.index("--repo") + 1]) if "--repo" in argv else Path.cwd()
    message = argv[argv.index("--message") + 1] if "--message" in argv else None
    if "--message-only" in argv:
        findings = check_message_only(message or "")
    else:
        findings = run_checks(repo, message)
    for level, text in findings:
        print(f"{level:5} {text}")
    errors = sum(1 for level, _ in findings if level == "ERROR")
    print(f"\n{errors} errors, {len(findings) - errors} warnings")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

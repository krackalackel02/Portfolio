"""Unit tests for check.py. Run: python3 -m unittest discover -s .claude/skills/checklist/tests"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import check  # noqa: E402


def run_git(*args):
    # A pre-commit hook exports GIT_INDEX_FILE, which would make `git -C <tmp repo>` write
    # into the real repo's index, so test git calls use the same clean env as check.py.
    subprocess.run(["git", *args], check=True, env=check.clean_git_env())


def levels(findings):
    return [level for level, _ in findings]


class TestDependencies(unittest.TestCase):
    def pkg(self, **deps):
        return json.dumps({"dependencies": deps})

    def test_approved_pass(self):
        self.assertEqual(check.check_dependencies(self.pkg(astro="5", gsap="3", **{"@fontsource-variable/inter": "5"})), [])

    def test_phase1_dev_tooling_approved(self):
        pkg = json.dumps({"devDependencies": {"jsdom": "31", "@types/node": "22", "husky": "9", "lint-staged": "17"}})
        self.assertEqual(check.check_dependencies(pkg), [])

    def test_admin_clerk_sdk_approved(self):
        self.assertEqual(check.check_dependencies(self.pkg(**{"@clerk/clerk-js": "6.50.6"})), [])

    def test_admin_api_is_scanned(self):
        self.assertIn("admin-api", check.SCAN_DIRS)

    def test_forbidden_is_error(self):
        self.assertEqual(levels(check.check_dependencies(self.pkg(sharp="1", **{"@astrojs/tailwind": "1"}))), ["ERROR", "ERROR"])

    def test_unknown_is_warning(self):
        self.assertEqual(levels(check.check_dependencies(self.pkg(lodash="4"))), ["WARN"])


class TestCommitAndBranch(unittest.TestCase):
    def test_commit_messages(self):
        for ok in ["feat: add gallery", "fix(worker): rate limit", "content: add lumen-kid photos", "feat!: rename slug"]:
            self.assertEqual(check.check_commit_message(ok), [], ok)
        for bad in ["Added gallery", "feat:no space", "", "feature: x"]:
            self.assertEqual(levels(check.check_commit_message(bad)), ["ERROR"], bad)

    def test_branch(self):
        self.assertEqual(levels(check.check_branch("main")), ["ERROR"])
        self.assertEqual(levels(check.check_branch("master")), ["ERROR"])
        self.assertEqual(check.check_branch("dev", ["dev", "main"]), [])
        self.assertEqual(levels(check.check_branch("dev", ["dev", "master"])), ["ERROR"])


class TestText(unittest.TestCase):
    def test_gallery_urls_allowed_others_not(self):
        self.assertEqual(check.check_text("a.astro", "https://gallery.paulkallarackel.com/x/DSC1-800.webp"), [])
        self.assertEqual(levels(check.check_text("a.astro", "<img src='https://i.imgur.com/a.jpg'>")), ["ERROR"])

    def test_google_fonts(self):
        self.assertEqual(levels(check.check_text("a.css", "@import url(https://fonts.googleapis.com/css2)")), ["ERROR"])

    def test_rclone_sync_unless_warning_against_it(self):
        self.assertEqual(levels(check.check_text("docs/PHOTOS.md", "rclone sync ./out r2:x")), ["ERROR"])
        self.assertEqual(check.check_text("docs/PHOTOS.md", "Never use rclone sync."), [])

    def test_secrets(self):
        self.assertEqual(levels(check.check_text("w.toml", "TURNSTILE_SECRET = 'abcdefghijklmnop1234'")), ["ERROR"])
        self.assertEqual(levels(check.check_text("x.ts", "const t = 'ghp_" + "a" * 36 + "'")), ["ERROR"])
        self.assertEqual(check.check_text("x.ts", "env.TURNSTILE_SECRET"), [])

    def test_analytics_secrets(self):
        for name in ("CF_API_TOKEN", "DASHBOARD_PASSWORD"):
            self.assertEqual(levels(check.check_text(".dev.vars.example", f"{name}=abcdefghijklmnop1234")), ["ERROR"], name)
            self.assertEqual(check.check_text("x.ts", f"env.{name}"), [], name)
        self.assertIn("analytics", check.SCAN_DIRS)


class TestRunChecks(unittest.TestCase):
    def setUp(self):
        self.repo = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.repo)
        run_git("init", "-q", "-b", "dev", str(self.repo))

    def test_clean_repo_passes_and_flags_tracked_env(self):
        (self.repo / "src").mkdir()
        (self.repo / "config").mkdir()
        (self.repo / "config/features.ts").write_text("export const features = {};")
        (self.repo / "src/a.astro").write_text("<img src='https://gallery.paulkallarackel.com/x/a-800.webp'>")
        (self.repo / "node_modules/x").mkdir(parents=True)
        (self.repo / "src/node_modules").mkdir()
        (self.repo / "src/node_modules/bad.js").write_text("https://cdn.example.com/a.png")
        self.assertEqual(check.run_checks(self.repo, "feat: x"), [])
        (self.repo / ".dev.vars").write_text("X=1")
        run_git("-C", str(self.repo), "add", ".dev.vars")
        self.assertIn(("ERROR", ".dev.vars is tracked by git"), check.run_checks(self.repo))

    def test_hook_git_env_does_not_leak_into_temp_repo(self):
        # Regression: inside a pre-commit hook (especially in a worktree) GIT_INDEX_FILE points at
        # the real index. The checks and test helpers must ignore it.
        bogus = Path(tempfile.mkdtemp()) / "bogus-index"
        self.addCleanup(shutil.rmtree, bogus.parent)
        hook_env = {"GIT_INDEX_FILE": str(bogus), "GIT_DIR": str(bogus.parent / "nope.git")}
        with mock.patch.dict(os.environ, hook_env):
            self.assertNotIn("GIT_INDEX_FILE", check.clean_git_env())
            self.assertEqual(check.run_checks(self.repo, "feat: x"), [])
            (self.repo / ".dev.vars").write_text("X=1")
            run_git("-C", str(self.repo), "add", ".dev.vars")
            self.assertIn(("ERROR", ".dev.vars is tracked by git"), check.run_checks(self.repo))
        self.assertFalse(bogus.exists())

    def test_main_exit_code(self):
        self.assertEqual(check.main(["check.py", "--repo", str(self.repo)]), 0)
        self.assertEqual(check.main(["check.py", "--repo", str(self.repo), "--message", "bad"]), 1)

    def test_message_only_skips_file_checks(self):
        # A tracked .dev.vars fails the full check, but the commit-msg hook only looks at the message.
        (self.repo / ".dev.vars").write_text("X=1")
        run_git("-C", str(self.repo), "add", ".dev.vars")
        argv = ["check.py", "--repo", str(self.repo), "--message-only", "--message"]
        self.assertEqual(check.main([*argv, "feat: x"]), 0)
        self.assertEqual(check.main([*argv, "bad"]), 1)
        self.assertEqual(check.main(["check.py", "--repo", str(self.repo), "--message", "feat: x"]), 1)


class TestMessageOnly(unittest.TestCase):
    def test_git_generated_subjects_pass(self):
        for ok in ["Merge branch 'main' into feat/x", "Merge pull request #2 from a/b", "fixup! feat: x", "squash! fix: y"]:
            self.assertEqual(check.check_message_only(ok), [], ok)

    def test_conventional_rules_still_apply(self):
        self.assertEqual(check.check_message_only("feat(scope): x\n\nbody"), [])
        self.assertEqual(levels(check.check_message_only("Added stuff")), ["ERROR"])
        self.assertEqual(levels(check.check_message_only("")), ["ERROR"])


if __name__ == "__main__":
    unittest.main()

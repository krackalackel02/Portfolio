"""Checks the release-please setup, so a bad edit fails CI instead of the next release.

Run: python3 -m unittest discover -s scripts/tests
"""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEMVER = re.compile(r"^\d+\.\d+\.\d+$")


def load(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


class ReleaseConfigTest(unittest.TestCase):
    def setUp(self):
        self.config = load("release-please-config.json")
        self.manifest = load(".release-please-manifest.json")
        self.package = load("package.json")
        self.root = self.config["packages"]["."]

    def test_one_root_node_package(self):
        self.assertEqual(list(self.config["packages"]), ["."])
        self.assertEqual(self.root["release-type"], "node")
        self.assertEqual(self.root.get("changelog-path", "CHANGELOG.md"), "CHANGELOG.md")

    def test_tags_are_plain_vX_Y_Z(self):
        # deploy.yml only deploys tags shaped vX.Y.Z.
        self.assertIs(self.config.get("include-v-in-tag", True), True)
        self.assertIs(self.config.get("include-component-in-tag"), False)

    def test_manifest_matches_package_json(self):
        self.assertEqual(list(self.manifest), ["."])
        self.assertRegex(self.manifest["."], SEMVER)
        self.assertEqual(self.manifest["."], self.package["version"])

    def test_release_as_is_semver_and_not_behind(self):
        # release-as pins the launch version (1.0.0). It equals the manifest on the Release PR that
        # ships it, then must be deleted, or release-please keeps proposing the same version.
        release_as = self.root.get("release-as")
        if release_as is None:
            return
        self.assertRegex(release_as, SEMVER)
        current = tuple(int(n) for n in self.manifest["."].split("."))
        target = tuple(int(n) for n in release_as.split("."))
        self.assertGreaterEqual(target, current, "release-as is behind the current version: delete it")

    def test_changelog_sections(self):
        sections = {s["type"]: s for s in self.root["changelog-sections"]}
        self.assertEqual(len(sections), len(self.root["changelog-sections"]), "duplicate type")
        for shown in ("feat", "fix", "perf", "content", "docs"):
            self.assertIn(shown, sections)
            self.assertFalse(sections[shown].get("hidden", False), f"{shown} must be shown")
        for hidden in ("chore", "ci", "test"):
            self.assertIn(hidden, sections)
            self.assertTrue(sections[hidden].get("hidden", False), f"{hidden} must be hidden")

    def test_changelog_is_not_reformatted(self):
        # Prettier would rewrite release-please's CHANGELOG.md and fail format:check on the Release PR.
        ignored = (ROOT / ".prettierignore").read_text(encoding="utf-8").split()
        self.assertIn("CHANGELOG.md", ignored)
        self.assertTrue((ROOT / "CHANGELOG.md").is_file())


class ReleaseWorkflowTest(unittest.TestCase):
    def setUp(self):
        self.release = (ROOT / ".github/workflows/release-please.yml").read_text(encoding="utf-8")
        self.deploy = (ROOT / ".github/workflows/deploy.yml").read_text(encoding="utf-8")

    def test_action_pinned_by_commit(self):
        self.assertRegex(self.release, r"uses: googleapis/release-please-action@[0-9a-f]{40}\b")

    def test_release_calls_deploy_with_the_tag(self):
        self.assertIn("uses: ./.github/workflows/deploy.yml", self.release)
        self.assertIn("release_created == 'true'", self.release)
        self.assertIn("tag: ${{ needs.release-please.outputs.tag_name }}", self.release)
        self.assertIn("secrets: inherit", self.release)

    def test_deploy_keeps_both_triggers_and_the_main_check(self):
        self.assertIn("tags: ['v*.*.*']", self.deploy)
        self.assertRegex(self.deploy, r"workflow_call:\s+inputs:\s+tag:")
        self.assertIn("git merge-base --is-ancestor", self.deploy)
        self.assertIn("is not on main; refusing to deploy", self.deploy)


if __name__ == "__main__":
    unittest.main()

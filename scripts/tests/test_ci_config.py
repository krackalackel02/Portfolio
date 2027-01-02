"""Checks the CI setup, so a bad edit fails CI instead of quietly slowing it or changing Node.

Run: python3 -m unittest discover -s scripts/tests
"""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = sorted((ROOT / ".github" / "workflows").glob("*.yml"))


class CiConfigTest(unittest.TestCase):
    def test_nvmrc_matches_the_engines_major(self):
        nvmrc = (ROOT / ".nvmrc").read_text(encoding="utf-8").strip()
        engines = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["engines"]["node"]
        major = re.fullmatch(r"(\d+)\.x", engines)
        self.assertIsNotNone(major, f"engines.node should look like 22.x, got {engines}")
        self.assertRegex(nvmrc, r"^\d+$", ".nvmrc should be a major version, e.g. 22")
        self.assertEqual(nvmrc, major.group(1), ".nvmrc should be the engines major")

    def test_every_setup_node_reads_nvmrc(self):
        for workflow in WORKFLOWS:
            text = workflow.read_text(encoding="utf-8")
            self.assertNotIn("node-version:", text, f"{workflow.name} sets a Node version by hand")
            uses = text.count("actions/setup-node@")
            self.assertEqual(text.count("node-version-file: .nvmrc"), uses, workflow.name)

    def test_e2e_tests_the_build_jobs_site(self):
        ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        self.assertIn("CI_PREBUILT: '1'", ci)
        self.assertIn("name: site-dist", ci)
        self.assertIn("actions/upload-artifact", ci)
        # Every build the Playwright suites serve comes from the Build job.
        for folder in ("dist/", "dist-music/", "dist-admin/"):
            self.assertIn(f"            {folder}\n", ci)
        self.assertIn("npm run build:e2e", ci)
        self.assertIn("npm run perf:bundle-size\n", ci, "the bundle budget must run without --if-present")
        config = (ROOT / "playwright.config.ts").read_text(encoding="utf-8")
        self.assertIn("CI_PREBUILT", config)
        self.assertIn("npm run build && npm run build:e2e", config)

    def test_required_check_names_are_still_there(self):
        # The "Protect main" ruleset requires these exact names.
        ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
        for name in ["Skill scripts", "Detect site", "Lint and type check", "Unit tests", "Build"]:
            self.assertIn(f"name: {name}\n", ci)
        self.assertIn("\n  install:\n", ci)
        self.assertIn("name: E2E (shard ${{ matrix.shard }}/4)", ci)
        self.assertIn("shard: [1, 2, 3, 4]", ci)


if __name__ == "__main__":
    unittest.main()

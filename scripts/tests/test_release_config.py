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

    def test_no_release_as_in_config(self):
        # A pinned release-as would make every later Release PR ask for the same version. The launch
        # version comes from a one-off "Release-As: 1.0.0" commit footer instead (see README).
        self.assertNotIn("release-as", self.config)
        self.assertNotIn("release-as", self.root)

    def test_bootstrap_sha_is_a_full_commit(self):
        self.assertRegex(self.config["bootstrap-sha"], r"^[0-9a-f]{40}$")

    def test_changelog_sections(self):
        sections = {s["type"]: s for s in self.root["changelog-sections"]}
        self.assertEqual(len(sections), len(self.root["changelog-sections"]), "duplicate type")
        # Spec section 1: refactors are patch releases, so they're shown.
        for shown in ("feat", "fix", "perf", "content", "docs", "refactor"):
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


def run_blocks(text):
    """Yield the script of every `run:` step, inline or block (| or >), using only the stdlib."""
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        m = re.match(r"^(\s*)(?:- )?run:\s*(.*)$", lines[i])
        if not m:
            i += 1
            continue
        indent, rest = len(m.group(1)), m.group(2)
        if rest and rest[0] not in "|>":
            yield rest
            i += 1
            continue
        body = []
        i += 1
        while i < len(lines) and (not lines[i].strip() or len(lines[i]) - len(lines[i].lstrip()) > indent):
            body.append(lines[i])
            i += 1
        yield "\n".join(body)


class ReleaseWorkflowTest(unittest.TestCase):
    def setUp(self):
        self.release = (ROOT / ".github/workflows/release-please.yml").read_text(encoding="utf-8")
        self.deploy = (ROOT / ".github/workflows/deploy.yml").read_text(encoding="utf-8")

    def test_action_pinned_by_commit(self):
        self.assertRegex(self.release, r"uses: googleapis/release-please-action@[0-9a-f]{40}\b")

    def test_release_uses_the_owner_token(self):
        # GITHUB_TOKEN's PRs and tags don't start workflows: the Release PR would never get its required
        # checks, and the tag would never deploy.
        self.assertIn("token: ${{ secrets.RELEASE_PLEASE_TOKEN }}", self.release)
        self.assertNotIn("github.token", self.release)
        self.assertNotIn("GITHUB_TOKEN }}", self.release)

    def test_release_skips_without_the_token(self):
        self.assertIn("HAS_TOKEN: ${{ secrets.RELEASE_PLEASE_TOKEN != '' }}", self.release)
        self.assertIn("if: steps.token.outputs.present == 'true'", self.release)
        self.assertIn("::notice", self.release)

    def test_release_needs_no_write_permissions(self):
        # The owner's token does the writing; the workflow's own GITHUB_TOKEN stays read-only.
        self.assertNotRegex(self.release, r":\s*write\b")

    def test_one_deploy_path(self):
        # The tag push is the only way into deploy.yml. If the release workflow also called it, a
        # release made with the owner's token would deploy twice.
        self.assertNotIn("deploy.yml", self.release.split("\non:", 1)[1])
        self.assertNotIn("workflow_call", self.deploy)
        self.assertNotIn("workflow_dispatch", self.deploy)
        self.assertRegex(self.deploy, r"on:\s+push:\s+tags: \['v\*\.\*\.\*'\]\s+permissions:")

    def test_deploy_checks_the_tag_is_on_main(self):
        self.assertIn("TAG: ${{ github.ref_name }}", self.deploy)
        self.assertIn("git merge-base --is-ancestor", self.deploy)
        self.assertIn("is not on main; refusing to deploy", self.deploy)

    def test_deploy_uses_node_22(self):
        # package.json pins engines to 22.x; lts/* would drift to a newer major.
        self.assertNotIn("lts/*", self.deploy)
        self.assertRegex(self.deploy, r"node-version(-file)?: ('22'|\.nvmrc)")

    def test_ci_tests_the_tag_commit(self):
        self.assertRegex(self.deploy, r"uses: ./.github/workflows/ci.yml\s+with:\s+ref: \$\{\{ github.ref \}\}")
        ci = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
        checkouts = ci.count("uses: actions/checkout@")
        self.assertGreater(checkouts, 0)
        self.assertEqual(ci.count("ref: ${{ inputs.ref || '' }}"), checkouts, "every CI checkout takes inputs.ref")

    def test_one_production_deploy_at_a_time(self):
        self.assertRegex(self.deploy, r"concurrency:\s+group: production-deploy\s+cancel-in-progress: false")

    def test_vercel_token_not_on_the_command_line(self):
        self.assertNotIn("--token", self.deploy)
        self.assertRegex(self.deploy, r"npm install --global vercel@\d+\.\d+\.\d+")


class WorkflowInjectionTest(unittest.TestCase):
    """Untrusted-ish values reach scripts through env:, never pasted into the script text."""

    def test_no_inputs_or_ref_name_in_run_blocks(self):
        for path in sorted((ROOT / ".github/workflows").glob("*.yml")):
            for script in run_blocks(path.read_text(encoding="utf-8")):
                for banned in ("${{ inputs.", "${{ github.ref_name"):
                    self.assertNotIn(banned, script, f"{path.name}: use env: for {banned}")

    def test_run_block_parser_finds_scripts(self):
        sample = "steps:\n  - run: echo ${{ inputs.x }}\n  - name: b\n    run: |\n      echo ${{ github.ref_name }}\n  - uses: x\n"
        self.assertEqual(list(run_blocks(sample)), ["echo ${{ inputs.x }}", "      echo ${{ github.ref_name }}"])


if __name__ == "__main__":
    unittest.main()

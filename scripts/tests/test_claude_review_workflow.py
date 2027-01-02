"""Guardrail tests for .github/workflows/claude-review.yml (the @claude review bot).

Stdlib only, so the workflow is read as text. Run: python3 -m unittest discover -s scripts/tests
"""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"
WORKFLOW = WORKFLOWS / "claude-review.yml"
OWNER = "krackalackel02"


def strip_comments(text):
    """Drop full-line YAML comments, so prose about a trigger doesn't count as using it."""
    return "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))


def job_if(text):
    """The job's `if: >-` block, joined into one line."""
    m = re.search(r"^    if: >-\n((?:      .*\n|\s*\n)+)", text, re.M)
    return " ".join(line.strip() for line in m.group(1).splitlines()) if m else ""


def run_blocks(text):
    """Every `run:` value, inline or block scalar."""
    blocks, lines = [], text.splitlines()
    for i, line in enumerate(lines):
        m = re.match(r"^(\s*)(?:- )?run:\s*(.*)$", line)
        if not m:
            continue
        indent, rest = len(m.group(1)), m.group(2)
        if rest and rest[0] not in "|>":
            blocks.append(rest)
            continue
        body = []
        for nxt in lines[i + 1:]:
            if nxt.strip() and len(nxt) - len(nxt.lstrip()) <= indent:
                break
            body.append(nxt)
        blocks.append("\n".join(body))
    return blocks


class TestClaudeReviewWorkflow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text = WORKFLOW.read_text()

    def test_triggers_only_on_created_comments(self):
        self.assertRegex(self.text, r"(?m)^  issue_comment:\n    types: \[created\]$")
        self.assertRegex(self.text, r"(?m)^  pull_request_review_comment:\n    types: \[created\]$")

    def test_owner_only_condition(self):
        cond = job_if(self.text)
        self.assertIn("github.event.comment.author_association == 'OWNER'", cond)
        self.assertIn(f"github.event.comment.user.login == '{OWNER}'", cond)
        self.assertIn("startsWith(github.event.comment.body, '@claude review')", cond)
        self.assertIn("github.event.issue.pull_request", cond)
        # Every clause is ANDed in: no top-level `||` that could bypass the owner check.
        top_level = re.sub(r"\((?:[^()]|\([^()]*\))*\)", "", cond)
        self.assertNotIn("||", top_level)

    def test_no_pull_request_target_anywhere(self):
        for wf in WORKFLOWS.glob("*.y*ml"):
            with self.subTest(workflow=wf.name):
                self.assertNotIn("pull_request_target", strip_comments(wf.read_text()))

    def test_action_pinned_to_full_sha_with_version_comment(self):
        uses = re.findall(r"uses:\s*anthropics/claude-code-action@(\S+)(.*)", self.text)
        self.assertEqual(len(uses), 1)
        ref, comment = uses[0]
        self.assertRegex(ref, r"^[0-9a-f]{40}$")
        self.assertRegex(comment, r"#\s*v\d+\.\d+\.\d+")

    def test_all_actions_pinned(self):
        for ref in re.findall(r"uses:\s*\S+@(\S+)", self.text):
            self.assertRegex(ref, r"^[0-9a-f]{40}$")

    def test_cheap_model_and_turn_cap(self):
        self.assertRegex(self.text, r"--model claude-sonnet-")
        self.assertRegex(self.text, r"--max-turns \d+")

    def test_subscription_token_not_api_key(self):
        self.assertIn("claude_code_oauth_token: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}", self.text)
        self.assertNotIn("anthropic_api_key", self.text)

    def test_read_only_tools(self):
        allowed = re.search(r'--allowedTools "([^"]+)"', self.text).group(1).split(",")
        for tool in ("Edit", "Write", "MultiEdit", "Bash(git push:*)", "Bash(*)"):
            self.assertNotIn(tool, allowed)
        self.assertIn("mcp__github_inline_comment__create_inline_comment", allowed)
        denied = re.search(r'--disallowedTools "([^"]+)"', self.text).group(1).split(",")
        for tool in ("Edit", "Write", "Bash(git push:*)", "Bash(gh pr review:*)", "Bash(gh pr merge:*)"):
            self.assertIn(tool, denied)
        self.assertIn("--permission-mode default", self.text)

    def test_least_privilege_and_limits(self):
        self.assertIn("timeout-minutes: 30", self.text)
        self.assertIn("cancel-in-progress: false", self.text)
        self.assertNotRegex(self.text, r"(?m)^\s*(contents|actions|issues): write")
        self.assertNotIn("write-all", self.text)

    def test_comment_body_never_in_run(self):
        for wf in WORKFLOWS.glob("*.y*ml"):
            for block in run_blocks(wf.read_text()):
                with self.subTest(workflow=wf.name):
                    self.assertNotRegex(block, r"\$\{\{\s*github\.event\.comment\.body")

    def test_run_block_parser_finds_injection(self):
        sample = "steps:\n  - run: |\n      echo ${{ github.event.comment.body }}\n  - run: echo ok\n"
        blocks = run_blocks(sample)
        self.assertEqual(len(blocks), 2)
        self.assertRegex(blocks[0], r"github\.event\.comment\.body")

    def test_review_rules_exist(self):
        rules = (ROOT / "REVIEW.md").read_text()
        for word in ("must-fix", "nit", "pre-existing", "Skip"):
            self.assertIn(word, rules)


if __name__ == "__main__":
    unittest.main()

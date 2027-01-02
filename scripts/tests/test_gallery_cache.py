"""Unit tests for gallery_cache.py. Run: python3 -m unittest discover -s scripts/tests"""
import io
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import gallery_cache as gc  # noqa: E402

SERIES = """kind: gig
title: 'Lumen Kid'
slug: 2026-11-30-concert-lumen-kid
images:
  - file: DSC1
    sizes: [800, 1600]
    alt: 'A file: not a key'
  - file: 'DSC2-Edit'
    specs:
      camera: 'X-T5'
"""

SITE = """name: Example
hero:
  slug: 2026-11-30-concert-lumen-kid
  file: DSC9
portrait:
  file: "IMG_7"  # comment
  slug: 2026-12-01-street
social:
  - label: Instagram
    url: https://example.test/
"""


class TestParsing(unittest.TestCase):
    def test_series_refs(self):
        self.assertEqual(gc.series_refs(SERIES), [("2026-11-30-concert-lumen-kid", "DSC1"),
                                                  ("2026-11-30-concert-lumen-kid", "DSC2-Edit")])

    def test_series_without_slug_gives_nothing(self):
        self.assertEqual(gc.series_refs("images:\n  - file: DSC1\n"), [])

    def test_site_refs_pairs_slug_and_file_in_any_order(self):
        self.assertEqual(gc.site_refs(SITE), [("2026-11-30-concert-lumen-kid", "DSC9"), ("2026-12-01-street", "IMG_7")])

    def test_site_without_images(self):
        self.assertEqual(gc.site_refs("name: Example\nbio: >-\n  text\n"), [])

    def test_collect_refs_includes_extras_dedupes_and_drops_unsafe(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "series").mkdir()
            (root / "series" / "a.yaml").write_text(SERIES)
            (root / "series" / "b.yaml").write_text("slug: ../evil\nimages:\n  - file: x\n")
            (root / "site.yaml").write_text(SITE)
            refs = gc.collect_refs(root)
        self.assertIn(("2026-11-07-straat-museum", "DSC00191"), refs)
        self.assertIn(("2026-11-30-concert-lumen-kid", "DSC9"), refs)
        self.assertEqual(len(refs), len(set(refs)))
        self.assertFalse(any(".." in s for s, _ in refs))
        self.assertEqual(refs, sorted(refs))

    def test_real_content_parses(self):
        refs = gc.collect_refs(gc.CONTENT)
        self.assertIn(("2026-11-30-concert-esdeekid", "DSC02597-Edit-2"), refs)


class TestFiles(unittest.TestCase):
    def test_wanted_files(self):
        self.assertEqual(gc.wanted_files([("s", "F")]), ["s/F-400.webp", "s/F-800.webp", "s/F-1600.webp", "s/F-2400.webp",
                                                         "s/F-placeholder.webp", "s/F.meta.json"])
        self.assertEqual(gc.wanted_files([("s", "F")], (640,))[0], "s/F-640.webp")

    def test_missing_files_skips_present_non_empty(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d)
            (out / "s").mkdir()
            (out / "s" / "a.webp").write_bytes(b"x")
            (out / "s" / "empty.webp").write_bytes(b"")
            self.assertEqual(gc.missing_files(["s/a.webp", "s/empty.webp", "s/b.webp"], out),
                             ["s/empty.webp", "s/b.webp"])

    def test_filter_rule_is_anchored_and_escaped(self):
        self.assertEqual(gc.filter_rule("s/DSC1-800.webp"), "+ /s/DSC1-800.webp")
        self.assertEqual(gc.filter_rule("s/a[1]*.webp"), r"+ /s/a\[1\]\*.webp")

    def test_rclone_command_only_copies_from_remote_to_local(self):
        cmd = gc.rclone_command("r2:portfolio-images", Path("/cache"), Path("/f.txt"))
        self.assertEqual(cmd[:4], ["rclone", "copy", "r2:portfolio-images", "/cache"])
        for word in ("sync", "move", "delete", "purge", "moveto", "deletefile"):
            self.assertNotIn(word, cmd)

    def test_parse_sizes(self):
        self.assertEqual(gc.parse_sizes("800, 1600"), (800, 1600))
        with self.assertRaises(Exception):
            gc.parse_sizes("0")


class TestMain(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.content = root / "content"
        (self.content / "series").mkdir(parents=True)
        (self.content / "series" / "a.yaml").write_text(SERIES)
        self.out = root / "cache"
        self.calls = []

    def tearDown(self):
        self.tmp.cleanup()

    def fake_run(self, cmd):
        self.calls.append(cmd)
        rules = Path(cmd[cmd.index("--filter-from") + 1]).read_text().splitlines()
        self.rules = rules
        for rule in rules:
            if rule.startswith("+ /") and not rule.endswith("-1600.webp"):  # pretend 1600 isn't in R2
                p = self.out / rule[3:]
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(b"data")
        return subprocess.CompletedProcess(cmd, 0)

    def run_main(self, *argv):
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = gc.main(["--out", str(self.out), *argv], content_dir=self.content, run=self.fake_run)
        return code, buf.getvalue()

    def test_dry_run_lists_and_copies_nothing(self):
        code, out = self.run_main("--dry-run")
        self.assertEqual(code, 0)
        self.assertEqual(self.calls, [])
        self.assertIn("would copy 2026-11-30-concert-lumen-kid/DSC1-800.webp", out)
        self.assertIn("would copy 2026-11-07-straat-museum/DSC00191.meta.json", out)
        self.assertFalse(self.out.exists())

    def test_copies_then_is_idempotent(self):
        code, out = self.run_main()
        self.assertEqual(code, 0)
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.rules[-1], "- **")
        self.assertTrue((self.out / "2026-11-30-concert-lumen-kid" / "DSC1-800.webp").is_file())
        self.assertIn("not in R2", out)
        # Second run only asks for what's still missing (the 1600s), never re-copies.
        self.run_main()
        self.assertEqual(len(self.calls), 2)
        self.assertTrue(all(r.endswith("-1600.webp") for r in self.rules[:-1]))

    def test_up_to_date_makes_no_rclone_call(self):
        self.run_main("--sizes", "800")
        self.calls.clear()
        code, out = self.run_main("--sizes", "800")
        self.assertEqual((code, self.calls), (0, []))
        self.assertIn("up to date", out)

    def test_rclone_failure_is_reported(self):
        def failing(cmd):
            return subprocess.CompletedProcess(cmd, 3)
        with redirect_stdout(io.StringIO()):
            code = gc.main(["--out", str(self.out)], content_dir=self.content, run=failing)
        self.assertEqual(code, 3)


if __name__ == "__main__":
    unittest.main()

"""Tests for scripts/bundle_size.py.

Run: python3 -m unittest discover -s scripts/tests
"""

import gzip
import io
import random
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import bundle_size  # noqa: E402


def write(root: Path, name: str, data: bytes) -> None:
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


class BundleSizeTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dist = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def run_main(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = bundle_size.main([*args, str(self.dist)])
        return code, out.getvalue(), err.getvalue()

    def test_gzip_size_matches_gzip_and_is_stable(self):
        data = b"console.log('hi');" * 50
        self.assertEqual(bundle_size.gzip_size(data), len(gzip.compress(data, 9, mtime=0)))
        self.assertEqual(bundle_size.gzip_size(data), bundle_size.gzip_size(data))

    def test_measure_groups_js_and_css_and_ignores_other_files(self):
        write(self.dist, "_astro/a.js", b"a" * 10)
        write(self.dist, "_astro/b.mjs", b"b" * 10)
        write(self.dist, "_astro/site.css", b"body{}")
        write(self.dist, "index.html", b"<script>x</script>")
        write(self.dist, "photo.webp", b"\x00" * 100)
        sizes = bundle_size.measure(self.dist)
        self.assertEqual(sorted(name for name, _ in sizes["js"]), ["_astro/a.js", "_astro/b.mjs"])
        self.assertEqual([name for name, _ in sizes["css"]], ["_astro/site.css"])

    def test_measure_lists_largest_first(self):
        write(self.dist, "small.js", b"x")
        write(self.dist, "big.js", bytes(range(256)) * 20)
        self.assertEqual([name for name, _ in bundle_size.measure(self.dist)["js"]], ["big.js", "small.js"])

    def test_check_passes_at_the_budget_and_fails_above_it(self):
        sizes = {"js": [("a.js", 1024)], "css": [("a.css", 2048)]}
        self.assertEqual(bundle_size.check(sizes, {"js": 1, "css": 2}), [])
        errors = bundle_size.check(sizes, {"js": 0.5, "css": 2})
        self.assertEqual(len(errors), 1)
        self.assertIn("JS is 1.0 KB gzip, over the 0.5 KB budget", errors[0])

    def test_empty_dist_passes(self):
        self.assertEqual(self.run_main()[0], 0)

    def test_main_fails_over_budget_and_reports_each_file(self):
        write(self.dist, "_astro/app.js", random.Random(1).randbytes(4096))
        code, out, err = self.run_main("--js-kb", "1")
        self.assertEqual(code, 1)
        self.assertIn("_astro/app.js", out)
        self.assertIn("over the 1 KB budget", err)
        self.assertEqual(self.run_main("--js-kb", "100")[0], 0)

    def test_missing_dist_exits_2(self):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = bundle_size.main([str(self.dist / "nope")])
        self.assertEqual(code, 2)
        self.assertIn("npm run build", err.getvalue())

    def test_default_budgets_are_positive(self):
        self.assertGreater(bundle_size.DEFAULT_JS_KB, 0)
        self.assertGreater(bundle_size.DEFAULT_CSS_KB, 0)


if __name__ == "__main__":
    unittest.main()

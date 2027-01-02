"""Unit tests for content.py. Run: python3 -m unittest discover -s .claude/skills/portfolio-content/tests"""
import io
import json
import shutil
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import content  # noqa: E402

META = {"slug": "2026-11-30-concert-lumen-kid", "folder": "2026-11-30 Concert - Lumen Kid", "file": "DSC1",
        "width": 2400, "height": 1600, "sizes": [800, 1600, 2400],
        "specs": {"camera": "X-T5", "aperture": "f/4", "iso": 1600}}


def meta(file, **kw):
    return {**META, "file": file, **kw}


class TestPure(unittest.TestCase):
    def test_describe_gig_folder(self):
        self.assertEqual(content.describe_folder("2026-11-30 Concert - Lumen Kid"),
                         {"kind": "gig", "date": "2026-11-30", "year": 2026, "artist": "Lumen Kid", "title": "Lumen Kid"})

    def test_describe_series_folder(self):
        d = content.describe_folder("2026-12-01–03 Island Trip")
        self.assertEqual((d["kind"], d["title"], d["date"]), ("series", "Island Trip", "2026-12-01"))

    def test_describe_undated_folder(self):
        self.assertEqual(content.describe_folder("Portraits")["kind"], "series")

    def test_quote(self):
        self.assertEqual(content.q(2026), "2026")
        self.assertEqual(content.q("f/4: wide"), '"f/4: wide"')
        self.assertEqual(content.q('He said "hi"'), '"He said \\"hi\\""')

    def test_header_for_gig_has_gig_fields_and_todos(self):
        h = content.header_yaml(META["slug"], META["folder"])
        for line in ["kind: gig", 'artist: "Lumen Kid"', 'date: "2026-11-30"', 'venue: "TODO"', 'city: "TODO"',
                     "year: 2026", "tags: []"]:
            self.assertIn(line, h)
        self.assertNotIn("location:", h)

    def test_header_for_series_has_location_todo_and_tags(self):
        h = content.header_yaml("2026-05-02-harbour-walk", "2026-05-02 Harbour Walk")
        for line in ["kind: series", "year: 2026", 'location: "TODO"', 'description: "TODO"', "tags: []"]:
            self.assertIn(line, h)
        self.assertNotIn("date:", h)

    def test_header_for_undated_folder_asks_for_the_year(self):
        h = content.header_yaml("portraits", "Portraits")
        self.assertIn('year: "TODO"', h)
        self.assertTrue(any("year" in t for t in content.find_todos(h)))

    def test_image_yaml(self):
        y = content.image_yaml(META)
        self.assertIn("  - file: DSC1\n", y)
        self.assertIn("    sizes: [800, 1600, 2400]\n", y)
        self.assertIn('    alt: "TODO"\n', y)
        self.assertIn("      iso: 1600\n", y)
        self.assertNotIn("specs", content.image_yaml(meta("DSC2", specs={})))

    def test_merge_creates_new_file(self):
        text, added = content.merge_yaml(None, META["slug"], META["folder"], [meta("DSC1"), meta("DSC2")])
        self.assertEqual(added, ["DSC1", "DSC2"])
        self.assertEqual(content.site_files(text), ["DSC1", "DSC2"])
        self.assertEqual(text.count("images:"), 1)

    def test_merge_appends_only_missing_and_keeps_owner_edits(self):
        first, _ = content.merge_yaml(None, META["slug"], META["folder"], [meta("DSC1")])
        edited = first.replace('venue: "TODO"', 'venue: "The Lantern Room"').replace('alt: "TODO"', 'alt: "A singer under blue stage light"')
        text, added = content.merge_yaml(edited, META["slug"], META["folder"], [meta("DSC1"), meta("DSC2")])
        self.assertEqual(added, ["DSC2"])
        self.assertIn('venue: "The Lantern Room"', text)
        self.assertIn("A singer under blue stage light", text)
        self.assertEqual(content.site_files(text), ["DSC1", "DSC2"])

    def test_merge_nothing_new(self):
        first, _ = content.merge_yaml(None, META["slug"], META["folder"], [meta("DSC1")])
        text, added = content.merge_yaml(first, META["slug"], META["folder"], [meta("DSC1")])
        self.assertEqual((text, added), (first, []))

    def test_merge_adds_images_key_when_missing(self):
        text, _ = content.merge_yaml("kind: series\ntitle: X", "x", "X", [meta("DSC1")])
        self.assertIn("title: X\nimages:\n  - file: DSC1", text)

    def test_find_todos(self):
        self.assertEqual(len(content.find_todos('a: "TODO"\nb: ok\nc: "TODO"')), 2)

    def test_diff_status(self):
        rows = content.diff_status({"a": ["1", "2"], "b": ["3"]}, {"a": ["1"], "c": ["9"]})
        by = {r["slug"]: r for r in rows}
        self.assertEqual(by["a"]["not_on_site"], ["2"])
        self.assertEqual(by["b"]["on_site"], 0)
        self.assertEqual(by["c"]["missing_in_r2"], ["9"])


class TestRefreshSizes(unittest.TestCase):
    YAML = ("kind: gig\ntitle: 'X'\nimages:\n"
            "  - file: DSC1\n    width: 2400\n    height: 1600\n    sizes: [800, 1600, 2400]\n"
            "    alt: 'Owner alt, with sizes: [1] in it'\n    specs:\n      iso: 200\n"
            "  - file: DSC2\n    width: 1600\n    height: 1000\n    sizes: [800, 1600]\n    alt: 'b'\n")

    def test_new_drafts_list_400_when_meta_has_it(self):
        self.assertIn("    sizes: [400, 800, 1600, 2400]\n", content.image_yaml(meta("DSC1", sizes=[400, 800, 1600, 2400])))

    def test_only_the_sizes_lines_change(self):
        new, changed = content.refresh_sizes(self.YAML, {"DSC1": [400, 800, 1600, 2400], "DSC2": [400, 800, 1600]})
        self.assertEqual(changed, ["DSC1", "DSC2"])
        self.assertEqual(new, self.YAML.replace("sizes: [800, 1600, 2400]", "sizes: [400, 800, 1600, 2400]")
                         .replace("sizes: [800, 1600]\n", "sizes: [400, 800, 1600]\n"))

    def test_unchanged_or_unknown_photos_are_left_alone(self):
        new, changed = content.refresh_sizes(self.YAML, {"DSC1": [800, 1600, 2400]})
        self.assertEqual((new, changed), (self.YAML, []))


class TestCommands(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp()) / "content/series"
        self.addCleanup(shutil.rmtree, self.dir.parent.parent)
        self.r2 = {META["slug"]: {"DSC1": meta("DSC1"), "DSC2": meta("DSC2")}}
        patches = [
            mock.patch.object(content, "r2_slugs", side_effect=lambda: list(self.r2)),
            mock.patch.object(content, "r2_files", side_effect=lambda s: sorted(self.r2.get(s, {}))),
            mock.patch.object(content, "r2_meta", side_effect=lambda s, f: self.r2[s][f]),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def run_main(self, *args):
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = content.main(["content.py", *args], series_dir=self.dir)
        return code, buf.getvalue()

    def test_draft_then_status_then_check(self):
        code, out = self.run_main("draft", META["slug"], "--files", "DSC1")
        self.assertIn("Created", out)
        path = self.dir / f"{META['slug']}.yaml"
        self.assertEqual(content.site_files(path.read_text()), ["DSC1"])
        _, out = self.run_main("status", "--json")
        self.assertEqual(json.loads(out)[0]["not_on_site"], ["DSC2"])
        code, out = self.run_main("check")
        self.assertEqual(code, 1)
        self.assertIn("TODO", out)
        path.write_text(path.read_text().replace('"TODO"', '"filled"'))
        self.assertEqual(self.run_main("check")[0], 0)

    def test_draft_unknown_file_or_slug_exits(self):
        with self.assertRaises(SystemExit):
            self.run_main("draft", META["slug"], "--files", "NOPE")
        with self.assertRaises(SystemExit):
            self.run_main("draft", "2030-01-01-nothing")

    def test_refresh_sizes_updates_existing_file_after_a_backfill(self):
        self.run_main("draft", META["slug"])
        path = self.dir / f"{META['slug']}.yaml"
        before = path.read_text()
        for m in self.r2[META["slug"]].values():
            m["sizes"] = [400, 800, 1600, 2400]
        _, out = self.run_main("refresh-sizes", META["slug"])
        self.assertIn("2 photos' sizes updated", out)
        self.assertEqual(path.read_text(), before.replace("sizes: [800, 1600, 2400]", "sizes: [400, 800, 1600, 2400]"))
        self.assertIn("0 photos' sizes updated", self.run_main("refresh-sizes")[1])

    def test_check_flags_photo_missing_from_r2(self):
        self.run_main("draft", META["slug"])
        del self.r2[META["slug"]]["DSC2"]
        _, out = self.run_main("check", META["slug"])
        self.assertIn("DSC2 is listed but not in R2", out)


if __name__ == "__main__":
    unittest.main()

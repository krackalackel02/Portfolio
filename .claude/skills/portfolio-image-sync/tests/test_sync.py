"""Unit tests for sync.py. Run: python3 -m unittest discover -s .claude/skills/portfolio-image-sync/tests"""
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import sync  # noqa: E402


class TempDirs(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.photos = self.tmp / "Photography"
        self.state = self.tmp / "state"
        self.photos.mkdir()
        patches = [mock.patch.object(sync, "PHOTOGRAPHY", self.photos), mock.patch.object(sync, "STATE", self.state)]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(shutil.rmtree, self.tmp)

    def photo(self, event, name, data=b"x", folder="Exports"):
        d = self.photos / event / folder
        d.mkdir(parents=True, exist_ok=True)
        f = d / name
        f.write_bytes(data)
        return f


class TestPureFunctions(unittest.TestCase):
    def test_safe_name(self):
        self.assertEqual(sync.safe_name("DSC04120-Duplicate"), "DSC04120-Duplicate")
        self.assertEqual(sync.safe_name("DSC00392-Edit"), "DSC00392-Edit")
        self.assertEqual(sync.safe_name("20260315_140210(1)"), "20260315_140210-1")
        self.assertEqual(sync.safe_name("my photo  (final)"), "my-photo-final")

    def test_slugify_is_folder_name_hyphenated(self):
        self.assertEqual(sync.slugify("2026-11-30 Concert - Lumen Kid"), "2026-11-30-concert-lumen-kid")
        self.assertEqual(sync.slugify("2026-11-14 Coast Trip"), "2026-11-14-coast-trip")
        self.assertEqual(sync.slugify("2026-12-01–03 Island Trip"), "2026-12-01-03-island-trip")
        self.assertEqual(sync.slugify("2026-11-27 City  Walk   at Dusk "), "2026-11-27-city-walk-at-dusk")

    def test_classify(self):
        entry = {"sha256": "aaa"}
        self.assertEqual(sync.classify(entry, "aaa", "DSC1", set()), "done")
        self.assertEqual(sync.classify(entry, "bbb", "DSC1", set()), "changed")
        self.assertEqual(sync.classify(None, "aaa", "DSC1", {"DSC1-800.webp"}), "in-r2-untracked")
        self.assertEqual(sync.classify(None, "aaa", "DSC1", {"DSC1.jpg"}), "in-r2-untracked")
        self.assertEqual(sync.classify(None, "aaa", "DSC1", {"DSC2.jpg"}), "new")
        self.assertEqual(sync.classify(None, "aaa", "DSC1-Edit", {"DSC1-Edit-2-800.webp", "DSC1-Edit-2.jpg"}), "new")
        self.assertEqual(sync.classify(None, "aaa", "DSC1-Edit", {"DSC1-Edit-placeholder.webp"}), "in-r2-untracked")

    def test_target_sizes(self):
        self.assertEqual(sync.target_sizes(7663), [400, 800, 1600, 2400])
        self.assertEqual(sync.target_sizes(2000), [400, 800, 1600])
        self.assertEqual(sync.target_sizes(800), [400, 800])
        self.assertEqual(sync.target_sizes(640), [400, 640])
        self.assertEqual(sync.target_sizes(400), [400])
        self.assertEqual(sync.target_sizes(300), [300])

    def test_specs_from_exif_only_present_fields(self):
        specs = sync.specs_from_exif({"kMDItemFNumber": "4", "kMDItemExposureTimeSeconds": "0.0015625",
                                      "kMDItemFocalLength": "33.98", "kMDItemISOSpeed": "1600",
                                      "kMDItemLatitude": "52.1"})
        self.assertEqual(specs, {"aperture": "f/4", "shutter": "1/640s", "focal": "34mm", "iso": 1600})
        self.assertEqual(sync.specs_from_exif({"kMDItemExposureTimeSeconds": "2"}), {"shutter": "2s"})
        self.assertEqual(sync.specs_from_exif({}), {})

    def test_build_meta_scales_to_largest_size_and_has_no_gps(self):
        item = {"slug": "2026-11-30-concert-x", "folder": "2026-11-30 Concert - X", "file": "DSC1"}
        meta = sync.build_meta(item, 7663, 5109, sync.target_sizes(7663),
                               {"kMDItemLatitude": "52.1", "kMDItemISOSpeed": "200"})
        self.assertEqual((meta["width"], meta["height"], meta["sizes"]), (2400, 1600, [400, 800, 1600, 2400]))
        self.assertEqual(meta["specs"], {"iso": 200})
        self.assertNotIn("52.1", str(meta))

    def test_parse_only(self):
        self.assertIsNone(sync.parse_only(["apply"]))
        self.assertEqual(sync.parse_only(["apply", "--only", "a,b", "--only", "c"]), {"a", "b", "c"})

    def test_summarize_events(self):
        plan = [{"slug": "b", "folder": "B", "status": "new"}, {"slug": "b", "folder": "B", "status": "done"},
                {"slug": "a", "folder": "A", "status": "changed"}]
        rows = sync.summarize_events(plan, [("C", "c", ["C", "C2"])])
        self.assertEqual([r["slug"] for r in rows], ["a", "b", "c"])
        self.assertEqual((rows[1]["new"], rows[1]["done"]), (1, 1))
        self.assertTrue(rows[2]["clash"])

class TestFindPhotographyDir(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.home)

    def drive(self, account):
        d = self.home / "Library/CloudStorage" / f"GoogleDrive-{account}" / "My Drive" / "Photography"
        d.mkdir(parents=True)
        return d

    def test_env_override_wins(self):
        self.drive("a@example.com")
        self.assertEqual(sync.find_photography_dir(self.home, {"PORTFOLIO_PHOTOGRAPHY_DIR": "/x"}), Path("/x"))

    def test_finds_single_drive_account(self):
        d = self.drive("someone@example.com")
        self.assertEqual(sync.find_photography_dir(self.home, {}), d)

    def test_several_accounts_needs_override(self):
        self.drive("a@example.com")
        self.drive("b@example.com")
        with self.assertRaises(SystemExit):
            sync.find_photography_dir(self.home, {})

    def test_missing_drive_gives_placeholder_path(self):
        self.assertFalse(sync.find_photography_dir(self.home, {}).exists())


class TestScanAndHashing(TempDirs):
    def test_scan_takes_every_export_jpeg_and_nothing_else(self):
        ev = "2026-11-30 Concert - X"
        for name in ["DSC1.jpg", "DSC1-Edit.jpg", "DSC1-Edit-2.JPG", "DSC2-Duplicate.jpeg", "DSC3.png", ".hidden.jpg"]:
            self.photo(ev, name)
        self.photo(ev, "DSC4-Edit.tif", folder="Edits")
        self.photo(ev, "DSC5.jpg", folder="Edits")
        (self.photos / "Presets").mkdir()
        events, collisions = sync.scan()
        self.assertEqual(list(events), [ev])
        self.assertEqual(sorted(events[ev]), ["DSC1", "DSC1-Edit", "DSC1-Edit-2", "DSC2-Duplicate"])
        self.assertEqual(collisions, [])

    def test_scan_reports_name_collisions(self):
        ev = "2026-12-01 Trip"
        self.photo(ev, "a b.jpg")
        self.photo(ev, "a-b.jpg")
        self.photo(ev, "c.jpg")
        events, collisions = sync.scan()
        self.assertEqual(list(events[ev]), ["c"])
        self.assertEqual(collisions[0][1], "a-b")

    def test_sha256_is_cached_until_file_changes(self):
        f = self.photo("2026-12-01 Trip", "DSC1.jpg", b"one")
        cache = {}
        first = sync.sha256(f, cache)
        with mock.patch("hashlib.sha256", side_effect=AssertionError("re-hashed")):
            self.assertEqual(sync.sha256(f, cache), first)
        f.write_bytes(b"two!")
        self.assertNotEqual(sync.sha256(f, cache), first)
        self.assertTrue((self.state / "hashcache.json").exists())


class TestCommands(TempDirs):
    EV = "2026-11-30 Concert - X"

    def run_main(self, *args):
        buf = io.StringIO()
        with redirect_stdout(buf), mock.patch("sys.stderr", io.StringIO()):
            sync.main(["sync.py", *args])
        return buf.getvalue()

    def test_set_slug_validates_and_rejects_duplicates(self):
        self.run_main("set-slug", self.EV, "x")
        self.assertEqual(json.loads((self.state / "slugs.json").read_text()), {self.EV: "x"})
        with self.assertRaises(SystemExit):
            self.run_main("set-slug", self.EV, "Bad Slug")
        with self.assertRaises(SystemExit):
            self.run_main("set-slug", "2026-12-01 Other", "x")

    def test_plan_uses_folder_slug_automatically(self):
        self.photo(self.EV, "DSC1.jpg")
        with mock.patch.object(sync, "have_rclone", return_value=False):
            out = self.run_main("plan")
        self.assertIn("NEW              2026-11-30-concert-x/DSC1", out)

    def test_slug_clash_is_skipped(self):
        self.photo("2026-11-30 Concert - X", "DSC1.jpg")
        self.photo("2026-11-30 Concert  X", "DSC2.jpg")
        with mock.patch.object(sync, "have_rclone", return_value=False):
            out = self.run_main("plan")
        self.assertEqual(out.count("SLUG CLASH"), 2)
        self.assertNotIn("NEW", out)

    def test_apply_requires_rclone(self):
        with mock.patch.object(sync, "have_rclone", return_value=False), self.assertRaises(SystemExit):
            self.run_main("apply")

    def apply_with_mocks(self, *args, in_r2=frozenset()):
        meta = {"file": "DSC1", "width": 800, "height": 533, "sizes": [800], "specs": {}}
        with mock.patch.object(sync, "have_rclone", return_value=True), \
             mock.patch.object(sync, "remote_files", return_value=set(in_r2)), \
             mock.patch.object(sync, "convert", return_value=(self.tmp, meta, False)) as conv, \
             mock.patch.object(sync, "upload") as up:
            out = self.run_main("apply", *(args or ("--all",)))
        return out, conv, up

    def test_apply_uploads_new_then_is_idempotent(self):
        self.photo(self.EV, "DSC1.jpg", b"v1")
        out, conv, up = self.apply_with_mocks()
        self.assertEqual(conv.call_count, 1)
        up.assert_called_once_with(self.tmp, "2026-11-30-concert-x", overwrite=False)
        self.assertIn("portfolio-content", out)
        self.assertIn("2026-11-30-concert-x/DSC1", json.loads((self.state / "ledger.json").read_text()))
        _, conv, up = self.apply_with_mocks()
        conv.assert_not_called()
        up.assert_not_called()

    def test_changed_export_needs_explicit_replace(self):
        f = self.photo(self.EV, "DSC1.jpg", b"v1")
        self.run_main("set-slug", self.EV, "x")
        self.apply_with_mocks()
        f.write_bytes(b"v2-re-edited")
        out, conv, up = self.apply_with_mocks()
        self.assertIn("--replace x/DSC1", out)
        up.assert_not_called()
        _, conv, up = self.apply_with_mocks("--all", "--replace", "x/DSC1")
        up.assert_called_once_with(self.tmp, "x", overwrite=True)

    def test_untracked_files_in_r2_are_not_overwritten_and_can_be_adopted(self):
        self.photo(self.EV, "DSC1.jpg")
        self.run_main("set-slug", self.EV, "x")
        _, conv, up = self.apply_with_mocks(in_r2={"DSC1-800.webp"})
        up.assert_not_called()
        with mock.patch.object(sync, "have_rclone", return_value=True), \
             mock.patch.object(sync, "remote_files", return_value={"DSC1-800.webp"}):
            self.assertIn("adopted x/DSC1", self.run_main("adopt"))

    def test_only_limits_to_chosen_folders(self):
        self.photo(self.EV, "DSC1.jpg")
        self.photo("2026-12-01 Trip", "DSC9.jpg")
        _, conv, _ = self.apply_with_mocks("--only", "other")
        conv.assert_not_called()
        _, conv, up = self.apply_with_mocks("--only", "2026-12-01-trip")
        up.assert_called_once_with(self.tmp, "2026-12-01-trip", overwrite=False)

    def test_apply_requires_a_folder_choice(self):
        with mock.patch.object(sync, "have_rclone", return_value=True), \
             mock.patch.object(sync, "remote_files", return_value=set()), self.assertRaises(SystemExit):
            self.run_main("apply")

    def test_events_json(self):
        self.photo(self.EV, "DSC1.jpg")
        with mock.patch.object(sync, "have_rclone", return_value=False):
            rows = json.loads(self.run_main("events", "--json"))
        self.assertEqual(rows[0]["slug"], "2026-11-30-concert-x")
        self.assertEqual(rows[0]["new"], 1)


class TestUpload(unittest.TestCase):
    CACHE = ["--header-upload", "Cache-Control: public, max-age=2592000"]

    def test_upload_exact_rclone_args(self):
        with mock.patch.object(sync, "run") as run:
            sync.upload(Path("/out"), "x", overwrite=False)
        self.assertEqual([c.args[0] for c in run.call_args_list], [
            ["rclone", "copy", "/out", "r2:portfolio-images/x", "--include", "*.webp",
             *self.CACHE, "--ignore-existing"],
            ["rclone", "copy", "/out", "r2:portfolio-images/x", "--include", "*.jpg",
             "--header-upload", "Content-Disposition: attachment", *self.CACHE, "--ignore-existing"],
            ["rclone", "copy", "/out", "r2:portfolio-images/x", "--include", "*.meta.json",
             *self.CACHE, "--ignore-existing"],
        ])

    def test_upload_overwrite_drops_ignore_existing(self):
        with mock.patch.object(sync, "run") as run:
            sync.upload(Path("/out"), "x", overwrite=True)
        cmds = [c.args[0] for c in run.call_args_list]
        self.assertTrue(all("--ignore-existing" not in c for c in cmds))
        self.assertTrue(all(c[-2:] == self.CACHE for c in cmds))

    def test_cache_header_is_never_immutable(self):
        self.assertNotIn("immutable", sync.CACHE_CONTROL)


class TestSetCacheHeaders(unittest.TestCase):
    ARGS = ["--server-side-across-configs", "--ignore-times", "--metadata",
            "--metadata-set", "cache-control=public, max-age=2592000",
            "--include", "*.webp", "--include", "*.jpg", "--include", "*.meta.json", "-v"]

    def test_whole_bucket_dry_run_by_default(self):
        self.assertEqual(sync.cache_header_cmds(), [
            ["rclone", "copy", "r2:portfolio-images", "r2,no_check_bucket=true:portfolio-images",
             *self.ARGS, "--dry-run"]])

    def test_only_slugs_and_apply(self):
        self.assertEqual(sync.cache_header_cmds({"b", "a"}, apply=True), [
            ["rclone", "copy", "r2:portfolio-images/a", "r2,no_check_bucket=true:portfolio-images/a", *self.ARGS],
            ["rclone", "copy", "r2:portfolio-images/b", "r2,no_check_bucket=true:portfolio-images/b", *self.ARGS]])

    def test_never_syncs_or_moves(self):
        for cmd in sync.cache_header_cmds({"a"}, apply=True):
            self.assertEqual(cmd[:2], ["rclone", "copy"])
            self.assertFalse({"sync", "move", "moveto", "delete", "purge"} & set(cmd))

    def run_main(self, *args):
        buf = io.StringIO()
        with redirect_stdout(buf), mock.patch.object(sync, "have_rclone", return_value=True), \
             mock.patch.object(sync.subprocess, "run", return_value=mock.Mock(returncode=0)) as run:
            sync.main(["sync.py", "set-cache-headers", *args])
        return buf.getvalue(), [c.args[0] for c in run.call_args_list]

    def test_command_defaults_to_dry_run_and_needs_no_drive(self):
        with mock.patch.object(sync, "PHOTOGRAPHY", Path("/nonexistent")):
            out, cmds = self.run_main()
        self.assertIn("DRY RUN", out)
        self.assertEqual(len(cmds), 1)
        self.assertEqual(cmds[0][-1], "--dry-run")

    def test_apply_runs_for_real_but_dry_run_wins(self):
        _, cmds = self.run_main("--apply", "--only", "x")
        self.assertNotIn("--dry-run", cmds[0])
        self.assertEqual(cmds[0][2], "r2:portfolio-images/x")
        _, cmds = self.run_main("--apply", "--dry-run")
        self.assertIn("--dry-run", cmds[0])

    def test_requires_rclone(self):
        with mock.patch.object(sync, "have_rclone", return_value=False), self.assertRaises(SystemExit):
            sync.main(["sync.py", "set-cache-headers"])

    def test_only_two_slugs_gives_two_commands(self):
        _, cmds = self.run_main("--only", "a,b")
        self.assertEqual([c[2] for c in cmds], ["r2:portfolio-images/a", "r2:portfolio-images/b"])
        self.assertTrue(all(c[-1] == "--dry-run" for c in cmds))

    def test_rclone_failure_stops_later_slugs(self):
        with redirect_stdout(io.StringIO()), mock.patch.object(sync, "have_rclone", return_value=True), \
             mock.patch.object(sync.subprocess, "run", return_value=mock.Mock(returncode=3)) as run, \
             self.assertRaises(SystemExit) as e:
            sync.main(["sync.py", "set-cache-headers", "--only", "a,b"])
        self.assertEqual(e.exception.code, 3)
        self.assertEqual(run.call_count, 1)

    def test_bad_only_is_refused_not_widened_to_whole_bucket(self):
        bad = [["--only", ""], ["--only"], ["--only", "--apply"], ["--apply", "--only", ""],
               ["--only", "a,"], ["--only", ",a"], ["--only", "-a"], ["--only", "a/b"], ["--only", ".."],
               ["--only", "../x"], ["--only", "a..b"], ["--only", "A"], ["--only", "a", "--only"]]
        for args in bad:
            with self.subTest(args=args), redirect_stdout(io.StringIO()), \
                 mock.patch.object(sync, "have_rclone", return_value=True), \
                 mock.patch.object(sync.subprocess, "run") as run, self.assertRaises(SystemExit):
                sync.main(["sync.py", "set-cache-headers", *args])
            self.assertEqual(run.call_count, 0)

    def test_cache_header_cmds_never_widens_empty_or_bad_slugs(self):
        for slugs in (set(), {""}, {"-x"}, {"a/b"}, {".."}):
            with self.subTest(slugs=slugs), self.assertRaises(ValueError):
                sync.cache_header_cmds(slugs)


class FakeRclone:
    """Stands in for rclone and cwebp: answers lsjson and cat from a fake bucket, records every command,
    and keeps a copy of each meta.json at the moment it is uploaded."""

    def __init__(self, bucket):
        self.bucket = bucket  # {"slug/name": bytes or dict (meta.json)}
        self.cmds, self.uploaded_meta = [], {}

    def __call__(self, cmd):
        self.cmds.append(cmd)
        if cmd[:2] == ["rclone", "lsjson"]:
            path = cmd[-1][len(sync.REMOTE):].lstrip("/")
            prefix = path + "/" if path else ""
            return json.dumps([{"Path": k[len(prefix):]} for k in sorted(self.bucket) if k.startswith(prefix)])
        if cmd[:2] == ["rclone", "cat"]:
            return json.dumps(self.bucket[cmd[2][len(sync.REMOTE) + 1:]])
        if cmd[:2] == ["rclone", "copyto"] and cmd[3].startswith(sync.REMOTE) and cmd[3].endswith(".meta.json"):
            self.uploaded_meta[cmd[3]] = json.loads(Path(cmd[2]).read_text())
        return ""

    def executed(self, verb):
        return [c for c in self.cmds if c[:2] == ["rclone", verb]]

    def uploads(self):
        """copyto commands whose destination is the bucket."""
        return [c for c in self.executed("copyto") if c[3].startswith(sync.REMOTE)]


def bucket_photo(slug, file, sizes, width=2400):
    names = {f"{slug}/{file}-{s}.webp": b"w" for s in sizes}
    names[f"{slug}/{file}-placeholder.webp"] = b"p"
    names[f"{slug}/{file}.jpg"] = b"j"
    names[f"{slug}/{file}.meta.json"] = {"slug": slug, "folder": "F", "file": file, "width": width,
                                         "height": 1600, "sizes": sizes, "specs": {"iso": 200}}
    return names


class TestAddSize(unittest.TestCase):
    CACHE = ["--header-upload", "Cache-Control: public, max-age=2592000"]

    def setUp(self):
        self.bucket = {**bucket_photo("a", "DSC1", [800, 1600, 2400]),
                       **bucket_photo("a", "DSC2", [800, 1600], width=1600),
                       **bucket_photo("b", "DSC3", [800, 1600, 2400])}

    def run_add(self, *args, bucket=None):
        fake = FakeRclone(self.bucket if bucket is None else bucket)
        buf = io.StringIO()
        with redirect_stdout(buf):
            sync.add_size(["sync.py", "add-size", *args], runner=fake)
        return buf.getvalue(), fake

    def test_source_prefers_1600_then_smallest_wider(self):
        self.assertEqual(sync.add_size_source([800, 1600, 2400], 400), 1600)
        self.assertEqual(sync.add_size_source([800], 400), 800)
        self.assertEqual(sync.add_size_source([640], 400), 640)
        self.assertIsNone(sync.add_size_source([300], 400))

    def test_plan_covers_partial_and_finished_photos(self):
        metas = {"a/new": {"sizes": [800, 1600]}, "a/done": {"sizes": [400, 800]},
                 "a/half": {"sizes": [800, 1600]}, "a/tiny": {"sizes": [300]}, "a/gone": {"sizes": [1600]}}
        names = {"a/new-1600.webp", "a/done-400.webp", "a/half-400.webp"}
        todo, skipped = sync.add_size_plan(names, metas, 400)
        self.assertEqual([(r["file"], r["source"], r["meta"]["sizes"]) for r in todo],
                         [("half", None, [400, 800, 1600]), ("new", 1600, [400, 800, 1600])])
        self.assertEqual(sorted(k for k, _ in skipped), ["a/gone", "a/tiny"])

    def test_dry_run_by_default_prints_every_command_and_only_reads(self):
        out, fake = self.run_add("400")
        self.assertIn("DRY RUN", out)
        self.assertEqual({tuple(c[:2]) for c in fake.cmds}, {("rclone", "lsjson"), ("rclone", "cat")})
        self.assertEqual(out.count("$ rclone copyto"), 9)  # 3 photos x (download, upload WebP, upload meta)
        self.assertEqual(out.count("$ cwebp"), 3)
        self.assertIn("3 new 400px WebPs and 3 meta.json updates would be made", out)

    def test_dry_run_wins_over_apply(self):
        _, fake = self.run_add("400", "--apply", "--dry-run")
        self.assertEqual(fake.uploads(), [])

    def test_apply_uploads_only_the_new_webp_and_meta(self):
        out, fake = self.run_add("400", "--apply")
        ups = fake.uploads()
        self.assertEqual(sorted(c[3] for c in ups), sorted(
            f"{sync.REMOTE}/{k}" for k in ["a/DSC1-400.webp", "a/DSC1.meta.json", "a/DSC2-400.webp",
                                           "a/DSC2.meta.json", "b/DSC3-400.webp", "b/DSC3.meta.json"]))
        for c in ups:
            self.assertEqual(c[-2:], self.CACHE)
            if c[3].endswith(".webp"):
                self.assertIn("--ignore-existing", c)
        # downloads come from the bucket to a local temp dir, and only the 1600 WebP
        downs = [c for c in fake.executed("copyto") if c[2].startswith(sync.REMOTE)]
        self.assertEqual(sorted(c[2].rsplit("/", 1)[1] for c in downs),
                         ["DSC1-1600.webp", "DSC2-1600.webp", "DSC3-1600.webp"])
        self.assertTrue(all(not c[3].startswith(sync.REMOTE) for c in downs))
        self.assertEqual(len([c for c in fake.cmds if c[0] == "cwebp"]), 3)
        self.assertIn("refresh-sizes", out)

    def test_apply_meta_json_only_gains_the_size(self):
        _, fake = self.run_add("400", "--apply")
        for key in ["a/DSC1", "a/DSC2", "b/DSC3"]:
            before = self.bucket[f"{key}.meta.json"]
            after = fake.uploaded_meta[f"{sync.REMOTE}/{key}.meta.json"]
            self.assertEqual(after["sizes"], [400, *before["sizes"]])
            self.assertEqual({k: v for k, v in after.items() if k != "sizes"},
                             {k: v for k, v in before.items() if k != "sizes"})

    def test_never_syncs_moves_or_deletes(self):
        _, fake = self.run_add("400", "--apply")
        for c in fake.cmds:
            self.assertFalse({"sync", "move", "moveto", "delete", "deletefile", "purge", "rmdirs"} & set(c))
            self.assertIn(c[:2], (["rclone", "lsjson"], ["rclone", "cat"], ["rclone", "copyto"],
                                  ["cwebp", "-quiet"]))

    def test_second_run_does_nothing(self):
        _, first = self.run_add("400", "--apply")
        done = dict(self.bucket)
        for c in first.uploads():
            key = c[3][len(sync.REMOTE) + 1:]
            done[key] = first.uploaded_meta.get(c[3], b"w")
        out, fake = self.run_add("400", "--apply", bucket=done)
        self.assertEqual(fake.uploads(), [])
        self.assertIn("0 new 400px WebPs and 0 meta.json updates", out)

    def test_half_done_photo_only_gets_its_meta(self):
        self.bucket["a/DSC1-400.webp"] = b"w"
        _, fake = self.run_add("400", "--apply", "--only", "a")
        self.assertEqual(sorted(c[3].rsplit("/", 1)[1] for c in fake.uploads()),
                         ["DSC1.meta.json", "DSC2-400.webp", "DSC2.meta.json"])

    def test_only_limits_the_listing_and_uploads(self):
        _, fake = self.run_add("400", "--apply", "--only", "b")
        self.assertEqual([c[-1] for c in fake.executed("lsjson")], [f"{sync.REMOTE}/b"])
        self.assertTrue(all(c[3].startswith(f"{sync.REMOTE}/b/") for c in fake.uploads()))
        self.assertEqual(len(fake.uploads()), 2)

    def test_too_narrow_photo_is_skipped(self):
        bucket = bucket_photo("a", "SMALL", [300], width=300)
        out, fake = self.run_add("400", "--apply", bucket=bucket)
        self.assertEqual(fake.uploads(), [])
        self.assertIn("skip a/SMALL: narrower than 400px", out)

    def test_bad_size_or_only_is_refused_before_touching_r2(self):
        bad = [[], ["300"], ["abc"], ["--apply"], ["400", "--only"], ["400", "--only", ""],
               ["400", "--only", "--apply"], ["400", "--only", "a,"], ["400", "--only", "../x"],
               ["400", "--only", "a/b"], ["400", "--only", "A"], ["400", "--only", "a", "--only"]]
        for args in bad:
            fake = FakeRclone(self.bucket)
            with self.subTest(args=args), redirect_stdout(io.StringIO()), self.assertRaises(SystemExit):
                sync.add_size(["sync.py", "add-size", *args], runner=fake)
            self.assertEqual(fake.cmds, [])

    def test_main_needs_no_drive_and_requires_rclone(self):
        with mock.patch.object(sync, "PHOTOGRAPHY", Path("/nonexistent")), \
             mock.patch.object(sync, "have_rclone", return_value=False), self.assertRaises(SystemExit) as e:
            sync.main(["sync.py", "add-size", "400"])
        self.assertIn("rclone", str(e.exception.code))


@unittest.skipUnless(shutil.which("sips") and shutil.which("cwebp"), "needs macOS sips and cwebp")
class TestConvertIntegration(TempDirs):
    def test_convert_creates_all_outputs_and_reuses_them(self):
        ppm = self.tmp / "src.ppm"
        w, h = 1700, 1000
        ppm.write_bytes(b"P6 %d %d 255\n" % (w, h) + bytes([120, 60, 30]) * (w * h))
        src = self.tmp / "DSC1.jpg"
        subprocess.run(["sips", "-s", "format", "jpeg", str(ppm), "--out", str(src)], check=True, capture_output=True)
        item = {"slug": "x", "folder": "X", "file": "DSC1", "src": str(src), "sha256": "abc"}
        out, meta, gps = sync.convert(item)
        names = sorted(p.name for p in out.iterdir() if not p.name.startswith("."))
        self.assertEqual(names, ["DSC1-1600.webp", "DSC1-400.webp", "DSC1-800.webp", "DSC1-placeholder.webp",
                                 "DSC1.jpg", "DSC1.meta.json"])
        self.assertFalse(gps)
        self.assertEqual(json.loads((out / "DSC1.meta.json").read_text()), meta)
        self.assertEqual((meta["width"], meta["height"], meta["sizes"]), (1600, 941, [400, 800, 1600]))
        self.assertEqual((out / "DSC1.jpg").read_bytes(), src.read_bytes())  # download is the export, untouched
        with mock.patch.object(sync, "run", side_effect=AssertionError("reconverted")):
            sync.convert(item)


if __name__ == "__main__":
    unittest.main()

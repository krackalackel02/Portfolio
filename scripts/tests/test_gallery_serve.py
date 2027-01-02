"""Unit tests for gallery_serve.py. Run: python3 -m unittest discover -s scripts/tests"""
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import gallery_serve  # noqa: E402


class TestServer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        root = Path(cls.tmp.name)
        (root / "slug").mkdir()
        (root / "slug" / "A-800.webp").write_bytes(b"RIFFxxxxWEBP")
        (root / "slug" / "A.meta.json").write_text('{"file": "A"}')
        cls.server = gallery_serve.make_server(root, port=0)
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.tmp.cleanup()

    def get(self, path):
        return urllib.request.urlopen(self.base + path, timeout=5)

    def test_webp_with_cors(self):
        with self.get("/slug/A-800.webp") as r:
            self.assertEqual(r.status, 200)
            self.assertEqual(r.headers["Content-Type"], "image/webp")
            self.assertEqual(r.headers["Access-Control-Allow-Origin"], "*")
            self.assertEqual(r.read(), b"RIFFxxxxWEBP")

    def test_json_type(self):
        with self.get("/slug/A.meta.json") as r:
            self.assertEqual(r.headers["Content-Type"], "application/json")

    def test_missing_and_listing_are_404(self):
        for path in ("/slug/nope.webp", "/slug/", "/"):
            with self.assertRaises(urllib.error.HTTPError) as cm:
                self.get(path)
            self.assertEqual(cm.exception.code, 404)

    def test_binds_localhost_by_default(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")

    def test_main_refuses_missing_dir(self):
        self.assertEqual(gallery_serve.main(["--dir", "/definitely/not/here"]), 1)


if __name__ == "__main__":
    unittest.main()

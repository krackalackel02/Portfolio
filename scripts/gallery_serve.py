#!/usr/bin/env python3
"""Serve .gallery-cache/ over HTTP for local previews (see README "See real photos locally").

Usage: gallery_serve.py [--dir DIR] [--host 127.0.0.1] [--port 4330]

Static files only, with `Access-Control-Allow-Origin: *` and image/webp, application/json and image/jpeg
content types. Binds to 127.0.0.1 by default so nothing is exposed beyond this machine.
"""
import argparse
import functools
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from socketserver import TCPServer

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DIR = ROOT / ".gallery-cache"
TYPES = {".webp": "image/webp", ".json": "application/json", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
         ".avif": "image/avif", ".png": "image/png"}


class GalleryHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, **TYPES}

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404, "Not found")
        return None

    def log_message(self, format, *args):
        if self.server.verbose:
            super().log_message(format, *args)


class GalleryServer(ThreadingHTTPServer):
    def server_bind(self):
        # HTTPServer.server_bind does a reverse DNS lookup (getfqdn), which can stall startup for
        # seconds on macOS. The name is only used in logs, so skip it.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


def make_server(directory, host="127.0.0.1", port=4330, verbose=False):
    handler = functools.partial(GalleryHandler, directory=str(directory))
    server = GalleryServer((host, port), handler)
    server.verbose = verbose
    return server


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dir", type=Path, default=DEFAULT_DIR, help="folder to serve (default: .gallery-cache)")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=4330)
    ap.add_argument("--verbose", action="store_true", help="log every request")
    args = ap.parse_args(argv)
    if not args.dir.is_dir():
        print(f"{args.dir} does not exist: run `npm run gallery:cache` first", file=sys.stderr)
        return 1
    server = make_server(args.dir, args.host, args.port, args.verbose)
    print(f"Serving {args.dir} at http://{args.host}:{server.server_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())

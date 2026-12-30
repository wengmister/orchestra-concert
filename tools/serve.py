"""Serve dist at http://localhost:8123 for a local preview.

    uv run tools/serve.py [port]
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import sys


class Handler(SimpleHTTPRequestHandler):
    extensions_map = SimpleHTTPRequestHandler.extensions_map | {".js": "text/javascript", ".wasm": "application/wasm"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    # Windows would otherwise let two servers share the port without a warning.
    allow_reuse_address = os.name != "nt"


def main(port=os.environ.get("PORT", 8123)):
    folder = Path(__file__).resolve().parents[1]/"dist"
    if not (folder/"index.html").is_file():
        sys.exit("Build the concert first with uv run tools/build.py")
    try:
        server = Server(("127.0.0.1", int(port)), partial(Handler, directory=folder))
    except OSError:
        sys.exit(f"Port {port} is in use. Stop the other server or pass another port.")
    print(f"http://localhost:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main(*sys.argv[1:])

"""Serve dist at http://localhost:8123 for a local preview."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Handler(SimpleHTTPRequestHandler):
    extensions_map = SimpleHTTPRequestHandler.extensions_map | {".js": "text/javascript", ".wasm": "application/wasm"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    folder = Path(__file__).resolve().parents[1]/"dist"
    print("http://localhost:8123")
    ThreadingHTTPServer(("127.0.0.1", 8123), partial(Handler, directory=folder)).serve_forever()

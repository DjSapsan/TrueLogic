"""Development server for dist/: python3 server/serve.py [port]"""

import sys
from contextlib import suppress
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).parent.parent.joinpath("dist").resolve()
TYPES = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".svg": "image/svg+xml",
}
HEADERS = {
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; "
    "worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-cache",
}


def files():
    """Only what is listed here can be served, so no request path can escape."""
    return {
        "/" + f.relative_to(ROOT).as_posix(): f
        for f in ROOT.rglob("*")
        if f.is_file() and f.resolve().is_relative_to(ROOT)
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "TrueLogic"
    sys_version = ""

    def do_GET(self):
        path = unquote(self.path.split("?")[0])
        file = files().get("/index.html" if path == "/" else path)
        if not file:
            return self.send_error(404)
        body = file.read_bytes()
        kind = TYPES.get(file.suffix)
        self.send_response(200)
        self.send_header("Content-Type", f"{kind}; charset=utf-8" if kind else "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command == "GET":
            self.wfile.write(body)

    do_HEAD = do_GET

    def end_headers(self):
        for header in HEADERS.items():
            self.send_header(*header)
        super().end_headers()


if not ROOT.is_dir():
    sys.exit("dist/ is missing, run: npm run build")
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
with suppress(KeyboardInterrupt), ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
    print(f"http://127.0.0.1:{server.server_port}/", flush=True)
    server.serve_forever()

"""Run the QB attachment fixture against a temporary helper; open the printed URL in WebKit."""
import argparse
import base64
import json
import sys
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

QB = Path(__file__).resolve().parents[1]
UW_FILES = {"background.js", "content.js", "qb_adapter.js", "note_search_transport.js", "daily_count.js"}
POSTS = {"/qb/reflection", "/qb/reflection-image"}


class FixtureHandler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        path = urlsplit(path).path
        if path in {"/tests/reflection_attach_dom_test.html", "/extension/content.js"}:
            return str(QB / path[1:])
        if path.startswith("/uw/") and path[4:] in UW_FILES:
            return str(self.server.uw / path[4:])
        return str(self.server.reflections / "missing-fixture-resource")

    def do_POST(self):
        path = urlsplit(self.path).path
        if path not in POSTS | {"/__check"}:
            self.send_error(404)
            return
        length = int(self.headers.get("Content-Length", "0"))
        if not 0 < length <= 1_000_000:
            self.send_error(400)
            return
        body = self.rfile.read(length)
        if path == "/__check":
            expected = json.loads(body)
            folder = self.server.reflections
            text = [json.loads(p.read_text())["record"]["reflection"] for p in (folder / "records").glob("*.json")]
            png = base64.b64decode(expected["png"].split(",", 1)[1], validate=True)
            saved = [p for p in (folder / "images").glob("*/*.png") if p.name == expected["name"]]
            ok = len(saved) == 1 and saved[0].read_bytes() == png and any(expected["name"] in t for t in text)
            self.send_response(200 if ok else 409)
            self.end_headers()
            return
        request = Request(self.server.helper_url + path, body, {"Content-Type": "application/json"})
        try:
            response = urlopen(request, timeout=5)
        except HTTPError as exc:
            response = exc
        with response:
            self.send_response(response.status)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(response.read())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--uw", type=Path, required=True, help="UW_supporter checkout")
    parser.add_argument("--helper", type=Path, required=True, help="OpenAI_local_helper checkout")
    args = parser.parse_args()
    sys.path.insert(0, str(args.helper.resolve() / "src"))

    from openai_local_helper.qb_reflections import QbReflections
    from openai_local_helper.server import HelperHTTPServer

    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp) / "reflections"
        state = SimpleNamespace(qb_reflections=QbReflections(folder), bearer_token=None, allowed_origins=set())
        with HelperHTTPServer(("127.0.0.1", 0), state) as helper, ThreadingHTTPServer(("127.0.0.1", 0), FixtureHandler) as server:
            server.uw = args.uw.resolve()
            server.reflections = folder
            server.helper_url = f"http://127.0.0.1:{helper.server_port}"
            threading.Thread(target=helper.serve_forever, daemon=True).start()
            print(f"http://127.0.0.1:{server.server_port}/tests/reflection_attach_dom_test.html?relay=1", flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
            finally:
                helper.shutdown()


if __name__ == "__main__":
    main()

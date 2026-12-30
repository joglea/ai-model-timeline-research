import json
import sqlite3
import tempfile
import threading
import time
import unittest
from contextlib import closing
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

import server
import share_cards


class ShareTests(unittest.TestCase):
    def test_selection_only(self):
        for request in (
            {"hash": "#models?ids=o3", "page": 0, "png": "abc"},
            {"hash": "#saved", "page": 0},
            {"hash": "#ranking?title=anything", "page": 0},
            {"hash": "#prices?model=o3%0A", "page": 0},
            {"hash": "#models?ids=o3&ids=o1", "page": 0},
            {"hash": "#models?ids=o3", "page": True},
            {"hash": "#ranking", "page": -1},
            {"hash": "https://example.org/", "page": 0},
        ):
            with self.subTest(request=request), self.assertRaises(ValueError):
                share_cards.validate(json.dumps(request))
        route = "#models?ids=o3%2Cgpt-4o&chart=price&pick=o3%3A0%3Adaily&pick=gpt-4o%3A0%3Adaily"
        self.assertEqual(share_cards.validate(json.dumps({"hash": route, "page": 0})), (route, 0))

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        for attr, name in (("CARDS", "shares.db"), ("DATABASE", "test.db")):
            change = patch.object(server, attr, Path(temp.name) / name)
            change.start()
            self.addCleanup(change.stop)

    def start_http(self):
        class QuietHandler(server.Handler):
            def log_message(self, *args):
                pass
        httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        self.port = httpd.server_port
        thread = threading.Thread(target=httpd.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        thread.start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(httpd.shutdown)

    def request(self, path, body=None, origin=share_cards.SITE, mime="application/json", method=None):
        with closing(HTTPConnection("127.0.0.1", self.port, timeout=20)) as conn:
            conn.request(method or ("POST" if body else "GET"), path, body,
                         {"Origin": origin, "Content-Type": mime})
            res = conn.getresponse()
            return res.status, res.headers, res.read()

    def test_only_bounded_json_from_app(self):
        self.start_http()
        body = b'{"hash":"#ranking","page":0}'
        self.assertEqual(self.request("/api/share", body, origin="https://example.org")[0], 403)
        self.assertEqual(self.request("/api/share", body, mime="image/png")[0], 415)
        self.assertEqual(self.request("/api/share", b"x" * (share_cards.MAX_REQUEST + 1))[0], 413)
        self.assertEqual(self.request("/api/share", b"{}")[0], 400)
        self.assertEqual(self.request("/api/share", b"{")[0], 400)
        self.assertFalse(server.CARDS.exists())

    def test_public_preview_and_expiry(self):
        server.initialize()
        self.start_http()
        self.assertFalse(server.public_snapshot()["local"])
        self.assertEqual(server.public_snapshot()["saved"], [])
        body = b'{"hash":"#models?ids=o3%2Cgpt-4o&currency=USD","page":0}'
        status, _, raw = self.request("/api/share", body)
        self.assertEqual(status, 200)
        url = json.loads(raw)["url"]
        self.assertTrue(url.startswith(share_cards.SITE + "/share/"))
        path = url.removeprefix(share_cards.SITE)
        with patch.object(server, "public_snapshot", side_effect=AssertionError("expected cached render")):
            self.assertEqual(self.request("/api/share", body)[2], raw)
        status, _, html = self.request(path)
        self.assertEqual(status, 200)
        self.assertIn(b"summary_large_image", html)
        self.assertIn((url+".png").encode(), html)
        self.assertIn(b"@xxxiT_Tixxx", html)
        self.assertIn(b'#models?ids=o3%2Cgpt-4o&amp;currency=USD', html)
        status, _, direct = self.request(path+"?open=1")
        self.assertEqual(status, 200)
        self.assertIn(b'content="0;url=/#models?ids=o3%2Cgpt-4o&amp;currency=USD"', direct)
        status, headers, png = self.request(path+".png")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "image/png")
        self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"))
        status, headers, data = self.request(path+".png", method="HEAD")
        self.assertEqual((status, int(headers["Content-Length"]), data), (200, len(png), b""))
        with closing(sqlite3.connect(server.CARDS)) as conn, conn:
            conn.execute("UPDATE cards SET created=?", (int(time.time())-share_cards.LIFETIME-1,))
        self.assertEqual(self.request(path)[0], 404)
        self.assertEqual(self.request(path+".png")[0], 404)
        self.assertEqual(self.request(path+"?open=1")[0], 404)


if __name__ == "__main__":
    unittest.main()

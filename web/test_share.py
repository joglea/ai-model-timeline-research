import json
import sqlite3
import tempfile
import threading
import unittest
from contextlib import closing
from datetime import date, timedelta
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

import server
import share_cards
import share_records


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
        self.assertEqual(share_cards.validate(json.dumps({"hash": route, "page": 0})),
                         (route.replace("ids=o3%2Cgpt-4o&chart=price", "chart=price&ids=o3%2Cgpt-4o"), 0))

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

    def request(self, path, body=None, origin=share_cards.SITE, mime="application/json", method=None, headers=None):
        with closing(HTTPConnection("127.0.0.1", self.port, timeout=20)) as conn:
            conn.request(method or ("POST" if body else "GET"), path, body,
                         {"Origin": origin, "Content-Type": mime, **(headers or {})})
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

    def test_browser_scopes_and_scan_counters(self):
        server.initialize()
        self.start_http()
        shared = b'{"hash":"#models?ids=o3%2Cgpt-4o&currency=USD","page":0}'
        public = {"Host": "modellog.xai-router.com", "Cf-Connecting-Ip": "192.0.2.13"}
        def save(headers):
            status, response, data = self.request("/api/share", shared, headers=headers)
            self.assertEqual(status, 200)
            token = response["Set-Cookie"]
            self.assertIn("HttpOnly", token)
            self.assertIn("Secure", token)
            return json.loads(data)["url"].removeprefix(share_cards.SITE), dict(public, Cookie=token.split(";")[0])
        def listing(headers):
            status, _, data = self.request("/api/share-records", headers=headers)
            self.assertEqual(status, 200)
            return json.loads(data)
        one, browser1 = save(public)
        two, browser2 = save(public)
        self.assertNotEqual(one, two)
        self.assertEqual(save(browser1)[0], one)
        self.assertEqual(listing(public)["items"], [])
        self.assertEqual(listing({"X-Forwarded-For":"127.0.0.1"})["items"], [])
        self.assertEqual(listing({"Cookie":"__Host-ml-records=local", **public})["items"], [])
        self.assertEqual(listing(browser1)["total"], 1)
        self.assertEqual(listing(browser2)["total"], 1)
        self.assertEqual(listing({})["total"], 2)
        self.assertTrue(listing({})["local"])
        self.assertFalse(listing(browser1)["local"])
        self.assertEqual(self.request("/api/share-records?owner=local",headers=public)[0], 400)
        self.request(one+".png")
        self.request(one+"?preview=1")
        self.request(one,method="HEAD")
        self.request(one+"?qr=1",headers={"User-Agent":"Twitterbot/1.0"})
        self.request(one,headers={"Sec-Purpose":"prefetch"})
        self.assertEqual(listing(browser1)["visits"], 0)
        self.request(one)
        self.request(one+"?qr=1")
        self.request(one+"?qr=1")
        row = listing(browser1)["items"][0]
        self.assertEqual((row["id"],row["visits"],row["scans"]),(one.split("/")[-1],3,2))
        self.assertNotIn("owner", row)
        self.assertNotIn("route", row)
        self.assertEqual(listing(browser2)["visits"], 0)
        self.assertEqual(listing({})["scans"], 2)
        self.assertEqual(listing(browser1)["traffic"]["points"][-1]["scans"], 2)
        self.assertEqual(listing(browser2)["traffic"]["visits"], 0)
        self.assertEqual(listing(public)["traffic"]["points"], [])
        by_id = self.request("/api/share-records?id="+one.split("/")[-1],headers=browser2)
        self.assertEqual(json.loads(by_id[2])["traffic"]["points"], [])

    @patch.object(share_records, "today", return_value=date(2028,3,1))
    def test_traffic_windows_sort_and_filters(self, clock):
        start = date(2027,11,1)
        a,b,c = ("a"*16,"b"*16,"c"*16)
        with closing(sqlite3.connect(server.CARDS)) as conn:
            share_records.setup(conn)
            with conn:
                conn.execute("UPDATE share_tracking SET since=?", (start.isoformat(),))
                for n, key in enumerate([a,b,c]+[str(i).zfill(16) for i in range(10)]):
                    created = share_records.midnight(start.isoformat()) + n
                    conn.execute("INSERT INTO cards VALUES(?,?,?,?,?,?,?)",(key,created,'#ranking',0,"row"+str(n),"",b"png"))
                    conn.execute("INSERT INTO share_records VALUES(?,?,?,?,?,?)",
                                 (key,created,"cost" if key==b else "ranking","mine",0,None if key==c else 0))
            def opened(key, day, visits, qr):
                clock.return_value=date.fromisoformat(day)
                for i in range(visits):
                    share_records.count_open(conn,key,i<qr)
            opened(a,"2028-01-01",11,7)
            opened(a,"2028-02-23",3,2)
            opened(a,"2028-02-24",1,1)
            opened(b,"2028-02-29",4,0)
            opened(c,"2028-03-01",2,2)  # old images cannot attribute scans
            clock.return_value=date(2028,3,1)
        def get(params):
            return share_records.listing(server.CARDS,params,"mine")
        current=get("period=7&sort=visits")
        self.assertEqual(current["pages"],2)
        self.assertEqual(current["total"],13)
        self.assertEqual(current["items"][0]["id"],b)
        self.assertEqual(current["items"][0]["periodVisits"],4)
        self.assertEqual(current["items"][1]["id"],c)
        self.assertIsNone(current["items"][1]["periodScans"])
        self.assertEqual(current["visits"],21)
        trend=current["traffic"]
        self.assertEqual((trend["start"],trend["end"]),("2028-02-24","2028-03-01"))
        self.assertEqual([p["visits"] for p in trend["points"]],[1,0,0,0,0,4,2])
        self.assertEqual((trend["visits"],trend["scans"]),(7,1))
        self.assertEqual(get("period=7&page=2&sort=scans")["traffic"],trend)
        self.assertEqual(get("sort=scans")["items"][0]["id"],a)
        self.assertEqual(get("sort=scans&dir=asc&page=2")["items"][-1]["id"],c)
        self.assertEqual(get("sort=totalVisits")["items"][0]["id"],a)
        self.assertEqual(get("sort=totalScans&dir=asc&page=2")["items"][-1]["id"],c)
        self.assertEqual(get("period=30")["traffic"]["visits"],10)
        self.assertEqual(len(get("period=90")["traffic"]["points"]),90)
        self.assertEqual(get("period=90")["traffic"]["visits"],21)
        self.assertEqual(get("period=7&type=ranking")["traffic"]["visits"],3)
        self.assertEqual(get("period=7&q=row0")["traffic"]["scans"],1)
        self.assertEqual(get("period=7&id="+b)["traffic"]["visits"],4)
        self.assertEqual(get("from=2028-01-01&period=90")["traffic"]["points"],[])
        day=get("period=custom&start=2028-02-29&end=2028-02-29")
        self.assertEqual(day["traffic"]["points"],[dict(day="2028-02-29",visits=4,scans=0)])
        self.assertEqual(get("period=custom&start=2027-10-29&end=2027-11-02")["traffic"]["points"][0]["day"],"2027-11-01")
        early=get("period=custom&start=2027-10-01&end=2027-10-10")
        self.assertIsNone(early["traffic"]["visits"])
        self.assertIsNone(early["items"][0]["periodVisits"])
        for params in ("period=8","period=custom","period=custom&start=2028-02-30&end=2028-03-01",
                       "period=custom&start=2028-03-01&end=2028-03-02",
                       "period=custom&start=2028-03-01&end=2028-02-28","sort=bad","dir=bad","id=bad"):
            with self.subTest(params=params), self.assertRaises(ValueError):
                get(params)

    def test_upgrade_and_atomic_daily_writes(self):
        key="m"*16
        with closing(sqlite3.connect(server.CARDS)) as conn:
            share_records.setup(conn)
            with conn:
                conn.executescript("DROP TABLE share_daily; DROP TABLE share_tracking; PRAGMA user_version=1;")
                conn.execute("INSERT INTO share_records VALUES(?,?,?,?,?,?)",(key,0,"price","mine",5,2))
            share_records.setup(conn)
            share_records.setup(conn)
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM share_daily").fetchone()[0],0)
            self.assertEqual(conn.execute("SELECT visits,scans FROM share_records").fetchone(),(5,2))
            conn.execute("CREATE TRIGGER reject BEFORE INSERT ON share_daily BEGIN SELECT RAISE(ABORT,'fail'); END;")
            with self.assertRaises(sqlite3.DatabaseError):
                share_records.count_open(conn,key,True)
            self.assertEqual(conn.execute("SELECT visits,scans FROM share_records").fetchone(),(5,2))
            conn.execute("DROP TRIGGER reject")
            share_records.count_open(conn,key,True)
            self.assertEqual(conn.execute("SELECT visits,scans FROM share_daily").fetchone(),(1,1))
            self.assertEqual(conn.execute("SELECT visits,scans FROM share_records").fetchone(),(6,3))

    def test_filters_and_legacy_metadata(self):
        self.start_http()
        start = share_records.midnight("2026-03-01")
        self.assertEqual(start % 86400, 16 * 3600)
        with closing(sqlite3.connect(server.CARDS)) as conn, conn:
            conn.execute("CREATE TABLE cards(id TEXT PRIMARY KEY, created INTEGER, route TEXT, page INTEGER,"
                         "title TEXT, summary TEXT, png BLOB)")
            for i,route in enumerate(["#models?ids=o3","#models?ids=o3&chart=drop","#models?ids=o3&chart=cost",
                                      "#ranking","#prices?model=o3"]+["#ranking"]*9):
                when = [start-1,start,start+86399,start+86400][min(i,3)]
                conn.execute("INSERT INTO cards VALUES(?,?,?,0,?,?,?)",
                             (str(i).zfill(16),when,route,'View'+str(i),'summary',b'old'))
        def get(q):
            status, _, body = self.request("/api/share-records?"+q)
            self.assertEqual(status,200)
            return json.loads(body)
        self.assertEqual(get("")["total"],14)
        self.assertEqual(len(get("page=2")["items"]),5)
        self.assertEqual(get("type=ranking")["total"],10)
        self.assertEqual(get("q=view2")["total"],1)
        day = "from=2026-03-01&to=2026-03-01"
        filtered = get(day)
        self.assertEqual([r["kind"] for r in filtered["items"]],["cost","price"])
        self.assertIsNone(filtered["items"][0]["scans"])
        self.assertIsNone(filtered["scans"])
        self.assertEqual(get(day+"&type=cost")["total"],1)
        self.assertEqual(get(day+"&type=ranking")["total"],0)
        for q in ("type=other","from=bad","from=2026-12-01&to=2025-01-01","page=-1","page=1&page=2"):
            self.assertEqual(self.request("/api/share-records?"+q)[0],400)
        self.request("/s/"+"0"*16+"?qr=1")
        self.assertEqual(get("type=comparison")["items"][0]["visits"],1)
        self.assertIsNone(get("type=comparison")["items"][0]["scans"])

    def test_permanent_share(self):
        server.initialize()
        self.start_http()
        self.assertFalse(server.public_snapshot()["local"])
        self.assertEqual(server.public_snapshot()["saved"], [])
        body = b'{"hash":"#models?ids=o3%2Cgpt-4o&currency=USD","page":0}'
        status, _, raw = self.request("/api/share", body)
        self.assertEqual(status, 200)
        url = json.loads(raw)["url"]
        self.assertTrue(url.startswith(share_cards.SITE + "/s/"))
        path = url.removeprefix(share_cards.SITE)
        self.assertRegex(path, r"^/s/[A-Za-z0-9_-]{16}$")
        with patch.object(server, "public_snapshot", side_effect=AssertionError("expected cached render")):
            reordered = b'{"hash":"#models?currency=USD&ids=o3,gpt-4o","page":0}'
            self.assertEqual(self.request("/api/share", reordered)[2], raw)
        status, _, html = self.request(path)
        self.assertEqual(status, 200)
        self.assertIn(b"summary_large_image", html)
        self.assertIn((url+".png").encode(), html)
        self.assertIn(b"@xxxiT_Tixxx", html)
        self.assertIn(b'#models?currency=USD&amp;ids=o3%2Cgpt-4o', html)
        self.assertIn(b'location.replace', html)
        self.assertNotIn(b'location.replace', self.request(path+"?preview=1")[2])
        status, headers, png = self.request(path+".png")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "image/png")
        self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"))
        status, headers, data = self.request(path+".png", method="HEAD")
        self.assertEqual((status, int(headers["Content-Length"]), data), (200, len(png), b""))
        with closing(sqlite3.connect(server.CARDS)) as conn, conn:
            conn.execute("UPDATE cards SET created=1")
        # A new write or a repeat share must never remove or overwrite an old row.
        self.assertEqual(self.request("/api/share", body)[2], raw)
        self.assertEqual(self.request("/api/share", body.replace(b'USD', b'CNY'))[0], 200)
        with closing(sqlite3.connect(server.CARDS)) as conn:
            self.assertEqual(conn.execute("SELECT COUNT(*),min(created) FROM cards").fetchone(), (2,1))
        with patch.object(server, "public_snapshot", side_effect=AssertionError("must read saved record")):
            self.assertEqual(self.request(path)[2], html)
            self.assertEqual(self.request(path+".png")[2], png)
        self.assertEqual(self.request("/s/"+"a"*16)[0], 404)
        self.assertEqual(self.request("/s/"+"a"*15)[0], 404)

    def test_preexisting_links_and_backups(self):
        import collect
        server.initialize()
        self.start_http()
        key = "a"*32
        path = "/share/"+key
        with closing(sqlite3.connect(server.CARDS)) as conn, conn:
            conn.execute("CREATE TABLE cards(id TEXT PRIMARY KEY, created INTEGER, route TEXT, page INTEGER,"
                         "title TEXT, summary TEXT, png BLOB)")
            conn.execute("INSERT INTO cards VALUES(?,1,'#prices?model=o3',0,'o3','history',?)",(key,b'old image'))
        self.assertEqual(self.request("/api/share", b'{"hash":"#prices?model=o3","page":0}')[0], 200)
        self.assertIn(b"summary_large_image", self.request(path)[2])
        self.assertIn(b"0;url=/#prices?model=o3", self.request(path+"?open=1")[2])
        self.assertEqual(self.request(path+".png")[2], b"old image")
        with patch.object(collect,"BACKUPS",server.CARDS.parent/"backup"):
            collect.backup()
            backup, = (collect.BACKUPS/"shares").glob("*.sqlite3")
            self.assertEqual(share_cards.read(backup,key,True), b"old image")


if __name__ == "__main__":
    unittest.main()

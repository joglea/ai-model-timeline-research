"""Local ModelLog server. Python 3.10+, standard library only."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from hashlib import sha256
from urllib.parse import parse_qs
import secrets
from pathlib import Path
import argparse
import json
import gzip
import re
import sqlite3
import webbrowser
import exchange
import price_log
import price_archive
import share_cards
import share_records
import subprocess

ROOT = Path(__file__).resolve().parent
DATABASE = ROOT / "models.sqlite3"
PUBLIC = ROOT / "public"
CARDS = ROOT / "share-cards.sqlite3"


@contextmanager
def connect():
    db = sqlite3.connect(DATABASE, timeout=20)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    try:
        with db:
            yield db
    finally:
        db.close()


def initialize():
    with connect() as db:
        if not db.execute("SELECT 1 FROM sqlite_schema WHERE type='table'").fetchone():
            db.executescript((ROOT / "catalog.sql").read_text(encoding="utf-8"))
        exchange.setup(db)
        db.execute("BEGIN IMMEDIATE")
        price_log.setup(db)
        price_archive.setup(db)


def price_history():
    with connect() as db:
        return price_log.export(db)


def archive():
    with connect() as db:
        return price_archive.export(db)


def catalog(local=True,details=True):
    with connect() as db:
        db.execute("BEGIN")
        def rows(sql):
            return [dict(r) for r in db.execute(sql)]
        vendors = rows("SELECT * FROM vendors ORDER BY position")
        models = {m["id"]: dict(m, events=[]) for m in rows("SELECT * FROM models ORDER BY rowid")}
        if details:
            price_archive.annotate(db, models)
        spec_report = None
        if details and db.execute("SELECT 1 FROM sqlite_schema WHERE name='model_specs'").fetchone():
            for s in rows("SELECT * FROM model_specs"):
                m = models[s.pop("model_id")]
                s['evidence'] = json.loads(s['evidence'])
                for field in ('api_price','historical_price'):
                    if s.get(field):
                        s[field] = json.loads(s[field])
                for field in ('context_len','max_output'):
                    m[field] = s[field] or m[field]
                m['spec'] = s
            if db.execute("SELECT 1 FROM sqlite_schema WHERE name='spec_log'").fetchone():
                spec_report = dict(db.execute("""SELECT max(checked_at) checked,
                   count(*) total, sum(status='ok') passed FROM spec_log
                   WHERE id IN (SELECT max(id) FROM spec_log GROUP BY source)""").fetchone())
        events = {e["id"]: dict(e, sources=[]) for e in rows("SELECT * FROM events ORDER BY date,id")}
        for event in events.values():
            models[event["model_id"]]["events"].append(event)
        for link in rows("SELECT * FROM evidence ORDER BY source_id"):
            events[link["event_id"]]["sources"].append(link["source_id"])
        sources = {s["id"]: s for s in rows("SELECT * FROM sources")}
        saved = [r[0] for r in db.execute("SELECT model_id FROM bookmarks ORDER BY saved_at DESC")] if local else []
        if db.execute("SELECT 1 FROM sqlite_schema WHERE name='collection_log'").fetchone():
            latest=rows("""SELECT source,status,finished_at FROM collection_log
                           WHERE id IN (SELECT MAX(id) FROM collection_log GROUP BY source)
                           AND source NOT IN ('seed24','seed25')""")
        else:
            latest=[]
        return dict(models=list(models.values()), vendors=vendors, sources=sources, saved=saved, exchange=exchange.latest(db),
                    local=local, reports=latest, spec_report=spec_report, checked=max(s["verified_on"] for s in sources.values()))


def public_snapshot():
    data = catalog(False)
    data['priceHistory'] = price_history()
    data['priceArchive'] = archive()
    return data


def webpage(snapshot=False):
    markup = (PUBLIC / "index.html").read_text(encoding="utf-8")
    for filename in ["symbols.svg", "style.css", "app.js", "font.css"]:
        content = (PUBLIC / filename).read_text(encoding="utf-8")
        if filename == "app.js":
            content = "\n".join((PUBLIC / module).read_text(encoding="utf-8")
                                for module in ("catalog.js", "prices.js", "cost.js", "compare.js", "list.js", "history.js", "trends.js", "ranking.js", "share-card.js", "share.js", "records.js")) + "\n" + content
        elif filename == "style.css":
            content += "\n" + "\n".join((PUBLIC / module).read_text(encoding="utf-8")
                                       for module in ("compare.css", "list.css", "prices.css", "cost.css", "history.css", "trends.css", "ranking.css", "share.css", "records.css"))
        markup = markup.replace("{{"+filename+"}}", content)
    payload = "null"
    if snapshot:
        data = public_snapshot()
        payload = json.dumps(data, ensure_ascii=False).replace("<", r"\u003c")
    return markup.replace("{{data}}", payload)


class Handler(BaseHTTPRequestHandler):
    def is_local(self):
        # Never expose the owner's bookmarks to a reverse proxy.
        host=self.headers.get("Host","").lower()
        return (host in {f"127.0.0.1:{self.server.server_port}",f"localhost:{self.server.server_port}"}
                and not any(k.lower().startswith(("cf-","x-forwarded-","forwarded","x-real-ip")) for k in self.headers))

    def share_cookie(self):
        match = re.search(r"(?:^|;\s*)__Host-ml-records=([A-Za-z0-9_-]{43})(?:;|$)", self.headers.get("Cookie",""))
        return match[1] if match else ""

    def respond(self, body, mime, status=200, share_cookie=""):
        image = mime == "image/png"
        binary = body if image else body.encode("utf-8")
        self.send_response(status)
        if not image and "gzip" in self.headers.get("Accept-Encoding","") and len(binary)>2048:
            binary=gzip.compress(binary,compresslevel=4)
            self.send_header("Content-Encoding","gzip")
        if share_cookie:
            self.send_header("Set-Cookie", f"__Host-ml-records={share_cookie}; Path=/; Max-Age=34560000; "
                             "HttpOnly; Secure; SameSite=Lax")
        self.send_header("Vary","Accept-Encoding")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("X-Frame-Options","DENY")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Content-Type", mime if image else mime + "; charset=utf-8")
        self.send_header("Cache-Control", "public, max-age=86400, immutable" if image else "no-store")
        self.send_header("Content-Length", str(len(binary)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(binary)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path in ("/", "/index.html"):
            self.respond(webpage(), "text/html")
        elif match := re.fullmatch(r"/(?:s/([A-Za-z0-9_-]{16})|share/([0-9a-f]{32}))(\.png)?", path):
            image = bool(match[3])
            params = parse_qs(query)
            card = share_cards.read(CARDS, match[1] or match[2], image,
                                    open_view=params.get("open")==["1"],
                                    preview=params.get("preview")==["1"],
                                    visit=self.command=="GET" and share_records.navigation(self.headers),
                                    qr=params.get("qr")==["1"])
            if card is None:
                return self.send_error(404)
            self.respond(card, "image/png" if image else "text/html")
        elif path == "/api/share-records":
            # Only an unproxied loopback request can list other people's shares.
            token = self.share_cookie()
            owner = None if self.is_local() else (sha256(token.encode()).hexdigest() if token else "")
            try:
                records = share_records.listing(CARDS, query, owner)
            except ValueError:
                return self.send_error(400)
            except sqlite3.Error:
                return self.send_error(503)
            self.respond(json.dumps(records,ensure_ascii=False),"application/json")
        elif path == "/healthz":
            with connect() as db:
                data = dict(db.execute("""SELECT (SELECT count(*) FROM vendors) vendors,
                    (SELECT count(*) FROM models) models,(SELECT count(*) FROM events) events""").fetchone())
            self.respond(json.dumps(data),"application/json")
        elif path == "/api/catalog":
            self.respond(json.dumps(catalog(self.is_local()), ensure_ascii=False), "application/json")
        elif path == "/api/price-history":
            self.respond(json.dumps(price_history(), ensure_ascii=False, separators=(',', ':')), "application/json")
        elif path == "/api/price-archive":
            self.respond(json.dumps(archive(), ensure_ascii=False, separators=(',', ':')), "application/json")
        elif path == "/api/exchange":
            with connect() as db:
                rate = exchange.latest(db)
            self.respond(json.dumps(rate), "application/json")
        elif path == "/licenses":
            self.respond((PUBLIC / "LICENSES.txt").read_text(encoding="utf-8"),"text/plain")
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path != "/api/share":
            return self.send_error(404)
        origin = self.headers.get("Origin")
        if origin != share_cards.SITE and not (self.is_local() and origin == "http://" + self.headers["Host"]):
            return self.send_error(403)
        if self.headers.get_content_type() != "application/json":
            return self.send_error(415)
        size = self.headers.get("Content-Length","")
        if not re.fullmatch(r"\d{1,5}",size) or not 0 < int(size) <= share_cards.MAX_REQUEST:
            return self.send_error(413)
        try:
            self.connection.settimeout(20)
            token = "" if self.is_local() else (self.share_cookie() or secrets.token_urlsafe(32))
            owner = sha256(token.encode()).hexdigest() if token else "local"
            key = share_cards.create(CARDS, self.rfile.read(int(size)), public_snapshot, owner)
        except share_cards.Busy:
            return self.send_error(429)
        except (ValueError, RecursionError):
            return self.send_error(400)
        except (OSError, RuntimeError, subprocess.SubprocessError, sqlite3.Error):
            return self.send_error(503)
        self.respond(json.dumps({"url":share_cards.SITE+"/s/"+key}),"application/json",share_cookie=token)

    def change_bookmark(self):
        match = re.fullmatch(r"/api/bookmarks/([a-zA-Z0-9-]+)", self.path)
        if not match:
            return self.send_error(404)
        if not self.is_local() or self.headers.get("Origin") != "http://" + self.headers.get("Host", ""):
            return self.send_error(403)
        model = match.groups()
        with connect() as db:
            if not db.execute("SELECT id FROM models WHERE id=?", model).fetchone():
                return self.send_error(404)
            db.execute("INSERT OR IGNORE INTO bookmarks(model_id) VALUES(?)" if self.command=="PUT"
                       else "DELETE FROM bookmarks WHERE model_id=?", model)
        self.respond("{}", "application/json")

    do_PUT = do_DELETE = change_bookmark


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8751)
    parser.add_argument("--open", action="store_true")
    parser.add_argument("--export", action="store_true", help="Write a self-contained offline snapshot")
    args = parser.parse_args()
    initialize()
    if args.export:
        (ROOT / "ModelLog.html").write_text(webpage(True), encoding="utf-8")
    else:
        with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
            url = f"http://127.0.0.1:{args.port}/"
            print(url, flush=True)
            if args.open:
                webbrowser.open(url)
            server.serve_forever()

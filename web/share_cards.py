"""Permanent share records. The route and image page are the saved configuration.
Existing /share links use the original rows unchanged, including their original PNGs.
"""
from collections import deque
from contextlib import closing
from html import escape
from pathlib import Path
import json
import re
import shutil
import sqlite3
import share_records
import subprocess
import threading
import time
from urllib.parse import parse_qsl, urlencode

SITE = "https://modellog.xai-router.com"
SHORT_KEY = re.compile(r"[A-Za-z0-9_-]{16}")
MAX_REQUEST = 65536
slots = threading.BoundedSemaphore(2)
recent = deque()
limit_lock = threading.Lock()


class Busy(Exception):
    pass


def validate(body):
    payload = json.loads(body)
    if not isinstance(payload, dict) or set(payload) != {"hash", "page"}:
        raise ValueError("invalid selection")
    route, page = payload["hash"], payload["page"]
    if type(page) is not int or not 0 <= page <= 300 or not isinstance(route, str):
        raise ValueError("invalid page")
    if not re.fullmatch(r"#[a-z]+(?:\?[A-Za-z0-9%&=_~.,:+*-]+)?", route):
        raise ValueError("invalid route")
    view, _, query = route[1:].partition("?")
    fields = {
        "models": "ids chart mode order diff metric period unit source cycle hide pick by from to",
        "ranking": "metric period from to full category vendor source cycle show sort by native q page",
        "prices": "metric model tier lane period vendor source status q",
    }
    if view not in fields:
        raise ValueError("invalid view")
    allowed = set((fields[view]+" in out hit calls currency").split())
    params = {}
    pairs = parse_qsl(query, keep_blank_values=True, max_num_fields=800, errors="strict")
    for k, v in pairs:
        if k not in allowed or (k != 'pick' and k in params):
            raise ValueError("invalid parameter")
        if len(v) > (MAX_REQUEST if k in ("ids","hide") else 180) or any(ord(c)<32 for c in v):
            raise ValueError("invalid parameter")
        params[k] = v
    if view == "models" and not re.fullmatch(r"[A-Za-z0-9._-]+(?:,[A-Za-z0-9._-]+)*",params.get("ids","")):
        raise ValueError("missing models")
    if view == "prices" and not params.get("model"):
        raise ValueError("missing model")
    # Stable ordering preserves repeated tariff choices and the user's model order.
    query = urlencode(sorted(pairs, key=lambda item: item[0]))
    return "#"+view+("?"+query if query else ""), page


def create(path, body, snapshot, owner="local"):
    route, page = validate(body)
    if not slots.acquire(blocking=False):
        raise Busy()
    try:
        now = int(time.time())
        with closing(sqlite3.connect(path, timeout=10)) as conn:
            share_records.setup(conn)
            # The brief render cache avoids duplicate work. It never limits a link's lifetime.
            hit = conn.execute("""SELECT c.id FROM cards c JOIN share_records r ON c.id=r.card_id
                                  WHERE c.route=? AND c.page=? AND r.owner=? AND c.created>?
                                  ORDER BY c.created DESC LIMIT 1""",
                               (route, page, owner, now-300)).fetchone()
            if hit:
                return hit[0]
            with limit_lock:
                while recent and recent[0] < now-60:
                    recent.popleft()
                if len(recent) >= 60:
                    raise Busy()
                recent.append(now)
            # Stop accepting new images before disk exhaustion. Never evict a published share.
            if shutil.disk_usage(path.parent).free < 1024**3 + path.stat().st_size:
                raise Busy()
            # Only load trusted local JS. Request data is sent as JSON, never as code.
            raw = json.dumps(dict(hash=route, page=page, owner=owner, snapshot=snapshot()), ensure_ascii=False).encode()
            result = subprocess.run(["node", "render-card.cjs"], cwd=Path(__file__).resolve().parent, input=raw, capture_output=True,
                                    timeout=15, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            if result.returncode:
                if b'MODULE_NOT_FOUND' in result.stderr:
                    raise RuntimeError("card renderer unavailable")
                raise ValueError("card rendering failed")
            meta, _, png = result.stdout.partition(b'\n')
            if not png.startswith(b'\x89PNG\r\n\x1a\n') or len(png)>4_000_000:
                raise ValueError("invalid PNG")
            info = json.loads(meta)
            key = info["shortKey"]
            if not SHORT_KEY.fullmatch(key):
                raise RuntimeError("invalid short code")
            # The renderer maps the exported rank rows to the correct interactive page.
            route, _ = validate(json.dumps({"hash": info["route"], "page": page}))
            with conn:
                conn.execute("""INSERT INTO cards(id,created,route,page,title,summary,png)
                                VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING""",
                             (key,now,route,page,info["title"],info["description"],png))
                conn.execute("""INSERT INTO share_records(card_id,created,kind,owner,scans)
                                VALUES(?,?,?,?,0) ON CONFLICT(card_id) DO NOTHING""",
                             (key,now,share_records.kind(route),owner))
                saved = conn.execute("""SELECT c.route,c.page,r.owner FROM cards c
                                        JOIN share_records r ON r.card_id=c.id WHERE c.id=?""", (key,)).fetchone()
                if saved != (route,page,owner):
                    raise RuntimeError("short code already assigned")
            return key
    finally:
        slots.release()


def read(path, key, image, open_view=False, preview=False, visit=False, qr=False):
    if not path.exists():
        return None
    with closing(sqlite3.connect(path, timeout=5)) as conn:
        cols = "png" if image else "title,summary,route"
        row = conn.execute(f"SELECT {cols} FROM cards WHERE id=?", (key,)).fetchone()
        if row and visit and not image and not preview:
            try:
                conn.execute("PRAGMA busy_timeout=750")
                share_records.count_open(conn, key, qr)
            except sqlite3.Error:
                # A busy, read-only or full disk must not take a permanent URL offline.
                pass
    if not row:
        return None
    if image:
        return row[0]
    title, summary, route = map(lambda s: escape(s, quote=True), row)
    if open_view:
        # Route is a validated same-site fragment. A large selection need not fit in an HTTP header.
        return (f'<!doctype html><html lang="zh-CN"><meta charset="utf-8">'
                f'<meta http-equiv="refresh" content="0;url=/{route}">'
                f'<title>{title} · ModelLog</title><a href="/{route}">打开交互页面</a></html>')
    short = bool(SHORT_KEY.fullmatch(key))
    url = SITE+("/s/" if short else "/share/")+key
    # Link preview crawlers see the metadata. Browsers restore the interactive view.
    # Use the already escaped anchor instead of interpolating the route into JavaScript.
    redirect = ('<script>location.replace(document.querySelector("a.go").href)</script>'
                if short and not preview else '')
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · ModelLog</title><meta name="robots" content="noindex">
<meta property="og:type" content="website"><meta property="og:site_name" content="ModelLog">
<meta property="og:title" content="{title} · ModelLog"><meta property="og:description" content="{summary}">
<meta property="og:url" content="{url}"><meta property="og:image" content="{url}.png">
<meta property="og:image:width" content="1600"><meta property="og:image:height" content="800">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@xxxiT_Tixxx">
<meta name="twitter:title" content="{title} · ModelLog"><meta name="twitter:description" content="{summary}">
<meta name="twitter:image" content="{url}.png"><meta name="twitter:image:alt" content="{title}，{summary}">
<style>body{{background:#f4f7fc;color:#182641;font:16px system-ui;margin:6vh auto;padding:0 4vw;max-width:1100px}}
img{{width:100%;border-radius:14px;box-shadow:0 8px 35px #0e254814}}a{{color:#2552ca;text-decoration:none}}
footer{{display:flex;align-items:center;gap:22px;flex-wrap:wrap;margin-top:24px}}
.go{{background:#2c61f6;color:white;padding:12px 20px;border-radius:10px}}</style></head>
<body><main><a href="/{route}"><img src="{url}.png" alt="{title}，{summary}"></a></main>
<footer><a class="go" href="/{route}">打开交互页面</a><a href="{url}.png" download="ModelLog.png">下载 PNG</a>
<a href="https://x.com/xxxiT_Tixxx">@xxxiT_Tixxx</a></footer>{redirect}</body></html>"""

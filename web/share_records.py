"""Share library and aggregate counters. Never store visitor addresses or activity logs."""
from contextlib import closing
from datetime import datetime, timezone, timedelta
import re
import sqlite3
from urllib.parse import parse_qsl

TYPES = ("comparison", "price", "cost", "ranking", "history")
CHINA = timezone(timedelta(hours=8))
PAGE_SIZE = 9


def kind(route):
    view, _, query = route.partition("?")
    if view == "#ranking":
        return "ranking"
    if view == "#prices":
        return "history"
    chart = dict(parse_qsl(query)).get("chart")
    return ("cost" if chart == "cost" else "price") if chart else "comparison"


def setup(conn):
    """Backfill only metadata. Old PNGs and URLs remain byte-for-byte unchanged."""
    if conn.execute("PRAGMA user_version").fetchone()[0] >= 1:
        return
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        if conn.execute("PRAGMA user_version").fetchone()[0] >= 1:
            return
        conn.execute("""CREATE TABLE IF NOT EXISTS cards(
            id TEXT PRIMARY KEY, created INTEGER, route TEXT, page INTEGER,
            title TEXT, summary TEXT, png BLOB)""")
        conn.execute("CREATE INDEX IF NOT EXISTS card_lookup ON cards(route,page,created)")
        conn.execute("""CREATE TABLE share_records(
            card_id TEXT PRIMARY KEY REFERENCES cards(id),
            created INTEGER NOT NULL, kind TEXT NOT NULL, owner TEXT NOT NULL,
            visits INTEGER NOT NULL DEFAULT 0, scans INTEGER,
            CHECK(visits >= 0 AND (scans IS NULL OR scans BETWEEN 0 AND visits)))""")
        conn.execute("CREATE INDEX share_by_owner ON share_records(owner,created DESC)")
        conn.execute("CREATE INDEX share_by_created ON share_records(created DESC)")
        # NULL means the original QR is indistinguishable from an ordinary link.
        conn.executemany("INSERT INTO share_records(card_id,created,kind,owner) VALUES(?,?,?,'')",
                         ((key, created, kind(route)) for key,created,route in
                          conn.execute("SELECT id,created,route FROM cards")))
        conn.execute("PRAGMA user_version=1")


def navigation(headers):
    if headers.get("Sec-Fetch-Dest", "document") != "document":
        return False
    purpose = headers.get("Purpose", "") + headers.get("Sec-Purpose", "") + headers.get("X-Moz", "")
    if re.search("prefetch|preview|prerender", purpose, re.I):
        return False
    return not re.search("bot|spider|crawler|slurp|facebookexternalhit|linkpreview|whatsapp|vkshare|embedly",
                         headers.get("User-Agent", ""), re.I)


def count_open(conn, key, qr):
    # One successful page navigation increments visits once. Scans are a subset.
    setup(conn)
    with conn:
        conn.execute("""UPDATE share_records SET visits=visits+1, scans=scans+?
                        WHERE card_id=?""", (int(qr), key))


def midnight(value):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("invalid date")
    return int(datetime.strptime(value, "%Y-%m-%d").replace(tzinfo=CHINA).timestamp())


def listing(path, query, owner):
    """None is the local administrator. Missing browser identity has no access."""
    pairs = parse_qsl(query, max_num_fields=6, errors="strict")
    q = dict(pairs)
    if len(q) != len(pairs) or set(q) - {"type", "from", "to", "page", "q"}:
        raise ValueError("invalid filters")
    if not re.fullmatch(r"[1-9]\d{0,6}", q.get("page", "1")) or len(q.get("q", "")) > 200:
        raise ValueError("invalid page or query")
    conditions, args = [], []
    if owner is not None:
        if not owner:
            conditions.append("0")
        else:
            conditions.append("r.owner=?")
            args.append(owner)
    if "type" in q:
        if q["type"] not in TYPES:
            raise ValueError("invalid share type")
        conditions.append("r.kind=?")
        args.append(q["type"])
    if "from" in q:
        conditions.append("r.created>=?")
        args.append(midnight(q["from"]))
    if "to" in q:
        conditions.append("r.created<?")
        args.append(midnight(q["to"])+86400)
    if q.get("from", "") > q.get("to", "9999-12-31"):
        raise ValueError("reversed dates")
    if "q" in q:
        conditions.append("(instr(lower(c.title),lower(?)) OR instr(lower(r.card_id),lower(?)))")
        args.extend([q["q"]]*2)

    where = " WHERE "+" AND ".join(conditions) if conditions else ""
    join = " FROM share_records r JOIN cards c ON c.id=r.card_id"
    result = dict(local=owner is None, total=0, visits=0, scans=0, page=1, pages=1, items=[])
    if not path.exists() or owner == "":
        return result
    with closing(sqlite3.connect(path, timeout=5)) as conn:
        setup(conn)
        conn.row_factory = sqlite3.Row
        conn.execute("BEGIN")
        source = join if "q" in q else " FROM share_records r"
        total, visits, scans = conn.execute(
            "SELECT COUNT(*),coalesce(sum(r.visits),0),sum(r.scans)"+source+where, args
        ).fetchone()
        pages = max(1,(total+PAGE_SIZE-1)//PAGE_SIZE)
        page = min(int(q.get("page","1")), pages)
        rows = conn.execute("""SELECT r.card_id AS id,r.kind,r.created,r.visits,r.scans,
                                    c.title,c.page AS imagePage,c.summary""" + join + where +
                            " ORDER BY r.created DESC,r.card_id DESC LIMIT ? OFFSET ?",
                            [*args,PAGE_SIZE,(page-1)*PAGE_SIZE])
        result.update(total=total,visits=visits,scans=scans if total else 0,page=page,pages=pages,items=[dict(r) for r in rows])
    return result

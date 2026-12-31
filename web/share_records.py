"""Share library and aggregate counters. Never store visitor addresses or activity logs."""
from contextlib import closing
from datetime import date, datetime, timezone, timedelta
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


def today():
    return datetime.now(CHINA).date()


def setup(conn):
    """Upgrade in place. Cumulative counters alone cannot identify an event's day."""
    if conn.execute("PRAGMA user_version").fetchone()[0] >= 2:
        return
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        if version >= 2:
            return
        if version < 1:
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
        conn.execute("""CREATE TABLE share_daily(
            card_id TEXT NOT NULL REFERENCES share_records(card_id),
            day TEXT NOT NULL, visits INTEGER NOT NULL, scans INTEGER,
            PRIMARY KEY(card_id,day),
            CHECK(visits >= 0 AND (scans IS NULL OR scans BETWEEN 0 AND visits))) WITHOUT ROWID""")
        conn.execute("CREATE INDEX share_daily_by_day ON share_daily(day)")
        conn.execute("CREATE TABLE share_tracking(since TEXT NOT NULL)")
        conn.execute("INSERT INTO share_tracking VALUES(?)", (today().isoformat(),))
        conn.execute("PRAGMA user_version=2")


def navigation(headers):
    if headers.get("Sec-Fetch-Dest", "document") != "document":
        return False
    purpose = headers.get("Purpose", "") + headers.get("Sec-Purpose", "") + headers.get("X-Moz", "")
    if re.search("prefetch|preview|prerender", purpose, re.I):
        return False
    return not re.search("bot|spider|crawler|slurp|facebookexternalhit|linkpreview|whatsapp|vkshare|embedly",
                         headers.get("User-Agent", ""), re.I)


def count_open(conn, key, qr):
    # Commit lifetime and Beijing-day totals together, including across concurrent requests.
    day = today().isoformat()
    setup(conn)
    with conn:
        conn.execute("""UPDATE share_records SET visits=visits+1, scans=scans+?
                        WHERE card_id=?""", (int(qr), key))
        conn.execute("""INSERT INTO share_daily(card_id,day,visits,scans)
                        SELECT card_id,?,1,CASE WHEN scans IS NOT NULL THEN ? END
                        FROM share_records WHERE card_id=?
                        ON CONFLICT(card_id,day) DO UPDATE SET
                            visits=visits+1,scans=scans+excluded.scans""", (day,int(qr),key))


def parse_day(value):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("invalid date")
    return date.fromisoformat(value)


def midnight(value):
    return (parse_day(value)-date(1970,1,1)).days*86400-8*3600


def traffic_window(q):
    now = today()
    period = q.get("period", "7")
    if period == "custom":
        start, end = parse_day(q.get("start","")), parse_day(q.get("end",""))
        if start > end or end > now:
            raise ValueError("invalid activity dates")
    elif period in ("7","30","90") and "start" not in q and "end" not in q:
        start, end = now-timedelta(days=int(period)-1), now
    else:
        raise ValueError("invalid activity period")
    return dict(period=period, start=start.isoformat(), end=end.isoformat(), today=now.isoformat(),
                since=None, visits=0, scans=0, points=[])


def daily_series(conn, source, args, window, created, eligible):
    """Return all matching shares, independently of the grid's sort and page."""
    if created is None:
        return
    tracked = conn.execute("SELECT since FROM share_tracking").fetchone()[0]
    first = max(tracked, datetime.fromtimestamp(created,CHINA).date().isoformat())
    first_qr = datetime.fromtimestamp(eligible,CHINA).date().isoformat() if eligible is not None else None
    start, end = max(first,window["start"]), window["end"]
    window.update(since=first, visits=None, scans=None)
    if start > end:
        return
    rows = conn.execute("""SELECT d.day,sum(d.visits),sum(d.scans)""" + source +
                        " GROUP BY d.day ORDER BY d.day", [start,end,*args])
    daily = {day:(visits,scans) for day,visits,scans in rows}
    # Missing days after measurement began are genuine zeroes. Earlier dates stay unknown.
    day, last = date.fromisoformat(start), date.fromisoformat(end)
    while day <= last:
        key = day.isoformat()
        visits, scans = daily.get(key, (0,0))
        known = first_qr is not None and key >= first_qr
        window["points"].append(dict(day=key,visits=visits,scans=(scans or 0) if known else None))
        day += timedelta(days=1)
    window["visits"] = sum(p["visits"] for p in window["points"])
    if first_qr and end >= first_qr:
        window["scans"] = sum(p["scans"] or 0 for p in window["points"])


SORT_FIELDS = {"created":"r.created", "visits":"periodVisits", "scans":"periodScans",
               "totalVisits":"r.visits", "totalScans":"r.scans"}


def listing(path, query, owner):
    """Creation dates filter the collection. Activity dates scope the chart and popularity."""
    pairs = parse_qsl(query, max_num_fields=12, errors="strict")
    q = dict(pairs)
    if len(q) != len(pairs) or set(q) - {"type","from","to","page","q","period","start","end","sort","dir","id"}:
        raise ValueError("invalid filters")
    if not re.fullmatch(r"[1-9]\d{0,6}", q.get("page","1")) or len(q.get("q","")) > 200:
        raise ValueError("invalid page or query")
    sort = SORT_FIELDS.get(q.get("sort","created"))
    direction = q.get("dir","desc")
    if not sort or direction not in ("asc","desc"):
        raise ValueError("invalid sort")
    window = traffic_window(q)
    conditions, args = [], []
    # Only an unproxied local request may use owner=None.
    if owner is not None:
        conditions.append("r.owner=?")
        args.append(owner)
    if "id" in q:
        if not re.fullmatch(r"[A-Za-z0-9_-]{16}|[a-f0-9]{32}",q["id"]):
            raise ValueError("invalid share id")
        conditions.append("r.card_id=?")
        args.append(q["id"])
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
    result = dict(local=owner is None, total=0, visits=0, scans=0, page=1, pages=1,
                  items=[], traffic=window)
    if not path.exists() or owner == "":
        return result
    with closing(sqlite3.connect(path, timeout=5)) as conn:
        setup(conn)
        conn.row_factory = sqlite3.Row
        conn.execute("BEGIN")
        source = join if "q" in q else " FROM share_records r"
        total, visits, scans, first, first_qr = conn.execute(
            """SELECT COUNT(*),coalesce(sum(r.visits),0),sum(r.scans),min(r.created),
                      min(CASE WHEN r.scans IS NOT NULL THEN r.created END)""" + source + where, args
        ).fetchone()
        daily = " JOIN share_daily d ON d.card_id=r.card_id AND d.day BETWEEN ? AND ?"
        daily_series(conn,source+daily+where,args,window,first,first_qr)
        pages = max(1,(total+PAGE_SIZE-1)//PAGE_SIZE)
        page = min(int(q.get("page","1")), pages)
        start, end = max(window["start"],window["since"] or window["start"]), window["end"]
        cutoff = midnight(end)+86400 if start <= end else 0
        # Sort the entire matching set before pagination. Legacy cards have no QR attribution.
        rows = conn.execute("""SELECT r.card_id AS id,r.kind,r.created,r.visits,r.scans,
                                    c.title,c.page AS imagePage,c.summary,
                                    CASE WHEN r.created<? THEN coalesce(sum(d.visits),0) END AS periodVisits,
                                    CASE WHEN r.created<? AND r.scans IS NOT NULL THEN coalesce(sum(d.scans),0) END AS periodScans"""
                            + join + " LEFT" + daily + where + " GROUP BY r.card_id" +
                            f" ORDER BY {sort} {direction} NULLS LAST,r.created DESC,r.card_id DESC LIMIT ? OFFSET ?",
                            [cutoff,cutoff,start,end,*args,PAGE_SIZE,(page-1)*PAGE_SIZE])
        result.update(total=total,visits=visits,scans=scans if total else 0,page=page,pages=pages,items=[dict(r) for r in rows])
    return result

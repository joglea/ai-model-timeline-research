"""Daily ECB reference rate. Keep dated observations separate from model tariffs."""
import json
import logging
import math
from datetime import datetime, timedelta, timezone, date
from xml.etree import ElementTree

ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
MIRROR = "https://api.frankfurter.dev/v2/rate/USD/CNY?providers=ECB"
LOG = logging.getLogger("modellog")


def setup(db):
    db.execute("""CREATE TABLE IF NOT EXISTS exchange_rates(
        rate_date TEXT PRIMARY KEY,
        cny_per_usd REAL NOT NULL CHECK(cny_per_usd > 0),
        source TEXT NOT NULL,
        checked_at TEXT NOT NULL)""")


def latest(db, now=None):
    if not db.execute("SELECT 1 FROM sqlite_schema WHERE name='exchange_rates'").fetchone():
        return None
    row = db.execute("SELECT * FROM exchange_rates ORDER BY rate_date DESC LIMIT 1").fetchone()
    if not row:
        return None
    now = now or datetime.now(timezone.utc)
    cached = (now - datetime.fromisoformat(row["checked_at"]) > timedelta(hours=2)
              or (now.date() - date.fromisoformat(row["rate_date"])).days > 4)
    return dict(row, cached=cached)


def read_rate(data, source, today):
    if source == "ECB":
        daily = ElementTree.fromstring(data).find(".//{*}Cube[@time]")
        if daily is None:
            raise ValueError("missing dated ECB rates")
        day = daily.attrib["time"]
        values = {item.attrib["currency"]: float(item.attrib["rate"]) for item in daily
                  if item.get("currency") in ("CNY", "USD")}
        if not all(math.isfinite(v) and v > 0 for v in values.values()):
            raise ValueError("invalid EUR rates")
        rate = values["CNY"] / values["USD"]
    else:
        quote = json.loads(data)
        if quote["base"] != "USD" or quote["quote"] != "CNY":
            raise ValueError("unexpected currency pair")
        day, rate = quote["date"], float(quote["rate"])
    day = date.fromisoformat(day)
    if day > today or (today - day).days > 7 or not 0.1 < rate < 100:
        raise ValueError("invalid rate or date")
    return day.isoformat(), rate


def download(url):
    import requests
    response = requests.get(url, timeout=(5, 10), headers={"User-Agent": "ModelLog/1.0"})
    response.raise_for_status()
    return response.content


def refresh(connect, fetch=download, now=None):
    """Fetch outside transactions. A fallback cannot replace a same-day direct quote."""
    now = now or datetime.now(timezone.utc)
    for provider, url in (("ECB", ECB), ("Frankfurter (ECB)", MIRROR)):
        try:
            day, rate = read_rate(fetch(url), provider, now.date())
            with connect() as db:
                db.execute("BEGIN IMMEDIATE")
                previous = latest(db, now)
                if previous and day < previous["rate_date"]:
                    raise ValueError("older than saved rate")
                if (previous and day == previous["rate_date"] and
                        previous["source"] == "ECB" and provider != "ECB"):
                    rate, provider = previous["cny_per_usd"], "ECB"
                db.execute("""INSERT INTO exchange_rates(rate_date,cny_per_usd,source,checked_at)
                    VALUES(?,?,?,?) ON CONFLICT(rate_date) DO UPDATE SET
                    cny_per_usd=excluded.cny_per_usd,source=excluded.source,checked_at=excluded.checked_at""",
                           (day, rate, provider, now.isoformat(timespec="seconds")))
            LOG.info("USD/CNY %s %.8f (%s)", day, rate, provider)
            return True
        except Exception as exc:
            LOG.warning("USD/CNY %s failed: %s", provider, exc)
    return False

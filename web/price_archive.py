"""Dated public evidence, kept separate from the live quote merge and daily checks."""
from datetime import date
from hashlib import sha256
import json
import math
from pathlib import Path
from urllib.parse import urlparse

FILE = Path(__file__).with_name("price_archive.json")
KEYS = {"input", "output", "cached", "service"}
KINDS = {"launch", "added", "change", "billing", "promotion", "version", "capture", "directory"}
AUTHORITIES = {"official", "archive", "report", "directory"}


def check_rates(values):
    if (not values or not values.keys() <= KEYS or
            any(type(n) not in (int, float) or not math.isfinite(n) or n < 0 for n in values.values())):
        raise ValueError("Invalid historical rates")


def prepare(items):
    """Compute changes only within one model, sales channel, tier, currency and unit."""
    last = {}
    for r in sorted(items, key=lambda x: x['day']):
        day = date.fromisoformat(r['day'])
        if (str(day) != r['day'] or r['currency'] not in ('USD', 'CNY')
                or r['unit'] not in ('token', 'minute', 'image', 'second', 'call', 'chars', 'hour')
                or r['kind'] not in KINDS or r['authority'] not in AUTHORITIES
                or (r['kind'] == 'directory') != (r['authority'] == 'directory')
                or not r['lane'] or not r['source']):
            raise ValueError(f"Invalid price event for {r['model']} on {day}")
        for url in (r['url'], r.get('reference', r['url'])):
            if urlparse(url).scheme != 'https' or not urlparse(url).hostname:
                raise ValueError("Invalid archive source")
        key = r['model'], r['lane'], r['currency'], r['unit'], r['kind'] == 'directory'
        rates = r['prices']
        check_rates(rates)
        previous = r.get('before', last.get(key, {}))
        if previous:
            check_rates(previous)
        changes = {k: round((n - previous[k]) * 100 / previous[k], 8)
                   for k, n in rates.items() if previous.get(k, 0) > 0}
        last[key] = rates
        yield (r['model'], r['day'], r['kind'], r['lane'], r['currency'], r['unit'],
               json.dumps(rates), json.dumps(previous), json.dumps(changes), r['authority'],
               r['source'], r['url'], r.get('reference', ''), r.get('note', ''))


def setup(db):
    # Only this table is owned by the curated file. Re-import atomically on a content change.
    db.execute("""CREATE TABLE IF NOT EXISTS price_events(
        model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
        day TEXT NOT NULL, kind TEXT NOT NULL, lane TEXT NOT NULL,
        currency TEXT NOT NULL, unit TEXT NOT NULL, prices TEXT NOT NULL,
        previous_prices TEXT NOT NULL, change_pct TEXT NOT NULL,
        authority TEXT NOT NULL, source TEXT NOT NULL, url TEXT NOT NULL,
        reference TEXT NOT NULL, note TEXT NOT NULL, PRIMARY KEY(model_id, lane, day)
        ) WITHOUT ROWID""")
    db.execute("CREATE TABLE IF NOT EXISTS price_archive_state (digest TEXT PRIMARY KEY)")
    raw = FILE.read_bytes()
    digest = sha256(raw).hexdigest()
    if db.execute("SELECT 1 FROM price_archive_state WHERE digest=?", (digest,)).fetchone():
        return
    data = list(prepare(json.loads(raw)))
    models = {r[0] for r in db.execute('SELECT id FROM models')}
    db.execute("DELETE FROM price_events")
    db.executemany("INSERT INTO price_events VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                   (r for r in data if r[0] in models))
    db.execute("DELETE FROM price_archive_state")
    if all(r[0] in models for r in data):
        db.execute("INSERT INTO price_archive_state VALUES(?)", (digest,))


def annotate(db, models):
    for mid, in db.execute("SELECT DISTINCT model_id FROM price_events"):
        models[mid]['has_archive'] = True
    for row in db.execute("""SELECT model_id,prices,currency FROM price_events
            WHERE kind='launch' AND unit='token' AND lane='标准' AND authority IN ('official','archive')
            ORDER BY day"""):
        model = models[row['model_id']]
        prices = json.loads(row['prices'])
        if not model['launch_price'] and 'input' in prices and 'output' in prices:
            model['launch_price'] = f"{prices['input']:g} / {prices['output']:g}"
            model['launch_currency'] = row['currency']


def export(db):
    data = {}
    for row in db.execute("SELECT * FROM price_events ORDER BY day,model_id,lane"):
        item = dict(row)
        for k in ('prices', 'previous_prices', 'change_pct'):
            item[k] = json.loads(item[k])
        data.setdefault(item.pop('model_id'), []).append(item)
    return data

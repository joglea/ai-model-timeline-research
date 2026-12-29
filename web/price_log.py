"""Store exact tariff revisions once and track the Beijing dates they were observed."""
from datetime import datetime, timedelta, timezone
import json

CN = timezone(timedelta(hours=8))


def local_stamp(value):
    stamp = datetime.fromisoformat(value)
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=CN)
    return stamp.astimezone(CN).isoformat(timespec="seconds")


def mark(db, revision, stamp, proof):
    stamp = local_stamp(stamp)
    db.execute("""INSERT INTO price_observations(history_id,day,checked_at,source,priority)
                  VALUES(?,?,?,?,?)
                  ON CONFLICT(history_id,day) DO UPDATE SET
                    checked_at=excluded.checked_at,source=excluded.source,priority=excluded.priority
                  WHERE excluded.checked_at >= price_observations.checked_at""",
               (revision, stamp[:10], stamp, proof.get('source', ''), proof.get('rank', 0)))


def setup(db):
    db.execute("""CREATE TABLE IF NOT EXISTS price_history(
        id INTEGER PRIMARY KEY, model_id TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
        price TEXT NOT NULL, url TEXT NOT NULL, recorded_at TEXT NOT NULL)""")
    db.execute("CREATE INDEX IF NOT EXISTS price_by_model ON price_history(model_id,id)")
    if db.execute("SELECT 1 FROM sqlite_schema WHERE name='price_observations'").fetchone():
        return
    db.execute("""CREATE TABLE price_observations(
        history_id INTEGER NOT NULL REFERENCES price_history(id) ON DELETE CASCADE,
        day TEXT NOT NULL, checked_at TEXT NOT NULL, source TEXT NOT NULL, priority INTEGER NOT NULL,
        PRIMARY KEY(history_id,day)) WITHOUT ROWID""")
    # Upgrades must not fill in unobserved days or assign a new source to an old revision.
    known = {}
    if db.execute("SELECT 1 FROM sqlite_schema WHERE name='model_specs'").fetchone():
        for row in db.execute("SELECT model_id,api_price,evidence FROM model_specs WHERE api_price IS NOT NULL"):
            known[row['model_id']] = (row['api_price'], json.loads(row['evidence']).get('api_price', {}))
    last = {}
    for row in db.execute("SELECT * FROM price_history ORDER BY id"):
        mid = row['model_id']
        proof = known.get(mid, (None, {}))[1]
        mark(db, row['id'], row['recorded_at'], proof if proof.get('url') == row['url'] else {})
        last[mid] = row
    for mid, (price, proof) in known.items():
        if not proof.get('date') or not proof.get('url'):
            continue
        if mid not in last or (last[mid]['price'] == price and last[mid]['url'] == proof['url']):
            observe(db, mid, price, proof, proof['date'])


def observe(db, mid, price, proof, now):
    """Called in the same transaction as the successfully merged model quote."""
    last = db.execute("""SELECT h.id,h.price,h.url,o.source,o.priority FROM price_history h
                         JOIN price_observations o ON o.history_id=h.id
                         WHERE h.model_id=? ORDER BY h.id DESC,o.day DESC LIMIT 1""", (mid,)).fetchone()
    if (last and last['price'] == price and last['url'] == proof['url']
            and last['source'] == proof.get('source','') and last['priority'] == proof.get('rank',0)):
        revision = last['id']
    else:
        revision = db.execute("""INSERT INTO price_history(model_id,price,url,recorded_at)
                                 VALUES(?,?,?,?)""", (mid, price, proof['url'], local_stamp(now))).lastrowid
    mark(db, revision, now, proof)


def export(db):
    """One copy of each raw tariff, plus the days actually observed. No operational logs."""
    result = {}
    for row in db.execute("""SELECT h.*, o.days, o.checked, o.source, o.priority FROM price_history h
            JOIN (SELECT history_id, group_concat(day) days, max(checked_at) checked, source, priority
                  FROM price_observations GROUP BY history_id) o ON o.history_id=h.id
            ORDER BY h.id"""):
        result.setdefault(row['model_id'], []).append({
            'id': row['id'], 'tables': json.loads(row['price']), 'url': row['url'],
            'source': row['source'], 'rank': row['priority'], 'days': sorted(row['days'].split(',')),
            'at': row['recorded_at'], 'checked': row['checked']
        })
    return result

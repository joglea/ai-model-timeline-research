import copy
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import price_archive
import server


class PriceArchiveTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        db = patch.object(server, "DATABASE", Path(tmp.name) / "empty.db")
        db.start()
        self.addCleanup(db.stop)
        server.initialize()

    def test_restore_and_idempotence(self):
        old, archive = server.price_history(), server.archive()
        server.initialize()
        self.assertEqual(old, server.price_history())
        self.assertEqual(archive, server.archive())
        self.assertEqual(sum(map(len, archive.values())), len(json.loads(price_archive.FILE.read_bytes())))
        with server.connect() as db:
            self.assertFalse(db.execute('pragma foreign_key_check').fetchall())
        models = {m['id']: m for m in server.catalog(False)['models']}
        self.assertEqual(models['deepseek-r1']['launch_currency'], 'CNY')
        self.assertEqual(models['o3']['launch_price'], '10 / 40')
        self.assertEqual(models['o3']['spec']['api_price'], old['o3'][-1]['tables'])
        self.assertTrue(all(models[mid]['has_archive'] for mid in archive))

    def test_rates_and_sources(self):
        history = server.archive()
        def events(mid, lane='标准'):
            return [r for r in history[mid] if r['lane'] == lane]
        self.assertEqual(events('o3')[-1]['change_pct']['output'], -80)
        self.assertEqual(events('qwen-max')[-1]['change_pct'], {'input': -88, 'output': -84})
        self.assertEqual(events('qwen-max')[0]['change_pct'], {})
        pro = {r['day']: r for r in events('deepseek-v4-pro')}
        self.assertEqual(pro['2026-04-26']['change_pct']['cached'], -90)
        self.assertEqual(pro['2026-06-01']['change_pct']['cached'], 0)
        self.assertEqual(events('deepseek-v4-pro', '高峰时段')[0]['change_pct'], {})
        self.assertTrue(all(r['url'].startswith('https://') and r['source'] for rs in history.values() for r in rs))
        self.assertTrue(all(r['kind']=='directory' for rs in history.values() for r in rs if r['authority']=='directory'))

    def test_bad_data_does_not_erase_archive(self):
        before = server.archive()
        row = json.loads(price_archive.FILE.read_bytes())[0]
        with tempfile.TemporaryDirectory() as d, patch.object(price_archive, 'FILE', Path(d)/'data.json'):
            for invalid in [dict(row, url='invalid'), dict(row, prices={'input': -1}), dict(row, day='2024-02-31'), row]:
                price_archive.FILE.write_text(json.dumps([copy.deepcopy(row), invalid]))
                with self.assertRaises((ValueError, sqlite3.IntegrityError)), server.connect() as db:
                    price_archive.setup(db)
                self.assertEqual(server.archive(), before)

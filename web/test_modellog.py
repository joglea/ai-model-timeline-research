import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import collect
import exchange
import feeds
import server
import specs
import spec_sources as sources


class CollectorTests(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        for obj, attr, path in [(server,'DATABASE','test.db'), (server,'CARDS','shares.db'), (collect,'BACKUPS','backups')]:
            p=patch.object(obj,attr,Path(d.name)/path)
            p.start()
            self.addCleanup(p.stop)
        collect.setup()

    def test_idempotence_recovery_and_schedule(self):
        start=datetime(2026,12,28,8,0,tzinfo=feeds.CN)
        def fetch(k):
            if k=='gemini':raise ValueError('layout changed')
            return [feeds.Entry('GPT-Example','2026-07-01','API 上线',is_api=True)]
        with patch.object(collect,'NOW',return_value=start):
            with self.assertLogs('modellog',level='ERROR'):
                self.assertFalse(collect.run(['openai','gemini'],fetch))
            self.assertNotIn('openai',collect.due())
            self.assertNotIn('gemini',collect.due())
            self.assertTrue(collect.run(['openai'],fetch))
        with patch.object(collect,'NOW',return_value=start+timedelta(hours=1)):
            self.assertIn('gemini',collect.due())
            self.assertNotIn('openai',collect.due())
        with patch.object(collect,'NOW',return_value=start+timedelta(hours=23)):
            self.assertIn('gemini',collect.due())
            self.assertNotIn('openai',collect.due())
        with patch.object(collect,'NOW',return_value=start+timedelta(days=1)):
            self.assertIn('openai',collect.due())
            self.assertNotIn('seed24',collect.due())
        self.assertEqual(sum(m['name']=='GPT-Example' for m in server.catalog()['models']),1)

    def test_dated_exchange_rate_and_fallback(self):
        now=datetime.fromisoformat("2026-12-29T01:00:00+00:00")
        sample=b"""<Envelope xmlns="urn:ecb"><Cube><Cube time="2026-12-28">
                     <Cube currency="USD" rate="1.25"/><Cube currency="CNY" rate="8.40"/>
                     </Cube></Cube></Envelope>"""
        mirror=b'{"date":"2026-12-28","base":"USD","quote":"CNY","rate":6.71}'
        with server.connect() as db:
            self.assertIsNone(exchange.latest(db,now))
        self.assertTrue(exchange.refresh(server.connect,lambda _:sample,now))
        self.assertAlmostEqual(server.catalog(False)['exchange']['cny_per_usd'],6.72)
        with self.assertLogs("modellog",level="WARNING"):
            self.assertTrue(exchange.refresh(server.connect,lambda url:b"bad" if url==exchange.ECB else mirror,now))
            self.assertFalse(exchange.refresh(server.connect,lambda _:b"bad",now))
            self.assertFalse(exchange.refresh(server.connect,lambda _:sample.replace(b"12-28",b"12-27"),now))
        with server.connect() as db:
            row=exchange.latest(db,now)
            self.assertAlmostEqual(row["cny_per_usd"],6.72)
            self.assertFalse(row["cached"])
            self.assertTrue(exchange.latest(db,now+timedelta(hours=3))["cached"])
            self.assertEqual(db.execute("SELECT count(*) FROM exchange_rates").fetchone()[0],1)
        with self.assertLogs("modellog",level="WARNING"):
            self.assertTrue(exchange.refresh(server.connect,lambda url:b"bad" if url==exchange.ECB else mirror.replace(b'12-28',b'12-29'),now))
        self.assertEqual(server.catalog(False)['exchange']['rate_date'],'2026-12-29')
        for value in (b'0', b'-1', b'NaN', b'Infinity'):
            with self.assertRaises(ValueError):
                exchange.read_rate(sample.replace(b"1.25",value),"ECB",now.date())
        for invalid in (mirror.replace(b'USD',b'EUR'),mirror.replace(b'12-28',b'12-30'),mirror.replace(b'12-28',b'10-10')):
            with self.assertRaises(ValueError):
                exchange.read_rate(invalid,"Frankfurter (ECB)",now.date())

    def test_lifecycle_and_precision(self):
        src=collect.SOURCES['kimi-api']
        with server.connect() as db:
            for e in [feeds.Entry('Kimi K99','2026-01','API 上线',is_api=True),
                      feeds.Entry('Kimi-K99','2026-01-16','API 上线',is_api=True),
                      feeds.Entry('Kimi K99','2026-02-02','开放权重'),
                      feeds.Entry('Kimi K99','2026-01-10','官方发布')]:
                collect.ingest(db,'example',src,[e])
        found=next(m for m in server.catalog()['models'] if m['name']=='Kimi K99')
        self.assertEqual([e['date'] for e in found['events']],['2026-01-10','2026-01-16','2026-02-02'])
        self.assertEqual(sum(e['is_primary'] for e in found['events']),1)
        self.assertTrue(found['events'][0]['is_primary'])

    def test_rollback_on_bad_source(self):
        with self.assertRaises(ValueError),server.connect() as db:
            collect.ingest(db,'openai',collect.SOURCES['openai'],[
                feeds.Entry('GPT-Test','2025-01-01'),feeds.Entry('GPT-Test 2','2025-13-42')])
        self.assertFalse(any(m['name']=='GPT-Test' for m in server.catalog()['models']))

    def test_parser_examples(self):
        sample='## August 7, 2026\n* Released ' + chr(96)+'gemini-99-pro'+chr(96)+', replacing '+chr(96)+'gemini-98-pro'+chr(96)
        self.assertEqual([e.api for e in feeds.google(sample)],['gemini-99-pro'])
        self.assertEqual(list(feeds.anthropic('### May 1, 2026\n* We’ve retired Claude Opus 2.')),[])
        self.assertEqual(next(feeds.zhipu('**2026-12-02**\n\nGLM-5.4 模型 API 上线')).day,'2026-12-02')
        sample='<h3>2026-11-02</h3><h4>qwen4-max</h4><h3>2026-11-05</h3><h4>qwen4-max-us</h4>'
        self.assertEqual([e.day for e in feeds.qwen(sample)],['2026-11-02'])

    def test_integrity_and_private_bookmarks(self):
        with server.connect() as db:
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchone()[0],'ok')
            self.assertFalse(db.execute('PRAGMA foreign_key_check').fetchall())
            self.assertFalse(db.execute('SELECT id FROM models WHERE (SELECT sum(is_primary) FROM events WHERE model_id=models.id) IS NOT 1').fetchall())
            self.assertFalse(db.execute('SELECT id FROM events WHERE NOT EXISTS (SELECT 1 FROM evidence WHERE event_id=events.id)').fetchall())
            self.assertEqual(db.execute('SELECT count(*) FROM vendors').fetchone()[0],12)
            db.execute('INSERT INTO bookmarks(model_id) SELECT id FROM models LIMIT 1')
        self.assertTrue(server.catalog()['saved'])
        self.assertFalse(server.catalog(False)['saved'])

    def test_spec_merge_and_price_history(self):
        m=server.catalog()['models'][0]['id']
        start=datetime(2026,12,28,8,0,tzinfo=feeds.CN)
        def write(i,price,priority=100,error=''):
            item=sources.row(m,priority,'Price sheet','https://example.com/prices',
              api_price=sources.standard(1,price),context_len='128K' if priority==100 else '64K')
            with server.connect() as db:
                return specs.update(db,[('example',[item],error)],(start+timedelta(hours=i)).isoformat())
        with server.connect() as db:
            initial=db.execute('SELECT count(*) FROM price_history').fetchone()[0]
        self.assertEqual(write(0,5.312),1)
        self.assertEqual(write(1,5.312),0)
        self.assertEqual(write(2,3,45),0)
        self.assertEqual(write(3,7,error='unavailable'),0)
        self.assertEqual(write(4,6.217),1)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM price_history').fetchone()[0],initial+2)
        obj=server.catalog()['models'][0]['spec']
        self.assertEqual(obj['context_len'],'128K')
        self.assertEqual(obj['api_price'][0]['rows'][0][1],'$6.217')

    def test_spec_discovery_and_date_boundary(self):
        start=datetime(2026,12,28,8,0,tzinfo=feeds.CN)
        before=start-timedelta(minutes=1)
        self.assertEqual(collect.latest_boundary(before),(start-timedelta(days=1)).isoformat())
        def get(url):
            if url==sources.URLS['oaindex']:return '[Test](/api/docs/models/demo-7.md)'
            self.assertEqual(url,'https://developers.openai.com/api/docs/models/demo-7.md')
            return 'Model ID: demo-7\n- Input modalities: text, audio\n- Output modalities: text\n- 256,000 context window\n- 8,000 max output tokens'
        item=next(sources.discover('demo',8,'demo-7',get))[-1]
        self.assertEqual((item['input_types'],item['context_len'],item['max_output']),('文本、音频','256,000','8,000'))

    def test_daily_quotes_retries_and_source_switch(self):
        mid=next(m['id'] for m in server.catalog()['models'] if not m['spec']['api_price'])
        def write(stamp,price,priority=100,url='https://example.com/prices',err=''):
            quote=sources.row(mid,priority,'vendor',url,api_price=sources.standard(price,4) if price else None,
                              max_input='128000')
            with server.connect() as db:
                specs.update(db,[('test',[quote],err)],stamp)
        write('2026-12-29T21:30:00+08:00',1)
        write('2026-12-29T21:45:00+08:00',1)
        write('2026-12-29T16:02:00+00:00',1)
        write('2026-12-31T08:00:00+08:00',2,err='timeout')
        write('2026-12-31T09:00:00+08:00',None)
        write('2026-12-31T10:00:00+08:00',3,priority=50)
        before=server.price_history()[mid]
        self.assertEqual(len(before),1)
        self.assertEqual(before[0]['days'],['2026-12-29','2026-12-30'])
        self.assertEqual(before[0]['checked'],'2026-12-30T00:02:00+08:00')
        write('2027-01-01T08:00:00+08:00',.5)
        write('2027-01-01T10:00:00+08:00',1)
        write('2027-01-02T08:00:00+08:00',1,url='https://example.com/new')
        h=server.price_history()[mid]
        self.assertEqual(len(h),4)
        self.assertEqual([r['tables'][0]['rows'][0][0] for r in h],['$1','$0.5','$1','$1'])
        self.assertEqual(h[-1]['url'],'https://example.com/new')
        self.assertEqual(h[-2]['days'],['2027-01-01'])
        server.initialize()
        self.assertEqual(server.price_history()[mid],h)

    def test_history_migration_and_atomic_updates(self):
        with server.connect() as db:
            snapshot=db.execute("SELECT count(*) FROM price_history").fetchone()[0]
            observed=db.execute("SELECT count(*) FROM price_observations").fetchone()[0]
            self.assertGreaterEqual(observed,snapshot)
            self.assertGreater(snapshot,0)
            mid=db.execute('SELECT model_id FROM model_specs WHERE api_price IS NULL LIMIT 1').fetchone()[0]
        with self.assertRaises(ValueError),server.connect() as db:
            row=sources.row(mid,100,'vendor','https://example.com/test',api_price=sources.standard(.5,2))
            specs.update(db,[('example',[row],'')],'2027-01-01T08:00:00+08:00')
            raise ValueError('rollback')
        self.assertNotIn(mid,server.price_history())
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM price_history").fetchone()[0],snapshot)
            self.assertEqual(db.execute("SELECT count(*) FROM price_observations").fetchone()[0],observed)
            self.assertFalse(db.execute('PRAGMA foreign_key_check').fetchall())

    def test_price_tables(self):
        grid=next(sources.html_tables('<table><tr><th>id</th><th>rate</th></tr><tr><td rowspan="2">a</td><td>1</td></tr><tr><td>2</td></tr></table>'))
        self.assertEqual(grid[-1],['a','2'])
        m=[dict(name='Seedance',id='a',vendor_id=3,api_id='doubao-seedance-2-6-261215')]
        doc='|模型|输出视频分辨率|在线推理单价|在线推理单价|\n| | |输入不含视频|输入包含视频|\n| | |元/M token|元/M token|\n|Doubao-Seedance-2.6|720p|70|42|\n|^^|1080p|77|46|'
        result=next(sources.ark_cost(m,'https://example.com/prices.md',lambda _:doc))[-1]
        self.assertEqual(result['api_price'][0]['rows'],[['720p','70','42'],['1080p','77','46']])

    def test_aliases_do_not_override_versions(self):
        m=[dict(name='DeepSeek-V4.1-Flash-1017',id='a',vendor_id=1,api_id='deepseek-flash'),
           dict(name='DeepSeek-V4.1-Flash-1214',id='b',vendor_id=1,api_id='deepseek-flash')]
        self.assertNotIn('deepseekflash',sources.index(m,1))
        self.assertEqual(sources.index(m,1)['deepseekv41flash1214'],'b')


if __name__=='__main__':
    unittest.main()

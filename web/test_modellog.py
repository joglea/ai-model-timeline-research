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

    def test_archive_migration_keeps_live_prices_and_checks_independent(self):
        with server.connect() as db:
            db.execute('ALTER TABLE model_specs DROP COLUMN historical_price')
        specs.setup()
        specs.setup()
        item='dall-e-3'
        stamp='2027-02-03T08:00:00+08:00'
        prior=server.price_history()
        archive=dict(day='2024-08-01',authority='archive',note='存档',
                     tables=[sources.table(['价格'],[['$0.04 / image']])])
        def apply(sheet):
            with server.connect() as db:
                record=sources.row(item,82,'存档','https://example.com/archive',historical_price=sheet)
                specs.update(db,[('catalog',[record],'')],stamp)
        apply(archive)
        apply(dict(archive,day='2024-02-30'))
        apply(dict(archive,tables=[dict(head=['单价'],rows=[['1','2']])]))
        def spec():
            return next(m['spec'] for m in server.catalog(False)['models'] if m['id']==item)
        self.assertEqual(spec()['historical_price'],archive)
        self.assertIsNone(spec()['api_price'])
        server.initialize()
        self.assertEqual(prior,server.price_history())
        with server.connect() as db:
            quote=sources.row(item,100,'现价','https://example.com/current',api_price=sources.standard(2,3))
            specs.update(db,[('live',[quote],'')],stamp)
        apply(archive)
        self.assertEqual(spec()['api_price'],sources.standard(2,3))
        self.assertEqual(spec()['historical_price'],archive)
        self.assertEqual(server.price_history()[item][-1]['days'],['2027-02-03'])

    def test_pending_price_refresh_does_not_publish_a_model_or_invent_dates(self):
        code='CogVideoX-Demo'
        with server.connect() as db:
            db.execute("""INSERT INTO pending_api_specs(vendor_id,api_id,checked_on,api_price,price_url)
                          VALUES(4,?,'2027-02-01','[]','https://example.com/pricing')""",(code,))
        cat=specs.read_catalog()
        self.assertIn(code,[p['api_id'] for p in cat['pending']])
        doc=f'| 模型名称 | 单价 |\n|---|---|\n| {code} | 1 元/次 |'
        rows=list(sources.jobs(cat)['glmpr'](lambda url:doc))
        self.assertEqual(rows[0][0],(4,code))
        with server.connect() as db:
            specs.update(db,[('glmpr',rows,'')],'2027-02-03T08:00:00+08:00')
        with server.connect() as db:
            specs.update(db,[('glmpr',[],'offline')],'2027-02-04T08:00:00+08:00')
            p=db.execute('SELECT * FROM pending_api_specs WHERE api_id=?',(code,)).fetchone()
            self.assertEqual(p['checked_on'],'2027-02-03')
            self.assertIn('1 元/次',p['api_price'])
            self.assertFalse(db.execute('SELECT 1 FROM models WHERE api_id=?',(code,)).fetchone())

    def test_dated_evidence_keeps_api_launch_and_platform_dates_separate(self):
        collect.history()
        collect.history()
        models={m['id']:m for m in server.catalog()['models']}
        doubao=models['doubao-1-5-thinking-pro-m']
        self.assertEqual([(e['date'],e['kind'],e['is_api']) for e in doubao['events']],
                         [('2025-04','平台上线',1),('2025-04-21','平台接入',0)])
        self.assertEqual(doubao['spec']['historical_price']['tables'][0]['rows'],
                         [['标准','4.00','16.00'],['批量推理','2.00','8.00']])
        for mid in ('seedance-2-0-mini','seedream-4-0-260415','cogvideox-2','cogvideox-flash',
                    'cogview-3-flash','glm-4-airx','glm-4-assistant','glm-realtime-air',
                    'glm-realtime-flash','rerank','i2v-01','t2v-01'):
            row=models[mid]
            self.assertTrue(specs.valid_tables(row['spec']['api_price']),mid)
            self.assertFalse(any(e['is_api'] for e in row['events']),mid)
            self.assertEqual(sum(e['is_primary'] for e in row['events']),1,mid)
            self.assertNotIn(row['api_id'],[p['api_id'] for p in specs.read_catalog()['pending']])

    def test_dated_endpoints_do_not_collapse_into_the_family(self):
        table='<span>202609</span><table>'
        for code in ['doubao-seed-2-1-pro-260915','doubao-seed-2-1-pro-260628']:
            table+=f'<tr><td>字节跳动</td><td>{code}</td><td>语言</td><td>新发布</td><td>新模型</td></tr>'
        entries=list(feeds.ark(table+'</table>'))
        self.assertEqual([e.name for e in entries],['Seed 2.1 Pro','Seed 2.1 Pro · 260915'])
        models=[dict(id=e.api,name=e.name,vendor_id=3,api_id=e.api) for e in entries]
        doc='## 文本生成能力\n|[doubao-seed-2-1-pro-260915](https://example.com) |上下文窗口: 1024K |\n'
        doc+='|[doubao-seed-2-1-pro-260628](https://example.com) |上下文窗口: 256K |\n'
        doc+='## 决策评估能力\n|[doubao-seed-2-1-pro-260915](https://example.com) |上下文窗口: 128K |\n'
        rows=sources.ark_specs(models,'https://example.com/a.md',lambda _:doc)
        ctx={m:v['context_len'] for m,_,_,_,v in rows if 'context_len' in v}
        self.assertEqual([ctx[e.api] for e in entries],['256K','1024K'])
        self.assertEqual([e.api for e in feeds.qwen('<h3>2026-06-10</h3><h4>qwen-plus-2026-06-08</h4>'
                '<h4>qwen-plus-latest</h4><h4>text-embedding-v4</h4>')],['qwen-plus-2026-06-08','text-embedding-v4'])

    def test_model_specific_document_sections(self):
        doc=''.join('<table>Model code '+chr(96)+code+chr(96)+'\nSupported data types\n**Input token limit**\n'+size+'</table>'
                    for code,size in [('gemini-a','100'),('gemini-b','200')])
        row=next(sources.google('b','gemini-b','https://example.com/test.md',lambda _:doc))
        self.assertEqual(row[-1]['max_input'],'200')
        doc=''.join('[tab] '+code+'\n> [card] 最大输出Tokens\n>\n> '+size+'\n'
                    for code,size in [('GLM-4-Air','16K'),('GLM-4-AirX','4K')])
        row=next(sources.glm('x','glm-4-airx','https://example.com/test.md',lambda _:doc))
        self.assertEqual(row[-1]['max_output'],'4K')

    def test_media_price_scopes(self):
        models=[dict(id=n,vendor_id=6,name=n,api_id=None) for n in ('Speech-2.8','Music-2.5','Music-2.5+','I2V-01-Director')]
        doc=('|计费项|模型|单价 元/万字符|\n|同步|speech-2.8-hd|3.50|\n|同步|speech-2.8-turbo|2.00|\n\n'
             '|模型|单价 元/首|\n|Music-2.5+（已下线）|1.00|\n\n'
             '|模型|功能|单价 元/视频|\n|I2V-01 / I2V-01-Director|图生视频|1.5|')
        prices={mid:fields['api_price'][0] for mid,_,_,_,fields in
                sources.china_sheets(6,models,'https://example.com/prices.md',lambda _:doc)}
        self.assertNotIn('Music-2.5',prices)
        self.assertEqual(len(prices['Speech-2.8']['rows']),2)
        self.assertEqual(prices['Music-2.5+']['head'][-1],'单价 元/首')
        self.assertEqual(prices['I2V-01-Director']['rows'][0][-1],'1.5')

    def test_muse_versions_and_shared_google_prices(self):
        ids=['muse-ember-1.0','muse-ember-1.1','muse-ember-1.2']
        models=[dict(id=n,vendor_id=12,name=n,api_id=n) for n in ids]
        def grid(values):
            return '| Usage | Standard mode (per 1M tokens) |\n| Cached input | $0.01 |\n| Input | $'+values+' |\n| Output | $5 |\n'
        doc='\n### Muse Ember\n\n'
        for version,price in zip(ids,['1','2']):
            doc+='Version '+chr(96)+version+chr(96)+' rates:\n\n'+grid(price)+'\n'
        rows=sources.meta_cost(models,'https://example.com/rates.md',lambda _:doc)
        self.assertEqual({mid:v['api_price'][0]['rows'][0][0] for mid,_,_,_,v in rows},
                         {'muse-ember-1.0':'$1','muse-ember-1.1':'$2'})
        variants=[dict(id=n,vendor_id=10,name=n,api_id=n) for n in ['a','b','c']]
        doc='\n## Live\n'+', '.join('['+chr(96)+n+chr(96)+'](/docs/models/'+n+')' for n in ['a','b'])
        doc+='<table><tr><th>Feature</th><th>Paid Tier</th></tr><tr><td>Input price</td><td>$2</td></tr></table>'
        self.assertEqual([r[0] for r in sources.google_price(variants,'https://example.com/p.md',lambda _:doc)],['a','b'])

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

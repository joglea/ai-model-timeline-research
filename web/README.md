# ModelLog · AI 模型发布年鉴

[公网年鉴](https://modellog.xai-router.com/) · [本机服务](http://127.0.0.1:8751/) · [主站项目卡片](https://www.xai-router.com/#modellog) · [历史收录与来源](collection-report.md)

## 跨年时间线

发布时间线默认从 2023 年开始，按最新发布优先排列。右侧列出所有有数据的年份及当前年份的月份。点击更早的年份会切换到全部年份并定位，保留厂商和搜索条件。手机上可以横向滑动年份栏。

## 历史价格资料

`price_archive.json` 存放有日期和出处的价格资料。启动时在同一事务内导入 SQLite 的 `price_events`，文件内容未变时跳过。该表只由资料文件维护。修改资料请更新文件并重启服务，避免直接修改生成表。线上查询接口为 `/api/price-archive`。数据没有覆盖的档位、时间与型号均不外推。

- 厂商公告和历史官网价表优先。有些价表通过 [LM Prices](https://lmprices.com/methodology) 的日期索引定位，保留官网历史链接及索引供复核。仅能确定变动区间时，日期取新报价的可查存档日，区间写入备注。有明确生效日的记录使用生效日。媒体转述单列来源。
- [Models.dev](https://github.com/anomalyco/models.dev) 的目录快照取公开 Git 版本，附每条记录对应的版本链接及 [MIT 许可](models-dev-LICENSE.txt)。以目录入库日期为准，OpenRouter 托管价、国际站报价与国内平台美元折算价分别记录。目录更正和渠道变化都可能造成差异。国内平台的美元折算样本仅保留单个参考点。
- 每条记录指明型号、日期、档位、币种、单位、来源和事件类型。`prices`、`previous_prices` 和 `change_pct` 分别保存单价、同口径前价及有符号百分比。调价记录明确给出前价时优先用公告前价。前价为零或未知时不计算百分比。每千 tokens 折合每百万 tokens，服务单价沿用原单位。明确的标准首发价可供详情和模型对比读取，历史资料不会覆盖当前计价或参与自动采集的优先级判断。

## 价格历史

[价格历史](https://modellog.xai-router.com/#prices)展示已收录 API 报价的模型。模型列表的走势图标、模型对比的价格栏和模型详情都能直达指定型号。可按厂商、来源、时间范围和计费项筛选，顶部搜索框支持模型名、API ID 和厂商名。点击“降价”查看降幅排行，点击型号切换图表。默认查看全部时间，优先显示同档历史定价、每日采集，最后才使用第三方目录。可按来源单独查看[含首发价的型号](https://modellog.xai-router.com/#prices?source=launch)和[每日采集](https://modellog.xai-router.com/#prices?source=daily)。

- 选择图表右上角的价格系列可以查看不同档位、渠道及采集价。图中阶梯标记有日期的价格节点，虚线连接不连续的观测点。当前只有部分已核对口径的厂商标准报价会与同币种且价格相符的实采序列衔接。其他渠道或计价方式保留为独立曲线。点击历史价格节点可核对前价、本次报价、百分比、备注与公开来源。
- 首次回填收录 397 个模型的 2,233 条资料，包括 228 条厂商公告、价表存档和媒体记录，以及 2,005 条公开目录快照。118 个型号拥有明确首发价，含按时长或图像计费的项目。目录覆盖 12 家厂商，不等于全部厂商都公布过自营 API 价格。统计按模型去重，档位单独计数，仅表示本次导入范围。

- 分别比较输入、输出、缓存读取和服务单价。趋势图采用原币与原计费单位，人民币和美元汇率变化不计入调价。厂商统计以各日首档为准，图表可切换价表中的其他地区、时段或用量档位。
- 按北京时间取每日最后一次成功采集的报价，只比较同一来源和同一计价条件下最近一段记录。区间涨跌为末价相对期初价格的变化，零价转付费时单独标注。缺失日期不补值，虚线表示未采集到报价的间隔。采集日不等于厂商调价生效日。
- “历史报价”按日列出原币价格，点击日期或图上采集点可查原始报价表、当天较早的版本和资料来源。图表支持方向键和回车。无法提取可比数值的型号仅展示原始价表。第三方托管或历史目录的报价变化不代表厂商调价。
- `price_log.py` 在 SQLite 的 `price_history` 表中保留每版原始价表与来源链接。`price_observations` 按价表版本和采集日保存检查时间、来源名称和优先级。价格不变时复用版本，采集失败、该次没有报价或低优先级报价未被采用时不写入当天的观察记录。安装升级只迁移已有记录及有来源证据的报价日期。
- 每日采集和 `python -X utf8 collect.py --specs-only` 都会更新每日记录。线上分别读取 `/api/price-history` 和 `/api/price-archive`，离线版保留导出时的历史快照。执行 `python -X utf8 -m unittest test_modellog test_archive` 和 `node --test test_history.cjs test_timeline.cjs test_compare.cjs test_list.cjs test_cost.cjs` 可检查导入、迁移、重复采集、异常回滚与涨跌计算。

## 模型列表

[模型列表](https://modellog.xai-router.com/#list)按版本展示数据库中的全部模型。点击模型名称查看规格与来源，点击表头切换升降序。可按厂商、类型、年份、上下文和 API 价格筛选。“更多筛选”支持发布起止日期、最大输出、权重状态、输入输出类型和收藏。日期沿用时间线的主要发布节点，仅精确到月份的记录在该月与日期区间有交集时显示。

上下文和最大输出按首个标注值比较，K 按千、M 按百万计算。API 价格先换算为所选币种，再按计费单位分组排序。选定单位后可以对输入价、输出价或服务单价设置上下限，包含边界值。切换币种时区间同步折算。明确的输入长度阶梯按用量匹配，分时取首时段，不使用缓存优惠作为普通输入价。点击单价或“查看报价”可查完整计价条件，无法提取可比价格的记录不参与数值筛选。缺失项排在最后。

每页可选 25、50、100 条或显示全部。表头复选框只操作当前页，跨页、切换筛选或排序会保留已选模型。点击底部“去对比”即可查看横向对比表。手机上左右滑动表格查看其余参数，勾选框和模型名会固定在左侧。

实现位于 `public/list.js` 和 `public/list.css`。重新导出离线版后运行 `node --test test_list.cjs test_compare.cjs` 可检查排序、筛选和报价解析。

## API 费用计算

在模型列表或模型对比的“API 费用计算”中填写单次输入与输出 tokens、缓存命中率和每天调用次数。默认输入和输出各 1,000 tokens，命中率 0%，每天调用 100 次。命中率支持 0 到 100 的小数百分比，其他用量接受非负整数。两页共用同一组设置，在当前浏览器中保存。点击“单次”“每日”或“每月”可切换费用升序、降序。列表表头和对比页排序菜单也提供相同选项。点击金额可查看普通输入、缓存读取、输出和各周期费用的计算明细。

单次费用 =（未命中输入量 × 普通输入价 + 命中输入量 × 缓存读取价 + 输出量 × 输出价）÷ 1,000,000。每日费用为单次费用乘以每天调用次数，每月按 30 天相同用量估算。费用使用未舍入的数值计算及排序。

命中率表示单次输入 tokens 中按缓存读取价计费的比例。输入长度阶梯按完整输入量匹配，K 代表千，M 代表百万。普通输入价和缓存读取价取同档位、同时段，其他条件采用首张价表的基础模式或首时段。没有适用的缓存读取价时，全部输入按普通单价估算并显示提示。思考 tokens 应计入实际计费的输出量。估算不另计缓存写入、存储、工具调用、图片、搜索或时长费用。

超出已知单次用量上限时会提示，仅作费用参考，不模拟拆分。超出明确报价区间，或用量大于零但缺少相应 token 单价时，显示原因并排到最后。单项为零时可仅按另一项计算。实际费用取决于供应商账单和实际用量。

实现位于 `public/cost.js`、`public/cost.css` 和 `public/prices.js`。运行 `node --test test_cost.cjs test_list.cjs test_compare.cjs` 验证计价、排序和筛选。

## 横向对比模型

在[模型对比](https://modellog.xai-router.com/#models)点击“添加模型”，可按厂商、名称或 API ID 搜索，也可只看收藏。切换厂商会保留已勾选的版本。时间线、收藏和详情页也能加入对比。第一次进入时若尚未选择，页面会展示标有“示例组合”的三款模型。

表格每列对应一个型号，左侧为对比项目。点击型号可查看资料来源。发布日期沿用时间线的主要节点，另外列出有区别的 API 上线与权重发布日期。点击“查看原价”核对原始价表及条件。右上角可按输入价、输出价或服务单价重排各列，也可恢复选择顺序。横向滚动或点击箭头可查看更多列。“只看差异”会隐藏相同的项目。

对比内容读取同一份模型目录。已确认的清单保存在当前浏览器，线上版的“复制链接”会带上公开型号 ID、输入和输出 token 数、缓存命中率、每天调用次数、排序和差异筛选状态。旧链接缺少这两个用量参数时，默认按 0% 命中率和每天 100 次计算。链接重新打开时按数据库最新资料和访问者的币种偏好展示，不包含个人收藏。离线版读取导出时的快照。

实现位于 `public/compare.js` 和 `public/compare.css`。运行 `python server.py --export` 后可执行 `node --test test_compare.cjs` 验证报价摘要、目录重试和离线数据。

## 人民币与美元换算

两张表共用 `public/prices.js` 和当前浏览器的币种偏好，默认人民币。不同厂商的同单位价格可直接比较。按百万 tokens、秒、张等不同单位计费的项目分别排序。换算与排序使用未舍入的数值，换算金额显示至多六位有效数字。首发价按页面所示汇率换算，历史原价和采集价表保留原币。

`modellog-collector` 启动时和此后每 30 分钟检查[欧洲央行每日参考汇率](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html)。以同一日的人民币兑欧元报价除以美元兑欧元报价，得到每美元对应的人民币数。主源无法读取时查询仅限 ECB 的 Frankfurter 接口。均失败时保留已核验的最后一条记录，5 分钟后重试。每个报价日期对应 SQLite 表 `exchange_rates` 中的一条记录，检查时间采用 UTC。汇率变化不修改厂商原价和价格历史。

在线页面加载时读取数据库汇率，前台页面约每 15 分钟检查一次 [汇率接口](https://modellog.xai-router.com/api/exchange)。上次成功检查距今超过 2 小时或报价日期超过 4 天时，页面标记为缓存。无有效记录时显示原币，价格按原币种和单位分别排列。离线版使用导出时的汇率快照。参考汇率用于比较成本，实际结算以服务商和支付渠道为准。

## 在本机运行

网页由 Python 提供，数据存入本目录的 `models.sqlite3`。两个进程由 PM2 管理。双击 `start.cmd` 会检查网页服务，必要时用 PM2 启动并打开浏览器。检查采集进程请用 `pm2 status`。

迁移到另一台 Windows 机器时，需要 Python 3.10 或以上版本、Node.js 和 PM2。在本目录的 PowerShell 中运行下列命令。已安装 PM2 时可跳过第一行。

```powershell
npm install --global pm2
$env:MODELLOG_PYTHON = (Get-Command python.exe).Source
python -m pip install -r requirements.txt
python -X utf8 -m unittest -v test_modellog
pm2 start ecosystem.config.cjs
pm2 save
```

本机默认解释器为 `C:/Python314/python.exe`。网页进程为 `modellog`，每天采集的常驻进程为 `modellog-collector`。PM2 守护进程运行时会自动重启异常退出的服务。保存进程列表后，可用 `pm2 resurrect` 恢复已保存的整组进程。Windows 重启后的自动恢复取决于这台机器的 PM2 启动配置。

- 查看采集结果可打开网页的“数据说明”，或用 `pm2 logs modellog-collector --lines 50 --nostream`。
- 检查服务可访问 [健康检查](http://127.0.0.1:8751/healthz)，返回厂商、版本和时间记录数量。
- 修改 Python 代码后按需运行 `pm2 restart modellog` 或 `pm2 restart modellog-collector`。静态页面改动刷新即可生效。
- Cloudflare Tunnel 的公网主机名为 `modellog.xai-router.com`，源站为 `http://127.0.0.1:8751`。保留原始主机名及转发头。只转发网页服务，不把项目目录作为静态文件站点。

## 自动采集与核查

每天北京时间 08:00 检查 12 家厂商的 17 个官网、官方开发文档、公告或仓库入口。首次启动或断电后，根据最近一个 08:00 以来的日志补采。网络错误会短暂重试，采集失败的入口每小时再试，成功的来源独立提交。采集进程需要本机开机、可联网且 PM2 正在运行。北京时间写入数据库日志，终端时间可随系统时区显示。

| 操作 | 命令 |
| --- | --- |
| 立即检查全体日常入口 | `python -X utf8 collect.py` |
| 仅更新人民币与美元汇率 | `python -X utf8 collect.py --rates-only` |
| 单独检查指定来源 | `python -X utf8 collect.py --only deepseek claude` |
| 同时读取两份年度归档和人工整理的历史资料 | `python -X utf8 collect.py --history` |
| 重建单文件离线版 | `python -X utf8 server.py --export` |

来源配置在 `collect.py` 的 `SOURCES`，解析逻辑在 `feeds.py`。按厂商、规范化型号和事件种类去重，保留已有明确日期并补全可核实的月份。人工补录的里程碑保存在 `history.json`。采集不会因旧公告从官网消失而删除数据。网页改版、新的型号命名或官方撤稿可能造成遗漏。遇到连续失败或条数明显异常时，检查原始页面及解析规则，修复后用 `--only` 补采。返回成功表示读取并识别到了记录，不能证明已覆盖站点全部版本。

## 日期和数据库

“全部记录”每个版本展示一个主要节点。“模型发布”排除仅有研究、模型卡、平台上架或下线资料的版本。另可分别查 API 上线、开放权重、平台上线、研究发布或模型卡记录。日期保留原始精度，只有月份时不推算具体日期。历史模型卡记录按官方仓库的 README 提交时间标注。点击型号可查看多条记录和出处。

- `vendors`、`models`、`events` 分别保存厂商、版本、时间记录。`sources` 与 `evidence` 保存原文及关联关系。每个版本仅一个主要节点，每条记录需有来源。部分型号附有上下文、输出上限或每百万 tokens 的美元首发价格，未核实的字段留空。
- `collection_log` 记录每个入口的时间、结果、识别和新增数及报错，`imports` 记录导入关联。用 SQLite 查询最近结果可执行 `SELECT * FROM collection_log ORDER BY id DESC LIMIT 20;`。
- 通过本机地址直接访问时，收藏保存在 `bookmarks`。公网与离线版收藏保存在访问者的浏览器中。公网无法写入本机收藏。离线版 `ModelLog.html` 是导出时的快照，不会自动联网更新。
- 每天首次采集前通过 SQLite 备份接口生成 `backups/YYYY-MM-DD.sqlite3`，保留最近 14 份日期备份。恢复时先停止两个进程，另存现有数据库，使用核实过的备份恢复后重启。备份可能包含个人收藏，请妥善保存。
- 缺少数据库时由 `catalog.sql` 创建基础表并导入本次完整快照，采集进程另行创建运行记录表。SQL 快照不含个人收藏和运行日志。已有数据库不会被该脚本覆盖。更新现有 80 条的旧版数据库时，先备份再执行一次 `--history`。

页面资源位于 `public/`，字体和图标已内置，许可见 `public/LICENSES.txt`。需要重建这些资源时执行 `npm ci` 和 `python assets.py`。

## 规格与报价采集

每天采集发布记录后，`modellog-collector` 会继续刷新模型详情。已有版本也会检查更新。运行 `python -X utf8 collect.py --specs-only` 可以只刷新规格与报价。使用 `--only` 时，参数只限定公告入口，随后仍会统一核对规格。项目无需模型 API 密钥，不调用付费推理。

- `model_specs` 与 `models` 按 `model_id` 一对一关联。公开接口在每个版本的 `spec` 中返回详细字段。早期手工核实的字段仍保存在 `models`，页面优先读合并后的数据。
- `context_len`、`max_input`、`max_output` 和 `position_limit` 分别对应上下文窗口、最大输入、最大输出及仓库配置上限。未公布的标为未知，不能直接相加或互换。原文中的 K、M 和分档说明原样保留。图像、音频和视频模型有时按像素、时长或字符计费，不一定有文本输出上限。
- `input_types` 与 `output_types` 支持多种模态。若只能从用途推断，页面会标明“按任务归类”，对应证据等级为 5。模型卡的任务标签表示主要模态，未必包含全部可选模态。
- `openness` 区分开放权重、未开放权重、只核实了 API 与未知。另有 `license`、`weights_url`、`features` 和 `availability`。公开权重不意味着公开训练数据，也不能单凭权重状态判断能否商用。
- `api_price` 存放 JSON 表格，分别保留区域、币种、计价方式及阶梯条件。历史发售价仍在 `models.launch_price`。`price_history` 记录本站收录到的报价表版本，原始采集结果、来源或解析更正都可能产生新版本。记录时间不等同于调价生效时间。
- `evidence` 是按字段保存的来源、链接、优先级及记录日期。优先采用官网、模型卡和官方仓库。缺失项补充 [Models.dev](https://models.dev/)、[LiteLLM](https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json) 和 [OpenRouter](https://openrouter.ai/models) 的参考资料。已下线型号可能保留旧报价。第三方托管规格与厂商服务可能有差异。
- `spec_log` 按检查项保留运行结果。按字段合并时失败的检查不清空旧数据，下一次会单独重试。若某个官网持续失败，应核对字段来源日期和该网站页面结构。缓存目录 `.spec-cache` 仅用于 HTTP 条件请求。
- `spec_sources.py` 包含解析和型号匹配逻辑，`spec_pages.json` 保存已核对的单型号文档与公开配置链接，`spec_archive.json` 保存补录的历史资料。每日运行会读取新的公告、官网规格表、公开目录和仓库，一旦有匹配版本即补全数据。历史补录条目本身是固定快照，官网目录未列出的新名称可能仍需要手动补配。

按版本查询详情可用下列 SQL。

```sql
SELECT v.name AS vendor, m.name, s.context_len, s.max_input, s.max_output,
       s.input_types, s.output_types, s.openness, s.license, s.weights_url,
       s.api_price, s.evidence
FROM models m JOIN vendors v ON v.id=m.vendor_id
LEFT JOIN model_specs s ON s.model_id=m.id
ORDER BY v.position, m.name;
```

[分厂商覆盖情况](spec-report.md)按备份日期统计。页面的“数据说明”显示当前检查状态。

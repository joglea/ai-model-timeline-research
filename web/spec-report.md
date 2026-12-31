# ModelLog 参数与 API 价格核查

2027 年 1 月 1 日（北京时间）复查了上轮剩下的 5 个缺价版本和 12 个待核名称。补到 1 份含金额的历史价表、4 条计费说明、12 个有日期证据的型号和 18 条历史价格记录。

[逐项核对表](price-review.csv) · [全量模型表](model-audit.csv) · [12 个型号的日期证据](pending-api.csv)

## 5 个缺价版本

每行的日期对应所列事件。价表观察日、活动日期和核对日另见原始资料。

| 版本 | 事件日期 | 日期证据 | 查到的计费信息 | 计费依据 |
| --- | --- | --- | --- | --- |
| doubao-1-5-thinking-pro-m-250415 | 2025-04-21 | [平台接入](https://docs.coze.cn/guides_model_release_note) | 官网同页明确列出 M-250415。每百万 tokens 输入 4 元、输出 16 元，批量为 2 元、8 元。 | [官网存档](https://web.archive.org/web/20250519152332/https://www.volcengine.com/docs/82379/1536428) |
| gemini-1.5-flash-8b-exp-0924 | 2024-09-24 | [API 上线](https://aistudio.google.com/docs/changelog) | 公告说明可免费访问，未找到该快照单列的付费价格。 | [官方公告](https://developers.googleblog.com/en/updated-gemini-models-reduced-15-pro-pricing-increased-rate-limits-and-more/) |
| lyria-realtime-exp | 2025-05-20 | [API 上线](https://aistudio.google.com/docs/changelog) | 社区在 2026-02-15 记录实验期可免费试用。未找到官方价格。 | [报道或社区参考](https://github.com/dobby1738assistant/lyria-music/blob/fc6658295bf96518200e962c7aa0b52553ce5d20/README.md) |
| qwen4-max-preview | 2026-11-11 | [平台上线](https://help.aliyun.com/zh/model-studio/newly-released-models) | Token Plan 预览期 Credits 低至 2 折，个人版夜间再享 4 折。 | [官方公告](https://help.aliyun.com/zh/model-studio/token-plan-product-updates) |
| doubao-seed-world-1-0-preview-261215 | 2026-12-16 | [公开预览](https://www.ithome.com/1/042/670.htm) | 初始化按次，实时交互按百万 tokens。仅获邀用户可查金额。 | [官方公告](https://ark.volcengine.com/region:cn-beijing/docs/model-pricing#world-model-pricing) |

豆包 M 版的方舟公告精确到 2025 年 4 月，4 月 21 日是扣子的接入日。计费金额取自 5 月 19 日存档中的共用价表。Seed World 在 12 月 16 日亮相，[12 月 29 日的官方公告](https://seed.bytedance.com/zh/blog/world-model-seedworld-launch)确认已对获邀企业开放，邀测起始时间仅记到月。

Google [官方示例](https://github.com/google-gemini/cookbook/commit/562222303425cde28e1bd9a07637d8db5eb7ec91)用于核对 Lyria 的接口和时间。社区试用说明只用于注明当时的体验。[千问预览期存档](https://web.archive.org/web/20261112180617/https://help.aliyun.com/zh/model-studio/token-plan-personal-overview)与后续公告的截止时刻有出入，采用官方更新记录的实际下线时间 11 月 25 日 10:00（北京时间）。原 ID 此后路由至正式版。

## 12 个待核名称

这 12 个名称已匹配到具体接口和官网价表。日期分别来自 1 个平台上线节点、1 个迁移节点、7 个开发工具或示例接入记录、3 个社区记录。均未据此推断 API 首发日。

| 型号 | 日期 | 日期证据 | 交叉核验 | 厂商报价（人民币） |
| --- | --- | --- | --- | --- |
| Seedance 2.0 Mini | 2026-06-15 | [火山方舟体验中心 · IT之家报道](https://www.ithome.com/0/964/672.htm) | [接入提交](https://github.com/eriklee1895/writing-agent-harness/commit/50e486442a991080d9f9c4f5b7cf3c98f9707e05) | [视频每百万 tokens，输入不含视频 23 元、含视频 14 元](https://ark.volcengine.com/region:cn-beijing/docs/model-pricing) |
| Seedream 4.0 · 260415 | 2026-11-24 | [火山方舟 · 第十批模型下线及替换计划](https://ark.volcengine.com/region:cn-beijing/docs/model-deprecation-notice#tenth-deprecation-plan) | [别名与接入提交](https://github.com/hoobnn/modelbay/commit/c9c4600b73e61c4a72019f93e3eee03224326c58) | [输入图免费，输出 0.20 元/张](https://ark.volcengine.com/region:cn-beijing/docs/model-pricing) |
| CogVideoX-2 | 2025-02-10 | [智谱 · GLM Cookbook](https://github.com/MetaGLM/glm-cookbook/commit/938a02ae60ae44a4f614fed206841105c94d5a6a) | [官方 SDK](https://github.com/MetaGLM/zhipuai-sdk-python-v4/commit/b20509d1844a05876f7824de0b1de9ec5d092f81) | [标准 0.50 元/次，批量 0.25 元/次](https://docs.bigmodel.cn/cn/guide/start/pricing) |
| CogVideoX-Flash | 2024-12-27 | [NextChat · 免费模型接入请求](https://github.com/ChatGPTNextWeb/NextChat/issues/5921#issuecomment-2563481978) | [独立请求](https://github.com/fruitbars/simple-one-api/issues/91) | [免费](https://docs.bigmodel.cn/cn/guide/start/pricing) |
| CogView-3-Flash | 2024-12-27 | [NextChat · 免费模型接入请求](https://github.com/ChatGPTNextWeb/NextChat/issues/5921#issuecomment-2563481978) | [独立请求](https://github.com/fruitbars/simple-one-api/issues/91) | [免费](https://docs.bigmodel.cn/cn/guide/start/pricing) |
| GLM-4-AirX | 2024-06-05 | [Dify · 智谱模型接入请求](https://github.com/langgenius/dify/issues/4959) | [官方示例](https://github.com/MetaGLM/glm-cookbook/commit/4948fb363fc321867ffa647613d79a9c6d5fac97) | [每百万 tokens 输入、输出各 10 元](https://docs.bigmodel.cn/cn/guide/start/pricing) |
| GLM-4-Assistant | 2024-08-09 | [智谱 · Python SDK](https://github.com/MetaGLM/zhipuai-sdk-python-v4/commit/a595c9ee5e82e1802fade5108f4b24379b2e5d05) | [PyPI 发布包](https://pypi.org/project/zhipuai/2.1.4.20230809.1/) | [每百万 tokens 输入、输出各 5 元](https://docs.bigmodel.cn/cn/guide/start/pricing) |
| GLM-Realtime-Air | 2026-01-10 | [社区 · GLM Realtime 演示项目](https://github.com/winsonwq/glm-realtime-demo/commit/e3499d43955f06474c05757643ee43699d735bca) | [SDK 问题记录](https://github.com/MetaGLM/glm-realtime-sdk/issues/21) | [音频 0.30 元/分钟，视频 2.10 元/分钟](https://docs.bigmodel.cn/cn/guide/start/pricing) |
| GLM-Realtime-Flash | 2026-01-10 | [社区 · GLM Realtime 演示项目](https://github.com/winsonwq/glm-realtime-demo/commit/e3499d43955f06474c05757643ee43699d735bca) | [SDK 问题记录](https://github.com/MetaGLM/glm-realtime-sdk/issues/21) | [音频 0.18 元/分钟，视频 1.20 元/分钟](https://docs.bigmodel.cn/cn/guide/start/pricing) |
| Rerank | 2025-09-11 | [社区 · zai-rs 重排序接口](https://github.com/AnlangA/zai-rs/commit/7353bcb9f0d45f94ed5860d55591115e5c693a63) | [接口文档](https://docs.bigmodel.cn/api-reference/模型-api/文本重排序) | [每百万 tokens 0.80 元](https://docs.bigmodel.cn/cn/guide/start/pricing) |
| I2V-01 | 2025-04-09 | [MiniMax · MCP 0.0.1](https://pypi.org/project/minimax-mcp/0.0.1/) | [官方提交](https://github.com/MiniMax-AI/MiniMax-MCP/commit/4161cd57e94826b30b17131ff78463c305651930) | [720p、6 秒，每条 3 元](https://platform.minimax.cn/docs/guides/pricing-paygo) |
| T2V-01 | 2025-04-09 | [MiniMax · MCP 0.0.1](https://pypi.org/project/minimax-mcp/0.0.1/) | [官方提交](https://github.com/MiniMax-AI/MiniMax-MCP/commit/4161cd57e94826b30b17131ff78463c305651930) | [720p、6 秒，每条 3 元](https://platform.minimax.cn/docs/guides/pricing-paygo) |

Seedream 4.0 的 260415 和 20260415 是同一接口的两个标识，采用迁移日期。智谱 Flash 两款依据 12 月 27 日明确写出两个 ID 的评论，未沿用主题创建日期。MiniMax 的发布包中可以区分基础版、实时版和导演版。

本次补入的 18 条历史价格记录包括[豆包 M 版](https://web.archive.org/web/20250519152332/https://www.volcengine.com/docs/82379/1536428)标准和批量两档、[Seedance Mini](https://web.archive.org/web/20260622062744/https://www.volcengine.com/docs/82379/1544106?lang=zh)两档、[智谱价表存档](https://web.archive.org/web/20260911012639/https://docs.bigmodel.cn/cn/guide/start/pricing)的 11 档、[AirX 早期计价摘录](https://github.com/lm-sys/FastChat/issues/3420)以及 [MiniMax 价表监测](https://fourzerotwo.app/changes/1327)的两个型号。每条都标为查到报价的日期，不能据此确定首发价或调价日。

## 原始清单汇总

176 个缺价版本中，163 个找到历史金额，含官网或其存档 155 个、报道或目录参考 8 个。另有 11 个只找到免费或试用说明，1 个仅有套餐折扣，1 个只有邀测计费规则。金额记录包含注明适用范围的系列价和地区价。

| 厂商 | 原缺价数 | 有金额 | 仅免费或试用说明 | 套餐折扣 | 邀测计费 |
| --- | ---: | ---: | ---: | ---: | ---: |
| OpenAI | 1 | 1 | 0 | 0 | 0 |
| Google | 23 | 13 | 10 | 0 | 0 |
| DeepSeek | 10 | 10 | 0 | 0 | 0 |
| 阿里千问 | 82 | 81 | 0 | 1 | 0 |
| 月之暗面 | 2 | 2 | 0 | 0 | 0 |
| 字节跳动 | 50 | 49 | 0 | 0 | 1 |
| MiniMax | 1 | 1 | 0 | 0 | 0 |
| xAI | 1 | 1 | 0 | 0 | 0 |
| 小米 | 6 | 5 | 1 | 0 | 0 |
| 合计 | 176 | 163 | 11 | 1 | 1 |

在[模型列表](https://modellog.xai-router.com/#list)选择「API 价格」中的「有历史计费资料」，点击对应标签可查看原币、单位、条件与出处。这些资料不参与当前费用估算或排序。

36 个待核名称均有官网价表和可查的时间节点。原有 24 个已收录，本轮新增 12 个。历史资料、平台接入与社区记录单独标记，只有确认为 API 上线的事件进入该筛选。

### 参数变化

| 范围 | 上下文 | 最大输入 | 最大输出 | 服务状态 | 输入和输出有依据 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 核查前的 176 个版本 | 28 | 16 | 14 | 2 | 122 |
| 核查后的同一批版本 | 98 | 85 | 105 | 146 | 166 |

输入与输出依据包括官方文档、模型任务标签和目录资料。只从用途推断的记录不计入。图像、视频和向量模型按各自的分辨率、秒数、字符或向量维度说明。不同模式下的最大输入和最大输出可能无法同时使用。

## 核对示例

- [百炼下线公告](https://help.aliyun.com/zh/model-studio/model-depreciation)与[旧价表](https://web.archive.org/web/20260303073552/https://help.aliyun.com/zh/model-studio/model-pricing)交叉核对，区分内地、国际和全球报价。Qwen4-Max-Preview 只记录套餐折扣说明。
- [火山方舟模型列表存档](https://web.archive.org/web/20260206040032/https://www.volcengine.com/docs/82379/1330310)确认 Doubao 1.5 Pro 32K 后期支持 128K 上下文和 16K 最大回答。Seed 2.0 的不同子系列分别展示。
- [智谱模型概览](https://docs.bigmodel.cn/cn/guide/start/model-overview)与[核心参数表](https://docs.bigmodel.cn/cn/guide/start/concept-param)对 GLM-4.1V-Thinking-Flash 给出不同上限，按概览保留 16K，在详情注明接口参数表的 32768。
- [DeepSeek 更新日志](https://api-docs.deepseek.com/zh-cn/updates/)单列 Speciale 临时接口。[小米调价公告](https://mimo.mi.com/docs/zh-CN/news/latest/v2.5-price-update)按 5 月 27 日生效日记价。[MiniMax API 更新](https://platform.minimax.cn/docs/release-notes/apis)明确了海螺 2.3 Fast 的上线日。

## 全量快照

| 厂商 | 版本 | 上下文 | 最大输入 | 最大输出 | 模态有据 | 厂商价表 | 参考价表 | 本轮历史资料 | 开放权重 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| OpenAI | 126 | 87 | 68 | 87 | 124 | 97 | 10 | 1 | 10 |
| Anthropic | 36 | 29 | 35 | 35 | 35 | 23 | 12 | 0 | 0 |
| Google | 160 | 58 | 87 | 93 | 125 | 48 | 28 | 23 | 51 |
| DeepSeek | 83 | 37 | 6 | 21 | 78 | 2 | 11 | 10 | 77 |
| 阿里千问 | 462 | 219 | 103 | 130 | 410 | 172 | 21 | 82 | 208 |
| 月之暗面 | 28 | 15 | 10 | 11 | 21 | 5 | 6 | 2 | 19 |
| 智谱 AI | 109 | 58 | 15 | 38 | 97 | 50 | 2 | 0 | 68 |
| 字节跳动 | 103 | 61 | 34 | 48 | 97 | 31 | 1 | 50 | 22 |
| MiniMax | 45 | 14 | 5 | 10 | 44 | 30 | 6 | 1 | 15 |
| xAI | 28 | 11 | 13 | 13 | 24 | 14 | 8 | 1 | 2 |
| Meta | 54 | 43 | 1 | 8 | 54 | 12 | 6 | 0 | 39 |
| 小米 | 33 | 18 | 2 | 8 | 31 | 7 | 1 | 6 | 27 |
| 合计 | 1267 | 650 | 379 | 502 | 1140 | 491 | 112 | 176 | 538 |

厂商价表和参考价表包含先前采集且仍保留的记录。实际可调用状态请查看详情。无 API 的权重版和研究模型未列入本轮缺价名单。

[历史来源和版本数](collection-report.md) · [维护说明](README.md)

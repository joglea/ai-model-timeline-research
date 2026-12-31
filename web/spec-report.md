# ModelLog 参数与 API 价格核查

2026 年 12 月 31 日，按上次核查留下的两份名单复查。共核对 212 条，涵盖 176 个缺价版本和 36 个待核 API 名称。

[本轮逐项核对表](price-review.csv) · [全量模型表](model-audit.csv) · [仍待确定日期](pending-api.csv)

## 176 个缺价版本

162 个找到历史金额，其中 154 个有官网或其存档依据，8 个为报道或目录参考。另有 9 个只找到免费层、试用或限时免费说明，5 个仍缺公开的独立单价。这里统计的是有据可查的计费信息，包含明确标注的系列价和地区价。

| 厂商 | 原缺价数 | 有金额 | 仅免费或试用说明 | 缺独立价表 |
| --- | ---: | ---: | ---: | ---: |
| OpenAI | 1 | 1 | 0 | 0 |
| Google | 23 | 13 | 8 | 2 |
| DeepSeek | 10 | 10 | 0 | 0 |
| 阿里千问 | 82 | 81 | 0 | 1 |
| 月之暗面 | 2 | 2 | 0 | 0 |
| 字节跳动 | 50 | 48 | 0 | 2 |
| MiniMax | 1 | 1 | 0 | 0 |
| xAI | 1 | 1 | 0 | 0 |
| 小米 | 6 | 5 | 1 | 0 |
| 合计 | 176 | 162 | 9 | 5 |

新增 250 条带日期、单位和来源的历史价格记录。旧清单中原已有 42 个版本包含部分历史价格。本次新增记录包含旧资料的补充和分档，不能按新增型号或降价次数理解。

在[模型列表](https://modellog.xai-router.com/#list)打开「API 价格」并选择「有历史价表」，点击日期可查看原币、区域、限制和证据链接。存档日表明当时查到该标价。明确调价的公告另标生效日。历史参考价与当日采集分开保存，避免影响当前费用计算和排序。

### 仍缺独立单价的 5 个版本

- [doubao-1-5-thinking-pro-m-250415](https://ark.volcengine.com/region:cn-beijing/docs/model-deprecation-announcement-2025) 确认 250415 的 M 版参数和下线时间。仅查到同系列其他版本或下线后的价格，未采用。
- [gemini-1.5-flash-8b-exp-0924](https://web.archive.org/web/20250701035635/https://ai.google.dev/gemini-api/docs/models) 实验端点与后续 8B 正式版分列，未找到该快照单列报价。
- [lyria-realtime-exp](https://aistudio.google.com/docs/changelog) 已核对下线公告。没有找到实时实验端点单价，后续按首付费的 Lyria 系列计费不同。
- [qwen4-max-preview](https://help.aliyun.com/zh/model-studio/token-plan-product-updates) 预览期披露套餐 Credits 折扣，未查到独立的按量标价。
- [doubao-seed-world-1-0-preview-261215](https://ark.volcengine.com/region:cn-beijing/docs/model-pricing) 官方仅向获邀客户在控制台展示单价。

### 参数变化

| 范围 | 上下文 | 最大输入 | 最大输出 | 服务状态 | 输入和输出有依据 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 核查前的 176 个版本 | 28 | 16 | 14 | 2 | 122 |
| 核查后的同一批版本 | 98 | 85 | 105 | 146 | 166 |

输入与输出依据包括官方文档、模型任务标签和目录资料。只从用途推断的记录不计入。图像、视频和向量模型按各自的分辨率、秒数、字符或向量维度说明。不同模式下的最大输入和最大输出可能无法同时使用。

## 36 个待核名称

36 个均已核对官网价表和输入输出类型。24 个有日期依据，纳入目录的包括智谱 14 个、MiniMax 9 个和字节跳动 1 个。12 个缺可靠的首次发布或上架日期，保留在待核表，每日继续核对原厂价表。

| 已收录的日期类型 | 数量 |
| --- | ---: |
| 平台上线 | 2 |
| 模型卡记录 | 12 |
| 官方发布 | 4 |
| API 上线 | 2 |
| 第三方上架 | 4 |

只有官方发布和 API 上线直接按发布节点展示。平台上架、开发工具支持、模型卡和第三方实测都注明来源。仅查到月份时保留到月。待核表中的“已确认存在的日期”可以用于追查更早的公告，不能作为首发日。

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
| Google | 160 | 58 | 87 | 93 | 125 | 48 | 28 | 21 | 51 |
| DeepSeek | 83 | 37 | 6 | 21 | 78 | 2 | 11 | 10 | 77 |
| 阿里千问 | 462 | 219 | 103 | 130 | 410 | 172 | 21 | 81 | 208 |
| 月之暗面 | 28 | 15 | 10 | 11 | 21 | 5 | 6 | 2 | 19 |
| 智谱 AI | 101 | 53 | 15 | 35 | 89 | 42 | 2 | 0 | 68 |
| 字节跳动 | 101 | 61 | 34 | 48 | 95 | 29 | 1 | 48 | 22 |
| MiniMax | 43 | 14 | 5 | 10 | 42 | 28 | 6 | 1 | 15 |
| xAI | 28 | 11 | 13 | 13 | 24 | 14 | 8 | 1 | 2 |
| Meta | 54 | 43 | 1 | 8 | 54 | 12 | 6 | 0 | 39 |
| 小米 | 33 | 18 | 2 | 8 | 31 | 7 | 1 | 6 | 27 |
| 合计 | 1255 | 645 | 379 | 499 | 1128 | 479 | 112 | 171 | 538 |

厂商价表和参考价表包含先前采集且仍保留的记录。实际可调用状态请查看详情。无 API 的权重版和研究模型未列入本轮缺价名单。

[历史来源和版本数](collection-report.md) · [维护说明](README.md)

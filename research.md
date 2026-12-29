# AI 模型发布时间线｜收录范围与展示建议

2026-12-28 调研 · 面向中文 AI 用户和开发者，兼顾内容创作者。收录顺序是产品建议，样本用于验证展示逻辑。

**建议先做一条能切换日期口径的时间线。** 默认看哪家发布了什么，点开一条记录，就能查到它比上一代多了什么、哪天能用、从哪里能用。首批覆盖 7 家国内、5 家海外研发方。站内同一模型只建一页。

> **智谱　GLM-5.4**　｜　2026 年 11 月 23 日上线　｜　通用 · 编程
>
> 视觉编程可用于视频制作、游戏开发和 3D 建模。标准 API 在 **9 天后** 上线，支持图像、视频和文件输入，提供 1M 上下文与 128K 最大输出。[查看两次官方记录](https://docs.bigmodel.cn/cn/update/new-releases)

## 一、哪些厂商值得收录

筛选时先看中文用户是否熟悉、开发者是否在使用，再看能否补上独特的技术路线或历史节点，以及能否从官方找到可持续核实的发布记录。国内应用和 API 使用分别参考 [QuestMobile](https://www.questmobile.cn/research/report/2046482337382842370/) 与 [OpenRouter](https://openrouter.ai/state-of-ai/2026)，两种数据不合并计分。

### 首批 12 家 · 通用、推理与编程

| 研发方 | 建议跟踪的系列 | 值得展示的差异 | 依据 |
|---|---|---|---|
| DeepSeek 深度求索 | V、R 系列 | 区分预览、转正与同一 API 名下的版本更新。 | [S14](https://api-docs.deepseek.com/zh-cn/updates/) · [S15](https://api-docs.deepseek.com/zh-cn/news/news260424/) |
| 阿里巴巴 | Qwen 千问 | 同代不同尺寸经常分批开放。分列权重下载与百炼各区域上架。 | [S16](https://github.com/QwenLM/Qwen3.8/blob/main/README.md) · [S17](https://help.aliyun.com/zh/model-studio/newly-released-models) |
| 字节跳动 | 豆包 Seed | 一次发布中有 Pro、Lite、Mini 和 Code，合为一个可展开的系列。 | [S18](https://seed.bytedance.com/zh/blog/seed2-0-%E6%AD%A3%E5%BC%8F%E5%8F%91%E5%B8%83) · [S19](https://docs.volcengine.com/docs/ark/model-release-announcement?lang=zh) |
| 智谱 Z.ai | GLM | 读者可以查到模型发布后过了多久才开放 API。 | [S20](https://docs.bigmodel.cn/cn/update/new-releases) |
| 月之暗面 | Kimi K 系列 | 区分网页、API 和权重，补充旧版退役及替代建议。 | [S21](https://www.kimi.com/news/kimi-k3) · [S22](https://www.kimi.com/news/kimi-k3-open-source) · [S23](https://platform.kimi.com/docs/changelog) |
| MiniMax | M 系列 | 同一份官方日志还包含图像、视频和音频，后续扩展方便。 | [S24](https://platform.minimax.cn/docs/release-notes/models) |
| 小米 | MiMo | 补上国内开发者关心的推理与编程模型，记录下载和托管入口。 | [S25](https://mimo.xiaomi.com/blog) · [S2](https://openrouter.ai/state-of-ai/2026) |
| OpenAI | GPT 系列 | 产品分批开放、API、固定快照可分别查证。支持搜索 ChatGPT。 | [S5](https://openai.com/index/introducing-gpt-5-5/) · [S6](https://developers.openai.com/api/docs/models/gpt-5.5) · [S7](https://developers.openai.com/api/docs/changelog/) |
| Anthropic | Claude 各档位 | 按同档版本对比代码能力、价格和迁移要求。 | [S8](https://platform.claude.com/docs/en/release-notes/overview) |
| Google DeepMind | Gemini | 跟踪预览、正式可用、实时交互及退役节点。 | [S9](https://aistudio.google.com/docs/changelog) |
| xAI / SpaceXSI | Grok | 保留新旧品牌检索入口，区分模型和加速服务。 | [S10](https://docs.grok.com/developers/release-notes) · [S11](https://spacexsi.com/news/grok-4-7) |
| Meta | Llama、Muse | 涵盖可下载权重与应用先行两种路径，适合补历史。 | [S12](https://ai.meta.com/blog/llama-4-multimodal-intelligence/) · [S13](https://ai.meta.com/blog/introducing-muse-spark-msl/) |

### 第二批 4 家 · 国内云平台、欧洲模型和本地部署

| 研发方 | 建议跟踪的系列 | 值得展示的差异 | 依据 |
|---|---|---|---|
| 腾讯 | 混元 Hunyuan / Hy | 补国内云服务、翻译和 3D。保留改名前的检索入口。 | [S26](https://cloud.tencent.com/document/product/1823/130675) |
| 百度 | 文心 ERNIE | 补国内通用模型和千帆接入记录。 | [S27](https://cloud.baidu.com/news/news_eacd5e1a-b6ad-4874-b920-15390d26e656) |
| Mistral AI | Mistral Large、Small | 补欧洲模型及公开预览记录。 | [S28](https://docs.mistral.ai/resources/release-notes) |
| NVIDIA | Nemotron | 补本地部署和开放模型，区分总参数与激活参数。 | [S29](https://research.nvidia.com/labs/nemotron/Nemotron-3-Ultra/) · [S2](https://openrouter.ai/state-of-ai/2026) |

### 创作方向新增 6 家 · 图像、视频、语音与音乐

| 研发方 | 建议跟踪的系列 | 值得展示的差异 | 依据 |
|---|---|---|---|
| Midjourney | V 系列 | 图像生成。区分首次可选和成为默认版本。 | [S30](https://docs.midjourney.com/hc/en-us/articles/32199405667853-Version) |
| Black Forest Labs | FLUX | 图像和视频分列，记录编辑与参考图支持。 | [S31](https://bfl.ai/blog) |
| 快手 | 可灵 Kling | 按图片、视频和不同版本拆分同场发布。 | [S32](https://ir.kuaishou.com/zh-hans/news-releases/news-release-details/keling30xiliemoxingquanmianshangxian) |
| Runway | Gen、Aleph | 分列生成与视频编辑。 | [S33](https://runway.com/research) |
| ElevenLabs | Eleven、Voice Design | 语音生成及声音设计，跟踪产品端与接口端。 | [S34](https://elevenlabs.io/docs/changelog) |
| Suno | 音乐生成 v 系列 | 按版本和可用套餐记录，单列音乐时长。 | [S35](https://suno.com/blog/introducing-v6) |

创作类还可复用首批厂商。图像看 GPT Image、Qwen-Image 和 Seedream，视频看 Veo、Wan 和 Seedance，音乐看 MiniMax Music。按输出类型筛选，能读图的模型不自动归入图片生成。[S7](https://developers.openai.com/api/docs/changelog/) · [S9](https://aistudio.google.com/docs/changelog) · [S17](https://help.aliyun.com/zh/model-studio/newly-released-models) · [S19](https://docs.volcengine.com/docs/ark/model-release-announcement?lang=zh) · [S24](https://platform.minimax.cn/docs/release-notes/models)

## 二、首页和详情页分别放什么

| 位置 | 读者的问题 | 建议展示 |
|---|---|---|
| 时间线的一行 | 谁发布了什么？ | 日期、研发方、型号、发布阶段、输出类型、一句话关键变化、官方原文。当天同系列多个规格默认折叠。 |
| 展开后的时间轴 | 我哪天能用？ | 发布、公开预览、App 分批开放、API 开放、权重可下载、转正式、停用。标地区、套餐与访问限制。 |
| 和上一版对比 | 值得换吗？ | 选择同系列同档位的前一版，列出相隔天数、能力增减、上下文及价格变化、兼容性和迁移说明。没有同口径数据就留空。 |
| 试用和接入 | 我在哪用？ | 官方体验、API 文档、可复制的模型 ID、固定快照与别名、权重链接、许可证、在用或退役状态及替代版本。 |
| 技术参数 | 是否适合我的任务？ | 分列输入与输出模态、上下文和最大输出、工具调用、结构化输出、推理模式。开放模型补总参数与激活参数。 |
| 价格和测试 | 成本和表现如何？ | 首发价与现价分列，写明币种、时间、渠道及缓存条件。文本每百万输入和输出 token 分开，图像按张、视频按秒、语音按厂商实际单位。只对比同版本、同设置的测试，分清厂商自测和第三方。 |
| 创作模型 | 效果是否合用？ | 同提示词样例优先。图片列分辨率、参考图与编辑，视频列时长、首尾帧与原生音频，语音列语种和延迟，音乐列时长及人声控制。 |

### 只做一个页面时

- **上方**放搜索和筛选。支持厂商、模型、产品别名及 API ID，按月份、模态、是否有权重、可用状态筛选。
- **中间**按月倒序。默认每个型号首发只出现一次。切换到“API 上线”或“开放权重”时，按相应事件日期重新排序，没有该事件的型号不显示。
- **点开记录**先给升级摘要与时间轴，再放试用和资料链接。厂商名可点进该厂商的历代记录，保留当前筛选。
- **后续再加**按厂商分行的年度视图、同系列发布间隔、选两款对比。发布日期不够精确时不算间隔，也不预测下一次发布日期。

## 三、怎样避免日期误导

1. **来源要与事件匹配。** 发布看研发方公告，接口看官方日志，权重看下载公告与仓库，地区上架看接入平台。聚合站可提供线索。正文的事件日期优先于发稿日期、最后更新时间、快照后缀。
2. **保留原始精度。** 有明确时间和时区才换算为北京时间，仅有年月就显示年月。日期冲突时并列记录来源和选择理由。预告单列为计划，等实际开放再确认。
3. **分清研发方、模型和服务。** 同一套权重的加速版或经济版归入服务选项。保留旧名称和指向历史，避免把别名更换、第三方上架或调价算作新模型。
4. **区分当时与现在。** 每次发布记录当日条件。当前可用性和价格另存核验时间。下线公告的发布日与实际停服日分开记。

## 四、25 条官方事件样本

按研发方成组，便于核对同一型号的多个节点。下表只验证展示逻辑，不能用来统计市场发布频率。JSON 中的 events、vendors、sources 分别存放事件、厂商和证据，事件由 vendor_id 及 sources 关联。

| 型号 | 日期 | 事件 | 渠道 | 说明 | 原文 |
|---|---|---|---|---|---|
| DeepSeek-V4-Pro | 2026-04-24 | 公开预览 | 官网、App、API | 预览版 API 名为 deepseek-v4-pro。 | [S15](https://api-docs.deepseek.com/zh-cn/news/news260424/) |
| DeepSeek-V4-Pro | 2026-08-13 | 正式版 | 官网、App、API | 沿用同一 API 名，原生支持 Responses API。 | [S14](https://api-docs.deepseek.com/zh-cn/updates/) |
| DeepSeek-V4.1-Flash-1214 | 2026-12-14 | 版本更新 | 官网、App、API | 调用名称 deepseek-flash 保持不变。 | [S14](https://api-docs.deepseek.com/zh-cn/updates/) |
| Qwen3.8-2.4T-A95B | 2026-08-12 | 开放权重 | Hugging Face、ModelScope | 同系列大规格先提供下载。 | [S16](https://github.com/QwenLM/Qwen3.8/blob/main/README.md) |
| Qwen3.8-27B | 2026-08-14 | 开放权重 | Hugging Face、ModelScope | 同系列的另一规格，两天后提供下载。 | [S16](https://github.com/QwenLM/Qwen3.8/blob/main/README.md) |
| Seed2.0 | 2026-02-14 | 系列发布 | 豆包、TRAE、火山引擎 | Pro 上线豆包，Code 上线 TRAE，系列 API 同步提供。 | [S18](https://seed.bytedance.com/zh/blog/seed2-0-%E6%AD%A3%E5%BC%8F%E5%8F%91%E5%B8%83) |
| GLM-5.4 | 2026-11-23 | 模型上线 | 智谱官方 | 发布记录列出视觉编程能力，未据此推断标准 API 已开放。 | [S20](https://docs.bigmodel.cn/cn/update/new-releases) |
| GLM-5.4 | 2026-12-02 | API 上线 | 智谱开放平台 | 支持图像、视频、文件输入，1M 上下文、最大输出 128K。 | [S20](https://docs.bigmodel.cn/cn/update/new-releases) |
| Kimi K3 | 2026-07-17 | 产品及 API 上线 | Kimi 中文官网、App、API | 采用中文公告所列日期。官方标注原生视觉理解与 1M 上下文。 | [S21](https://www.kimi.com/news/kimi-k3) |
| Kimi K3 | 2026-07-27 | 开放权重 | Hugging Face | 权重和技术报告发布，许可见官方链接。 | [S22](https://www.kimi.com/news/kimi-k3-open-source) |
| Kimi K2.5 | 2026-08 | API 下线 | Kimi 开放平台 | 按月发布的记录建议迁移到 Kimi K3。 | [S23](https://platform.kimi.com/docs/changelog) |
| MiniMax M4 | 2026-12-03 | 模型发布 | MiniMax 官方 | 模型发布记录的日期。 | [S24](https://platform.minimax.cn/docs/release-notes/models) |
| MiniMax M4 | 2026-12-04 | 第三方上架 | 阿里云百炼·北京 | 同一模型新增接入渠道。 | [S17](https://help.aliyun.com/zh/model-studio/newly-released-models) |
| Music-2.6 | 2026-04 | 模型发布 | MiniMax 官方 | 音乐类别，所引来源只标到月。 | [S24](https://platform.minimax.cn/docs/release-notes/models) |
| MiMo-V2-Flash | 2025-12-16 | 模型发布 | 小米 MiMo | 同日给出权重、API 和 AI Studio 入口。 | [S25](https://mimo.xiaomi.com/blog) |
| GPT-5.5 | 2026-04-23 | 分批开放 | ChatGPT、Codex | 适用指定付费计划，快照名含当天日期。 | [S5](https://openai.com/index/introducing-gpt-5-5/) · [S6](https://developers.openai.com/api/docs/models/gpt-5.5) |
| GPT-5.5 | 2026-04-24 | API 上线 | OpenAI API | 官方原文后补日期，不能直接从快照名读取。 | [S5](https://openai.com/index/introducing-gpt-5-5/) |
| Claude Opus 5.6 | 2026-12-21 | API 上线 | Claude Platform | API 标识为 claude-opus-5-6，附有旧版迁移提示。 | [S8](https://platform.claude.com/docs/en/release-notes/overview) |
| Gemini Helium | 2026-12-18 | 正式版 | Google AI Studio、Gemini API | 官方注明正式可用，含免费及付费层级。 | [S9](https://aistudio.google.com/docs/changelog) |
| Grok 4.7 | 2026-09-21 | API 上线 | Grok API | 文档区分标准计费和长上下文计费。 | [S10](https://docs.grok.com/developers/release-notes) · [S11](https://spacexsi.com/news/grok-4-7) |
| Llama 4 Scout | 2025-04-05 | 开放权重 | Meta、Hugging Face | 与 Maverick 同日提供下载。 | [S12](https://ai.meta.com/blog/llama-4-multimodal-intelligence/) |
| Muse Spark | 2026-04-08 | 产品上线 | Meta AI | 官网和 App 可用，API 当时仅对部分用户预览。 | [S13](https://ai.meta.com/blog/introducing-muse-spark-msl/) |
| 文心 5.0 | 2026-01-22 | 正式版 | 百度 | 正文明确指向 1 月 22 日，页面发稿时间为次日。 | [S27](https://cloud.baidu.com/news/news_eacd5e1a-b6ad-4874-b920-15390d26e656) |
| Midjourney V9 | 2026-12-09 | 设为默认 | Midjourney | 只用于标记默认版本变化。 | [S30](https://docs.midjourney.com/hc/en-us/articles/32199405667853-Version) |
| 可灵 3.0 | 2026-02-05 | 系列发布 | 可灵 AI | 同批含图片、视频及各自的 Omni 型号。 | [S32](https://ir.kuaishou.com/zh-hans/news-releases/news-release-details/keling30xiliemoxingquanmianshangxian) |

## 附录 · 选择依据与验证方法

### 哪些厂商值得持续跟踪

**推断**　中文用户对国内助手的熟悉度、开发者的模型使用情况和历史代表性共同支持首批 12 家。（依据 [F1](#fact-1)、[F2](#fact-2)、[F9](#fact-9)、[F10](#fact-10)）

**建议**　先覆盖通用、推理和编程，开放筛选图像、视频、声音。按研发方分组，应用名和旧品牌也能搜到模型。

**重新评估条件**　若实际搜索集中在可灵、Seedance 等创作系列，优先扩展创作类厂商。

### 日期应该怎么排

**推断**　把首发日和首次可用日做成可切换的视图，能避免产品、API、权重和平台时间互相覆盖。（依据 [F3](#fact-3)、[F4](#fact-4)、[F5](#fact-5)、[F6](#fact-6)、[F7](#fact-7)、[F8](#fact-8)）

**建议**　按官方首次明确发布该型号的日期排序。可切换到首次公开可用、API 或开放权重。只出现预告的型号单列。

**重新评估条件**　若主要受众是接入模型的开发者，可将 API 视图设为默认，始终保留其他日期。

### 哪些信息值得长期维护

**推断**　变更内容、渠道、可用范围和来源能帮助读者判断是否值得试用。价格、基准分数与版本强相关。（依据 [F9](#fact-9)、[F11](#fact-11)、[F12](#fact-12)、[F13](#fact-13)）

**建议**　先维护变化摘要和官方证据，再加带时间和单位的价格、可复核的分项测试。

**重新评估条件**　若无法定期更新价格，保留首发价和官方链接，隐藏现价。

## 事实与适用范围

- <a id="fact-1"></a>F1　2026 年 3 月，豆包、千问、DeepSeek 位列 QuestMobile 中国 AI 原生 App 月活前三（[S1](#source-1)）。应用触达可帮助选品牌，不能推出模型份额或 12 月排名。

- <a id="fact-2"></a>F2　OpenRouter 2025 年 12 月至 2026 年 11 月报告显示，按开放权重模型的 token 用量排序，前十家研发机构有七家来自中国。报告覆盖 DeepSeek、智谱、Kimi、MiniMax、小米、阿里，并单列 Anthropic、OpenAI、Google 与 xAI 的支出对比（[S2](#source-2)）。单一聚合平台的请求结构受客户与路由影响，不能外推全市场。

- <a id="fact-3"></a>F3　AGI Tracker 按首次公开可用日收录，支持首发价格和数据下载。皮皮 AI 评测榜按季度组织，保留部分仅到月的日期（[S3](#source-3)、[S4](#source-4)）。样本仅用于比较页面设计，未实测用户偏好。

- <a id="fact-4"></a>F4　GPT-5.5 从 2026 年 4 月 23 日起在指定计划分批开放，API 于 24 日开放。固定快照名含 23 日（[S5](#source-5)、[S6](#source-6)）。快照后缀不能充当 API 上线日。

- <a id="fact-5"></a>F5　智谱将 GLM-5.4 模型上线和 API 上线分别记在 2026 年 11 月 23 日和 12 月 2 日。DeepSeek-V4-Pro 则从 4 月 24 日预览到 8 月 13 日转正，调用名沿用（[S20](#source-20)、[S14](#source-14)、[S15](#source-15)）。适用相应官方渠道，预览和转正并非两个型号。

- <a id="fact-6"></a>F6　Kimi 中文公告把 K3 产品与 API 上线记在 2026 年 7 月 17 日，权重在 27 日发布。OpenRouter 报告写 16 日（[S21](#source-21)、[S22](#source-22)、[S2](#source-2)）。中文页采用官方中文日期，保留两个来源的不同记载，缺少精确时间时不判断时区原因。

- <a id="fact-7"></a>F7　MiniMax 官方记录 M4 于 2026 年 12 月 3 日发布，百炼北京区域于 4 日收录。文心 5.0 报道发稿日在正文所述发布日之后一天（[S24](#source-24)、[S17](#source-17)、[S27](#source-27)）。渠道上架日和媒体发稿日各自有用途。

- <a id="fact-8"></a>F8　Qwen3.8 的两个规格分日开放。字节的 Seed2.0 同时发布多个版本。方舟还列有相同权重的标准和经济服务（[S16](#source-16)、[S18](#source-18)、[S19](#source-19)）。聚合按系列、规格和渠道分别处理。

- <a id="fact-9"></a>F9　Claude 的记录含迁移提示，Gemini 的记录涵盖正式版及弃用，Grok 记录区分不同长度的推理价格（[S8](#source-8)、[S9](#source-9)、[S10](#source-10)、[S11](#source-11)）。记录只反映对应时间的规则，价格和服务状态会变化。

- <a id="fact-10"></a>F10　Meta 的 Llama 4 公告同时提到已能下载及仍在训练的模型。Muse Spark 应用上线时，API 为私有预览。小米 MiMo 公告给出下载、API 和体验入口（[S12](#source-12)、[S13](#source-13)、[S25](#source-25)）。限制用户的预览需单独标注。

- <a id="fact-11"></a>F11　Kimi 的部分 API 下线记录、MiniMax 的部分音乐模型发布只在所引页面标到月。腾讯记录还包含名称变更（[S23](#source-23)、[S24](#source-24)、[S26](#source-26)）。日期精度仅指该份资料，补到日需要更明确的证据。

- <a id="fact-12"></a>F12　Mistral 提供预览记录，NVIDIA 发布模型参数资料。图像、音频和视频厂商分别记录了版本切换、编辑功能、产品和 API 节点（[S28](#source-28)、[S29](#source-29)、[S30](#source-30)、[S31](#source-31)、[S32](#source-32)、[S33](#source-33)、[S34](#source-34)、[S35](#source-35)）。证明存在可查来源，未据此做市场热度排名。

- <a id="fact-13"></a>F13　OpenAI、Google、阿里和字节各自的日志还覆盖图像或视频生成模型（[S7](#source-7)、[S9](#source-9)、[S17](#source-17)、[S19](#source-19)）。这些系列可以复用研发方条目，历史上架不保证今天可用。

## 信息缺口

- 主要用户更关心新品、调用还是创作，仍需实际使用数据。建议让普通用户、开发者和创作者分别查找一次新版本，再记录他们先找日期、接口还是示例。

- 样本不覆盖所有历史版本和国家地区。官方滚动日志可能被改写，正式维护时应记录页面标题、具体段落和上次核验日。

## 来源台账

共 35 份资料，列名发布者 28 个。独立证据仍需按原始调查去重。

- <a id="source-1"></a>S1　QuestMobile，[2026 年一季度 AI 应用洞察，3 月 AI 原生 App 月活](https://www.questmobile.cn/research/report/2046482337382842370/)，查阅于 2026-12-28。

- <a id="source-2"></a>S2　OpenRouter，[State of AI 2026，第 IV 节及统计范围](https://openrouter.ai/state-of-ai/2026)，查阅于 2026-12-28。

- <a id="source-3"></a>S3　AGI Tracker，[AI Model Release Timeline，日期与首发定价口径](https://agitracker.io/data/ai-model-release-timeline/)，查阅于 2026-12-28。

- <a id="source-4"></a>S4　皮皮 AI 评测榜，[模型发布时间线，按季度筛选与日期精度](https://ai.ppv9.com/timeline/)，查阅于 2026-12-28。

- <a id="source-5"></a>S5　OpenAI，[Introducing GPT-5.5，4 月 23 日正文与 24 日更新](https://openai.com/index/introducing-gpt-5-5/)，查阅于 2026-12-28。

- <a id="source-6"></a>S6　OpenAI，[GPT-5.5 模型页，规格、快照与别名](https://developers.openai.com/api/docs/models/gpt-5.5)，查阅于 2026-12-28。

- <a id="source-7"></a>S7　OpenAI，[OpenAI API 更新日志，模型发布与接口变化](https://developers.openai.com/api/docs/changelog/)，查阅于 2026-12-28。

- <a id="source-8"></a>S8　Anthropic，[Claude Platform 发布记录，2026 年 12 月 21 日](https://platform.claude.com/docs/en/release-notes/overview)，查阅于 2026-12-28。

- <a id="source-9"></a>S9　Google，[Gemini API 发布记录，2026 年 12 月 15、16、18 日](https://aistudio.google.com/docs/changelog)，查阅于 2026-12-28。

- <a id="source-10"></a>S10　SpaceXSI，[Grok API 发布记录，9 月 21 日与长上下文计价](https://docs.grok.com/developers/release-notes)，查阅于 2026-12-28。

- <a id="source-11"></a>S11　SpaceXSI，[Introducing Grok 4.7，2026 年 9 月 21 日](https://spacexsi.com/news/grok-4-7)，查阅于 2026-12-28。

- <a id="source-12"></a>S12　Meta，[Llama 4 发布，已提供下载与仍在训练的版本](https://ai.meta.com/blog/llama-4-multimodal-intelligence/)，查阅于 2026-12-28。

- <a id="source-13"></a>S13　Meta，[Muse Spark 发布，App 与限量预览的 API](https://ai.meta.com/blog/introducing-muse-spark-msl/)，查阅于 2026-12-28。

- <a id="source-14"></a>S14　DeepSeek，[更新日志，2026 年 4 月 24 日、8 月 13 日与 12 月 14 日](https://api-docs.deepseek.com/zh-cn/updates/)，查阅于 2026-12-28。

- <a id="source-15"></a>S15　DeepSeek，[DeepSeek-V4 预览版发布，2026 年 4 月 24 日](https://api-docs.deepseek.com/zh-cn/news/news260424/)，查阅于 2026-12-28。

- <a id="source-16"></a>S16　阿里千问，[Qwen 官方代码库，README 中的 News 发布记录](https://github.com/QwenLM/Qwen3.8/blob/main/README.md)，查阅于 2026-12-28。

- <a id="source-17"></a>S17　阿里云，[百炼模型上架与更新，华北 2（北京），2026 年 12 月](https://help.aliyun.com/zh/model-studio/newly-released-models)，查阅于 2026-12-28。

- <a id="source-18"></a>S18　字节跳动 Seed，[Seed2.0 正式发布，2026 年 2 月 14 日](https://seed.bytedance.com/zh/blog/seed2-0-%E6%AD%A3%E5%BC%8F%E5%8F%91%E5%B8%83)，查阅于 2026-12-28。

- <a id="source-19"></a>S19　火山引擎，[方舟模型发布公告，提供方、模型 ID、版本说明](https://docs.volcengine.com/docs/ark/model-release-announcement?lang=zh)，查阅于 2026-12-28。

- <a id="source-20"></a>S20　智谱，[模型与产品发布记录，2026 年 11 月 23 日及 12 月 2 日](https://docs.bigmodel.cn/cn/update/new-releases)，查阅于 2026-12-28。

- <a id="source-21"></a>S21　月之暗面，[Kimi K3 中文发布公告，2026 年 7 月 17 日](https://www.kimi.com/news/kimi-k3)，查阅于 2026-12-28。

- <a id="source-22"></a>S22　月之暗面，[Kimi K3 开放日，2026 年 7 月 27 日](https://www.kimi.com/news/kimi-k3-open-source)，查阅于 2026-12-28。

- <a id="source-23"></a>S23　月之暗面，[Kimi 开放平台发布记录，按月记录上线和下线](https://platform.kimi.com/docs/changelog)，查阅于 2026-12-28。

- <a id="source-24"></a>S24　MiniMax，[模型发布，语言、图像、视频、语音和音乐](https://platform.minimax.cn/docs/release-notes/models)，查阅于 2026-12-28。

- <a id="source-25"></a>S25　小米，[Introducing MiMo-V2-Flash，2025 年 12 月 16 日](https://mimo.xiaomi.com/blog)，查阅于 2026-12-28。

- <a id="source-26"></a>S26　腾讯云，[TokenHub 产品动态，Hy 模型与名称变更](https://cloud.tencent.com/document/product/1823/130675)，查阅于 2026-12-28。

- <a id="source-27"></a>S27　百度智能云，[文心 5.0 上线百度千帆，正文首段及网页时间](https://cloud.baidu.com/news/news_eacd5e1a-b6ad-4874-b920-15390d26e656)，查阅于 2026-12-28。

- <a id="source-28"></a>S28　Mistral AI，[平台发布说明，Mistral Large 4 公开预览](https://docs.mistral.ai/resources/release-notes)，查阅于 2026-12-28。

- <a id="source-29"></a>S29　NVIDIA，[Nemotron 3 Ultra，模型架构与资料](https://research.nvidia.com/labs/nemotron/Nemotron-3-Ultra/)，查阅于 2026-12-28。

- <a id="source-30"></a>S30　Midjourney，[Version，版本切换及 V9 成为默认版本的日期](https://docs.midjourney.com/hc/en-us/articles/32199405667853-Version)，查阅于 2026-12-28。

- <a id="source-31"></a>S31　Black Forest Labs，[官方博客，FLUX 图像及视频系列](https://bfl.ai/blog)，查阅于 2026-12-28。

- <a id="source-32"></a>S32　快手，[可灵 3.0 系列模型上线，图片和视频版本](https://ir.kuaishou.com/zh-hans/news-releases/news-release-details/keling30xiliemoxingquanmianshangxian)，查阅于 2026-12-28。

- <a id="source-33"></a>S33　Runway，[研究目录，Gen 视频生成及 Aleph 编辑](https://runway.com/research)，查阅于 2026-12-28。

- <a id="source-34"></a>S34　ElevenLabs，[开发者更新，Voice Design v4 开放 API](https://elevenlabs.io/docs/changelog)，查阅于 2026-12-28。

- <a id="source-35"></a>S35　Suno，[Introducing v6，音乐模型发布](https://suno.com/blog/introducing-v6)，查阅于 2026-12-28。

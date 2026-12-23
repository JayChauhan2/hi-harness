# 选源、获取方式、时效与原文核验规范（`sources.md`）

`daily-reading` 面向高价值、与读者判断直接相关的知识输入，**绝不仅限于 AI 或单一技术圈**。选题始终遵循活的内容 Spec（`note/preferences.md` + `note/sources.md`），先看读者需求再扫当天实时热源，并回溯一手原文核实事实。

## 1. 先看读者，再扫当天

1. 先执行现有读账步骤（`ledger.mjs context`），读取 `preferences.md`、`sources.md` 与 `editions.jsonl`。
2. 缺少显式偏好时，**只查当前已授权可见的用户记忆、目标摘要和近期本人提问**；优先用用户明确要求，其次用反复出现的任务推断 1–2 个主关注域，推断结果**只影响当期排序**，不擅自写入长期 Spec。
3. 无足够画像证据时，默认同时看三组方向：**大模型/AI Agent 与工程实践、产品/设计与商业科技、跨界/宏观与社会**。若用户明确关注其他领域，以该领域的官方 RSS、榜单和一手原始发布替换其中一组。
4. **冷启动不拿孤立论文当头条**。用户明确的限源（如 `sourceMode: confirmedOnly`）、屏蔽（`blocked`）及权限边界始终优先。

## 2. 获取方式优先级与三组默认来源矩阵

### 获取方式优先级（RSS/Atom 优先，浏览器辅助兜底，禁写临时爬虫）

1. **第一优先（最稳、免爬虫、省上下文）**：优先直接读取官方或高稳 **RSS / Atom XML** 或公开只读 JSON 接口（不撞反爬、无需解析整页 HTML）。
2. **第二顺位（浏览器辅助直读，禁止手写脆弱爬虫）**：遇到 JS 动态渲染页面、热榜聚合页（如 `aihot.news/en`、`rebang.today`、`latepost.com`）或普通抓取返回 `403` 时，若当前运行环境可用**浏览器操作工具（如 `ego-browser` / `ego-lite`、`browser-use` 或内置浏览器工具）**，优先直接用浏览器打开读取页面内容与配图线索；**严禁为了绕过页面渲染而临时手写复杂 HTML 爬虫脚本**。
3. **优雅降级**：若无浏览器工具或页面仍不可读，直接记录 `coverage(result: "unreadable")` 并立即切换同组备选官方 RSS 入口，绝不死磕阻塞。

### 组 1 · 大模型、AI Agent 与工程实践

- **官方一手 RSS / Atom（最稳、免爬虫）**：
  - OpenAI 官方动态：`https://openai.com/news/rss.xml`（兼容 `openai.com/blog/rss.xml`）
  - Google DeepMind 官方博客：`https://deepmind.google/blog/rss.xml`
  - Hugging Face 官方博客：`https://huggingface.co/blog/feed.xml`
  - NVIDIA 开发者博客：`https://developer.nvidia.com/blog/feed`
  - Cloudflare 工程博客：`https://blog.cloudflare.com/rss/`
  - GitHub 官方博客：`https://github.blog/feed/`
  - 美团技术团队：`https://tech.meituan.com/atom.xml`
- **高信噪策展、社区热榜与中文 AI 发现源**：
  - Hacker News 头版 RSS：`https://hnrss.org/frontpage`
  - 阮一峰博客 / 周刊 Atom：`https://www.ruanyifeng.com/blog/atom.xml`
  - V2EX 今日热门 JSON：`https://www.v2ex.com/api/topics/hot.json`
  - GitHub Trending：`https://github.com/trending`
  - Simon Willison（AI/Agent 工程）：`https://simonwillison.net/atom/everything/`
  - Sebastian Raschka（AI 研究拆解）：`https://magazine.sebastianraschka.com/feed`
  - 中文 AI 快讯发现（`wechat2rss`，仅作发现线索，写事实须回溯一手原文）：
    - 新智元：`https://wechat2rss.xlab.app/feed/ede30346413ea70dbef5d485ea5cbb95cca446e7.xml`
    - 量子位：`https://wechat2rss.xlab.app/feed/7131b577c61365cb47e81000738c10d872685908.xml`
    - 机器之心：`https://wechat2rss.xlab.app/feed/51e92aad2728acdd1fda7314be32b16639353001.xml`
- **浏览器辅助热榜（有 `ego-browser` / `ego-lite` / `browser-use` 时直读）**：
  - AIHot.news：`https://aihot.news/en`

### 组 2 · 产品、设计与商业科技大事

- **官方 / 高稳 RSS**：
  - Techmeme Top News：`https://www.techmeme.com/feed.xml`
  - MIT Technology Review：`https://www.technologyreview.com/feed/`
  - Nielsen Norman Group（NN/g，顶级产品/UX 研究）：`https://www.nngroup.com/feed/rss/`
  - Stripe 官方博客：`https://stripe.com/blog/feed.rss`
  - Stratechery（商业战略）：`https://stratechery.com/feed/`
  - 少数派（中文产品与工具）：`https://sspai.com/feed`
  - 极客公园（`wechat2rss` 发现线索）：`https://wechat2rss.xlab.app/feed/1a5aec98e71c707c8ca092bc2c255b9d4bac477d.xml`
- **深度商业一线（必要时浏览器辅助读正文）**：
  - 晚点 LatePost：`https://www.latepost.com/`

### 组 3 · 跨界、宏观经济、社会与综合热点

- **官方 / 高稳 RSS**：
  - CNBC 国际财经与宏观：`https://www.cnbc.com/id/100727362/device/rss/rss.html`
  - 国家统计局最新发布：`https://www.stats.gov.cn/sj/zxfb/rss.xml`
  - 雪球今日话题官方 RSS（高信噪中文资本市场与行业讨论发现源；具体财报或公司数据主张须回溯公告/一手原文核实）：`https://xueqiu.com/hots/topic/rss`
  - Google News 头条：`https://news.google.com/rss`
  - Solidot 奇客：`https://www.solidot.org/index.rss`
- **综合中文热榜（JS 渲染页有浏览器工具时直读，不写爬虫）**：
  - 热榜今日：`https://rebang.today/`
  - 百度实时热搜：`https://top.baidu.com/board?tab=realtime`

### 初筛与扩展口径

- **主关注域补位**：在默认三组之外为主关注域补一个独立入口；空画像或关注 AI、工程的读者必须主动检查大模型和智能助手的重要变化，但不强制它们必须占一条。
- **跨领域一手源参考**：商业/经济/战略优先核财报、致股东信、央行/监管/统计文件与结构性长评；产品/消费优先核产品更新日志、政策原文与一手数据；社会/科学/政策优先核同行评审期刊、预印本与法规文本；设计/工艺优先核设计系统规范与一手案例阐述；工程/系统/AI 优先核官方工程博客、RFC、事故 Post-mortem 与基准方法论。
- **初筛规则**：
  - 列表/Feed 初筛只取标题、事件时间、榜单与可见信号、原作线索；
  - 按**同一发布 / 行动 / 数据变更**合并，多家转发同一通稿只算一个来源；
  - 平台内只看相对位置，**跨平台不加总点赞/分数**；
  - 热搜、榜单与二次快讯只用于验证关注度，**任何具体主张必须回溯并读过一手原文**；
  - 明确影响读者成本、工作方式或关键选择的一手变更，即使刚发布尚无票数也进入候选比较（但不得宣称“已成热议”）。
- **扩展长期订阅源**：当用户明确提出新增长期关注源时，可参考 `https://wechat2rss.xlab.app/list/all.html` 或精选公开 OPML / RSS 目录挑选稳定订阅地址，但**必须先呈现 Spec Diff 并经用户确认后**再写入 `note/sources.md` 的 `confirmed`，绝不自动擅自添加。

## 3. 先做漏选检查（主关注域防漏）

1. 主关注域中，近 **72 小时**内在**两个独立入口各居前十**，或有**正式变更且进入一个相关榜单前五**的事件，必须优先核验。
2. 在当期规划（`note/drafts/<YYYY-MM-DD>/plan.json`）中保留主关注域**最强两项候选**及明确的入选或淘汰依据。
3. 合格且对读者影响直接的最强项优先入选；若未入选（漏选），必须给出可核对的具体理由：**重复（已在前作报道）、时间不符、缺一手证据、用户显式排除、或另一条对读者影响更大**。
4. 没扫到有效榜单时立即切换备选入口；仍缺失时按实际扫描范围透明说明，**禁止用“跨界”当作排除热门主业的理由**。

## 4. 新闻逐条按事件时间判定

- 以**本期运行起点**作为时间截止点，所有时间统一换算到同一时区：
  - **优先最近 24 小时**，常规收录上限 **72 小时**；
  - **超过 72 小时至 168 小时**：只有近 **24 小时**内出现可定位的新热议或独立实质跟进时才可收录，正文须写明**原事件日期**及**今天为何值得看**；
  - **超过 168 小时、事件日期不可核实、或晚于本期截止点**：一律不当新闻收录；
  - 只给出日期且恰好跨过门槛时，**取保守判断**（宁严勿宽）。
- **禁止重置日期**：媒体转帖时间、搜索引擎抓取/检索时间、网页刷新时间均不重置事件发生日。
- **旧论文与新决定**：旧论文只能用作解释原理的背景，不能冒充当日新闻；若今天有基于旧研究的新政策/新产品决定，核验并报道**今天的决定**。

## 5. 预算拆分（发现 vs 原文核实）

- **发现预算（列表 / RSS 扫描）**：默认扫 **4 个列表**，最多 **6 个**（含失败与替补入口），每个 Feed / 列表页只看前 **10 条**元数据；**读取 RSS / Atom 订阅列表计入发现列表扫描，不占原文核验额度**，但**一旦点开链接的一手原文 URL 核实事实即计入深读额度**。
- **核实预算（原文深读）**：单期两篇合计仍严格限制**最多 6 次深读原文**（建议分配：`news` 留 3 次、`method` 留 2 次、预留 1 次用于补证或替换）。
  - 请求失败照常计次；
  - 复用本期已读原文不再重复请求；
  - 返修稿件**不重置**预算额度；
  - 若无独立一手事实支撑，则缩减条数或缺篇，绝不硬凑。
- **发现候选源试用**：`discovered` 候选源每期**最多试用 1 个**。

## 6. 跨平台去重、来源生命周期与凭据禁令

1. **跨平台去重**：定题与落笔前用 `ledger.mjs lookup --dir . --event-key <key> --url <url>` 检索全量历史，同一事件归并为同一个 `eventKey`。前作已报道的事项仅在出现实质新证据、官方更正或新推论时续写，并记录 `priorId` 与 `delta`。
2. **来源合并优先级与生命周期**：
   - 严格遵循：`blocked > confirmed > 内置基线 > discovered`（按 `scope`：`all` / `news` / `method` 匹配）。
   - `sourceMode: confirmedOnly` 时，只使用 `confirmed`（减去 `blocked`），跳过内置基线与 `discovered`。
   - `discovered` 表现规则（由 `ledger.mjs context` 自动计算）：最近 3 期试读中至少 2 期 `used` → 优先排序；连续 2 期 `noDelta` → 降至末位；连续 3 期 `noDelta` 或自 `at` 起满 30 个本地自然日未被采用 → 自动移出活跃候选。
   - 屏蔽规则：`reason: 'user'` 永不自动解除；连续两刊 410（`gone`）自动屏蔽，满 30 个本地自然日后允许复核一次。
   - 仅在用户明确认可并确认 Spec Diff 后，才将候选源晋升至 `confirmed`。
3. **禁止存储凭据或签名链接**：`note/sources.md` 的 `id` 仅存稳定的规范域名、Feed 标识或无凭据规范 URL，**严禁包含** `#fragment`、`token=`、`access_token=`、`sig=`、`X-Amz-Signature`、URL `user:pass@` 等敏感信息（`ledger.mjs` 会硬性拒绝）。

## 7. 覆盖率透明与边界分工

- 每次查源按实际结果记入 `editions.jsonl` 的 `coverage` 事件（`used | noDelta | notSelected | noTool | noGrant | timeout | rateLimited | unreadable | gone | audienceDenied | isolationUnavailable`）。
- 若因授权缺失、超时或限流导致重要来源未覆盖且影响结论完整性，在成稿 `meta.coverageNote` 中用平实可读的语言说明覆盖边界，**绝不暴露内部工具名、服务域名、鉴权错误或原始堆栈**。
- **严禁越界到「盯消息」与待办**：本技能不扫描私聊、不监控日常群聊对话、不创建 human/agent 待办任务（`tasks_create`），也不催促他人回复。

## Authorized Internal / Circle Sources (Optional Extension)

默认公版仅启用公开互联网 T0/T1 来源，不预设任何私有或公司内部数据源。若发行版通过 `.append` 叠加或用户经 Spec 确认接入了经授权的 T2 内部/圈层公开分享源，执行时必须严格遵守：

1. **先外搜（T0/T1）、后内源（T2）、仅本地对照**：开始读取任何 T2 内源前，必须先通过 `ledger.mjs append` 写入当期 `internalStart` 事件锁定外搜；
2. 写锁后（包括崩溃重试与阶段 3 QA 审稿期间），**严禁**发起任何出站公开检索或把内部实体/术语带入外部请求；
3. 只读取明确授权的公开分享、技术/业务复盘与重要公告，不触碰私密会话与未授权空间。

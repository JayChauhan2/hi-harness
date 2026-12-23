---
name: hh-horizon
description: 持续追踪多领域最新高价值资讯与深度洞见，输出图文并茂、结构清晰易读的离线精编报告，并通过活的内容 Spec 与最近发展区（ZPD）选材同用户共同成长、拓宽认知边界。适用于定时前沿精选/行业动态、按需专题调研简报、信源与品味管理及报告追问；内置 6 领域中英文官方 RSS 源池、一手原文交叉核验、原文配图抓取压缩、杂志风静态 HTML 编译、独立质量审稿与动态/主聊双通道交付。
---

# 视野与洞见报告（`hh-horizon`）

本技能实现 **Spec-Driven Knowledge Production（规范驱动的个人知识生产闭环）**。**运行节奏由调用方 Goal 定时计划或按需调研请求决定**：周期期号 `<issueId>` 默认取 `<YYYY-MM-DD>`，按需专题简报取 `<YYYY-MM-DD>-<slug>`；动态幂等键统一为 `hh-horizon:<issueId>`。工作区位于当前 Goal 目录 `note/` 下，所有脚本经 `node "<skill-root>/scripts/<name>.mjs"` 运行，**只写当前 Goal 目录，绝不写入 `<skill-root>`**。

> **脚本黑盒铁律**：严禁 `read_file` 读取 `scripts/*.mjs` 源码！不清楚任何脚本的参数或 JSON 格式时，直接执行 `node "<skill-root>/scripts/<name>.mjs" --help` 即可。

## 活的内容 Spec 与同步协议

| 文件                                | 角色                                                                                      | 变更规则                                                                             |
| ----------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `note/preferences.md`               | 活的内容 Spec（规则、关注域、禁区、`sourceMode`、模板指针）                               | **仅经用户确认 Spec Diff 后**经 `ledger.mjs set-preferences` 落盘，记 `ref` 可回滚   |
| `note/sources.md`                   | 活的来源 Spec（`confirmed` / `discovered` / `blocked`）                                   | `confirmed` 与 `user` 屏蔽须用户确认；`discovered` 按台账自动优胜劣汰；禁存签名/令牌 |
| `note/editions.jsonl`               | 追加式事实台账（`article`、`issue`、`coverage`、`internalStart`、`question`、`answered`） | 仅经 `ledger.mjs append` 原子追加；损坏时拒发并保留原文件不覆盖                      |
| `note/issues/<issueId>-<slot>.html` | 已发布的纯静态 HTML 成品（`news` / `method`）                                             | 动态附件保存路径引用，**发布后不可移动或删除**                                       |
| `note/issues/<issueId>-cover.<ext>` | 已发布的动态精选封面头图（由 `goals_publish_progress.cover` 引用）                        | 持久化封面路径引用，**发布后不可移动或删除**                                         |
| `note/drafts/<issueId>/`            | 当期规划（`plan.json`）、草稿（`.src.html`）、`meta.json`、抓图、卡片与质检记录           | 仅供生产与质检使用，不作为交付附件                                                   |
| `note/templates/<name>.css`         | 用户长期要求沉淀的自定义 CSS 变量覆盖文件                                                 | 仅允许 `:root { --hz-... }` 白名单变量，经 Spec Diff 确认后写入 `preferences.md`     |

- **临时追问不改长期 Spec**：用户追问或回复文末思考题时，记录 `question` / `answered` 并纳入下期选题与 ZPD 上下文，绝不擅改 `preferences.md` / `sources.md`。
- **长期品味变更必走 Spec Diff 确认**：长期偏好、来源、版式或范围变化须先呈最小 **Spec Diff**，待用户明确确认后再落盘；连续多期聚焦新方向时可发起轻量 Spec 复盘同步。

## 目的先行与通用写作质量铁律

- **目的先行与认知破界北极星**：每篇必须有清晰目的——真正帮读者**打破一个认知边界或盲区**，或提供**直接助力当下工作与决策的高价值信息**。阶段 1 必须用一句不含空话的话写清该目的，空泛或像教科书说教直接放弃；单期至多 2 篇，独立把关、宁缺毋滥，明确区分**观察 / 推断 / 演示**。
- **信息复核与克制谨慎**：关键事实、数据、时间与因果必须回一手原文交叉复核；对单一二手披露或未独立复测结论保持谨慎并标明可信边界，**绝不脑补外推或夸大结论**。
- **零前置直白表达 + 禁悬空概念 + 反晦涩比喻**：不了解熟悉度时一律从零前置直白讲起；任何陌生术语/缩写首次出现立刻用大白话讲清，优先借用用户熟知背景；**严禁为了显深度使用晦涩难懂的比喻或堆砌黑话**。
- **ADHD 强逻辑节奏 + 反 AI 套话与反标题党克制口吻**：假设读者有 ADHD，每节须有清晰递进节奏（**1 句结论 → 1–2–3 逻辑展开 → 短段短句 + 自带信息量的小标题**）；**严禁 AI 模板腔、注水套话与标题党夸大词**（禁止「在当今时代」「值得注意的是」「综上所述」「引发广泛关注」「赋能/生态闭环」及「震惊」「炸裂」「屠榜」「开创历史」「彻底颠覆」等空词与情绪噱头）；能一句说清绝不拉长成三句，**单段控制在 2–4 句**，每句都要有事实、逻辑或判断增量，保持克制、实事求是的一线同行干货简报口吻。
- **神一致，形有变化（三端严禁露出幕后术语与规则，防审美疲劳）**：守住内核，但**表达外壳与版式风格（`data-register`）须随议题自然变化**，主动避开与近 2–3 期（`recentIssues`）雷同的开篇句式、结构套路或单一视觉模板（用户锁定除外）。**全部三处面向用户界面**（① HTML 正文与小标题、② 动态卡片 `summary`/`content`、③ 阶段 4 `goals_notify` 主聊提醒与阶段 5 偏好确认文案）**严禁把内部思考脚手架词、教条填空标签或工程流程词印给用户**——包括「与当日新闻解耦 / 与新闻解耦」「双向钢人 / 钢人论证 / 不立稻草人」「最近发展区 / ZPD」「隐含假设」「核心分歧变量」「四步引擎」「关键追问 / 文末思考题」「ADHD」「认知破界」「长期 Spec / Spec Diff / slot / method / T0-T2 / 账本台账」，以及 `发生了什么：`、`改变哪个判断：`、`核验边界：`、`难懂概念讲透：`、`生活类比：`、`类比失效边界：`（除非文章本身在科普该术语）。**面向用户时只呈现内容本身最打动人的核心观点和看点，绝不向用户炫耀或复述“我按什么 Skill 规则/方法论写成这篇的”**；聊偏好调整时一律用自然人话（「你的长期偏好」「常看来源」「这几条调整」），别喊「Spec」。

## 双栏目定位、卡片与预算约束

### 1. `news`：一篇多条精选（去软广 + 一手配图 + 头图 + 自然概念拆解）

- **选材、结构与底线（全源同尺、交叉印证、反震惊体、不盲从官博）**：**排除软广与厂商自吹**，对 **Daily Papers / 论文聚合、科技媒体（量子位 / 新智元 / 机器之心等）与 OpenAI / Anthropic / DeepSeek / Google DeepMind / Gemini 等权威机构官博一律使用同一套实质影响标尺**——**绝不「发一篇就看一个」**，跳过官博商业合作 PR、企业销售推广、活动/政策通告、常规技巧盘点与无干货例行更新；Daily Papers 仅收架构/能力/成本实质突破或可验证工程演进（高票或窄场景 +1% 增量微调水文拒收，当天无达标论文则一篇不选）；媒体报道须先剥离「震惊」「打破」「开创」「炸裂」「屠榜」「彻底颠覆」等标题党渲染词、只按底层核验事实判断，且自有标题、动态卡片与正文严禁使用上述夸大词；**多信源交叉印证**：按事件归并，优先入选被 **≥2 类独立信源交叉印证**的事件（多家媒体搬运/翻译同一厂商 PR 只算单源，仅刚发布的重磅一手突破允许单源例外）。**目标 3 条，至少 2 条不同事件，最多 4 条**（仅剩 1 条直接缺 `news`，绝不拆一为三或拉旧论文补位；用户显式单条深挖除外）。每条用自然流畅的杂志短段说清**核心一手事实 `<cite>`**，再自然点出它的**真正意味、值得留意的看点或实测局限**——**确有直接影响选型、成本或判断时才顺势点破，没有明显判断改变时绝不硬拔高、不瞎凑说教**（仍禁「值得关注」「影响深远」等空洞套话与机械填空标签）。挑 **1 个最难懂且值得展开的概念**，自然融入直白类比、具体例子并说清这个类比在什么条件下不再成立（配纯静态内联 `<svg>`）。
- **配图与头图**：T2 锁前用 `fetch-image.mjs` 为各条尽量抓压 1 张高价值一手原文图，选最清晰抢眼的横版主图放于导语 `<p>` 后作顶层 `.hz-hero` 头图（头图与正文不重复，每张图 `<figcaption>` 须标出处，无图则平滑降级不阻塞不外链；命令与 800 KiB 规则见 [playbooks/editorial-layout.md](playbooks/editorial-layout.md)）。

### 2. `method`：深度洞见（Deep Insight，与 `news` 解耦、锚定最近发展区 ZPD）

- **解耦与 ZPD 门禁**：内部槽位键仍为 `method`，对外呈现为**「深度洞见」（Deep Insight）**。**与 `news` 彻底解耦**，独立捕获用户关心行业的整体趋势反思、当前处境及处于用户**最近发展区（ZPD）**的哲学观点、思维方法论或认知盲区。**冷启动无法判断 ZPD 时直接跳过**——仅当满足以下任一已授权锚点时启动：① `preferences.md` 已有确认规则；② 已授权可见记忆、其他活跃 Goal（不含本 `hh-horizon` Goal 本身）、近期提问或未闭环 `openQuestions` 指向具体问题/领域；③ 用户本轮显式要求。否则记 `{"slot": "method", "reason": "cold_start_insufficient_user_context"}`，专注做好 `news`。
- **四步分析引擎**：暴露隐含假设与常见误区 → **双向钢人论证**（正反最强论据，反讨好反稻草人）→ 1–2 个决定结论的核心变量与可落地指引 → 一手权威溯源（哲学优先 SEP 人话转译）、边界与文末 1 个关键追问。完整写法与示范见 [playbooks/deep-insight.md](playbooks/deep-insight.md)。

### 3. 动态卡片（`goals_publish_progress`）与扫描预算

- **卡片先写并遮附件盲测**：`summary` 建议 30 字内（≤200 字），`content` ≤800 字 Markdown（兼容 Mobile V1，每篇 1–2 句有用判断 + 附件能做什么）；**首屏禁区**：禁论文标题、作者履历、未解释缩写、统计系数、术语串与“详见附件”空话，承诺须在 HTML 中落地。
- **预算与时效**：发现默认扫 **4 个列表**（最多 6 个），两篇合计原文深读 ≤6 次（`discovered` 最多试用 1 个）；完整双语加权、24h/72h/168h 时效与防漏规则见 [sources.md](sources.md)。

## 查源顺序与 T2 防外泄硬护栏

1. 按 **T0 → T1 → T2** 顺序且严格先外后内：T0/T1 外搜与 `fetch-image.mjs` 只用公开词与公开图 URL，严禁带入内源实体或私密追问。
2. 读任何 T2 内源前必先经 `ledger.mjs append` 写入 `{"v":1,"id":"internalStart:<issueId>","at":"<ISO>","type":"internalStart","issueId":"<issueId>"}`；写锁后（含重试、抓图与 QA）**严禁任何出站公开检索或外链抓图**（`ledger.mjs check-external-allowed` 与 `fetch-image.mjs` 自动拦截 `ERR_EXTERNAL_LOCKED_AFTER_T2`）。
3. 查源记 `coverage`，缺源实质影响结论时在 `meta.coverageNote` 脱敏说明（不露内部名/凭据/原始错）；严禁扫描私聊或日常群聊、禁建待办（`tasks_create`）、不催促他人。

## 五阶段异步生产与交付流水线

### 阶段 1 · 本地准备选题（Goal Session）

1. **回执与账本**：确定 `<issueId>`，先查 `goals_list_progress({ goalId, idempotencyKey: "hh-horizon:<issueId>" })` 并运行 `ledger.mjs init`（首次）与 `ledger.mjs context --dir . --issue-id <issueId>`；已有回执则补齐 `issue(state: "sent")` 直接退出，遇 `CORRUPT_LEDGER` 立刻停产且不覆盖原文件。
2. **扫源与全量历史防重（`news` + `method` 均必做）**：按 [sources.md](sources.md) 用 `fetch-feed.mjs` 双语抽样扫源与漏选检查；**动笔前必须对每条 `news` 候选和每篇 `method` 洞见/哲学主题执行全量历史检索**：`ledger.mjs lookup --dir . --event-key <key> --url <url> --topic <核心概念/主题词>`，严禁换个标题重复写过往已讲事件、概念、框架或观点（确有实质新证据或新角度时须显式记录 `priorId` + `delta`）。
3. **ZPD 判定与规划**：完成冷启动 `method` 判定，在 `note/drafts/<issueId>/plan.json` 写清每篇单句目的、候选/漏选依据、历史查重结果与核验清单；两篇均不达标则安静记 `issue(state: "empty")` 后运行 `ledger.mjs cleanup-drafts --dir . --issue-id <issueId>` 清理草稿，不发动态也不通知主聊。

### 阶段 2 · 异步生产报告（遵循 `hh-goal/playbooks/delegate.md`）

1. **支持原生异步子 Agent 且宿主支持结果回投时**：将原文深读（总预算 ≤6 次）、T2 锁前 `fetch-image.mjs` 抓图、`.src.html` + `meta.json` 起草、内联 SVG 与 `render-html.mjs` 编译委派给临时生产 subagent（最多 2 个并行，隔离草稿路径，`fork_turns: none`，写 `method` 必读 `playbooks/deep-insight.md`，禁止改 Spec 或直接发动态），派发后立刻释放 Goal Session 等待回投。
2. **不支持回投时**：按 `hh-goal/playbooks/delegate.md` 回退 Goal Session 本地执行，绝不假装派发。单篇编译报错最多自修 1 次，失败略过不阻塞另一篇；同时起草动态卡片 `summary`、`content` 与候选封面图。

### 阶段 3 · 会话内快速盲审质检（[playbooks/qa-review.md](playbooks/qa-review.md)）

- **当前暂不调用 `invoke_subagent` 或子代理执行 QA**（规避 Antigravity ACP 等待子代理 180s 空闲超时 Bug）；直接在当前会话切换严格审稿人视角按 [playbooks/qa-review.md](playbooks/qa-review.md) 单轮快审：先遮附件盲测 `card.json`（`summary`/`content`），再核查 `plan.json`、`*.src.html` 与封面图过 **N1–C2** 硬门禁与视觉/Spec 清单；**严禁读取编译后的 Base64 `*.html`**，直接采信 `render-html.mjs` 编译 JSON 统计。
- `REJECT` 最多原地定向返修 1 次（不重置深读预算），仍失败则记 `omitted` 并剔除卡片承诺、不阻塞另一合格篇；仅 `PASS` 成品才复制到 `note/issues/<issueId>-<slot>.html` 并写入 `article` 事件。

### 阶段 4 · 双通道幂等交付（精选封面动态 + 主聊提醒与产物卡）

仅 ≥1 篇过检时执行（0 篇只记 `issue(state: "empty")`）：

1. **精选封面 `cover`**：从过检图片选最清晰抢眼的横版主图，高清落盘持久化路径 `note/issues/<issueId>-cover.<ext>`（发布后不可移删）；全期无图则省略。
2. **正式动态**：调用 `goals_publish_progress` **仅一次**（`idempotencyKey: "hh-horizon:<issueId>"`、`kind: "insight"`、原生 `emoji`、过检 `summary`/`content`、可选 `cover`、`evidenceRefs`、`attachments`），回执写入 `editions.jsonl` 的 `issue(state: "sent")`。
3. **主聊提醒、产物卡与清理草稿**：发布成功后调用 `goals_notify(wake: "now")`，附 1–2 句**只讲内容本身核心观点与看点**的精炼摘要（严禁夹带「与当日新闻解耦」「双向钢人」「文末思考题」「长期 Spec」「method/slot」等任何幕后规则词）及已发布 HTML **完整绝对路径**，提示主聊用自然人话提醒用户并通过 `request_output`（`content: { type: "artifacts", data: { artifacts: [...] } }`，1–2 条消息）展示可预览卡片（重试已发不重推）；最后运行 `node "<skill-root>/scripts/ledger.mjs" cleanup-drafts --dir . --issue-id <issueId>` 清理 `note/drafts/<issueId>/` 临时过程素材（保留 `note/issues/` 成品与封面及 Spec/台账）。

### 阶段 5 · 人类反馈同步到 Goal Session

主聊经 `goals_advance(goalId, instruction, wake: "now")` 转交提问、反驳、文末问题回复或偏好调整。**临时追问与回复**记 `question` / `answered`、作答（跨会话经 `goals_notify` 回传）并沉淀为下期 ZPD 锚点，绝不擅改长期偏好；**长期品味/来源/排版变更**须先用自然人话（「你的长期偏好」「常看来源」「这几条调整」，不喊「Spec」）呈现最小变更对比，经用户确认后再调 `ledger.mjs set-preferences` / `set-sources` 落盘。

## 指南与脚本索引

| 场景                                                                        | 路径                                                           |
| --------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 选源矩阵、双语加权、实时榜单、时效判定、预算拆分与防泄密边界                | [sources.md](sources.md)                                       |
| `method`（深度洞见）ZPD 选材、历史查重、双向钢人四步引擎与写作示范          | [playbooks/deep-insight.md](playbooks/deep-insight.md)         |
| 语义 `.src.html` 规范、头图/配图抓压、4 套版式与 `render-html.mjs`          | [playbooks/editorial-layout.md](playbooks/editorial-layout.md) |
| 阶段 3 会话内盲审质检标准（N1–C2 硬门禁 + 视觉/封面/技术验收）              | [playbooks/qa-review.md](playbooks/qa-review.md)               |
| 首次安装检视已有目标与选项 A 融合流程                                       | [playbooks/first-run.md](playbooks/first-run.md)               |
| 账本初始化、上下文合并、查重、原子追加、T2 锁检与发布后草稿清理脚本         | `scripts/ledger.mjs`                                           |
| 标准 RSS 2.0 / Atom 1.0 / JSON Feed 防 SSRF 抓取、落盘原文件与精简解析脚本  | `scripts/fetch-feed.mjs`                                       |
| 公开原文图片防 SSRF / 遵循 T2 锁的安全抓取与压缩脚本                        | `scripts/fetch-image.mjs`                                      |
| 零外链纯静态 HTML 离线编译与安全校验脚本（支持 `.hz-hero` 与 800 KiB 预算） | `scripts/render-html.mjs`                                      |

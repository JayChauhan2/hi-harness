---
name: hh-horizon
description: 持续追踪多领域最新高价值资讯与深度洞见，输出图文并茂的离线精编报告，并通过活的内容 Spec 与用户共同成长、拓宽认知边界。适用于定时前沿精选/行业动态、按需专题调研简报、信源与品味管理及报告追问；内置 6 领域官方 RSS 源池、一手原文核验、原文配图抓取压缩、杂志风静态 HTML 编译、独立质量审稿与动态/主聊双通道交付。
---

# 视野与洞见报告（`hh-horizon`）

本技能实现 **Spec-Driven Knowledge Production（规范驱动的个人知识生产闭环）**。**运行节奏由调用方 Goal 的定时计划或按需调研请求决定**（既支持每日/每周等周期性前沿精选，也支持按需专题调研简报）：周期期号 `<issueId>` 默认取 `<YYYY-MM-DD>`，按需专题简报取 `<YYYY-MM-DD>-<slug>`；动态幂等键统一为 `hh-horizon:<issueId>`。工作区位于当前 Goal 目录 `note/` 下，所有脚本通过 `node "<skill-root>/scripts/<name>.mjs"` 运行，**只写当前 Goal 目录，绝不写入 `<skill-root>`**。

## 活的内容 Spec 与同步协议

| 文件                                | 角色                                                                                      | 变更规则                                                                                                     |
| ----------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `note/preferences.md`               | 活的内容 Spec（规则、关注域、禁区、`sourceMode`、模板指针）                               | **仅在用户明确确认 Spec Diff 后**经 `ledger.mjs set-preferences` 落盘，记录 `ref` 溯源，支持回滚             |
| `note/sources.md`                   | 活的来源 Spec（`confirmed` / `discovered` / `blocked`）                                   | `confirmed` 与 `user` 屏蔽仅经用户确认写入；`discovered` 候选按台账表现自动晋升或淘汰；严禁存签名 URL 或令牌 |
| `note/editions.jsonl`               | 追加式事实台账（`article`、`issue`、`coverage`、`internalStart`、`question`、`answered`） | 仅经 `ledger.mjs append` 原子追加；损坏时拒发并保留原文件不覆盖                                              |
| `note/issues/<issueId>-<slot>.html` | 已发布的纯静态 HTML 成品（`news` / `method`）                                             | 动态附件保存路径引用而非副本，**发布后不可移动或删除**                                                       |
| `note/issues/<issueId>-cover.<ext>` | 已发布的动态精选封面头图（由 `goals_publish_progress.cover` 引用）                        | 持久化封面路径引用，**发布后不可移动或删除**                                                                 |
| `note/drafts/<issueId>/`            | 当期规划（`plan.json`）、语义草稿（`.src.html`）、`meta.json`、抓图草稿、卡片与质检记录   | 仅供生产与质检使用，不作为用户交付附件                                                                       |
| `note/templates/<name>.css`         | 用户长期明确要求沉淀的自定义 CSS 变量覆盖文件                                             | 仅允许预定义 `:root { --hz-... }` 变量，需经 Spec Diff 确认后写入 `preferences.md`                           |

- **临时追问不改长期 Spec**：用户对某篇文章追问时，记录 `question` 事件并回复（跨会话则经 `goals_notify` 回复主聊），答复后记录 `answered` 事件，并将未闭环追问纳入下期选题上下文，**绝不擅自改写 `preferences.md` 或 `sources.md`**。
- **长期品味变更必走 Spec Diff 确认**：当用户表达长期偏好、来源、版式或范围变化（如“以后少讲概念多讲落地坑”“这个专栏加入常看”“洞见报告改用对照表”）时，先向用户亮出最小 **Spec Diff（改哪条、原因、下期如何生效）**，待明确确认后再写入。
- **定期轻量 Spec 复盘**：当连续多期追问集中在同一新方向或到达周期复盘节点时，发起一次简短 Spec 同步，汇总近期知识增量并提议增删关注方向，同样须经确认再落盘。

## 目的先行北极星与单期内容硬约束

- **目的先行与认知破界北极星**：每一篇拟发布文章都必须有**清晰目的**——要么真正帮读者**打破一个认知边界或盲区**，要么提供**能直接用于当下工作与决策的高价值信息**。动笔前（阶段 1 `plan.json`）必须用**一句不含空话的话**写清「这篇打破了哪个认知误区/边界，或今天能直接帮到哪个决策/行动」；如果这句话空泛、套话或像教科书说教，直接放弃该篇，**绝不为了凑篇数发水稿**。
- **单期至多 2 篇，独立把关、宁缺毋滥**：`news` 与 `method` 独立评估，允许缺篇或空刊，绝不编造事实；所有事实必须亲自读过一手原文，标明日期与局限，明确区分**观察 / 推断 / 演示**。

### 1. `news`：一篇多条精选（一手原文配图 + 头图 + 难懂概念讲透）

- **条数与排序**：**目标 3 条，至少 2 条不同事件，最多 4 条**（若用户在 Spec 或按需请求中明确指定单条深挖，沿用约定）。先交代最影响读者判断的一条，有足够价值再选一个跨领域亮点。
- **单条结构（短标题 + 两句话）**：
  1. **第一句**：讲清**谁在何时改变了什么**，并就近给出可核验的一手出处 `<cite>`；
  2. **第二句**：讲清这会改变**谁的哪个判断**（若为推断须写清前提条件，**禁止只写“值得关注”“影响深远”等空话**）。
- **概念拆解**：从本期事件中挑出 **1 个最难懂又直接影响判断的概念**，用 **1 个熟悉类比 + 1 个具体例子 + 1 句类比失效边界**讲透（配纯静态内联 `<svg>` 辅助理解）。
- **原文配图与整篇头图目标**：
  1. **每条资讯尽量配 1 张相关图**：在阅读公开 T0/T1 一手原文期间（**严格在写入任何 T2 `internalStart` 锁之前**），筛选原文高价值视觉素材（真实新闻/现场照片、官方架构图、基准/数据结果图；跳过 favicon、logo、头像、广告和水印横幅），使用 `fetch-image.mjs` 安全抓图并压缩落盘：
     ```sh
     node "<skill-root>/scripts/fetch-image.mjs" \
       --url "https://..." \
       --out "note/drafts/<issueId>/img-1.jpg" \
       --dir . \
       --issue-id "<issueId>"
     ```
     若某条原文没有可用图片或抓取受阻，平滑降级为内联 `<svg>` 或省去该条配图，**绝不伪造图片、绝不阻塞发布、绝不在 HTML 中外链图片 URL**。
  2. **整篇头图（Hero Banner）**：选出本期清晰度最高、最具信息量与吸引力的横版主图，放在导语 `<p>` 之后、第一个 `<section>` 之前的顶层 `<figure>`（由 `render-html.mjs` 渲染为 `.hz-hero`）。**避免同一张图在头图和正文重复出现**（例如第 1 条主图作整篇头图，第 2/3 条各自配独立原文图，概念拆解配内联 `<svg>`）。
  3. **图注标明出处**：每张内嵌原文图片的 `<figcaption>` 必须写清图意并标注原始来源出处。
- **时效与缺篇底线**：逐条按 [sources.md](sources.md) 判定事件时间（优先 24 小时、常规上限 72 小时、72–168 小时须有近 24 小时新热议或独立跟进、超过 168 小时一律不当新闻）。若筛选后只剩 1 条有效事件，**直接缺 `news`**，绝不能把同一件事拆成三条或拉旧论文补位。

### 2. `method`：深度洞见（观点 / Insight，可指导当下判断与行动；冷启动缺语境即跳过）

- **定位与冷启动跳过门禁（必须先判定）**：内部槽位键仍为 `method`，对外呈现为**「深度洞见」（Deep Insight）**——用有证据支撑的锐利观点、结构性洞见或实操原则，**打破认知边界并直接指导用户当下的判断与行动**（绝不背诵教科书框架）。因为深度洞见依赖真实用户语境，**在冷启动阶段、还不了解用户时应主动跳过 `method`，绝不强推泛泛而谈的通识说教**。仅当至少满足以下任一已授权锚点时才启动 `method`：
  1. `note/preferences.md` 已有用户确认的关注域、主题或写作指令；或
  2. 当前已授权可见的用户记忆、其他活跃 Goal（不含本 `hh-horizon` Goal 本身）、近期用户提问或未闭环 `openQuestions` 指向了具体问题、领域或待做决定；或
  3. 用户在本轮明确要求产出一篇深度洞见（观点 / Insight）文章。
     若以上皆无（冷启动/空白画像）：**直接跳过 `method`**，在 `issue.omitted` 记入 `{"slot": "method", "reason": "cold_start_insufficient_user_context"}`，集中全部精力把 `news` 做好；可在结尾或动态里附一句轻量、不打扰的提示，邀请用户顺手告诉你在忙什么，以便后续解锁贴合你当下问题的深度洞见文章。
- **开场两句**：第一句直接写出读者熟悉的**具体困境或认知盲区**；第二句交代**这个洞见今天能改变哪个判断，或帮你少做/改做哪件事**。
- **可指导行动的主体**：先讲清核心观点与判断逻辑，再给出 **2–3 步今天就能照做的落地指引**，配一个**能完整走完的具体例子**；之后再补**原始依据、反例以及何时不适用**。
- **触发与边界**：可以用经典研究或历史案例支撑洞见，但仍需由当期真实问题或新材料触发；假设场景必须明示为示例，**绝不捏造用户真实经历**。
- **平实口吻示范（演示样例数据，非真实排期）**：
  > 困境开场：「后端说接口两天写完，但测试、联调和灰度都没算进去——老板问你周五能不能上线，该怎么回？」  
  > 洞见与指引：「排期翻车往往不是写代码慢，而是我们习惯只看手头细节、漏掉了同类任务的真实均值；用三步基准校对，你今天就能把拍脑袋的『两天』变成能兜底的上线判断。」  
  > 照做动作：① 找近 3 次同类需求的实际总耗时作基准（演示数据：平均 5 个工作日）；② 只把本次真正不同的变更项加减上去；③ 对外报区间而不是单点天数，并写明前置条件。最后再点出其背后的实证依据（如参考类预测研究），以及“首次探索型原型没有历史同类项时不能硬套”的边界。

### 3. 动态卡片（`goals_publish_progress`）先写、与附件一起验

在阶段 2 完成草稿编译时，一并起草待发布的 `summary` 与 `content`，送阶段 3 与附件成品**一起接受质量检查**（质检者须先遮住附件盲测卡片）：

- **`summary`**：一句能独立读懂的具体变化或两难问题，**建议 30 字内**（硬上限 200 字，例如「开发只要两天，周五就一定能上线吗？」）。
- **`content`**（硬上限 800 字 Markdown，须兼容暂不展示附件的 Mobile V1）：每篇一到两句，**直接给一条有用判断，再说明附件能让读者做什么**（若本期只发一篇，就只写那一篇）。
- **首屏禁区**：**严禁放论文标题、作者履历、未解释的缩写、统计系数或术语串**；禁止只写“详见附件 / 点击了解”；卡片里的标题与收益承诺必须能在对应 HTML 成品里逐一找到。

### 4. 扫描与核验预算（与 [sources.md](sources.md) 对齐）

- **发现列表**：默认扫 **4 个列表**，最多 **6 个**（含失败与替补），每页只看前 **10 条**元数据；列表扫描不占原文核验额度，点开详情核实即计入。
- **原文深读核验**：单期两篇合计**最多 6 次深读原文**（建议 `news` 留 3 次、`method` 留 2 次、预留 1 次补证或替换）；失败计次，复用已读原文不再请求，返修不重置额度；`discovered` 候选源每期**最多试用 1 个**。

## 查源顺序与 T2 防外泄硬护栏

1. 按 **T0（官方/一手原始源）→ T1（实时榜单与高信噪公开入口）→ T2（经授权的内部/圈层源，如已配置）** 顺序查证；详见 [sources.md](sources.md)。
2. **严格先外后内**：公开外搜与 `fetch-image.mjs` 抓图阶段（T0/T1）只使用公开主题词与公开原文图片 URL，**严禁将历史内源内容、内部专有名词或私密追问带入外部请求**。
3. **写锁后禁外搜**：在读取任何 T2 内源之前，必须先写入当期隔离锁：
   ```sh
   node "<skill-root>/scripts/ledger.mjs" append --dir . --json '{"v":1,"id":"internalStart:<issueId>","at":"<ISO>","type":"internalStart","issueId":"<issueId>"}'
   ```
   每次执行公开外搜前可运行 `node "<skill-root>/scripts/ledger.mjs" check-external-allowed --dir . --issue-id <issueId>` 校验；`fetch-image.mjs` 也会在发请求前自动校验该锁。一旦存在 `internalStart`（`ERR_EXTERNAL_LOCKED_AFTER_T2`），当期、崩溃重试及阶段 3 QA 审稿期间**严禁发起任何出站公开检索、外链抓图或携带内源实体的外部请求**。
4. **覆盖率透明与脱敏**：每次查源记录 `coverage` 事件；若缺源实质影响结论，在 `meta.coverageNote` 中用平实语言说明覆盖边界，**绝不泄露内部系统名、凭据、令牌或原始错误堆栈**。
5. **与「盯消息」严格分工**：不扫描私聊或日常群聊，不建待办任务（`tasks_create`），不催促他人回复。

## 五阶段异步生产与交付流水线

### 阶段 1 · 本地准备选题（Goal Session）

1. **崩溃/重试先查回执**：运行期开始时先确定当期 `<issueId>`（周期期号默认 `<YYYY-MM-DD>`，按需专题简报用 `<YYYY-MM-DD>-<slug>`），并同时执行：
   - `goals_list_progress({ goalId, idempotencyKey: "hh-horizon:<issueId>" })`
   - `node "<skill-root>/scripts/ledger.mjs" init --dir .`（若首次）与 `node "<skill-root>/scripts/ledger.mjs" context --dir . --issue-id <issueId>`
   - 若 `goals_list_progress` 已存在当期回执，核对 `editions.jsonl` 补齐 `issue(state: "sent", receipt)` 后直接结束，**绝不重复发布动态或重复提醒主聊**。
   - 若账本返回 `CORRUPT_LEDGER`，立刻停止生产并如实报告损坏文件与行号，**绝不覆盖原文件**。
2. 按 [sources.md](sources.md)「先看读者，再扫当天」「六大领域基线源池」「先做漏选检查」「事件时间判定」完成列表初筛，调用 `ledger.mjs lookup` 排查历史重复事件。
3. **先做冷启动 `method` 判定与目的校验**：
   - 检查是否具备至少一个真实已授权用户锚点；若处于冷启动空白画像，直接将 `method` 记为跳过（`cold_start_insufficient_user_context`），只规划 `news`。
   - 为每篇拟写文章在 `note/drafts/<issueId>/plan.json` 写明**一句明确目的**（「打破了哪个认知误区/边界，或今天能直接帮到哪个决策/行动」）、主关注域最强两项候选与入选/淘汰依据、核验清单及信息缺口。
4. 若两篇均无足够材料或写不出清晰目的，直接写入 `issue(state: "empty", omitted: [...])`，**不发动态、不通知主聊**，安静结束。

### 阶段 2 · 异步生产报告（遵循 `hh-goal/playbooks/delegate.md`）

1. **支持原生异步子 Agent 且宿主支持结果回投时**：
   - 将选题核验、原文深读（严格在 6 次总预算内）、T2 锁前经 `fetch-image.mjs` 安全抓图压缩、语义稿（`.src.html`）+ `meta.json` 起草、内联 SVG 制作，以及调用 `render-html.mjs` 编译至 `note/drafts/<issueId>/<slot>.html`，委派给临时生产 subagent（按 `news` / `method` 最多 2 个并行，各自隔离草稿路径，遵循总预算限制，支持 `fork_turns` 时设为 `none`）。
   - 派单写明：`plan.json` 路径、`<skill-root>/SKILL.md` / `sources.md` / `playbooks/editorial-layout.md` 绝对路径、独立草稿输出路径、T2 隔离状态与不得改写正式 Spec / 不得直接调用 `goals_publish_progress` 的边界。
   - 派发受理后立刻释放 Goal Session 结束本轮，等待结果回投；**不长 wait 轮询**。
2. **当前运行时不支持异步子 Agent 回投时**：
   - 按 `hh-goal/playbooks/delegate.md` 回退到 Goal Session 本身完成调研、抓图、起草与 `render-html.mjs` 离线拼装，**绝不假装已派发子 Agent**。
3. 排版规范与 `render-html.mjs` 调用细则见 [playbooks/editorial-layout.md](playbooks/editorial-layout.md)；单篇编译报错最多自修 1 次，二次失败则略过该篇记账，不阻塞另一篇。产稿完成时一并起草待发布的动态卡片 `summary`、`content` 与候选封面图路径，交阶段 3 联检。

### 阶段 3 · 独立异步质量检查（[playbooks/qa-review.md](playbooks/qa-review.md)）

1. 生产阶段产出候选 `.html`、`meta.json`、候选封面图及待发动态卡片 `summary` / `content` 后，先读 [playbooks/qa-review.md](playbooks/qa-review.md)。
2. 当运行时支持异步子 Agent 回投时，派发一个**全新、独立的异步质检 subagent**（`fork_turns: none`，不携带生产者的推理过程），仅输入待发 `summary` / `content`、候选 `.html`、`meta.json`、候选封面图、阶段 1 规划与漏选记录、核验原文摘录与活的 Spec（`preferences.md` + `sources.md`），先按 **N1 / N2 / N3 / M1 / C1 / C2** 六项 1/0 必过硬门禁盲审卡片与内容，再核验视觉/封面/技术清单。
3. 若质检驳回（`REJECT`），每篇**最多允许 1 次定向返修并复检**（不重置原文深读预算）；复检仍不通过则放弃该篇并在 `editions.jsonl` 记 `omitted`、剔除卡片中对失败篇的承诺，**绝不阻塞另一篇合格文章的交付**。
4. 质检通过（`PASS`）的文章才复制到最终只读交付路径 `note/issues/<issueId>-<slot>.html`（确保发布后永不移删）并写入 `article` 台账事件。

### 阶段 4 · 双通道幂等交付（带精选封面的动态 + 主聊提醒与产物卡）

仅当至少 1 篇通过质检时执行交付（0 篇合格则只记 `issue(state: "empty")`，不发动态也不通知主聊）：

1. **精选动态封面 `cover`（有可用图必带）**：
   - 从本期已通过质检的图片中选出**最好看、最清晰、最具吸引力的 1 张横版主图**（通常是 `news` 整篇头图或最抢眼的一手新闻图），以高清参数（如在 T2 锁前经 `fetch-image.mjs --max-width 1280 --max-bytes 250000`，或复制已验高清草稿图）落盘到持久化路径 `note/issues/<issueId>-cover.<ext>`（发布后不可移动或删除）。
   - 若全期均无可用原文图片，则正常省略 `cover`，不强拼低质图标。
2. **通道 A · 正式动态（必走 Goal Session）**：
   - 调用 `goals_publish_progress` **仅一次**：
     - `idempotencyKey`: `"hh-horizon:<issueId>"`
     - `kind`: `"insight"`，`emoji`: 贴合主题的单个原生 emoji（如 `📰` / `🧭` / `🔬`）
     - `summary`（建议 ≤30 字，硬上限 200 字）：通过阶段 3 `C2` 检视的单句具体变化或两难问题
     - `content`（≤800 字 Markdown）：通过阶段 3 `C2` 检视的独立可读要点（每篇 1–2 句有用判断 + 附件能帮读者做什么，无首屏术语堆砌，兼容 Mobile V1）
     - `cover`（如有合格封面图）：`{ path: "note/issues/<issueId>-cover.<ext>", alt: "<简明图注>" }`
     - `evidenceRefs`：合并 `render-html.mjs` 输出的去重可点击原链数组（Desktop `sandbox=""` iframe 内无法外跳链接，依赖卡片外 `<EvidenceLinks>`）
     - `attachments`：`[{ path: "note/issues/<issueId>-news.html", title: "..." }, ...]`
   - 将回执写入 `editions.jsonl` 的 `issue(state: "sent", articleIds, omitted, receipt)`。
3. **通道 B · 主聊轻量提醒与 HTML 产物卡**：
   - 在动态发布成功后，调用 `goals_notify(wake: "now")`，向主聊提供：
     - 1–2 句精炼要点摘要；
     - 已发布 1–2 篇 HTML 成品的**完整绝对路径**（`<goalDir>/note/issues/<issueId>-<slot>.html`）与标题；
     - 明确提示主聊向用户发送简洁提醒，并通过 `request_output`（`content: { type: "artifacts", data: { artifacts: [...] } }`，最多 1–2 条消息：精炼文字提醒 + HTML 产物卡批次）附上可直接预览的静态报告卡片。
   - 重试恢复时若 `editions.jsonl` 已记录 `state: "sent"` 且已发送主聊提醒，不再重复调用 `goals_notify`。

### 阶段 5 · 人类反馈同步到 Goal Session

1. 用户在主聊中对某篇报告提问、反驳或提出偏好调整时，主聊通过 `goals_advance(goalId, instruction, wake: "now")` 将用户原话与对应文章标识（`articleId` / 期号 / 标题）转交原 Goal Session。
2. Goal Session 按「活的内容 Spec 与同步协议」分类处理：
   - **临时追问**：写入 `question` 事件 → 基于 `note/issues/` 原文、台账和必要核验作答 → 若来自主聊则经 `goals_notify(wake: "now")` 回传主聊 → 写入 `answered` 事件，**不改长期 Spec**。
   - **长期品味/来源/排版变更**：起草最小 **Spec Diff** 并请用户确认（在 Goal 会话或经 `goals_notify` 由主聊向用户确认）→ 收到明确同意后再调用 `ledger.mjs set-preferences` / `set-sources` 落盘并记录 `ref`。

## 指南与脚本索引

| 场景                                                                        | 路径                                                           |
| --------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 选源矩阵、实时榜单、时效判定、预算拆分与防泄密边界                          | [sources.md](sources.md)                                       |
| 语义 `.src.html` 规范、头图/配图抓压、4 套版式与 `render-html.mjs`          | [playbooks/editorial-layout.md](playbooks/editorial-layout.md) |
| 阶段 3 独立异步质量检查标准（N1–C2 硬门禁 + 视觉/封面/技术验收）            | [playbooks/qa-review.md](playbooks/qa-review.md)               |
| 首次安装检视已有目标与选项 A 融合流程                                       | [playbooks/first-run.md](playbooks/first-run.md)               |
| 账本初始化、上下文合并、查重、原子追加与 T2 锁检脚本                        | `scripts/ledger.mjs`                                           |
| 公开原文图片防 SSRF / 遵循 T2 锁的安全抓取与压缩脚本                        | `scripts/fetch-image.mjs`                                      |
| 零外链纯静态 HTML 离线编译与安全校验脚本（支持 `.hz-hero` 与 800 KiB 预算） | `scripts/render-html.mjs`                                      |

---
name: daily-reading
description: 每日精选与深度思考（SDD 知识生产闭环）：读取用户活的内容 Spec（preferences.md / sources.md）与历史台账（editions.jsonl），按五阶段异步生产与独立质检流水线产出最多两篇高价值内容（资讯洞察 + 可迁移方法论），离线拼装纯静态杂志风 HTML，经动态与主聊双通道幂等交付，并支持跨会话追问与显式 Spec Diff 确认更新。
---

# 每日精选与深度思考（`daily-reading`）

本技能实现 **Spec-Driven Knowledge Production（规范驱动的个人知识生产闭环）**。工作区位于当前 Goal 目录 `note/` 下，所有脚本通过 `node "<skill-root>/scripts/<name>.mjs"` 运行，**只写当前 Goal 目录，绝不写入 `<skill-root>`**。

## 活的内容 Spec 与同步协议

| 文件                                   | 角色                                                                                      | 变更规则                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `note/preferences.md`                  | 活的内容 Spec（规则、关注域、禁区、`sourceMode`、模板指针）                               | **仅在用户明确确认 Spec Diff 后**经 `ledger.mjs set-preferences` 落盘，记录 `ref` 溯源，支持回滚             |
| `note/sources.md`                      | 活的来源 Spec（`confirmed` / `discovered` / `blocked`）                                   | `confirmed` 与 `user` 屏蔽仅经用户确认写入；`discovered` 候选按台账表现自动晋升或淘汰；严禁存签名 URL 或令牌 |
| `note/editions.jsonl`                  | 追加式事实台账（`article`、`issue`、`coverage`、`internalStart`、`question`、`answered`） | 仅经 `ledger.mjs append` 原子追加；损坏时拒发并保留原文件不覆盖                                              |
| `note/issues/<YYYY-MM-DD>-<slot>.html` | 已发布的纯静态 HTML 成品（`news` / `method`）                                             | 动态附件保存路径引用而非副本，**发布后不可移动或删除**                                                       |
| `note/drafts/<YYYY-MM-DD>/`            | 当期规划（`plan.json`）、语义草稿（`.src.html`）、`meta.json` 与质检记录                  | 仅供生产与质检使用，不作为用户交付附件                                                                       |
| `note/templates/<name>.css`            | 用户长期明确要求沉淀的自定义 CSS 变量覆盖文件                                             | 仅允许预定义 `:root { --dr-... }` 变量，需经 Spec Diff 确认后写入 `preferences.md`                           |

- **临时追问不改长期 Spec**：用户对某篇文章追问时，记录 `question` 事件并回复（跨会话则经 `goals_notify` 回复主聊），答复后记录 `answered` 事件，并将未闭环追问纳入下期选题上下文，**绝不擅自改写 `preferences.md` 或 `sources.md`**。
- **长期品味变更必走 Spec Diff 确认**：当用户表达长期偏好、来源、版式或范围变化（如“以后少讲概念多讲落地坑”“这个专栏加入常看”“方法论改用对照表”）时，先向用户亮出最小 **Spec Diff（改哪条、原因、下期如何生效）**，待明确确认后再写入。
- **定期轻量 Spec 复盘**：当连续多期追问集中在同一新方向或到达周期复盘节点时，发起一次简短 Spec 同步，汇总近期知识增量并提议增删关注方向，同样须经确认再落盘。

## 每日内容硬约束

- **每日至多 2 篇，独立评估、宁缺毋滥**：
  1. **`news`（高价值资讯 + 难懂概念通俗解读）**：借鉴阮一峰周刊式清晰层级，筛选跨领域（不只局限于 AI）真正改变判断的新证据，并用通俗语言配具体例子讲懂其中最难的一个概念。
  2. **`method`（可迁移思考方法论）**：从用户熟悉的问题或领域切入，提炼一套可迁移到其他场景的思考框架、决策方法或心智模型，给出清晰步骤、适用边界与反例。
- **允许缺篇与空刊**：两篇独立把关，证据不足或相对前作无实质增量时允许只发 1 篇或 2 篇皆空；**绝不凑数、绝不编造事实**。
- **原文核验与去重**：只写亲自读过原文的事实，标明发布日期与局限，明确区分**观察 / 推断 / 演示**；定题和落笔前用 `ledger.mjs lookup` 查全量历史，跨平台同一事件去重，续写须注明 `priorId` 与实质 `delta`。
- **总阅读预算**：单期两篇合计**最多 6 次深度原文阅读**，`discovered` 候选源每期**最多试用 1 个**。

## 查源顺序与 T2 防外泄硬护栏

1. 按 **T0（官方/一手原始源）→ T1（高信噪公开专栏/研究博客/公开讨论）→ T2（经授权的内部/圈层源，如已配置）** 顺序查证；详见 [sources.md](sources.md)。
2. **严格先外后内**：公开外搜阶段（T0/T1）只使用公开主题词，**严禁将历史内源内容、内部专有名词或私密追问带入外部检索**。
3. **写锁后禁外搜**：在读取任何 T2 内源之前，必须先写入当期隔离锁：
   ```sh
   node "<skill-root>/scripts/ledger.mjs" append --dir . --json '{"v":1,"id":"internalStart:<YYYY-MM-DD>","at":"<ISO>","type":"internalStart","issueId":"<YYYY-MM-DD>"}'
   ```
   每次执行公开外搜前可运行 `node "<skill-root>/scripts/ledger.mjs" check-external-allowed --dir . --issue-id <YYYY-MM-DD>` 校验；一旦返回 `ERR_EXTERNAL_LOCKED_AFTER_T2`（或 `ledger.mjs context` 中 `currentIssue.internalLocked === true`），当期及崩溃重试阶段**严禁发起任何出站公开检索或携带内源实体的外部请求**。
4. **覆盖率透明与脱敏**：每次查源记录 `coverage` 事件；若缺源实质影响结论，在正文/出处中用平实语言做覆盖说明，**绝不泄露内部系统名、凭据、令牌或原始错误堆栈**。
5. **与「盯消息」严格分工**：不扫描私聊或日常群聊，不建待办任务（`tasks_create`），不催促他人回复。

## 五阶段异步生产与交付流水线

### 阶段 1 · 本地准备选题（Goal Session）

1. **崩溃/重试先查回执**：运行期开始时先同时执行：
   - `goals_list_progress({ goalId, idempotencyKey: "daily-reading:<YYYY-MM-DD>" })`
   - `node "<skill-root>/scripts/ledger.mjs" init --dir .`（若首次）与 `node "<skill-root>/scripts/ledger.mjs" context --dir . --issue-id <YYYY-MM-DD>`
   - 若 `goals_list_progress` 已存在当期回执，核对 `editions.jsonl` 补齐 `issue(state: "sent", receipt)` 后直接结束，**绝不重复发布动态或重复提醒主聊**。
   - 若账本返回 `CORRUPT_LEDGER`，立刻停止生产并如实报告损坏文件与行号，**绝不覆盖原文件**。
2. 结合 Spec（`preferences` + `sources`）、用户背景、未闭环 `openQuestions` 与近期 `recentIssues`，调用 `ledger.mjs lookup` 排查重复事件，规划当期 0–2 篇选题（`news` / `method`）、核验清单与信息缺口，保存为 `note/drafts/<YYYY-MM-DD>/plan.json`。
3. 若两篇均无足够材料，直接写入 `issue(state: "empty", omitted: [...])`，**不发动态、不通知主聊**，安静结束。

### 阶段 2 · 异步生产报告（遵循 `hh-goal/playbooks/delegate.md`）

1. **支持原生异步子 Agent 且宿主支持结果回投时**：
   - 将选题核验、原文深读、语义稿（`.src.html`）+ `meta.json` 起草、内联 SVG / 本地配图制作，以及调用 `render-html.mjs` 编译至 `note/drafts/<YYYY-MM-DD>/<slot>.html`，委派给临时生产 subagent（按 `news` / `method` 最多 2 个并行，各自隔离草稿路径，遵循总预算限制，支持 `fork_turns` 时设为 `none`）。
   - 派单写明：`plan.json` 路径、`<skill-root>/SKILL.md` / `sources.md` / `playbooks/editorial-layout.md` 绝对路径、独立草稿输出路径、T2 隔离状态与不得改写正式 Spec / 不得直接调用 `goals_publish_progress` 的边界。
   - 派发受理后立刻释放 Goal Session 结束本轮，等待结果回投；**不长 wait 轮询**。
2. **当前运行时不支持异步子 Agent 回投时**：
   - 按 `hh-goal/playbooks/delegate.md` 回退到 Goal Session 本身完成调研、起草与 `render-html.mjs` 离线拼装，**绝不假装已派发子 Agent**。
3. 排版规范与 `render-html.mjs` 调用细则见 [playbooks/editorial-layout.md](playbooks/editorial-layout.md)；单篇编译报错最多自修 1 次，二次失败则略过该篇记账，不阻塞另一篇。

### 阶段 3 · 独立异步质量检查（[playbooks/qa-review.md](playbooks/qa-review.md)）

1. 生产阶段产出候选 `.html` 与 `meta.json` 后，先读 [playbooks/qa-review.md](playbooks/qa-review.md)。
2. 当运行时支持异步子 Agent 回投时，派发一个**全新、独立的异步质检 subagent**（`fork_turns: none`，不携带生产者的推理过程），仅输入渲染后的 `.html`、`meta.json`、核验原文摘录与活的 Spec（`preferences.md` + `sources.md`），独立审查：
   - **视觉 / SVG / 配图准确性**：图表或内嵌本地图与正文数据一致，无坐标错位、截断、重叠或低对比度问题；
   - **清晰度与可读性**：核心结论前置，难懂概念有通俗解释与具体例子，方法论逻辑自洽可迁移；
   - **Spec 与证据合规**：无违背用户禁区/偏好，关键事实均有可核验 `<cite>`，相对前作有实质增量。
3. 若质检驳回（`REJECT`），每篇**最多允许 1 次定向返修并复检**；复检仍不通过则放弃该篇并在 `editions.jsonl` 记 `omitted`，**绝不阻塞另一篇合格文章的交付**。
4. 质检通过（`PASS`）的文章才复制到最终只读交付路径 `note/issues/<YYYY-MM-DD>-<slot>.html`（确保发布后永不移删）并写入 `article` 台账事件。

### 阶段 4 · 双通道幂等交付（动态 + 主聊提醒与产物卡）

仅当至少 1 篇通过质检时执行交付（0 篇合格则只记 `issue(state: "empty")`，不发动态也不通知主聊）：

1. **通道 A · 正式动态（必走 Goal Session）**：
   - 调用 `goals_publish_progress` **仅一次**：
     - `idempotencyKey`: `"daily-reading:<YYYY-MM-DD>"`
     - `kind`: `"insight"`，`emoji`: 贴合主题的单个原生 emoji（如 `📰` / `🧭` / `🔬`）
     - `summary`（≤200 字）：带主语的单句核心收获，不点开正文也能看懂
     - `content`（≤800 字 Markdown）：**必须独立可读、言之有物**（含各篇核心结论与关键要点，兼容暂不展示附件的 Mobile V1，严禁只写“详见附件”）
     - `evidenceRefs`：合并 `render-html.mjs` 输出的去重可点击原链数组（Desktop `sandbox=""` iframe 内无法外跳链接，依赖卡片外 `<EvidenceLinks>`）
     - `attachments`：`[{ path: "note/issues/<YYYY-MM-DD>-news.html", title: "..." }, ...]`
   - 将回执写入 `editions.jsonl` 的 `issue(state: "sent", articleIds, omitted, receipt)`。
2. **通道 B · 主聊轻量提醒与 HTML 产物卡**：
   - 在动态发布成功后，调用 `goals_notify(wake: "now")`，向主聊提供：
     - 1–2 句精炼要点摘要；
     - 已发布 1–2 篇 HTML 成品的**完整绝对路径**（`<goalDir>/note/issues/<YYYY-MM-DD>-<slot>.html`）与标题；
     - 明确提示主聊向用户发送简洁提醒，并通过 `request_output`（`content: { type: "artifacts", data: { artifacts: [...] } }`，最多 1–2 条消息：精炼文字提醒 + HTML 产物卡批次）附上可直接预览的静态报告卡片。
   - 重试恢复时若 `editions.jsonl` 已记录 `state: "sent"` 且已发送主聊提醒，不再重复调用 `goals_notify`。

### 阶段 5 · 人类反馈同步到 Goal Session

1. 用户在主聊中对某篇日报提问、反驳或提出偏好调整时，主聊通过 `goals_advance(goalId, instruction, wake: "now")` 将用户原话与对应文章标识（`articleId` / 期号 / 标题）转交原 Goal Session。
2. Goal Session 按「活的内容 Spec 与同步协议」分类处理：
   - **临时追问**：写入 `question` 事件 → 基于 `note/issues/` 原文、台账和必要核验作答 → 若来自主聊则经 `goals_notify(wake: "now")` 回传主聊 → 写入 `answered` 事件，**不改长期 Spec**。
   - **长期品味/来源/排版变更**：起草最小 **Spec Diff** 并请用户确认（在 Goal 会话或经 `goals_notify` 由主聊向用户确认）→ 收到明确同意后再调用 `ledger.mjs set-preferences` / `set-sources` 落盘并记录 `ref`。

## 指南与脚本索引

| 场景                                                                      | 路径                                                           |
| ------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 跨领域选源矩阵、原文核验与防泄密边界                                      | [sources.md](sources.md)                                       |
| 语义 `.src.html` 规范、4 套杂志风版式、SVG / 本地配图与 `render-html.mjs` | [playbooks/editorial-layout.md](playbooks/editorial-layout.md) |
| 阶段 3 独立异步质量检查标准与判定模板                                     | [playbooks/qa-review.md](playbooks/qa-review.md)               |
| 首次安装检视已有目标与选项 A 融合流程                                     | [playbooks/first-run.md](playbooks/first-run.md)               |
| 账本初始化、上下文合并、查重、原子追加与 T2 锁检脚本                      | `scripts/ledger.mjs`                                           |
| 零外链纯静态 HTML 离线编译与安全校验脚本                                  | `scripts/render-html.mjs`                                      |

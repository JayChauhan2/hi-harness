---
name: hh-horizon
description: 持续追踪多领域最新高价值资讯与深度洞见，输出图文并茂、结构清晰易读的离线精编报告，并通过活的内容 Spec 与最近发展区（ZPD）选材同用户共同成长、拓宽认知边界。适用于定时前沿精选/行业动态、按需专题调研简报、信源与品味管理及报告追问；内置 6 领域中英文官方 RSS 源池、批量抓源/抓正文/抓图脚本、纯白杂志风离线 HTML 编译（含确定性 QA 审计）、整期预检与按栏目拆分双通道交付。须在 Goal 会话目录执行，主聊仅建目标与委派、严禁代跑或 webSearch 凑数。
---

# 视野与洞见报告（`hh-horizon`）— 六步可执行 Runbook

## 【主聊入口铁律（Main Chat 必读）】

- **主聊严禁代跑首期 / 严禁顺手 `webSearch` 交差**：`hh-horizon` 的六步生产流水线（批拉 RSS → 批读原文 → 批抓图 → 编译静态 HTML → 发布两条动态）**只能在 Goal 会话及其工作目录中执行**。
- **立即委派 Goal 执行今日首期并持久化技能绑定**：当用户在主聊提出「每天推资讯/建目标」并附带「现在先跑一个 / 马上出一期」时，主聊**绝对禁止**在主聊里用 `webSearch` 自己搜几条新闻直接回复、也**禁止**把首期标记为“由 Main 负责，明天再跑”；主聊必须创建（或复用）ongoing Goal，并在该 Goal 的 **`description`、`rules` 和 `schedule` 指令中均明确写入「使用 hh-horizon 技能」**（防止 Goal 会话及后续定时触发漏载本技能），随后在委派消息中明确要求该 Goal 会话**立即读取 `skill("hh-horizon")` 并执行第 1–6 步产出今日双篇（`news` + `method`）**，然后向用户回复“已创建目标并派发今日首期制作，完成后将发到动态并在主聊提醒”。

## 交付契约与全局铁律

- **整期默认完成标准**：只要用户点明了任意行业、方向或问题（如「关注 AI Agent，每天给我一个推送」），即视为方向明确——默认完整交付为 **1 期、2 条独立动态（`hh-horizon:<I>:news` + `hh-horizon:<I>:method`）、1 条合并 `goals_notify`、且 `cleanup-drafts` 成功**。仅当用户显式限单栏，或零线索真冷启动时才省略对应栏目。
- **发出第 1 条动态不等于完工**：断点续传须先核对已有回执，只补未完成步骤；绝不跳过已计划的 `method` 或草稿清理。
- **路径与变量约定**：`I` = 期号（周期 `<YYYY-MM-DD>`，按需专题 `<YYYY-MM-DD>-<slug>`），`D = note/drafts/<I>`，`S = <本技能绝对路径>/scripts`。**只写当前 Goal 目录 `note/`，绝不写 `<skill-root>`**；成品 HTML 必须为**扁平路径** `note/issues/<I>-news.html` 与 `note/issues/<I>-method.html`（严禁建 `<I>/news.html` 子目录，发布后不可移删）。
- **脚本黑盒铁律**：对 5 个脚本（`ledger.mjs` / `fetch-feed.mjs` / `fetch-article.mjs` / `fetch-image.mjs` / `render-html.mjs`）仅运行 `--help` 查用法，**严禁 `read_file` 读取 `scripts/*.mjs` 源码**，**严禁自写 `node -e` / `python3` / `curl` 临时爬虫**，**工具失败绝不伪造完成**。
- **三端零露馅铁律**：HTML 正文/小标题、动态卡片、`goals_notify` 主聊提醒与偏好确认文案，**严禁印出任何幕后词、百科名、填空标签或工程词**——包括「双向钢人 / 钢人论证 / 不立稻草人 / 与当日新闻解耦 / 最近发展区 / ZPD / 隐含假设 / 核心分歧变量 / 文末思考题 / ADHD / 认知破界 / 5+2+1 / 粗范围 / 细分槽位 / 随机配额 / 长期 Spec / Spec Diff / slot / method / T0-T2 / 账本台账 / 斯坦福哲学百科 / 斯坦福百科 / SEP / 哲学百科全书」及 `发生了什么：`、`改变哪个判断：`、`核验边界：`、`难懂概念讲透：`、`生活类比：`、`类比失效边界：`；聊偏好调整一律用自然人话（「你的长期偏好」「常看来源」「这几条调整」）。
- **去 AI 味与反标题党铁律**：禁中文 AI 套句（「……都在……，却很少……」「把……拆开看」「别问……，只看……」「问题往往不出在……，而出在……」「团队里几乎都会分成两派」「隐含了一个没说破的前提」「在当今时代」「值得注意的是」）与标题党词（「震惊」「炸裂」「屠榜」「开创历史」「彻底颠覆」）；单段 2–4 句，克制、直白、实事求是。

## Step 1 · 锁定交付计划（`<D>/plan.json`）与核对回执

1. 初始化并读取活的 Spec 与台账上下文（遇 `CORRUPT_LEDGER` 立刻停产且不覆盖原文件）：
   ```sh
   node "<S>/ledger.mjs" init --dir . && node "<S>/ledger.mjs" context --dir . --issue-id "<I>"
   ```
2. 调用 `goals_list_progress` 同时核对 `hh-horizon:<I>:news`、`hh-horizon:<I>:method` 与兼容旧键 `hh-horizon:<I>`：全发则补齐 `issue(state:"sent")` 退出，部分已发则仅补跑未发栏目。
3. **进入 Step 2 前必须先落盘 `<D>/plan.json`**（`requiredSlots` 锁定交付目标；只要用户提示、已授权可见记忆、其他活跃 Goal 或未闭环 `openQuestions` 存在任意方向/领域/问题，**必须包含 `["news", "method"]`**，`news` 缺料绝不连带取消 `method`；仅零线索真冷启动才省略 `method` 并记 `cold_start_insufficient_user_context`）：
   ```json
   {
     "issueId": "<I>",
     "requiredSlots": ["news", "method"],
     "language": "zh-CN",
     "purposes": {
       "news": "一句话写清本期资讯助力哪个判断",
       "method": "一句话写清本期洞见打破哪个盲区"
     }
   }
   ```

## Step 2 · 读 `sources.md` 并批量扫源（1 条命令）

1. 读取 [sources.md](sources.md)（及 `.append` 与 `note/sources.md`），按用户语言偏好**原样复制 5–6 条真实源 URL**（中文 AI 首选 `https://aihot.news/feed.xml`；**严禁凭记忆编 URL，严禁把 HTML 网页喂给 `fetch-feed.mjs`，严禁用 `webSearch` 替代扫源**）。
2. 执行 1 条并发批量扫源命令，落盘 `<D>/feeds.json`：
   ```sh
   node "<S>/fetch-feed.mjs" --dir . --issue-id "<I>" --url "<u1>" --url "<u2>" --url "<u3>" --url "<u4>" --url "<u5>" --limit 10 --since-hours 72 --out "<D>/feeds.json"
   ```
3. 检查 `succeeded`/`failed` 并经 `ledger.mjs append` 记 `coverage`：失败源只从 `sources.md` 另选原样 URL 补扫，**绝不把抓源失败当“今天没新闻”**。
4. 按底层事件归并候选并全源同尺筛选：
   - 优先 `seenInFeeds` ≥2 类独立信源交叉印证的事件（多家媒体搬运同一份厂商 PR 仍只算 1 源）；
   - 严拒软广与厂商自吹，**绝不盲从官博（「发一篇就看一个」）**，跳过合作 PR/企业推广/技巧盘点；Daily Papers 仅收实质突破，媒体报道剥离标题党形容词后按底层事实判断。

## Step 3 · 批量深读一手原文、历史查重与 `N` 选材规则（1–2 条命令）

1. 从 `<D>/feeds.json` 挑选 5–8 条最强候选真实 URL 批量深读（脚本自动跟随 `aihot.news/items/*` 外部一手原文并提取真实配图 URL；首轮合格数不足时可补第 2 批，总深读约 12–16 次内）：
   ```sh
   node "<S>/fetch-article.mjs" --dir . --issue-id "<I>" --url "<a1>" --url "<a2>" --url "<a3>" --url "<a4>" --url "<a5>" --save-dir "<D>/articles" --out "<D>/articles.json"
   ```
   单篇返回 `needsBrowser: true` 时仅对该 URL 用浏览器直读兜底，不阻塞其余候选。
2. 动笔前对每条 `news` 候选与 `method` 洞见主题均执行全量历史查重（续写旧题须写明 `priorId` + `delta`）：
   ```sh
   node "<S>/ledger.mjs" lookup --dir . --event-key "<key>" --url "<url>" --topic "<核心概念>"
   ```
3. **单事件边界与 `N` 选材铁律**：单个产品的小版本更新日志（changelog）只算 **1 件事件**，严禁拆段凑数。按**影响力 × 对用户的价值**降序排定已核验去重的独立合格事件数 `N`，更新 `<D>/plan.json`：
   - **`N >= 5` → 必须选满 `min(N, 8)` 条**（软上限优先 `≤5` 大行业热点 + `≤2` 直接细分领域 + `≤1` 随机跨领域视野，某桶不足由其余合格事件顺补；**严禁核完 2 条就偷懒停手**）；
   - 仅当 `N` 为 `2–4` 时才允许少于 5 条，并在 `plan.json` 写明淘汰原因；`N < 2` 才省略 `news`（仍须继续完成 `method`）。

## Step 4 · 批量抓图与封面（1 条命令；有可用图时必做，须在 T2 锁前）

1. 检查 `<D>/articles.json` 提取的 `images`（跳过头像、Logo、重复与无关图），写出 `<D>/manifest.json`（`news` `#1–#3` 重点条每条最多 3 张图表/截图、`#4–#8` 0–1 张；`method` 有配图一并列入；每栏可选落盘高清封面 `note/issues/<I>-<slot>-cover.<ext>`）：
   ```json
   [
     { "url": "https://example.org/chart.png", "out": "note/drafts/<I>/img-1.jpg" },
     {
       "url": "https://example.org/hero.jpg",
       "out": "note/issues/<I>-news-cover.jpg",
       "maxWidth": 1280,
       "maxBytes": 250000
     }
   ]
   ```
2. 只要可用候选图 `> 0`，**必须执行**批量抓取（自动按图数缩放预算：1–5 张 110 KiB、6–12 张 50 KiB、13+ 张 35 KiB，确保单篇 HTML ≤ 920 KiB）：
   ```sh
   node "<S>/fetch-image.mjs" --batch "<D>/manifest.json" --issue-id "<I>" --dir . > "<D>/images.json"
   ```
3. 成功落盘的正文图**必须通过 `<img data-local-src="...">` 内嵌进 `.src.html`**（仅传动态封面不算正文配图；头图 `.hz-hero` 与正文不重复）。
4. **T2 防外泄锁**：若启用授权 T2 内源，**所有外部抓取须在此步全部结束**；读 T2 前先用 `ledger.mjs append` 写入 `internalStart:<I>`，写锁后严禁任何出站检索或抓图。

## Step 5 · 起草、严格编译（`--strict`）、会话内快审与整期 `preflight`

1. 读取 [playbooks/editorial-layout.md](playbooks/editorial-layout.md)：统一纯白 `#ffffff` 画布；≥4 组跨方案对比数字必用原文图或紧凑 `<table>`；较长段落克制用 `<strong>`/`<mark>`/`<u>`/`<span class="hz-wavy">` 标 1–2 处重点；`news` `#1–#3` 详写、`#4–#8` 精炼，选 1 个难懂概念直白拆解并说清在什么条件下不再成立配 `<svg>`。
2. 只要 `method` 在计划内，**必读** [playbooks/deep-insight.md](playbooks/deep-insight.md)：与 `news` 解耦、锚定用户当下需求或行业大趋势、单点打穿（≤1 个必要术语）、配图/SVG 置于导语后正文前 `.hz-hero`、拆掉“两派吵架→隐含前提”模板、禁 SEP 点名与中文 AI 套话。
3. 写出 `<D>/<slot>.src.html`、`<D>/<slot>.meta.json` 与 `<D>/card.json`（`{ news?: { summary, content, cover? }, method?: { summary, content, cover? }, mainNotify }`；每张卡片 `summary` 建议 30 字内、≤200 字，`content` ≤800 字，遮附件盲测可读）。
4. 对每个计划栏目执行**严格模式编译**至扁平路径 `note/issues/<I>-<slot>.html`：
   ```sh
   node "<S>/render-html.mjs" --src "<D>/<slot>.src.html" --meta "<D>/<slot>.meta.json" --out "note/issues/<I>-<slot>.html" --note-dir note --strict
   ```
5. 读取 [playbooks/qa-review.md](playbooks/qa-review.md) 做**会话内快速盲审**（**当前暂不调用 `invoke_subagent`**，规避 ACP 180s 空闲超时；**严禁 `read_file` 读取编译后的 Base64 `*.html`**——仅查 `card.json`、`*.src.html`、`<D>/images.json` 与 `render-html.mjs` 返回的 `qaAudit`）。修复任何 `ERR_QA_BLOCKED` 阻断项、漏图或数字墙告警（每栏最多返修 1 次，**绝不事后把已计划的 `method` 改口称冷启动跳过**）。
6. **发布前强制整期预检**（必须返回 `"ok": true` 才可进入 Step 6）：
   ```sh
   node "<S>/ledger.mjs" preflight --dir . --issue-id "<I>"
   ```

## Step 6 · 按栏目拆分发布、台账收口、单次主聊提醒与清理

1. 对照 Step 1 回执，为每个过检且未发的栏目**各自调用一次 `goals_publish_progress`**（`kind: "insight"`，两篇过检发 2 条独立动态，过检 1 篇发 1 条）：
   - `news`：`idempotencyKey: "hh-horizon:<I>:news"`，仅附 `note/issues/<I>-news.html`（及可选 `news` 封面）与仅限 `news` 的 `summary`/`content`/`evidenceRefs`；
   - `method`：`idempotencyKey: "hh-horizon:<I>:method"`，仅附 `note/issues/<I>-method.html`（及可选 `method` 封面）与仅限 `method` 的 `summary`/`content`/`evidenceRefs`。
2. 逐篇运行 `ledger.mjs append` 写入 `article`（带 `progressId`）；全部计划栏目结清后再写终态 `issue`（`state: "sent"` 或 `"empty"`，带 `progressIds: { news?, method? }`）。
3. 若本轮有任意栏目发布，调用 `goals_notify(wake: "now")` **仅一次**，用 1–2 句自然人话总结核心看点并附已发布 HTML **完整绝对路径**，提示主聊通过 `request_output`（`content: { type: "artifacts", data: { artifacts: [...] } }`）展示产物卡（不刷屏、零幕后词）。
4. 执行草稿清理并确认 `note/drafts/<I>` 已删而 `note/issues/<I>-*.html` 完好保留：
   ```sh
   node "<S>/ledger.mjs" cleanup-drafts --dir . --issue-id "<I>"
   ```

## 人类反馈同步与剧本索引

- **追问与长期偏好同步**：主聊经 `goals_advance` 转交的临时追问记 `question`/`answered` 并作答（跨会话经 `goals_notify` 回传），绝不擅改长期偏好；长期偏好/来源/版式变更先用自然人话呈最小变更对比，确认后再调 `ledger.mjs set-preferences` / `set-sources` 落盘。
- **按需查阅剧本**：选源池与时效 [sources.md](sources.md) · 深度洞见 [playbooks/deep-insight.md](playbooks/deep-insight.md) · 版式编译 [playbooks/editorial-layout.md](playbooks/editorial-layout.md) · 盲审门禁 [playbooks/qa-review.md](playbooks/qa-review.md) · 首次融合 [playbooks/first-run.md](playbooks/first-run.md)。

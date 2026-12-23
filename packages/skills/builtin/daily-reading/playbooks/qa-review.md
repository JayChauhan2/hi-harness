# 阶段 3 · 独立异步质量检查剧本（`playbooks/qa-review.md`）

本剧本定义阶段 3（独立异步质量检查）的隔离边界、审查清单与判定协议。目标是在文章进入 `note/issues/` 和用户视野之前，用**无生产偏见的独立视角**拦下视觉错位、概念讲不清、证据缺口或违背 Spec 的稿件。

## 1. 独立性要求

- **优先独立异步 subagent**：在运行时支持异步子 Agent 回投时，为当期已编译的候选稿件派发一个**全新、独立的质检 subagent**（`fork_turns: none`），**严禁把生产者的草稿推理、对话历史或自我辩护喂给质检者**。
- **质检者最小只读输入**：
  1. 候选渲染成品路径：`note/drafts/<YYYY-MM-DD>/<slot>.html`
  2. 元数据与来源清单：`note/drafts/<YYYY-MM-DD>/<slot>.meta.json`
  3. 关键原文核验摘录（或来源定位说明）
  4. 用户活的 Spec：`note/preferences.md`、`note/sources.md` 及近期 7 期标题/核心论点摘要（来自 `ledger.mjs context`）
- **权限边界**：质检 subagent **只读审查并输出结构化判定**，不得修改 `.html`、不得修改 Spec、不得调用 `goals_publish_progress` 或 `goals_notify`。
- 若运行时不支持异步子 Agent 回投，Goal Session 按同一检查清单逐项冷眼复核，并在质检记录中如实注明“无异步子 Agent，已于本会话执行独立清单复核”。

## 2. 三维审查清单（全项必检）

### A. 视觉、内联 SVG 与配图准确性

1. **图文一致**：内联 `<svg>` 或内嵌本地图片中的数字、箭头方向、层级关系、标签含义与正文陈述及 `meta.json` 完全一致，无自相矛盾。
2. **几何与版式可读**：检查 SVG `viewBox` 宽高比与坐标范围，确认 `<text>` 标签不超出边界、不彼此重叠、不被截断；配色与背景对比度充足，窄屏（320px/390px）缩放后仍清晰可辨。
3. **无障碍与降级等价**：`<figure>` 含非空 `<figcaption>`，SVG 含 `<title>` 与 `<desc>`，本地图含清晰 `alt`，且正文已有文字等价说明（即使不看图也能读懂核心结论）。
4. **离线纯净性**：零 `<script>`、零外链资源（`src` / `href` / `url(` / `@import` 中无 `http(s)://`）、体积 ≤ 512 KiB。

### B. 清晰度与可读性

1. **结论前置**：`<h1>` 与导语 `<p>` 是否在一屏内说清“核心判断是什么、为什么值得读”，避免空泛铺垫或标题党。
2. **概念通俗化（`news` 必检）**：是否挑出最难理解的一个核心概念，用平实语言 + 具体可感例子讲透，而非堆砌术语。
3. **方法可迁移性（`method` 必检）**：是否从用户熟悉的问题切入，给出清晰可执行的步骤、适用边界与至少一个反例/误用陷阱，逻辑自洽。
4. **独立摘要质量**：拟发布的 `summary`（≤200 字）与 `content`（≤800 字 Markdown）在不打开 HTML 附件时（如 Mobile V1）是否依然构成完整、有价值的阅读体验。

### C. Spec 与证据合规

1. **活 Spec 零违背**：严格核对 `preferences.md` 中的 `exclude` 禁区、语言、风格偏好和自定义约束，以及 `sources.md` 的 `blocked` 屏蔽源与 `sourceMode`。
2. **证据逐条闭环**：每个关键事实、数字与引述附近均有 `<cite>` 编号并与文末出处列表一一对应；明确区分**一手观察 / 合理推断 / 演示示例**，标注日期与局限，无无源臆测。
3. **真实增量**：相对 `editions.jsonl` 历史前作有实质新证据或新推论，非换皮重复。

## 3. 结构化判定输出与返修上限

质检者对每篇候选稿件输出清晰判定（可写入 `note/drafts/<YYYY-MM-DD>/qa-<slot>.json`）：

```json
{
  "slot": "news",
  "verdict": "PASS",
  "blockingIssues": [],
  "minorSuggestions": [],
  "checkedDimensions": {
    "visualAndMedia": "pass",
    "clarityAndReadability": "pass",
    "specAndEvidence": "pass"
  }
}
```

- **`PASS`**：允许 Goal Session 将成品复制到 `note/issues/<YYYY-MM-DD>-<slot>.html` 并进入阶段 4 交付。
- **`REJECT`**：必须列出具体可操作的 `blockingIssues`（指出位置、问题原因与期望修正）。Goal Session **每篇最多允许 1 次定向返修并复检**：
  - 若返修后复检 `PASS` → 放行交付；
  - 若返修后仍 `REJECT` → 放弃该篇并在 `editions.jsonl` 记录 `omitted(reason: "qa_failed")`，**绝不阻塞另一篇已通过质检的文章按时交付**。

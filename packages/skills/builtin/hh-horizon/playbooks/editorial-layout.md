# 杂志风离线排版与编译指南（`playbooks/editorial-layout.md`）

仅当某篇文章完成核验并确认达到发布标准时，再读取本指南并起草 `.src.html` 与 `meta.json`，调用 `render-html.mjs` 离线生成纯静态 HTML。

## 1. 四套内置版式风格（Register）选型与轮换

在根标签 `<article data-register="...">` 中择一声明：

| Register      | 设计原型                           | 适用场景                                           | 视觉特征                                                            |
| ------------- | ---------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------- |
| `brief`       | 阮一峰周刊式清晰简报               | `news` 默认首选：高信息密度洞察 + 难懂概念通俗解释 | 清爽冷白底、青蓝强调色、概念解释卡片（`blockquote`）、利落列表层级  |
| `method`      | Anthropic / METR 研究分析风        | 高密度决策对照表、对比分析与可落地步骤指引         | 暖象牙底、赤陶强调色、清晰细线数据/对比表、编号步骤框、精确定义排版 |
| `editorial`   | Dead Language Society 衬线长文杂志 | 思想/哲学/人文社科深度洞见、跨学科长文评论         | 暖米纸底、酒红强调色、衬线正文字体与舒展行距、引文边栏              |
| `field-notes` | 现场复盘与实证观察笔记             | 工程/业务现场复盘、边界拆解、反例对照与时间线观察  | 浅灰绿纸底、墨绿强调色、左侧时间线/章节导轨、反例对比框             |

- **「神一致，形有变化」版式轮换**：除非用户在 `preferences.md` 中显式锁定了单一风格，否则不要让 `method`（深度洞见）天天锁死同一套 `method` 样式——思想/哲学/人文长文优先用 **`editorial`**，工程/业务边界与现场复盘优先用 **`field-notes`**，高密度对照步骤分析用 **`method`**；对照近期 `recentIssues` 自然轮换，兼顾题材契合度与长期阅读新鲜感。

## 2. 语义稿 `.src.html` 严格白名单规范

`render-html.mjs` 会从零解析 AST 并安全重建 HTML，**绝不直通原始输入**；任何白名单外标签或属性都会导致编译失败且不产出文件。

### 必需文档骨架（支持可选顶层头图 `<figure>`）

```html
<article data-register="brief">
  <h1>主标题（非空，直接点出核心判断）</h1>
  <p>导语段落（非空，2–3 句概括核心发现与阅读价值）</p>
  <!-- 可选：至多 1 个顶层整篇头图，必须紧跟在导语 <p> 之后、首个 <section> 之前，自动渲染为 .hz-hero -->
  <figure>
    <img data-local-src="note/drafts/2026-12-23/hero.jpg" alt="头图关键信息描述" />
    <figcaption>头图说明（来源：一手原文名称）</figcaption>
  </figure>
  <section>
    <h2>第一节标题</h2>
    <p>
      正文支持 <strong>加粗</strong>、<em>强调</em>、<code>行内代码</code> 与行内出处
      <cite data-ref="1.1"></cite>。
    </p>
  </section>
</article>
```

### 允许的 HTML 正文标签与属性

- 根容器：`<article data-register="brief|method|editorial|field-notes">`（全文件仅允许这一个根元素）。
- 顶层子元素顺序：必须是 `<h1>` → 导语 `<p>` → 可选的**至多 1 个顶层 `<figure>`（头图 `.hz-hero`）** → 至少 1 个 `<section>`；禁止在导语 `<p>` 之前或 `<section>` 之后放顶层 `<figure>`；每个 `<section>` 必须以 `<h2>` 开头，不可嵌套 `<section>`。
- 正文允许标签：`h2, h3, p, strong, em, code, ul, ol, li, blockquote, figure, figcaption, table, thead, tbody, tr, th, td, cite`（以及 `<figure>` 内的 `<img data-local-src="..." alt="..." />`）。
- 属性限制：
  - `article`：仅允许 `data-register`。
  - `cite`：仅允许 `data-ref="i.j"`（1-based，指向 `meta.items[i-1].sources[j-1]`），且必须为空标签 `<cite data-ref="1.2"></cite>`。
  - `img`：仅允许位于 `<figure>` 内，仅允许 `data-local-src`（工作区相对路径）与非空 `alt`。
  - `th` / `td`：仅允许可选 `colspan`、`rowspan`（1–12 正整数）与 `scope`（`col` / `row`）。
  - 其余 HTML 标签：**不允许任何属性**（禁用 `style`、`class`、`id`、`href`、`src`、`on*`）。
- 严格禁止：`<script>`、`<style>`、`<a>`、`<iframe>`、`<form>`、外链 `<img>`、HTML 注释 `<!-- -->`、`<!doctype>`、未转义 `<` / `>`。

## 3. 行内引用 `<cite>` 与 `meta.json` 契约

因 Desktop 沙箱 `<iframe sandbox="">` 禁止外跳链接，必须同时交付「HTML 内可读可复制纯文本出处」和「动态卡片外可点击 `evidenceRefs`」：

- 关键事实、数据、引述就近插入 `<cite data-ref="1.1"></cite>`。
- `meta.json` 最小结构：
  ```json
  {
    "lang": "zh-CN",
    "issueId": "2026-12-23",
    "slot": "news",
    "title": "文章标题",
    "publishedDate": "2026-12-23",
    "readingMinutes": 4,
    "coverageNote": "可选：缺源时的透明说明（不含内部系统名或原始错误）",
    "items": [
      {
        "eventKey": "canonical-event-slug",
        "topic": "主题标签",
        "claim": "该条目支撑的核心事实判断",
        "sources": [
          {
            "title": "一手原文标题",
            "url": "https://example.org/primary-source",
            "date": "2026-12-22",
            "locator": "Section 2 / Table 1"
          }
        ]
      }
    ]
  }
  ```
- `render-html.mjs` 会校验每个 `data-ref` 不越界，自动渲染行内编号 `[1]`、文末可复制纯文本出处列表，并在 stdout JSON 中返回去重后的 `evidenceRefs` 数组供 `goals_publish_progress` 使用。

## 4. 视觉配图策略：原文图片抓取压缩（`fetch-image.mjs`）与内联 `<svg>`

- **栏目配图分工**：
  - **`news`**：优先采用一手原文的真实配图（照片、官方架构图、基准/数据图）——**1 张顶层整篇头图 `.hz-hero` + 其余各条尽量各配 1 张不同原文图**（同一张图不重复放进头图和正文），难懂概念拆解配 1 幅纯静态内联 `<svg>`。
  - **`method`（深度洞见）**：以清晰纯静态内联 `<svg>` 结构/因果拆解图 + 对照 `<table>` 为主；仅当存在真正增强洞见理解的真实案例配图时再嵌入本地图。

### 原文图片安全抓取与压缩（`fetch-image.mjs`，须在 T2 锁前运行）

所有公网图片必须经 `fetch-image.mjs` 下载校验与压缩后再通过 `<img data-local-src>` 内嵌（**严格在写入 `internalStart` T2 锁前执行**）：

```sh
# 1) HTML 内嵌图（默认预算：宽度 <= 960px，体积 <= 110 KiB）
node "<skill-root>/scripts/fetch-image.mjs" \
  --url "https://example.org/article/figure.jpg" \
  --out "note/drafts/<issueId>/img-1.jpg" \
  --dir . \
  --issue-id "<issueId>"

# 2) 动态 Feed 封面头图（高清预算：宽度 <= 1280px，体积 <= 250 KiB，存入持久化 issues/ 路径）
node "<skill-root>/scripts/fetch-image.mjs" \
  --url "https://example.org/article/hero.jpg" \
  --out "note/issues/<issueId>-cover.jpg" \
  --dir . \
  --issue-id "<issueId>" \
  --max-width 1280 \
  --max-bytes 250000
```

- 脚本自动执行：T2 `internalStart` 锁前置校验、HTTPS 且无凭据/签名参数校验、逐跳防 SSRF DNS 解析校验、12 秒超时与 8 MiB 流式上限、真实光栅魔数（PNG/JPEG/WebP/GIF）与最小像素门槛（默认 `320x180`，自动拦截小图标/头像/追踪像素）、以及 macOS `sips` 自动缩放压缩和原子落盘。
- `<img data-local-src>` 规则：
  - 路径必须位于当前 Goal 工作区目录内（相对 `--workspace-dir` 或 `--note-dir` 的父目录），禁止 `..` 与符号链接；
  - 仅支持 PNG / JPEG / WebP / GIF（魔数须与扩展名一致），单图 ≤ **200 KiB**，编译后整篇 HTML 严格 **≤ 800 KiB**（距 Desktop 1 MiB 预览上限留足 224 KiB 安全余量）；
  - 每张原文配图的 `<figcaption>` 必须清楚标明**原始来源出处**；
  - `render-html.mjs` 自动内嵌为 `src="data:image/<mime>;base64,..."`（完全兼容 Desktop `img-src data: blob:` CSP，零外链）；任何 `http(s):` 外链 `<img src>` 均会被硬性拒绝。

### 纯静态内联 `<svg>` 规范

- 仅允许标签：`svg, title, desc, g, path, line, rect, circle, polyline, text`，且仅放在 `<figure>` 内并配非空 `<figcaption>` 和正文文字等价说明。
- `<svg>` 必须包含正有限数值 `viewBox="0 0 W H"`、标准 `xmlns="http://www.w3.org/2000/svg"`，以及非空 `<title>` 与 `<desc>` 子元素。
- `fill` / `stroke` 仅允许纯色值（`none`、`currentColor`、`#hex`、`rgb(...)`、`rgba(...)` 或安全命名纯色）；所有坐标与尺寸必须为有限数值。
- 严格禁止：`<foreignObject>`、`<animate*>`、`<set>`、`<use>`、`<script>`、`url(...)`、任何事件属性或外链。

## 5. 编译命令与自修上限

```sh
node "<skill-root>/scripts/render-html.mjs" \
  --src "note/drafts/<issueId>/<slot>.src.html" \
  --meta "note/drafts/<issueId>/<slot>.meta.json" \
  --out "note/drafts/<issueId>/<slot>.html" \
  --note-dir "note"
```

- 若用户在 `preferences.md` 中确认启用了自定义模板，附加 `--user-css "templates/<name>.css"`。
- **自修上限**：单篇编译报错时**最多自修 1 次**：
  - 用户 CSS 校验失败 → 移除 `--user-css` 回退到内置风格；
  - 单图或整篇超 800 KiB / 图片校验失败 → 调低 `fetch-image.mjs` `--max-bytes` 或移除问题 `<figure>` 保留正文文字等价说明；
  - 若第二次仍失败，放弃该篇并记入 `omitted`，绝不阻塞另一篇发布。

## 6. 自定义模板沉淀（`note/templates/<name>.css`）

当用户长期明确要求调整配色、字体大小、行高或版心宽度时：

1. 仅允许编写单个 `:root { ... }` 块，且只包含白名单 CSS 变量：`--hz-bg`, `--hz-surface`, `--hz-surface-alt`, `--hz-ink`, `--hz-ink-muted`, `--hz-accent`, `--hz-accent-soft`, `--hz-border`, `--hz-code-bg`, `--hz-measure`, `--hz-radius`, `--hz-line-height`, `--hz-font-size`（严禁 `@import`、`url(`、其他选择器或任意属性）。
2. 先向用户展示 Spec Diff（新增模板文件 + `preferences.md` 中 `key: template, value: templates/<name>.css`），确认后再落盘。

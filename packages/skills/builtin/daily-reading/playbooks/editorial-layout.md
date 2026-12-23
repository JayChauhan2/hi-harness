# 杂志风离线排版与编译指南（`playbooks/editorial-layout.md`）

仅当某篇文章完成核验并确认达到发布标准时，再读取本指南并起草 `.src.html` 与 `meta.json`，调用 `render-html.mjs` 离线生成纯静态 HTML。

## 1. 四套内置版式风格（Register）选型

在根标签 `<article data-register="...">` 中择一声明：

| Register      | 设计原型                           | 适用场景                                              | 视觉特征                                                            |
| ------------- | ---------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------- |
| `brief`       | 阮一峰周刊式清晰简报               | `news` 默认首选：高信息密度洞察 + 难懂概念通俗解释    | 清爽冷白底、青蓝强调色、概念解释卡片（`blockquote`）、利落列表层级  |
| `method`      | Anthropic / METR 研究分析风        | `method` 默认首选：思考框架、决策对照表、分步实操方法 | 暖象牙底、赤陶强调色、清晰细线数据/对比表、编号步骤框、精确定义排版 |
| `editorial`   | Dead Language Society 衬线长文杂志 | 叙事性深度评论、跨学科思想史或人文社科长文            | 暖米纸底、酒红强调色、衬线正文字体与舒展行距、引文边栏              |
| `field-notes` | 现场复盘与实证观察笔记             | 工程/业务事故复盘、反例对照、时间线拆解               | 浅灰绿纸底、墨绿强调色、左侧时间线/章节导轨、反例对比框             |

## 2. 语义稿 `.src.html` 严格白名单规范

`render-html.mjs` 会从零解析 AST 并安全重建 HTML，**绝不直通原始输入**；任何白名单外标签或属性都会导致编译失败且不产出文件。

### 必需文档骨架

```html
<article data-register="brief">
  <h1>主标题（非空，直接点出核心判断）</h1>
  <p>导语段落（非空，2–3 句概括核心发现与阅读价值）</p>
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
- 顶层子元素顺序：必须是 `<h1>` → 导语 `<p>` → 至少 1 个 `<section>`；每个 `<section>` 必须以 `<h2>` 开头，不可嵌套 `<section>`。
- 正文允许标签：`h2, h3, p, strong, em, code, ul, ol, li, blockquote, figure, figcaption, table, thead, tbody, tr, th, td, cite`。
- 属性限制：
  - `article`：仅允许 `data-register`。
  - `cite`：仅允许 `data-ref="i.j"`（1-based，指向 `meta.items[i-1].sources[j-1]`），且必须为空标签 `<cite data-ref="1.2"></cite>`。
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

## 4. 视觉图表：纯静态内联 `<svg>`（默认）与可选本地配图

优先用纯静态内联 `<svg>` 表达结构关系、流程图或关键数据对照；仅放在 `<figure>` 内，且必须配同级非空 `<figcaption>` 和正文文字等价说明。

### 纯静态内联 `<svg>` 规范

- 仅允许标签：`svg, title, desc, g, path, line, rect, circle, polyline, text`。
- `<svg>` 必须包含正有限数值 `viewBox="0 0 W H"`、标准 `xmlns="http://www.w3.org/2000/svg"`，以及非空 `<title>` 与 `<desc>` 子元素。
- `fill` / `stroke` 仅允许纯色值（`none`、`currentColor`、`#hex`、`rgb(...)`、`rgba(...)` 或安全命名纯色）；所有坐标与尺寸必须为有限数值。
- 严格禁止：`<foreignObject>`、`<animate*>`、`<set>`、`<use>`、`<script>`、`url(...)`、任何事件属性或外链。

### 可选安全本地内嵌配图（`<img data-local-src>`）

当纯静态 SVG 不足以表达（如信息图、概念示意图）且已生成本地图片时，可在 `<figure>` 内使用：

```html
<figure>
  <img data-local-src="note/drafts/2026-12-23/diagram.png" alt="简要描述图片传递的关键信息" />
  <figcaption>图注说明与来源标注</figcaption>
</figure>
```

- 路径必须位于当前 Goal 工作区目录内（相对 `--workspace-dir` 或 `--note-dir` 的父目录），禁止 `..` 与符号链接；
- 仅支持 PNG / JPEG / WebP / GIF（同时校验扩展名与文件头魔数），单图 ≤ **200 KiB**，编译后整篇 HTML 仍严格 **≤ 512 KiB**；
- `render-html.mjs` 自动内嵌为 `src="data:image/<mime>;base64,..."`（完全兼容 Desktop `img-src data: blob:` CSP，零外链）；任何 `http(s):` 外链 `<img src>` 均会被硬性拒绝。

## 5. 编译命令与自修上限

```sh
node "<skill-root>/scripts/render-html.mjs" \
  --src "note/drafts/<YYYY-MM-DD>/<slot>.src.html" \
  --meta "note/drafts/<YYYY-MM-DD>/<slot>.meta.json" \
  --out "note/drafts/<YYYY-MM-DD>/<slot>.html" \
  --note-dir "note"
```

- 若用户在 `preferences.md` 中确认启用了自定义模板，附加 `--user-css "templates/<name>.css"`。
- **自修上限**：单篇编译报错时**最多自修 1 次**：
  - 用户 CSS 校验失败 → 移除 `--user-css` 回退到内置风格；
  - SVG / 图片校验失败 → 移除 `<figure>` 保留正文文字等价说明；
  - 若第二次仍失败，放弃该篇并记入 `omitted`，绝不阻塞另一篇发布。

## 6. 自定义模板沉淀（`note/templates/<name>.css`）

当用户长期明确要求调整配色、字体大小、行高或版心宽度时：

1. 仅允许编写单个 `:root { ... }` 块，且只包含白名单 CSS 变量：`--dr-bg`, `--dr-surface`, `--dr-surface-alt`, `--dr-ink`, `--dr-ink-muted`, `--dr-accent`, `--dr-accent-soft`, `--dr-border`, `--dr-code-bg`, `--dr-measure`, `--dr-radius`, `--dr-line-height`, `--dr-font-size`（严禁 `@import`、`url(`、其他选择器或任意属性）。
2. 先向用户展示 Spec Diff（新增模板文件 + `preferences.md` 中 `key: template, value: templates/<name>.css`），确认后再落盘。

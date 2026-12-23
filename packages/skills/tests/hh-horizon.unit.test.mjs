import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { enabledSkills, listSkills, readSkillDocument, readSkillFile } from '../dist/index.js';

const skillDir = fileURLToPath(new URL('../builtin/hh-horizon/', import.meta.url));

async function listRelativeFiles(root, prefix = '') {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await listRelativeFiles(root, rel)));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files.sort();
}

test('hh-horizon built-in skill is discovered with valid metadata, assets, and trailing newlines', async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), 'hh-horizon-skill-'));
  t.after(() => rm(workspace, { recursive: true, force: true }));

  const skills = await listSkills(workspace);
  const hz = skills.find((item) => item.name === 'hh-horizon');
  assert.ok(hz, 'hh-horizon must be registered as a built-in skill');
  assert.equal(hz.source, 'builtin');
  assert.match(hz.description, /持续追踪多领域最新高价值资讯与深度洞见/);
  assert.match(hz.description, /按需专题调研简报/);
  assert.match(hz.contentHash, /^[a-f0-9]{64}$/);

  const enabled = await enabledSkills(workspace);
  assert.ok(enabled.some((item) => item.name === 'hh-horizon'));

  const doc = await readSkillDocument(workspace, 'hh-horizon', 'SKILL.md', {
    source: 'builtin',
  });
  assert.equal(doc.skillRoot, skillDir.replace(/\/$/, ''));
  assert.doesNotMatch(doc.content, /--dr-|\.dr-/);
  assert.match(doc.content, /视野与洞见报告（`hh-horizon`）/);
  assert.match(doc.content, /hh-horizon:<issueId>/);
  assert.match(doc.content, /<YYYY-MM-DD>-<slug>/);
  assert.match(doc.content, /goals_publish_progress/);
  assert.match(doc.content, /goals_list_progress/);
  assert.match(doc.content, /goals_notify/);
  assert.match(doc.content, /goals_advance/);
  assert.match(doc.content, /playbooks\/qa-review\.md/);
  assert.match(doc.content, /playbooks\/editorial-layout\.md/);
  assert.match(doc.content, /playbooks\/first-run\.md/);
  assert.match(doc.content, /hh-goal\/playbooks\/delegate\.md/);
  assert.match(doc.content, /internalStart/);

  // Content-quality contracts in SKILL.md (purpose-first, cold-start method skip, visuals/hero/cover, news digest, Feed card)
  assert.match(doc.content, /目的先行与认知破界北极星/);
  assert.match(doc.content, /打破一个认知边界或盲区/);
  assert.match(doc.content, /cold_start_insufficient_user_context/);
  assert.match(doc.content, /fetch-image\.mjs/);
  assert.match(doc.content, /note\/issues\/<issueId>-cover\.<ext>/);
  assert.match(doc.content, /\.hz-hero/);
  assert.match(doc.content, /目标 3 条/);
  assert.match(doc.content, /至少 2 条不同事件/);
  assert.match(doc.content, /类比失效边界/);
  assert.match(doc.content, /深度洞见/);
  assert.match(doc.content, /Deep Insight/);
  assert.match(doc.content, /建议 30 字内/);
  assert.match(doc.content, /首屏禁区/);
  assert.match(doc.content, /默认扫 \*\*4 个列表\*\*/);

  // Editorial layout playbook checks (hero banner, fetch-image.mjs, 800 KiB budget)
  const layoutMd = await readSkillFile(workspace, 'hh-horizon', 'playbooks/editorial-layout.md', {
    source: 'builtin',
  });
  assert.match(layoutMd, /fetch-image\.mjs/);
  assert.match(layoutMd, /\.hz-hero/);
  assert.match(layoutMd, /--hz-bg/);
  assert.doesNotMatch(layoutMd, /--dr-|\.dr-/);
  assert.match(layoutMd, /800 KiB/);

  // Freshness, RSS-first / browser-assisted no-scraper discipline, 6-domain catalog, expansion portals, and T2 append slot in sources.md
  const sourcesMd = await readSkillFile(workspace, 'hh-horizon', 'sources.md', {
    source: 'builtin',
  });
  assert.match(sourcesMd, /获取方式优先级/);
  assert.match(sourcesMd, /RSS \/ Atom XML/);
  assert.match(sourcesMd, /ego-browser/);
  assert.match(sourcesMd, /ego-lite/);
  assert.match(sourcesMd, /browser-use/);
  assert.match(sourcesMd, /严禁为了绕过页面渲染而临时手写复杂 HTML 爬虫脚本/);
  assert.match(sourcesMd, /读取 RSS \/ Atom 订阅列表计入发现列表扫描，不占原文核验额度/);
  assert.match(sourcesMd, /基线源池，而非每期全部扫一遍的清单/);
  assert.match(sourcesMd, /中文 AI 核心实时发现源（重要）/);
  assert.match(sourcesMd, /可扩展源门户站（Discovery & Expansion Portals）/);
  for (const url of [
    // 1) 大模型 & AI 前沿
    'https://openai.com/news/rss.xml',
    'https://deepmind.google/blog/rss.xml',
    'https://blog.google/innovation-and-ai/technology/ai/rss/',
    'https://huggingface.co/blog/feed.xml',
    'https://developer.nvidia.com/blog/feed',
    'https://simonwillison.net/atom/everything/',
    'https://magazine.sebastianraschka.com/feed',
    'https://wechat2rss.xlab.app/feed/ede30346413ea70dbef5d485ea5cbb95cca446e7.xml',
    'https://wechat2rss.xlab.app/feed/7131b577c61365cb47e81000738c10d872685908.xml',
    'https://wechat2rss.xlab.app/feed/51e92aad2728acdd1fda7314be32b16639353001.xml',
    'https://aihot.news/en',
    // 2) 软件工程、系统架构 & 开源生态
    'https://hnrss.org/frontpage',
    'https://www.ruanyifeng.com/blog/atom.xml',
    'https://www.v2ex.com/api/topics/hot.json',
    'https://github.com/trending',
    'https://blog.cloudflare.com/rss/',
    'https://github.blog/feed/',
    'https://vercel.com/atom',
    'https://tech.meituan.com/atom.xml',
    'https://martinfowler.com/feed.atom',
    'https://newsletter.pragmaticengineer.com/feed',
    // 3) 产品、增长 & 设计工艺
    'https://www.nngroup.com/feed/rss/',
    'https://www.lennysnewsletter.com/feed',
    'https://stripe.com/blog/feed.rss',
    'https://sspai.com/feed',
    'https://www.smashingmagazine.com/feed/',
    // 4) 商业战略 & 科技行业要闻
    'https://www.techmeme.com/feed.xml',
    'https://www.technologyreview.com/feed/',
    'https://stratechery.com/feed/',
    'https://wechat2rss.xlab.app/feed/1a5aec98e71c707c8ca092bc2c255b9d4bac477d.xml',
    'https://www.latepost.com/',
    // 5) 金融、宏观经济 & 资本市场
    'https://www.stats.gov.cn/sj/zxfb/rss.xml',
    'https://xueqiu.com/hots/topic/rss',
    'https://www.cnbc.com/id/100727362/device/rss/rss.html',
    'https://feeds.bbci.co.uk/news/business/rss.xml',
    // 6) 科学、人文、思维与跨界视野
    'https://www.quantamagazine.org/feed/',
    'https://aeon.co/feed.rss',
    'https://fs.blog/feed/',
    'https://arstechnica.com/feed/',
    'https://www.solidot.org/index.rss',
    'https://news.google.com/rss',
    'https://feeds.bbci.co.uk/news/world/rss.xml',
    'https://rebang.today/',
    'https://top.baidu.com/board?tab=realtime',
    // 可扩展源门户站
    'https://github.com/xiangyugongzuoliu/awesome-rss-feeds-list',
    'https://wechat2rss.xlab.app/list/all.html',
  ]) {
    assert.ok(sourcesMd.includes(url), `sources.md must include verified source ${url}`);
  }
  assert.doesNotMatch(sourcesMd, /xgo\.ing|rsshub|anyfeeder/i);
  assert.match(sourcesMd, /72 小时/);
  assert.match(sourcesMd, /168 小时/);
  assert.match(sourcesMd, /先做漏选检查/);
  assert.match(sourcesMd, /禁止用“跨界”当作排除热门主业的理由/);
  assert.match(sourcesMd, /## Authorized Internal \/ Circle Sources \(Optional Extension\)/);

  // Binary 1/0 reader-first QA gates (N1-N3, M1, C1-C2) + purpose/cold-start + visuals/cover + preserved schema
  const qaMd = await readSkillFile(workspace, 'hh-horizon', 'playbooks/qa-review.md', {
    source: 'builtin',
  });
  assert.match(qaMd, /先遮住附件/);
  for (const gate of ['**N1**', '**N2**', '**N3**', '**M1**', '**C1**', '**C2**']) {
    assert.ok(qaMd.includes(gate), `playbooks/qa-review.md must define binary gate ${gate}`);
  }
  assert.match(qaMd, /cold_start_insufficient_user_context/);
  assert.match(qaMd, /打破了哪个认知边界\/盲区/);
  assert.match(qaMd, /goals_publish_progress\.cover/);
  assert.match(qaMd, /\.hz-hero/);
  assert.doesNotMatch(qaMd, /--dr-|\.dr-/);
  assert.match(qaMd, /≤ 800 KiB/);
  assert.match(qaMd, /禁止平均分抵消/);
  assert.match(qaMd, /绝不把同会话自评当成人类喜欢的证据/);
  assert.match(qaMd, /"checkedDimensions"/);
  assert.ok(
    qaMd.indexOf('**N1**') < qaMd.indexOf('### A. 视觉、头图、内联 SVG 与封面准确性'),
    'Binary reader-first QA gates must precede the technical/visual checklist',
  );

  const requiredFiles = [
    'SKILL.md',
    'sources.md',
    'playbooks/editorial-layout.md',
    'playbooks/first-run.md',
    'playbooks/qa-review.md',
    'assets/styles/base.css',
    'assets/styles/brief.css',
    'assets/styles/method.css',
    'assets/styles/editorial.css',
    'assets/styles/field-notes.css',
    'scripts/ledger.mjs',
    'scripts/fetch-image.mjs',
    'scripts/render-html.mjs',
  ];

  for (const rel of requiredFiles) {
    const content = await readSkillFile(workspace, 'hh-horizon', rel, { source: 'builtin' });
    assert.ok(content.length > 0, `${rel} must be non-empty`);
    assert.doesNotMatch(
      content,
      /--dr-|\.dr-/,
      `${rel} must not contain stale dr- CSS classes or tokens`,
    );
  }

  // Every base .md file must end with a trailing newline for safe .append overlays.
  const allFiles = await listRelativeFiles(skillDir);
  const mdFiles = allFiles.filter((file) => file.endsWith('.md'));
  assert.ok(mdFiles.length >= 5);
  for (const mdFile of mdFiles) {
    const raw = await readFile(join(skillDir, mdFile), 'utf8');
    assert.ok(raw.endsWith('\n'), `${mdFile} must end with a trailing newline`);
  }

  // Scripts must use Node.js built-ins only (zero external npm dependencies).
  for (const script of [
    'scripts/ledger.mjs',
    'scripts/fetch-image.mjs',
    'scripts/render-html.mjs',
  ]) {
    const raw = await readFile(join(skillDir, script), 'utf8');
    const imports = [...raw.matchAll(/^\s*import\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/gm)].map(
      (match) => match[1],
    );
    assert.ok(imports.length > 0, `${script} expected node:* imports`);
    for (const specifier of imports) {
      assert.ok(
        specifier.startsWith('node:'),
        `${script} must only import node:* built-ins, found "${specifier}"`,
      );
    }
  }
});

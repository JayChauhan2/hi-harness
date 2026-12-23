import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { enabledSkills, listSkills, readSkillDocument, readSkillFile } from '../dist/index.js';

const skillDir = fileURLToPath(new URL('../builtin/daily-reading/', import.meta.url));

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

test('daily-reading built-in skill is discovered with valid metadata, assets, and trailing newlines', async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), 'hh-daily-reading-skill-'));
  t.after(() => rm(workspace, { recursive: true, force: true }));

  const skills = await listSkills(workspace);
  const dr = skills.find((item) => item.name === 'daily-reading');
  assert.ok(dr, 'daily-reading must be registered as a built-in skill');
  assert.equal(dr.source, 'builtin');
  assert.ok(dr.description.length > 20);
  assert.match(dr.contentHash, /^[a-f0-9]{64}$/);

  const enabled = await enabledSkills(workspace);
  assert.ok(enabled.some((item) => item.name === 'daily-reading'));

  const doc = await readSkillDocument(workspace, 'daily-reading', 'SKILL.md', {
    source: 'builtin',
  });
  assert.equal(doc.skillRoot, skillDir.replace(/\/$/, ''));
  assert.match(doc.content, /goals_publish_progress/);
  assert.match(doc.content, /goals_list_progress/);
  assert.match(doc.content, /goals_notify/);
  assert.match(doc.content, /goals_advance/);
  assert.match(doc.content, /playbooks\/qa-review\.md/);
  assert.match(doc.content, /playbooks\/editorial-layout\.md/);
  assert.match(doc.content, /playbooks\/first-run\.md/);
  assert.match(doc.content, /hh-goal\/playbooks\/delegate\.md/);
  assert.match(doc.content, /internalStart/);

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
    'scripts/render-html.mjs',
  ];

  for (const rel of requiredFiles) {
    const content = await readSkillFile(workspace, 'daily-reading', rel, { source: 'builtin' });
    assert.ok(content.length > 0, `${rel} must be non-empty`);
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
  for (const script of ['scripts/ledger.mjs', 'scripts/render-html.mjs']) {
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

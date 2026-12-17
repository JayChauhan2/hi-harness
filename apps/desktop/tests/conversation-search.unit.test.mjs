import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

function loadSearchModule() {
  const source = readFileSync(
    new URL('../src/renderer/pages/chat/conversation-search.ts', import.meta.url),
    'utf8',
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const mod = { exports: {} };
  new Function('exports', 'module', outputText)(mod.exports, mod);
  return mod.exports;
}

const { cleanSearchSnippet, buildLocalConversationHits, fuseHybridConversationHits } =
  loadSearchModule();

test('cleanSearchSnippet strips system prompt boilerplate instead of showing raw prompts', () => {
  assert.equal(cleanSearchSnippet('You are hi bot, the user personal assistant...'), '');
  assert.equal(
    cleanSearchSnippet('<current_user_profile> Hi 眼中的你 </current_user_profile>'),
    '',
  );
  assert.equal(
    cleanSearchSnippet('<INSTRUCTIONS>secret</INSTRUCTIONS> 排查启动慢的真正瓶颈在 Runtime 初始化'),
    '排查启动慢的真正瓶颈在 Runtime 初始化',
  );
});

test('fuseHybridConversationHits merges local title, BM25 recent messages, and vector recall via RRF', () => {
  const ctx = {
    agentName: '小嗨',
    mainPreview: '每日推送已启用',
    goals: [
      { goalId: 'goal-1', title: '每日同步 GitHub Trending', state: 'active', updatedAt: '' },
    ],
    sidechats: [
      {
        conversationId: 'sc-1',
        title: '排查启动性能',
        profileId: 'codex',
        folderId: null,
        archived: false,
        createdAt: '2026-12-17T08:00:00Z',
        runtimeKind: 'codex',
      },
      {
        conversationId: 'sc-2',
        title: '重构配色变量',
        profileId: 'antigravity',
        folderId: null,
        archived: false,
        createdAt: '2026-12-17T07:00:00Z',
        runtimeKind: 'antigravity',
      },
    ],
  };

  const local = buildLocalConversationHits('启动', ctx);
  const recent = [
    {
      conversation: { sourceKind: 'agent-main', connectionId: 'main', conversationId: 'sc-1' },
      messageId: 'm-1',
      sourceRevision: 1,
      text: 'startup-coordinator 延迟从 2.4s 降到了 320ms',
      sentAt: '2026-12-17T09:00:00Z',
    },
  ];
  const memory = [
    {
      memoryId: 'm1',
      type: null,
      revision: 1,
      chunkId: 'c1',
      content: '优化了桌面冷启动耗时，去掉阻塞探活',
      headingPath: [],
      source: { kind: 'conversation', id: 's1', conversationId: 'sc-1' },
      sourceSpan: { start: 0, end: 18 },
      matchedBy: ['vector'],
      rankScore: 0.91,
    },
    {
      memoryId: 'm2',
      type: null,
      revision: 1,
      chunkId: 'c2',
      content: '设计 token 对齐暗色主题背景',
      headingPath: [],
      source: { kind: 'conversation', id: 's2', conversationId: 'sc-2' },
      sourceSpan: { start: 0, end: 12 },
      matchedBy: ['vector'],
      rankScore: 0.62,
    },
  ];

  const fused = fuseHybridConversationHits(local, recent, memory, ctx);
  assert.equal(fused[0].conversationId, 'sc-1');
  assert.ok(fused[0].matchKinds.includes('title'));
  assert.ok(fused[0].matchKinds.includes('keyword'));
  assert.ok(fused[0].matchKinds.includes('vector'));
  assert.match(fused[0].snippet, /startup-coordinator/);
  assert.equal(fused.filter((item) => item.conversationId === 'sc-1').length, 1);
  assert.equal(
    fused.some((item) => item.conversationId === 'sc-2'),
    true,
  );
});

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createConversationService } from '../../packages/conversations/dist/index.js';
import { openSqliteStorage } from '../../plugins/storage/sqlite/dist/index.js';

import { createArtifactToolService } from '../../packages/tools/dist/index.js';
import {
  artifactItems,
  previewArtifactFile,
} from '../../apps/runtime-service/dist/bootstrap/artifacts.js';

const alice = {
  scope: { tenantId: 'fixture', accountId: 'alice', agentId: 'default' },
  principalId: 'alice',
  requestId: 'test',
  traceId: 'test',
};
const rows = (storage, context = alice) =>
  storage.transaction(context, async (tx) =>
    (await tx.list('conversation-artifacts', { limit: 200 })).items.map((row) => row.value),
  );

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'hh-conversation-artifacts-'));
  const storage = await openSqliteStorage({ dataRoot: root });
  const conversations = createConversationService({
    previewArtifactFile,
    storage,
    runtimeProfileId: 'unused',
    authorizeDispatch: async () => undefined,
  });
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    await conversations.close();
    await storage.close();
  }
  t.after(async () => {
    await close();
    await rm(root, { recursive: true, force: true });
  });
  const conversation = await conversations.main(alice);
  return { root, storage, conversations, conversation, close };
}

test('artifact tool binds metadata to a trusted Run, atomically deduplicates calls and restores previews', async (t) => {
  const f = await fixture(t);
  const filename = join(f.root, 'report.md');
  await writeFile(filename, '# Report\n\nVerified result');
  const origin = {
    conversationId: f.conversation.conversationId,
    runId: 'run-1',
    artifactRoot: f.root,
  };
  const service = createArtifactToolService({
    present: (context, input, call) =>
      f.conversations.presentArtifacts(context, { artifacts: artifactItems(input) }, call),
  });
  const call = {
    name: 'present_artifacts',
    runId: 'sdk-session',
    callId: 'call-1',
    origin,
    input: {
      artifacts: [{ ref: filename, type: 'other', title: 'Report', description: 'Summary' }],
    },
  };
  const cursor = await f.conversations.syncCursor(alice);
  const [first, second] = await Promise.all([
    service.invoke(alice, call),
    service.invoke(alice, call),
  ]);
  assert.equal(first.isError, false);
  assert.deepEqual(first, second);
  assert.equal((await rows(f.storage)).length, 1);
  assert.notEqual(await f.conversations.syncCursor(alice), cursor);
  assert.equal(first.output.artifacts[0].type, 'doc');
  const id = first.output.artifacts[0].id;
  const other = await f.conversations.goal(alice, { goalId: 'other', title: 'Other' });
  await assert.rejects(
    f.conversations.previewArtifact(alice, other.conversationId, id),
    /not found/i,
  );
  const conflict = await service.invoke(alice, {
    ...call,
    input: { artifacts: [{ ...call.input.artifacts[0], title: 'Changed' }] },
  });
  assert.equal(conflict.output.error, 'conflict');
  assert.equal(
    (await service.invoke(alice, { ...call, origin: undefined })).output.error,
    'managed_run_required',
  );
  assert.equal(
    (await service.invoke(alice, { ...call, input: { ...call.input, conversationId: 'forged' } }))
      .output.error,
    'invalid_input',
  );
  await f.close();
  const storage = await openSqliteStorage({ dataRoot: f.root });
  const reopened = createConversationService({
    storage,
    runtimeProfileId: 'unused',
    authorizeDispatch: async () => {},
    previewArtifactFile,
  });
  try {
    assert.equal((await reopened.listArtifacts(alice, origin.conversationId))[0].id, id);
    const replay = await reopened.presentArtifacts(
      alice,
      { artifacts: artifactItems(call.input) },
      { origin, callId: call.callId },
    );
    assert.equal(replay[0].id, id);
    assert.equal(
      (await reopened.previewArtifact(alice, origin.conversationId, id)).kind,
      'markdown',
    );
  } finally {
    await reopened.close();
    await storage.close();
  }
});

test('Main chat previews owned Goal HTML artifacts via presentArtifacts while blocking other principals and symlinks', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'hh-main-goal-preview-'));
  const mainRoot = join(root, 'workspace', 'main');
  const goalsRoot = join(root, 'goals');
  await mkdir(mainRoot, { recursive: true });
  await mkdir(goalsRoot, { recursive: true });

  const storage = await openSqliteStorage({ dataRoot: root });
  const conversations = createConversationService({
    storage,
    runtimeProfileId: 'unused',
    authorizeDispatch: async () => undefined,
    previewArtifactFile: (fileRoot, filename, session, context) =>
      previewArtifactFile(
        fileRoot,
        filename,
        undefined,
        context
          ? {
              goalsRoot,
              isOwnedGoal: async (goalId) => {
                const goal = await storage.goals.get(context.scope, goalId);
                return Boolean(goal && goal.ownerPrincipalId === context.principalId);
              },
            }
          : undefined,
      ),
  });
  t.after(async () => {
    await conversations.close();
    await storage.close();
    await rm(root, { recursive: true, force: true });
  });

  const ownedGoal = await storage.goals.create(alice.scope, {
    ownerPrincipalId: alice.principalId,
    title: 'Daily Reading',
    description: 'Owned reading goal',
    kind: 'ongoing',
    homeConversationId: 'main',
    doneWhen: [],
    rules: [],
  });
  const foreignGoal = await storage.goals.create(alice.scope, {
    ownerPrincipalId: 'bob',
    title: 'Bob Reading',
    description: 'Another principal goal in the same scope',
    kind: 'ongoing',
    homeConversationId: 'main-bob',
    doneWhen: [],
    rules: [],
  });

  const ownedIssues = join(goalsRoot, ownedGoal.goalId, 'note', 'issues');
  const foreignIssues = join(goalsRoot, foreignGoal.goalId, 'note', 'issues');
  await mkdir(ownedIssues, { recursive: true });
  await mkdir(foreignIssues, { recursive: true });

  const ownedHtml = join(ownedIssues, '2026-12-23-news.html');
  const foreignHtml = join(foreignIssues, '2026-12-23-news.html');
  const outsideHtml = join(root, 'host-secret.html');
  await writeFile(ownedHtml, '<!doctype html><html><body>Owned Report</body></html>');
  await writeFile(foreignHtml, '<!doctype html><html><body>Bob Secret</body></html>');
  await writeFile(outsideHtml, '<!doctype html><html><body>Outside Secret</body></html>');
  const symlinkHtml = join(ownedIssues, 'escape-link.html');
  await symlink(outsideHtml, symlinkHtml);

  const mainConv = await conversations.main(alice);
  const origin = {
    conversationId: mainConv.conversationId,
    runId: 'main-run-1',
    artifactRoot: mainRoot,
  };

  const presented = await conversations.presentArtifacts(
    alice,
    {
      artifacts: artifactItems({
        artifacts: [
          { ref: ownedHtml, type: 'webpage', title: 'Daily Brief' },
          { ref: foreignHtml, type: 'webpage', title: 'Foreign Brief' },
          { ref: symlinkHtml, type: 'webpage', title: 'Symlink Escape' },
          { ref: outsideHtml, type: 'webpage', title: 'Outside File' },
        ],
      }),
    },
    { origin, callId: 'call-main-1' },
  );
  assert.equal(presented.length, 4);

  // Owned Goal HTML previews cleanly as html from Main chat
  const ownedPreview = await conversations.previewArtifact(
    alice,
    mainConv.conversationId,
    presented[0].id,
  );
  assert.deepEqual(ownedPreview, {
    kind: 'html',
    content: '<!doctype html><html><body>Owned Report</body></html>',
  });

  // Foreign principal's Goal, symlink inside owned Goal, and outside file MUST fail with invalid_path
  for (const blocked of presented.slice(1)) {
    const preview = await conversations.previewArtifact(alice, mainConv.conversationId, blocked.id);
    assert.equal(preview.kind, 'unavailable', blocked.title);
    assert.equal(preview.reasonCode, 'invalid_path', blocked.title);
    assert.doesNotMatch(JSON.stringify(preview), /Secret/);
  }
});

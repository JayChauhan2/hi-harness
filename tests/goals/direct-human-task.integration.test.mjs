import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqliteStorage } from '../../plugins/storage/sqlite/dist/index.js';
import { createConversationService } from '../../packages/conversations/dist/index.js';
import { compileConversationContext } from '../../packages/context/dist/index.js';
import {
  createGoalToolService,
  createOutputToolService,
  goalToolDefinitions,
} from '../../packages/tools/dist/index.js';
import { createPromptService } from '../../packages/prompts/dist/index.js';
import { createSchedulerService } from '../../packages/scheduler/dist/index.js';
import { createUnifiedOutput } from '../../apps/runtime-service/dist/bootstrap/conversations/unified-output.js';
import { createGoalDefaultSchedules } from '../../apps/runtime-service/dist/bootstrap/goals/goal-default-schedules.js';
import { formatHumanTaskCreatedNotice } from '../../apps/runtime-service/dist/bootstrap/goals/human-task-notice.js';

const context = {
  scope: { tenantId: 'direct-human-task', accountId: 'alice', agentId: 'pa' },
  principalId: 'alice',
  requestId: 'req-1',
  traceId: 'trace-1',
};

async function settledOutput(service, requestId) {
  for (let i = 0; i < 200 && !service.isIdle(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(service.isIdle(), true);
  return service.get(context, requestId);
}

async function setup(t, locale = 'zh-CN') {
  const root = await mkdtemp(join(tmpdir(), 'hh-direct-human-task-'));
  const storage = await openSqliteStorage({ dataRoot: root });
  const conversations = createConversationService({
    storage,
    runtimeProfileId: 'test',
    authorizeDispatch: async () => {},
  });
  t.after(async () => {
    await conversations.close();
    await storage.close();
    await rm(root, { recursive: true, force: true });
  });
  const main = await conversations.main(context);
  const goal = await storage.goals.create(context.scope, {
    ownerPrincipalId: context.principalId,
    homeConversationId: main.conversationId,
    title: '版本发布跟进',
    description: '跟踪发布前的待办与阻塞项',
    kind: 'ongoing',
  });
  const goalConversation = await conversations.goal(context, {
    goalId: goal.goalId,
    title: goal.title,
  });
  let syncCalls = 0;
  let failSync = false;
  const tools = createGoalToolService(storage, {
    async taskOwner(ctx, origin) {
      const conv = await conversations.get(ctx, origin.conversationId);
      return conv.purpose === 'goal'
        ? { goalId: conv.goalId }
        : { conversationId: conv.conversationId };
    },
    async onHumanTaskCreated(ctx, { task, owner }) {
      syncCalls++;
      if (failSync) throw new Error('sync_failed');
      const targetMain = await conversations.main(ctx);
      const currentGoal =
        'goalId' in owner ? await storage.goals.get(ctx.scope, owner.goalId) : null;
      const key = `task-created:${task.taskId}`;
      await conversations.appendExternalMessage(ctx, {
        conversationId: targetMain.conversationId,
        messageKey: key,
        sourceRef: key,
        text: formatHumanTaskCreatedNotice({
          task,
          goalTitle: currentGoal?.title,
          locale,
          timezone: 'Asia/Shanghai',
        }),
      });
    },
  });
  return {
    root,
    storage,
    conversations,
    main,
    goal,
    goalConversation,
    tools,
    get syncCalls() {
      return syncCalls;
    },
    setFailSync(value) {
      failSync = value;
    },
  };
}

test('Goal background human task creation syncs one concise idempotent notice to Main without waking Main or entering queued context', async (t) => {
  const f = await setup(t, 'zh-CN');
  const origin = {
    conversationId: f.goalConversation.conversationId,
    runId: 'goal-bg-run',
    goalSession: true,
    trigger: { kind: 'event', sourceId: 'evt-1', summary: 'event' },
  };
  const input = {
    worker: 'human',
    title: '发送发版公告',
    description: '在 [发布群](https://im.example.com/chat/100) 发出正式公告。',
    dueAt: { date: '2026-12-25', time: '18:00', timezone: 'Asia/Shanghai' },
    checkAt: { date: '2026-12-25', time: '15:00', timezone: 'Asia/Shanghai' },
  };

  const first = await f.tools.invoke(context, {
    name: 'tasks_create',
    callId: 'call-1',
    runId: origin.runId,
    origin,
    input,
  });
  assert.equal(first.isError, false);
  assert.equal(first.output.syncedToMain, true);
  assert.match(first.output.note, /already sent to Main chat/i);
  assert.match(first.output.note, /Do not call goals_notify/i);
  assert.equal(f.syncCalls, 1);

  // Replay with the same runId + callId must not re-invoke host sync or duplicate the notice.
  const replay = await f.tools.invoke(context, {
    name: 'tasks_create',
    callId: 'call-1',
    runId: origin.runId,
    origin,
    input,
  });
  assert.equal(replay.isError, false);
  assert.equal(replay.output.taskId, first.output.taskId);
  assert.equal(replay.output.syncedToMain, undefined);
  assert.equal(f.syncCalls, 1);

  // Main must receive exactly one visible notice and ZERO turns (never woken for an LLM turn).
  const snapshot = await f.conversations.snapshot(context);
  assert.equal(snapshot.turns.length, 0);
  const mainMessages = snapshot.messages.filter((m) => m.conversationId === f.main.conversationId);
  assert.equal(mainMessages.length, 1);
  assert.equal(mainMessages[0].sourceRef, `task-created:${first.output.taskId}`);
  assert.equal(
    mainMessages[0].text,
    '已记待办「发送发版公告」（版本发布跟进 · 截止 12-25 18:00 · [去处理](https://im.example.com/chat/100)）',
  );

  // output-context (outputMessages) must recognize task-created: even when hidden system receipts exist.
  for (let i = 0; i < 15; i++) {
    await f.conversations.appendExternalMessage(context, {
      conversationId: f.main.conversationId,
      messageKey: `receipt-${i}`,
      sourceRef: `output-receipt:r-${i}`,
      text: `Hidden receipt ${i}`,
    });
  }
  const outputMessages = await f.conversations.outputMessages(context, {
    conversationId: f.main.conversationId,
    refs: [],
  });
  assert.equal(outputMessages.length, 1);
  assert.equal(outputMessages[0].messageId, mainMessages[0].messageId);
  assert.match(outputMessages[0].text, /已记待办「发送发版公告」/);

  // Main's conversation context compilation must NOT pull task-created: into queued pending events.
  const nextUserTrigger = {
    messageId: 'u-next',
    conversationId: f.main.conversationId,
    seq: mainMessages[0].seq + 1,
    role: 'user',
    text: '今天还有什么安排？',
    createdAt: new Date().toISOString(),
  };
  const pack = await compileConversationContext(context, {
    conversation: f.main,
    trigger: nextUserTrigger,
    messages: [mainMessages[0], nextUserTrigger],
    binding: { acceptedThroughSeq: 0 },
  });
  assert.doesNotMatch(pack.continuation, /已记待办「发送发版公告」/);
  assert.doesNotMatch(pack.continuation, /Non-user message/);
});

test('non-Goal-background creations do not trigger host sync; Main background guides human_task_created and sync failure falls back cleanly', async (t) => {
  const f = await setup(t, 'en');
  const baseInput = {
    worker: 'human',
    title: 'Confirm vendor contract',
    description: 'Check [Contract](https://docs.example.com/contract-1).',
    dueAt: null,
    checkAt: null,
  };

  // 1. Goal user-initiated turn -> no host sync, no extra note.
  const goalHuman = await f.tools.invoke(context, {
    name: 'tasks_create',
    callId: 'goal-human',
    runId: 'run-goal-human',
    origin: {
      conversationId: f.goalConversation.conversationId,
      runId: 'run-goal-human',
      goalSession: true,
      trigger: { kind: 'human', messageId: 'm-1' },
    },
    input: baseInput,
  });
  assert.equal(goalHuman.isError, false);
  assert.equal(goalHuman.output.syncedToMain, undefined);
  assert.equal(goalHuman.output.note, undefined);

  // 2. Main user-initiated turn -> no host sync, no extra note.
  const mainHuman = await f.tools.invoke(context, {
    name: 'tasks_create',
    callId: 'main-human',
    runId: 'run-main-human',
    origin: {
      conversationId: f.main.conversationId,
      runId: 'run-main-human',
      trigger: { kind: 'human', messageId: 'm-2' },
    },
    input: baseInput,
  });
  assert.equal(mainHuman.isError, false);
  assert.equal(mainHuman.output.syncedToMain, undefined);
  assert.equal(mainHuman.output.note, undefined);

  // 3. Main background turn -> no host sync, returns human_task_created guidance note.
  const mainBg = await f.tools.invoke(context, {
    name: 'tasks_create',
    callId: 'main-bg',
    runId: 'run-main-bg',
    origin: {
      conversationId: f.main.conversationId,
      runId: 'run-main-bg',
      trigger: { kind: 'event', sourceId: 'evt-2', summary: 'event' },
    },
    input: baseInput,
  });
  assert.equal(mainBg.isError, false);
  assert.equal(mainBg.output.syncedToMain, undefined);
  assert.match(mainBg.output.note, /content\.purpose=human_task_created/);

  // 4. Desktop manual creation (userTaskAction: true) -> no host sync, no extra note.
  const desktop = await f.tools.invoke(context, {
    name: 'tasks_create',
    callId: 'desktop-1',
    runId: 'desktop',
    taskOwner: { goalId: f.goal.goalId },
    userTaskAction: true,
    input: baseInput,
  });
  assert.equal(desktop.isError, false);
  assert.equal(desktop.output.syncedToMain, undefined);
  assert.equal(desktop.output.note, undefined);

  // 5. Goal background agent task -> no host sync.
  const goalBgAgent = await f.tools.invoke(context, {
    name: 'tasks_create',
    callId: 'goal-bg-agent',
    runId: 'run-goal-bg-agent',
    origin: {
      conversationId: f.goalConversation.conversationId,
      runId: 'run-goal-bg-agent',
      goalSession: true,
      trigger: { kind: 'event', sourceId: 'evt-3', summary: 'event' },
    },
    input: { ...baseInput, worker: 'agent' },
  });
  assert.equal(goalBgAgent.isError, false);
  assert.equal(f.syncCalls, 0);

  // 6. Goal background human task when host sync throws -> creation succeeds, omits syncedToMain, asks Goal to use goals_notify.
  f.setFailSync(true);
  const failedSync = await f.tools.invoke(context, {
    name: 'tasks_create',
    callId: 'goal-bg-fail',
    runId: 'run-goal-bg-fail',
    origin: {
      conversationId: f.goalConversation.conversationId,
      runId: 'run-goal-bg-fail',
      goalSession: true,
      trigger: { kind: 'event', sourceId: 'evt-4', summary: 'event' },
    },
    input: baseInput,
  });
  assert.equal(failedSync.isError, false);
  assert.ok(failedSync.output.taskId);
  assert.equal(failedSync.output.syncedToMain, undefined);
  assert.match(failedSync.output.note, /goals_notify/);
  assert.equal(f.syncCalls, 1);
});

test('tasks_edit and tasks_delete emit evidence note for human done, no note for routine edits, and consent note for agent->human, closed, and delete', async (t) => {
  const f = await setup(t);
  const origin = {
    conversationId: f.main.conversationId,
    runId: 'edit-run',
    trigger: { kind: 'human', messageId: 'm-edit' },
  };
  const createdHuman = await f.tools.invoke(context, {
    name: 'tasks_create',
    callId: 'c-human',
    runId: origin.runId,
    origin,
    input: {
      worker: 'human',
      title: 'Send weekly report',
      description: 'Draft and send report',
      dueAt: null,
      checkAt: null,
    },
  });
  assert.equal(createdHuman.isError, false);
  const humanId = createdHuman.output.taskId;

  // Routine description/checkAt edit -> NO note.
  const descEdit = await f.tools.invoke(context, {
    name: 'tasks_edit',
    callId: 'e-desc',
    runId: origin.runId,
    origin,
    input: {
      taskId: humanId,
      expectedRevision: 1,
      patch: {
        description: 'Updated scope and [Doc](https://docs.example.com/weekly)',
        checkAt: { date: '2026-12-26', time: '15:00', timezone: 'Asia/Shanghai' },
      },
    },
  });
  assert.equal(descEdit.isError, false);
  assert.equal(descEdit.output.note, undefined);

  // Marking worker=human done -> evidence note (NO rollback warning).
  const doneEdit = await f.tools.invoke(context, {
    name: 'tasks_edit',
    callId: 'e-done',
    runId: origin.runId,
    origin,
    input: {
      taskId: humanId,
      expectedRevision: descEdit.output.revision,
      patch: { state: 'done' },
    },
  });
  assert.equal(doneEdit.isError, false);
  assert.match(doneEdit.output.note, /verified completion evidence/i);
  assert.doesNotMatch(doneEdit.output.note, /restore the prior state/i);

  // Setting worker=human to closed -> consent rollback warning retained.
  const closedEdit = await f.tools.invoke(context, {
    name: 'tasks_edit',
    callId: 'e-closed',
    runId: origin.runId,
    origin,
    input: {
      taskId: humanId,
      expectedRevision: doneEdit.output.revision,
      patch: { state: 'closed' },
    },
  });
  assert.equal(closedEdit.isError, false);
  assert.match(closedEdit.output.note, /explicitly agreed/i);

  // Reassigning agent -> human -> consent rollback warning retained.
  const createdAgent = await f.tools.invoke(context, {
    name: 'tasks_create',
    callId: 'c-agent',
    runId: origin.runId,
    origin,
    input: {
      worker: 'agent',
      title: 'Check logs',
      description: 'Investigate warning spikes',
      dueAt: null,
      checkAt: null,
    },
  });
  const reassign = await f.tools.invoke(context, {
    name: 'tasks_edit',
    callId: 'e-reassign',
    runId: origin.runId,
    origin,
    input: {
      taskId: createdAgent.output.taskId,
      expectedRevision: 1,
      patch: { worker: 'human' },
    },
  });
  assert.equal(reassign.isError, false);
  assert.match(reassign.output.note, /explicitly agreed/i);

  // Deleting worker=human -> consent rollback warning retained.
  const deleted = await f.tools.invoke(context, {
    name: 'tasks_delete',
    callId: 'd-human',
    runId: origin.runId,
    origin,
    input: {
      taskId: humanId,
      expectedRevision: closedEdit.output.revision,
    },
  });
  assert.equal(deleted.isError, false);
  assert.match(deleted.output.note, /explicitly agreed/i);
});

test('request_output with human_task_created bypasses review and quota in Main, blocks Goal, and keeps legacy human_task_proposal readable', async (t) => {
  const f = await setup(t);
  let reviewerCalls = 0;
  const outputs = createUnifiedOutput({
    storage: f.storage,
    conversations: f.conversations,
    scheduler: () => undefined,
    runtimes: {
      nativeInferenceModels: async () => [],
      complete: async () => {
        reviewerCalls++;
        return JSON.stringify({ decision: 'suppress', reason: 'should_not_review' });
      },
    },
  });
  t.after(() => outputs.close());
  // Enforce strict quiet hours, zero dailyLimit, and long cooldown to prove inapp bypass.
  await outputs.settings(context, {
    quietEnabled: true,
    quietStart: 0,
    quietEnd: 23,
    dailyLimit: 0,
    cooldownMinutes: 60,
  });

  const outputTool = createOutputToolService(outputs);
  const mainBgOrigin = {
    conversationId: f.main.conversationId,
    runId: 'main-bg-output',
    trigger: { kind: 'event', sourceId: 'evt-bg', summary: 'event' },
  };

  // New model input rejects retired human_task_proposal.
  const rejectedLegacyInput = await outputTool.invoke(context, {
    name: 'request_output',
    callId: 'legacy-input',
    runId: mainBgOrigin.runId,
    origin: mainBgOrigin,
    input: {
      reason: 'update',
      content: { type: 'text', text: 'Add to-do?', purpose: 'human_task_proposal' },
    },
  });
  assert.equal(rejectedLegacyInput.isError, true);
  assert.equal(rejectedLegacyInput.output.error, 'invalid_input');

  // Goal session cannot use content.purpose=human_task_created.
  const goalAttempt = await outputTool.invoke(context, {
    name: 'request_output',
    callId: 'goal-purpose',
    runId: 'goal-run',
    origin: {
      conversationId: f.goalConversation.conversationId,
      runId: 'goal-run',
      goalSession: true,
      trigger: { kind: 'event', sourceId: 'evt-g', summary: 'event' },
    },
    input: {
      reason: 'update',
      content: { type: 'text', text: 'Created task', purpose: 'human_task_created' },
    },
  });
  assert.equal(goalAttempt.isError, true);
  assert.equal(goalAttempt.output.error, 'forbidden');
  assert.equal(goalAttempt.output.message, 'proposal_requires_main');

  // Main background turn with purpose=human_task_created bypasses review & quota with decision=inapp.
  const createdNotice = await outputTool.invoke(context, {
    name: 'request_output',
    callId: 'main-created',
    runId: mainBgOrigin.runId,
    origin: mainBgOrigin,
    input: {
      reason: 'update',
      content: {
        type: 'text',
        text: '已记待办「回复财务邮件」',
        purpose: 'human_task_created',
      },
    },
  });
  assert.equal(createdNotice.isError, false);
  const settled = await settledOutput(outputs, createdNotice.output.requestId);
  assert.equal(settled.decision, 'inapp');
  assert.equal(settled.reason, 'human_task_created');
  assert.equal(settled.status, 'written');
  assert.equal(reviewerCalls, 0);

  // Historical persisted human_task_proposal record still processes cleanly without error.
  const legacyPersisted = await outputs.request(
    context,
    {
      reason: 'update',
      content: {
        type: 'text',
        text: 'Legacy proposal record',
        purpose: 'human_task_proposal',
      },
    },
    { origin: mainBgOrigin, callId: 'legacy-persisted' },
  );
  const legacySettled = await settledOutput(outputs, legacyPersisted.requestId);
  assert.equal(legacySettled.decision, 'inapp');
  assert.equal(legacySettled.reason, 'human_task_proposal');
  assert.equal(legacySettled.status, 'written');
  assert.equal(reviewerCalls, 0);
});

test('existing unmodified schedule.goal-checkin@1.1.0 upgrades smoothly to 1.2.0 while preserving user-edited instructions', async (t) => {
  const f = await setup(t);
  let locale = 'zh-CN';
  const scheduler = createSchedulerService({
    storage: f.storage,
    ingest: async () => {},
  });
  const defaults = createGoalDefaultSchedules({
    storage: f.storage,
    scheduler,
    conversations: f.conversations,
    goalsRoot: join(f.root, 'goals'),
    displayLanguage: () => locale,
  });
  t.after(async () => {
    await defaults.close();
    await scheduler.close();
  });

  // Enroll default schedules for the first Goal (gets v1.2.0) and downgrade its checkin to v1.1.0 to simulate pre-upgrade state.
  await defaults.created(context, f.goal.goalId);
  const checkin = await scheduler.findByOperationId(
    context,
    `goal-maintenance:${f.goal.goalId}:checkin`,
  );
  assert.ok(checkin);
  assert.match(checkin.instruction, /宿主会自动向主聊发简短提醒/);

  const prompts = createPromptService();
  const v11Text = (
    await prompts.render({
      id: 'schedule.goal-checkin',
      version: '1.1.0',
      variables: {
        goalId: f.goal.goalId,
        conversationId: checkin.source.conversationId,
        workspace: join(f.root, 'goals', f.goal.goalId),
        timezone: checkin.timezone,
      },
    })
  ).text.trim();
  const downgraded = await scheduler.update(context, checkin.scheduleId, checkin.version, {
    instruction: v11Text,
  });
  assert.match(downgraded.instruction, /尤其不能自行给用户建 human Task/);

  // Create a second Goal with a user-edited checkin instruction.
  const customGoal = await f.storage.goals.create(context.scope, {
    ownerPrincipalId: context.principalId,
    homeConversationId: f.main.conversationId,
    title: '自定义巡检目标',
    description: '用户手动编辑过巡检提示词',
    kind: 'ongoing',
  });
  await defaults.created(context, customGoal.goalId);
  const customCheckin = await scheduler.findByOperationId(
    context,
    `goal-maintenance:${customGoal.goalId}:checkin`,
  );
  assert.ok(customCheckin);
  const editedCustom = await scheduler.update(
    context,
    customCheckin.scheduleId,
    customCheckin.version,
    { instruction: '按计划时区 Asia/Shanghai，只检查用户自定义的审批单。' },
  );

  // Restart goal-default-schedules and resume -> v1.1.0 upgrades to v1.2.0, custom edit is untouched.
  const restarted = createGoalDefaultSchedules({
    storage: f.storage,
    scheduler,
    conversations: f.conversations,
    goalsRoot: join(f.root, 'goals'),
    displayLanguage: () => locale,
  });
  t.after(() => restarted.close());
  await restarted.resume(context);

  const upgraded = await scheduler.get(context, checkin.scheduleId);
  assert.match(upgraded.instruction, /宿主会自动向主聊发简短提醒/);
  assert.doesNotMatch(upgraded.instruction, /尤其不能自行给用户建 human Task/);

  const preserved = await scheduler.get(context, customCheckin.scheduleId);
  assert.equal(preserved.instruction, editedCustom.instruction);
});

test('task tool schemas are concise English without duplicated top-level descriptions', () => {
  for (const name of ['tasks_create', 'tasks_edit', 'tasks_delete']) {
    const def = goalToolDefinitions.find((tool) => tool.name === name);
    assert.ok(def, `Missing definition for ${name}`);
    assert.equal(
      def.inputSchema.description,
      undefined,
      `${name} inputSchema must not duplicate top-level description`,
    );
    assert.doesNotMatch(
      def.description,
      /[\u4e00-\u9fff]/,
      `${name} description should be English`,
    );
    assert.doesNotMatch(
      JSON.stringify(def.inputSchema),
      /[\u4e00-\u9fff]/,
      `${name} inputSchema should be English`,
    );
  }
  const editDef = goalToolDefinitions.find((tool) => tool.name === 'tasks_edit');
  assert.match(
    editDef.inputSchema.properties.patch.properties.state.description,
    /verified completion of the deliverable/i,
  );
  const deleteDef = goalToolDefinitions.find((tool) => tool.name === 'tasks_delete');
  assert.match(deleteDef.description, /Confirm explicitly with the user before deleting/i);
});

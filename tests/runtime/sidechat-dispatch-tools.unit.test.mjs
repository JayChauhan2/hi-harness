import assert from 'node:assert/strict';
import test from 'node:test';
import { createSidechatDispatchToolService } from '../../apps/runtime-service/dist/bootstrap/conversations/sidechat-dispatch-tools.js';

const owner = {
  scope: { tenantId: 'test', accountId: 'alice', agentId: 'pa' },
  principalId: 'alice',
  requestId: 'test',
  traceId: 'test',
};
const codex = { profileId: 'native', kind: 'codex' };
const pi = { profileId: 'custom', kind: 'pi' };
const input = { harness: 'codex', title: 'Check the build', prompt: 'Run the tests' };
const invocation = { name: 'sidechat_dispatch', callId: 'dispatch', runId: 'main', input };

function fixture(overrides = {}) {
  const calls = [];
  const service = createSidechatDispatchToolService({
    async historySources(context) {
      assert.deepEqual(context, owner);
      return [pi, codex];
    },
    async createDraft(context, profileId, id) {
      assert.deepEqual(context, owner);
      assert.ok(id);
      calls.push(['draft', profileId]);
      return { conversationId: 'worker', profileId };
    },
    async rename(context, id, title) {
      assert.deepEqual(context, owner);
      calls.push(['rename', id, title]);
    },
    async append(context, message) {
      assert.deepEqual(context, owner);
      assert.ok(message.clientMessageId);
      calls.push(['append', message.conversationId, message.text]);
      return { messageId: 'message' };
    },
    ...overrides,
  });
  return { service, calls };
}

test('dispatch saves the title and accepts the prompt before returning a worker receipt', async () => {
  const { service, calls } = fixture();
  const result = await service.invoke(owner, invocation);
  assert.deepEqual(calls, [
    ['draft', codex.profileId],
    ['rename', 'worker', input.title],
    ['append', 'worker', input.prompt],
  ]);
  assert.equal(result.callId, invocation.callId);
  assert.equal(result.isError, false);
  assert.equal(result.output.conversationId, 'worker');
  assert.equal(result.output.title, input.title);
  assert.equal(result.output.harness, 'codex');
  assert.equal(result.output.status, 'running');
});

test('dispatch reports the actual fallback harness and defaults to Codex when omitted', async () => {
  const { service, calls } = fixture();
  const fallback = await service.invoke(owner, {
    ...invocation,
    input: { ...input, harness: 'antigravity' },
  });
  assert.equal(fallback.output.requestedHarness, 'antigravity');
  assert.equal(fallback.output.harness, 'pi');
  assert.equal(fallback.output.actualHarness, 'pi');
  assert.deepEqual(calls[0], ['draft', pi.profileId]);

  const result = await service.invoke(owner, {
    ...invocation,
    input: { title: input.title, prompt: input.prompt },
  });
  assert.equal(result.output.harness, 'codex');
});

test('missing sidechat profiles or invalid prompts never create a draft', async () => {
  const { service, calls } = fixture({ historySources: async () => [] });
  await assert.rejects(service.invoke(owner, invocation), { code: 'unavailable' });
  await assert.rejects(
    service.invoke(owner, { ...invocation, input: { ...input, prompt: '  ' } }),
    { code: 'invalid_request' },
  );
  assert.deepEqual(calls, []);
});

test('a failed rename or rejected enqueue cannot return a successful dispatch receipt', async () => {
  for (const operation of ['rename', 'append']) {
    const { service, calls } = fixture({
      [operation]: async () => {
        await Promise.resolve();
        throw new Error(operation + ' failed');
      },
    });
    await assert.rejects(service.invoke(owner, invocation), { message: operation + ' failed' });
    assert.ok(!calls.some(([name]) => name === 'append'));
  }
});

test('sidechat_list bounds the request and reports managed and external threads without archives', async () => {
  const { service } = fixture({
    async sidechats(context, page) {
      assert.deepEqual(context, owner);
      assert.deepEqual(page, { limit: 2 });
      return {
        sessions: [
          { conversationId: 'archived', archived: true },
          {
            conversationId: 'worker',
            title: input.title,
            runtimeKind: 'codex',
            sourceLabel: 'Codex',
            status: 'running',
          },
          {
            conversationId: 'cli',
            external: true,
            sourceLabel: 'Codex CLI',
            status: 'attention',
            toolCount: 3,
          },
          { conversationId: 'older' },
        ],
      };
    },
  });
  const result = await service.invoke(owner, {
    ...invocation,
    name: 'sidechat_list',
    input: { limit: 2 },
  });
  assert.equal(result.output.count, 2);
  const [worker, cli] = result.output.threads;
  assert.equal(worker.conversationId, 'worker');
  assert.equal(worker.title, input.title);
  assert.equal(worker.harness, 'codex');
  assert.equal(worker.status, 'running');
  assert.equal(cli.external, true);
  assert.equal(cli.status, 'attention');
  assert.equal(cli.toolCount, 3);
});

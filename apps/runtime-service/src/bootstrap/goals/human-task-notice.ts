import {
  dataScopeKey,
  formatTaskTime,
  hostTimezone,
  type RequestContext,
  type Task,
  type TaskOwner,
} from '@hi-harness/contracts';
import type { ConversationService } from '@hi-harness/conversations';
import {
  HUMAN_TASK_NOTICES_COLLECTION,
  HUMAN_TASK_NOTICES_PENDING_COLLECTION,
  type HumanTaskNoticeRecord,
  type PendingHumanTaskNoticeInput,
  type PendingHumanTaskNoticeMarker,
  type SqliteStorageHandle,
} from '@hi-harness/storage';
import type { DisplayLanguage } from '../schedules/default-schedule-text.js';

const MARKDOWN_HTTP_LINK =
  /(?<!!)\[[^\]\n]+\]\(\s*(?:<(https?:\/\/[^<>\s]+)>|(https?:\/\/(?:[^\s()<>]|\([^\s()<>]*\))+))\s*\)/g;
const SENSITIVE_QUERY_KEYS =
  /^(?:access_?token|api_?key|secret|password|passwd|private_?key|client_?secret|bearer)$/i;

function singleLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Extract the first sanitized http(s) Markdown link from task description without credentials. */
export function extractFirstActionableHttpLink(description: string): string | undefined {
  for (const match of description.matchAll(MARKDOWN_HTTP_LINK)) {
    const raw = match[1] ?? match[2];
    if (!raw || /[\u0000-\u001f\u007f]/.test(raw)) continue;
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      continue;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
    if (parsed.username || parsed.password) continue;
    let hasSensitiveParam = false;
    for (const key of parsed.searchParams.keys()) {
      if (SENSITIVE_QUERY_KEYS.test(key)) {
        hasSensitiveParam = true;
        break;
      }
    }
    if (hasSensitiveParam) continue;
    return parsed.href.replaceAll('(', '%28').replaceAll(')', '%29');
  }
  return undefined;
}

/** Format a concise single-line Main chat notice for a Goal background human Task creation. */
export function formatHumanTaskCreatedNotice(input: {
  task: Pick<Task, 'title' | 'description' | 'dueAt'>;
  goalTitle?: string | undefined;
  locale: DisplayLanguage;
  timezone?: string | undefined;
}): string {
  const title = singleLine(input.task.title);
  const goalTitle = input.goalTitle ? singleLine(input.goalTitle) : '';
  const due =
    input.task.dueAt && Number.isFinite(Date.parse(input.task.dueAt))
      ? formatTaskTime(input.task.dueAt, input.timezone ?? hostTimezone())
      : undefined;
  const link = extractFirstActionableHttpLink(input.task.description);
  if (input.locale === 'zh-CN') {
    const details = [goalTitle, due ? `截止 ${due}` : '', link ? `[去处理](${link})` : '']
      .filter(Boolean)
      .join(' · ');
    return details ? `已记待办「${title}」（${details}）` : `已记待办「${title}」`;
  }
  const details = [goalTitle, due ? `due ${due}` : '', link ? `[Open](${link})` : '']
    .filter(Boolean)
    .join(' · ');
  return details ? `New to-do: "${title}" (${details})` : `New to-do: "${title}"`;
}

export const HUMAN_TASK_NOTICE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const HUMAN_TASK_NOTICE_PRUNE_MAX_PAGES = 50;

/**
 * Reconciles host-persisted pending Main notices for Goal background human Task creations.
 * Delivery reads the frozen notice intent from SQLite and reconciles independently of tool replay.
 */
export function createHumanTaskNoticeSync(options: {
  storage: SqliteStorageHandle;
  conversations: ConversationService | (() => ConversationService);
  locale: () => Promise<DisplayLanguage> | DisplayLanguage;
  timezone?: string;
  now?: () => Date;
  retentionMs?: number;
  onError?(error: unknown): void;
}) {
  const { storage } = options;
  const now = options.now ?? (() => new Date());
  const retentionMs = options.retentionMs ?? HUMAN_TASK_NOTICE_RETENTION_MS;
  const resolveConversations = () =>
    typeof options.conversations === 'function' ? options.conversations() : options.conversations;
  const inFlight = new Map<string, Promise<boolean>>();

  async function prepare(
    context: RequestContext,
    input: { title: string; description: string; dueAt: string | null; owner: TaskOwner },
  ): Promise<PendingHumanTaskNoticeInput> {
    const main = await resolveConversations().main(context);
    const goal =
      'goalId' in input.owner ? await storage.goals.get(context.scope, input.owner.goalId) : null;
    const goalTitle =
      goal && goal.ownerPrincipalId === context.principalId ? goal.title : undefined;
    const locale = await options.locale();
    return {
      principalId: context.principalId,
      conversationId: main.conversationId,
      text: formatHumanTaskCreatedNotice({
        task: { title: input.title, description: input.description, dueAt: input.dueAt },
        goalTitle,
        locale,
        timezone: options.timezone,
      }),
    };
  }

  async function deliverOnce(context: RequestContext, taskId: string): Promise<boolean> {
    const initial = await storage.transaction(context, async (tx) => {
      const row = await tx.get<HumanTaskNoticeRecord>(HUMAN_TASK_NOTICES_COLLECTION, taskId);
      if (!row || row.value.principalId !== context.principalId) return null;
      if (row.value.status === 'delivered') {
        if (await tx.get(HUMAN_TASK_NOTICES_PENDING_COLLECTION, taskId)) {
          await tx.delete(HUMAN_TASK_NOTICES_PENDING_COLLECTION, taskId);
        }
      }
      return row.value;
    });
    if (!initial) return false;
    if (initial.status === 'delivered') return true;
    const message = await resolveConversations().appendExternalMessage(context, {
      conversationId: initial.conversationId,
      messageKey: initial.messageKey,
      sourceRef: initial.sourceRef,
      text: initial.text,
    });
    await storage.transaction(context, async (tx) => {
      const row = await tx.get<HumanTaskNoticeRecord>(HUMAN_TASK_NOTICES_COLLECTION, taskId);
      if (row && row.value.status !== 'delivered') {
        await tx.put(HUMAN_TASK_NOTICES_COLLECTION, {
          id: taskId,
          expectedRevision: row.revision,
          value: {
            ...row.value,
            status: 'delivered',
            messageId: message.messageId,
            deliveredAt: now().toISOString(),
          },
        });
      }
      await tx.delete(HUMAN_TASK_NOTICES_PENDING_COLLECTION, taskId);
    });
    return true;
  }

  function deliver(context: RequestContext, taskId: string): Promise<boolean> {
    const key = `${dataScopeKey(context.scope)}:${context.principalId}:${taskId}`;
    const existing = inFlight.get(key);
    if (existing) return existing;
    const work = deliverOnce(context, taskId).finally(() => {
      if (inFlight.get(key) === work) inFlight.delete(key);
    });
    inFlight.set(key, work);
    return work;
  }

  async function resume(context: RequestContext): Promise<void> {
    const pendingIds: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await storage.transaction(context, (tx) =>
        tx.list<PendingHumanTaskNoticeMarker>(HUMAN_TASK_NOTICES_PENDING_COLLECTION, {
          limit: 100,
          ...(cursor ? { cursor } : {}),
        }),
      );
      for (const row of page.items) {
        if (row.value.principalId === context.principalId) {
          pendingIds.push(row.value.taskId);
        }
      }
      cursor = page.nextCursor;
    } while (cursor);
    for (const taskId of pendingIds) {
      try {
        await deliver(context, taskId);
      } catch (error) {
        options.onError?.(error);
      }
    }
    try {
      await pruneDeliveredNotices(context);
    } catch (error) {
      options.onError?.(error);
    }
  }

  async function pruneDeliveredNotices(context: RequestContext): Promise<void> {
    const cutoffMs = now().getTime() - retentionMs;
    let cursor: string | undefined;
    for (let pages = 0; pages < HUMAN_TASK_NOTICE_PRUNE_MAX_PAGES; pages++) {
      const nextCursor = await storage.transaction(context, async (tx) => {
        const page = await tx.list<HumanTaskNoticeRecord>(HUMAN_TASK_NOTICES_COLLECTION, {
          limit: 100,
          ...(cursor ? { cursor } : {}),
        });
        for (const row of page.items) {
          const record = row.value;
          if (record.principalId !== context.principalId) continue;
          if (record.status !== 'delivered') continue;
          const settledAt = Date.parse(record.deliveredAt ?? record.createdAt);
          if (!Number.isFinite(settledAt) || settledAt >= cutoffMs) continue;
          await tx.delete(HUMAN_TASK_NOTICES_COLLECTION, row.id);
        }
        return page.nextCursor;
      });
      if (!nextCursor) break;
      cursor = nextCursor;
    }
  }

  return {
    prepare,
    deliver,
    resume,
    isIdle: () => inFlight.size === 0,
    async drain() {
      await Promise.allSettled([...inFlight.values()]);
    },
  };
}

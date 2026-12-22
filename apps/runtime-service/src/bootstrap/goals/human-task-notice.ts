import { formatTaskTime, hostTimezone, type Task } from '@hi-harness/contracts';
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

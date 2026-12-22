import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { TaskConfirmationPanel } from '../src/renderer/pages/chat/cards/task-confirmation';
import { client } from '../src/renderer/host/chat-client';
import { CompleteItems } from '../src/renderer/pages/goals/complete-items';
import '../src/renderer/ui/dialog-layout.css';
import { WorkspaceTaskSheet } from '../src/renderer/pages/goals/workspace-task-sheet';
import { GoalRules } from '../src/renderer/pages/goals/goal-detail';
import { ProgressUpdateCard, useProgressOverlays } from '../src/renderer/pages/goals/goal-updates';
import { GoalWorkspace } from '../src/renderer/pages/goals/goal-workspace';
import { CreateGoalDialog, GoalDetailFrame, GoalPage } from '../src/renderer/pages/goals/goal-page';

const goals = [
  { goalId: 'one', title: 'First goal', state: 'active' },
  { goalId: 'two', title: 'Second goal', state: 'active' },
];

function Goals() {
  const [selectedId, setSelectedId] = useState('');
  const [chat, setChat] = useState(false);
  const goal = goals.find((item) => item.goalId === selectedId);
  return (
    <GoalPage
      goals={goals}
      loaded
      error=""
      actions={() => null}
      onOpen={setSelectedId}
      selectedId={selectedId}
      detail={
        goal && (
          <GoalDetailFrame
            inline
            title={goal.title}
            focusTitleOnOpen
            onClose={() => setSelectedId('')}
          >
            <GoalWorkspace
              conversation={{
                active: chat,
                onChange: setChat,
                view: () => <textarea aria-label="Draft" />,
              }}
              heading={{
                goal: {
                  ...goal,
                  description: 'A short description',
                  updatedAt: new Date().toISOString(),
                },
                onBack: () => setSelectedId(''),
              }}
              tasks={<button>Detail action</button>}
              taskCount={goal.goalId === 'one' ? '1 / 2' : ''}
              ruleCount={goal.goalId === 'one' ? 1 : 0}
              rules={<GoalRules goal={{ ...goal, revision: 1, rules: ['Rule body'] }} />}
              activityCount={goal.goalId === 'one' ? '3' : ''}
              activity={(showTasks) => (
                <button onClick={showTasks}>
                  {goal.goalId === 'one' ? 'Activity body' : 'No updates yet'}
                </button>
              )}
            />
          </GoalDetailFrame>
        )
      }
    />
  );
}

const root = createRoot(document.getElementById('root'));
flushSync(() => root.render(<Goals />));

const rows = document.querySelectorAll('.goal-page-row');
if (rows.length !== goals.length) throw new Error('Expected both goal rows');
const narrow = window.innerWidth <= 680;
if (rows[0].getAttribute('aria-current') !== 'true' || document.querySelector('.goal-starters'))
  throw new Error('A nonempty list should open the first goal on entry');
for (const row of rows) {
  if (row !== rows[0]) {
    row.focus();
    flushSync(() => row.click());
  }
  const header = document.querySelector('.goal-page-detail-head');
  if (Boolean(row.getClientRects().length) === narrow)
    throw new Error('Goal list visibility does not match the window width');
  if (document.activeElement !== header.querySelector('h2'))
    throw new Error('Heading did not receive focus');
  const toggle = document.querySelector('.goal-toggle-activity');
  const expectedBody = row === rows[0] ? 'Activity body' : 'No updates yet';
  if (row === rows[1] && document.querySelector('.goal-tabs small'))
    throw new Error('Zero counts should be hidden');
  if (!narrow && (!toggle || !document.body.innerText.includes(expectedBody)))
    throw new Error('All goals must have a progress panel');
  if (toggle) {
    flushSync(() => toggle.click());
    if (
      document.body.innerText.includes(expectedBody) ||
      !document.body.innerText.includes('Detail action')
    )
      throw new Error('Hiding activity must keep tasks visible');
    const progress = document.querySelectorAll('.goal-tabs [role="tab"]')[3];
    if (progress.querySelector('small')?.textContent !== (row === rows[0] ? '3' : undefined))
      throw new Error('Moving progress into tabs should retain the report count');
    const firstTab = document.querySelector('.goal-tabs [role="tab"]');
    firstTab.focus();
    flushSync(() =>
      firstTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })),
    );
    if (document.activeElement !== progress) throw new Error('End did not move focus to progress');
    if (
      progress.getAttribute('aria-selected') !== 'true' ||
      !document.body.innerText.includes(expectedBody)
    )
      throw new Error('Collapsed activity should be available as a tab');
    flushSync(() => document.querySelector('.goal-activity button').click());
    if (!document.body.innerText.includes('Detail action'))
      throw new Error('Opening a task from progress should return to the task list');
    flushSync(() => toggle.click());
    if (!document.body.innerText.includes(expectedBody)) throw new Error('Activity did not reopen');
  }
  if (document.querySelector('.goal-brief button'))
    throw new Error('Short text should not be truncated');
  const [tasks, conversation, rules] = document.querySelectorAll('.goal-tabs button');
  const input = document.querySelector('textarea');
  flushSync(() => header.querySelector('h2 button').click());
  const title = header.querySelector('h2 textarea');
  if (
    !title ||
    title.value !== row.querySelector('.goal-page-title').textContent ||
    document.activeElement !== title ||
    document.querySelector('dialog[open]')
  )
    throw new Error('The current title should be editable in place');
  flushSync(() =>
    title.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  );
  if (document.activeElement !== header.querySelector('h2') || header.querySelector('textarea'))
    throw new Error('Leaving the editor should restore the heading');
  flushSync(() => header.querySelector('h2 button').click());
  flushSync(() => header.querySelector(':scope > textarea').click());
  if (!header.querySelector('textarea')) throw new Error('Switching fields closed the editor');
  input.value = 'Follow up';
  flushSync(() => conversation.click());
  if (header.querySelector('textarea'))
    throw new Error('The unchanged heading stayed in edit mode');
  flushSync(() => header.querySelector('h2 button').click());
  const changed = header.querySelector('h2 textarea');
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  flushSync(() => {
    setValue.call(changed, '');
    changed.dispatchEvent(new Event('input', { bubbles: true }));
  });
  flushSync(() => input.click());
  if (!changed.isConnected || changed.value !== '')
    throw new Error('An invalid draft was discarded');
  flushSync(() =>
    changed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  );
  if (
    conversation.getAttribute('aria-selected') !== 'true' ||
    document.body.innerText.includes('Detail action')
  )
    throw new Error('Conversation did not replace the task list');
  flushSync(() => rules.click());
  if (
    rules.getAttribute('aria-selected') !== 'true' ||
    !document.body.innerText.includes('Rule body')
  )
    throw new Error('The rules tab did not open');
  const ruleList = document.querySelector('.goal-rule-list');
  const add = ruleList.nextElementSibling;
  if (!add?.matches('button') || ruleList.children.length !== 1)
    throw new Error('Add rule belongs immediately after the rules');
  flushSync(() => add.click());
  const editor = ruleList.querySelector('textarea');
  if (!editor || document.activeElement !== editor || ruleList.children.length !== 2)
    throw new Error('Add rule must focus a new row at the end');
  flushSync(() => conversation.click());
  flushSync(() => rules.click());
  if (editor !== ruleList.querySelector('textarea'))
    throw new Error('Switching tabs closed the rule editor');
  flushSync(() =>
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  );
  if (ruleList.children.length !== 1) throw new Error('Cancel should discard the extra row');
  flushSync(() => tasks.click());
  if (input !== document.querySelector('textarea') || input.value !== 'Follow up')
    throw new Error('Switching tabs lost the draft');
  const back = header.querySelector('button');
  back.focus();
  flushSync(() => back.click());
  if (document.activeElement !== row) throw new Error('Back did not restore the selected row');
}

async function verifyWidePickers() {
  const task = {
    taskId: 'first',
    goalId: 'one',
    title: 'Review',
    description: 'Review the changes',
    state: 'open',
    worker: 'human',
    dependsOn: [],
    doneWhen: ['Record the decision'],
  };
  let draft, completed;
  flushSync(() =>
    root.render(
      <GoalPage
        goals={goals}
        loaded
        selectedId="one"
        actions={() => null}
        detail={
          <WorkspaceTaskSheet
            task={task}
            tasks={[task]}
            drafts={new Map()}
            agentName="Agent"
            onCompose={(text, goalId) => {
              draft = { text, goalId };
            }}
            onComplete={(item) => {
              completed = item;
            }}
          />
        }
      />,
    ),
  );
  const row = document.querySelector('.goal-page-row');
  const actions = document.querySelectorAll('.sheet-nav .sheet-actions button');
  if (actions.length !== 3)
    throw new Error('Expected edit, assistance and completion in task details');
  flushSync(() => actions[1].click());
  if (
    draft?.goalId !== task.goalId ||
    !draft.text.includes(task.title) ||
    !draft.text.includes(task.description) ||
    !draft.text.includes(task.doneWhen[0]) ||
    completed
  )
    throw new Error('Assistance should prepare a draft for this task without completing it');
  flushSync(() => actions[2].click());
  if (completed !== task) throw new Error('Mark complete did not target the active task');
  const fields = document.querySelectorAll('[role="combobox"]');
  if (fields.length !== 2) throw new Error('Expected a status and owner picker');
  for (const field of fields) {
    field.focus();
    flushSync(() =>
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    const menu = document.querySelector('[role="listbox"]');
    if (!menu || menu.getBoundingClientRect().top < field.getBoundingClientRect().bottom)
      throw new Error('An item menu covered the field or heading despite room below');
    if (!row.getClientRects().length || getComputedStyle(row).visibility !== 'visible')
      throw new Error('Opening an item menu hid the goal list');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (document.activeElement !== field) throw new Error('Escape did not restore the item field');
  }
}
function verifyConfirmationActions() {
  const confirmation = {
    confirmationId: 'question',
    question: 'Release?',
    context: 'Review the release.',
    recommendation: 'Start with 5%.',
    nextAction: 'Update the plan.',
  };
  const task = { taskId: 'release', state: 'awaiting_confirmation', revision: 1, confirmation };
  let feedback = 'Change the plan';
  const replies = [];
  client.confirmTask = async (_, reply) => {
    replies.push(reply);
    return { delivery: 'delivered' };
  };
  function show(request, actionsInDetail = false) {
    flushSync(() =>
      root.render(
        <TaskConfirmationPanel
          key={request.confirmationId}
          task={{ ...task, confirmation: request }}
          summaryShown
          actionsInDetail={actionsInDetail}
          source={<span>Release</span>}
          draft={{
            state: { feedback },
            change: (next) => {
              feedback = next.feedback;
            },
          }}
          onResolved={() => {}}
        />,
      ),
    );
    return document.querySelectorAll('.task-confirmation .item-actions button');
  }
  if (show(confirmation, true).length) throw new Error('Selected row duplicated decision controls');
  for (const text of [confirmation.recommendation, confirmation.nextAction, 'Release']) {
    if (!document.body.innerText.includes(text))
      throw new Error('Opening the detail removed confirmation content from its row');
  }
  const [revise, approve] = show(confirmation);
  flushSync(() => revise.click());
  const field = document.querySelector('.task-revision-popover textarea');
  if (field?.value !== feedback || !approve.disabled)
    throw new Error('Request changes must isolate the draft and prevent concurrent confirmation');
  flushSync(() =>
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  );
  if (approve.disabled || document.querySelector('.task-revision-popover'))
    throw new Error('Escape must return to the confirmation actions');
  flushSync(() => approve.click());
  if (replies.length !== 1 || replies[0].decision !== 'approve' || replies[0].feedback !== '')
    throw new Error('Approval must not submit a revision draft');

  const required = { ...confirmation, confirmationId: 'required', inputPrompt: 'Which day?' };
  feedback = ' ';
  if (![...show(required)].every((button) => button.disabled))
    throw new Error('An unanswered question must block both actions');
  feedback = 'Friday';
  const [, confirm] = show(required);
  flushSync(() => confirm.click());
  if (replies.length !== 2 || replies[1].feedback !== 'Friday')
    throw new Error('Approval must include explicitly requested information');

  function review(request) {
    const item = {
      ...task,
      title: 'Review',
      description: 'Release the feature',
      confirmation: request,
      dependsOn: [],
      doneWhen: [],
      worker: 'agent',
    };
    flushSync(() =>
      root.render(
        <WorkspaceTaskSheet
          key={request.confirmationId}
          task={item}
          tasks={[item]}
          drafts={new Map()}
          agentName="Agent"
          confirmation={(footer) => (
            <TaskConfirmationPanel
              task={item}
              footer={footer}
              revisionPopover
              onResolved={() => {}}
            />
          )}
          history={<section className="item-history" />}
        />,
      ),
    );
    if (document.querySelector('.task-confirmation button'))
      throw new Error('Decision actions should not interrupt the task description');
  }
  review(confirmation);
  const headerButtons = document.querySelectorAll('.sheet-nav .item-actions button');
  if (headerButtons.length !== 2) throw new Error('Expected both decisions in the task navigation');
  flushSync(() => headerButtons[0].click());
  const revision = document.querySelector('.task-revision-popover textarea');
  if (!revision) throw new Error('Request changes should open a feedback popover');
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(
      revision,
      'Check again',
    );
    revision.dispatchEvent(new Event('input', { bubbles: true }));
  });
  flushSync(() => document.querySelector('.task-revision-popover .primary').click());
  if (
    replies.length !== 3 ||
    replies[2].decision !== 'revise' ||
    replies[2].feedback !== 'Check again'
  )
    throw new Error('The task navigation must submit the revision, not approve the plan');
  review(required);
  const bar = document.querySelector('.review-input');
  if (
    !bar?.querySelector('textarea') ||
    bar.querySelectorAll('button:disabled').length !== 2 ||
    !(
      document.querySelector('.item-history').compareDocumentPosition(bar) &
      Node.DOCUMENT_POSITION_FOLLOWING
    )
  )
    throw new Error('Required answers and both disabled decisions should follow the full history');
}

function verifyGoalCreation() {
  function show(items, loaded) {
    flushSync(() =>
      root.render(
        <GoalPage goals={items} loaded={loaded} error="" onOpen={() => {}} actions={() => null} />,
      ),
    );
    return !!document.querySelector('.goal-starters');
  }
  if (show([], false) || !show([], true))
    throw new Error('Only a loaded empty list should offer starter ideas');
  let submitted;
  flushSync(() =>
    root.render(
      <CreateGoalDialog
        direct
        preparing={false}
        error=""
        onClose={() => {}}
        onCompose={(...args) => {
          submitted = args;
        }}
      />,
    ),
  );
  const form = document.querySelector('.goal-create-form');
  const input = form.querySelector('input');
  const submit = form.querySelector('[type=submit]');
  if (!submit.disabled || document.activeElement !== input)
    throw new Error('Start with a focused name and disabled submit');
  function write(field, text) {
    const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set;
    flushSync(() => {
      setValue.call(field, text);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  write(input, ' Friday release ');
  write(form.querySelector('textarea'), ' Check risks ');
  const add = form.querySelector('.goal-edit-rules button');
  flushSync(() => add.click());
  write(form.querySelector('.goal-edit-rule textarea'), ' Flag delays ');
  flushSync(() => add.click());
  flushSync(() => submit.click());
  if (
    JSON.stringify(submitted) !== JSON.stringify(['Friday release', 'Check risks', ['Flag delays']])
  )
    throw new Error('Creation should keep nonblank tracking rules and trim user input');
}

async function verifyProgressImages() {
  const item = {
    updateId: 'first-update',
    seq: 1,
    goalId: 'one',
    goalTitle: 'First goal',
    kind: 'update',
    emoji: '',
    title: 'Release checks',
    preview: 'Ready for review',
    hasDetail: true,
    cover: { alt: 'Release chart' },
    extraAttachmentCount: 0,
    publishedAt: new Date().toISOString(),
  };
  const chart = document.createElement('canvas');
  chart.width = 1200;
  chart.height = 640;
  const base64 = chart.toDataURL().split(',')[1];
  client.goalUpdateCover = async () => ({ mimeType: 'image/png', base64 });
  client.goalUpdateDetailV2 = async () => ({
    ...item,
    content: item.preview,
    attachments: [],
    inlineImages: [],
    evidenceRefs: [],
  });
  function Progress() {
    const { openUpdate, openAttachmentFromCard, overlays } = useProgressOverlays({});
    return (
      <>
        <ProgressUpdateCard
          item={item}
          timeId="progress"
          onOpenUpdate={openUpdate}
          onOpenGoal={() => {}}
          onOpenAttachment={openAttachmentFromCard}
        />
        {overlays}
      </>
    );
  }
  const wait = () => new Promise((resolve) => setTimeout(resolve, 25));
  async function visible(selector) {
    for (let i = 0; i < 60; i++) {
      const element = document.querySelector(selector);
      if (element?.getClientRects().length) return element;
      await wait();
    }
    throw new Error('Expected visible progress content ' + selector);
  }
  flushSync(() => root.render(<Progress />));
  const thumb = await visible('.progress-cover img');
  const row = thumb.closest('.progress-row');
  for (const target of row.querySelectorAll(
    '.progress-open, .progress-open *, .update-goal-chip',
  )) {
    if (getComputedStyle(target).cursor !== 'pointer')
      throw new Error('Clickable progress content must keep the pointing hand cursor');
  }
  flushSync(() => thumb.click());
  const cover = await visible('.update-detail-dialog[open] .update-detail-cover');
  if (getComputedStyle(cover).cursor !== 'zoom-in')
    throw new Error('Only the image inside the detail should offer zoom');
  if (document.querySelector('.progress-image-dialog[open]'))
    throw new Error('Clicking a thumbnail should first open the update');
  cover.focus();
  flushSync(() => cover.click());
  const large = await visible('.progress-image-dialog[open] img');
  if (large.src !== cover.querySelector('img').src)
    throw new Error('Preview must show the selected image');
  const preview = large.closest('dialog');
  flushSync(() => preview.dispatchEvent(new Event('cancel', { cancelable: true })));
  for (let i = 0; i < 30 && preview.open; i++) await wait();
  if (preview.open || !cover.closest('dialog')?.open || document.activeElement !== cover)
    throw new Error('Dismissing the preview should return focus to the image in the open detail');
}

function verifyCompletionDialog() {
  const item = { taskId: 'task', goalId: 'one', title: 'Review the release' };
  function open(items) {
    flushSync(() =>
      root.render(
        <CompleteItems
          items={items}
          agentName="Hi"
          onClose={() => root.render(null)}
          onConfirm={async () => {
            throw new Error('Cancellation must not complete a task');
          }}
        />,
      ),
    );
    return document.querySelector('dialog[open]');
  }
  const dialog = open([item]);
  const [cancel, confirm] = dialog.querySelectorAll('.completion-actions button');
  if (dialog.offsetWidth > 440 || dialog.offsetHeight > 320)
    throw new Error('A single task should use a compact, content-sized confirmation');
  if (
    document.activeElement !== cancel ||
    confirm.getBoundingClientRect().right < dialog.getBoundingClientRect().right - 50
  )
    throw new Error('Focus Cancel and align the completion actions with the right edge');
  flushSync(() => cancel.click());
  if (dialog.open) throw new Error('Cancel should dismiss the confirmation');
  const batch = open(
    Array.from({ length: 50 }, (_, i) => ({
      ...item,
      taskId: String(i),
      title: item.title.repeat(10),
    })),
  );
  const list = batch.querySelector('.completion-content');
  if (
    list.scrollHeight <= list.clientHeight ||
    batch.querySelector('.completion-actions').getBoundingClientRect().bottom >
      batch.getBoundingClientRect().bottom
  )
    throw new Error('Long task lists should scroll without hiding the completion actions');
}

async function verify() {
  verifyCompletionDialog();
  verifyGoalCreation();
  if (!narrow) await verifyWidePickers();
  verifyConfirmationActions();
  await verifyProgressImages();
  document.body.dataset.verification = 'passed';
}
void verify();

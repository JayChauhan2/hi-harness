# Manage goals and tasks

Keep one outcome, its remaining work and its progress together. For example, **Friday release** is a goal. **Verify the installer checksum** is one task inside it.

When the assistant retries the same task creation call after a lost reply, it gets the existing task and its current revision. For example, retrying the original checksum call after an edit keeps the edit. A new call can still create a separate task with the same title.

## Create a goal or start from an idea

**Goals** opens the first goal in the list. If you have no goals, you can start from an example. To create one yourself, choose **New goal**, enter a name and description, and optionally add tracking rules. Select **Create goal** to open the new goal.

For a starting point, select a prompt in **Ideas**. You can close the preview without sending anything. **Send to Main** submits only the displayed text and keeps any existing draft. If Main is busy, try again after the current request finishes. If delivery is uncertain, check Main before sending again. A connection shortcut opens **Connections**.

## Inspect or add a task

Select a goal in **Goals**. In **Tasks**, open a row to review the details or choose **Add task**. New tasks default to you. To delegate, select the assistant below the title. Set deadlines, reminders and prerequisites there. Add each completion criterion on its own numbered line. When editing prerequisites, select the tasks that must finish first, choose **Apply**, then **Save** the task. Marking a task complete asks for confirmation.

Select the goal title or description to edit it in place, then choose **Save**. If you have made no changes, clicking outside the editor closes it. In **Tracking rules**, use the pencil on a row or select **Add rule** below the list. To change the name, description and multiple rules together, choose **Edit goal** from the goal row’s **…** menu. If another window changed the goal, keep a copy of your draft before reopening it. If the change was saved but delivery is uncertain, check the goal conversation before trying again.

An in-progress assistant task shows its current step below the title. For example, a registration task can show that a template number is waiting for the original notice. Once verified, the assistant updates the same task with the confirmed number.

![The Tasks section shows Add task and an open task named Verify the installer checksum.](../assets/goals/example.png)

_Select a task to review its completion criteria. Choose Add task to track another action._

To work across goals, open **Tasks** in the main navigation. Under **Needs my attention**, scroll through pending confirmations and to-do items in one list. Select a status to jump to its group. Hover over a request or focus it with the keyboard to see the available actions. On touchscreens the actions are visible. Select a row again to close its details.

Open a task in **Goals** or **Tasks** to read its related updates, newest first. Select a title or image to open the full update. For your own to-do items, you can ask the assistant for help and review the draft in the goal conversation before sending it. Choose **Mark complete** when the work is finished. If the work is no longer needed, set the status to **Closed** and save. The task stays on record and can be reopened. To remove it, choose **Edit**, then **Delete** and confirm.

Within a goal, use the actions at the top right to request changes or confirm a proposal. In **Tasks**, these actions stay at the bottom of the detail pane while the list keeps the proposal and next step visible. When an answer is required, enter it at the bottom of the pane. Select a goal name in either pane to open that goal. **Back to tasks** returns to your place in the list.

Select **Request changes** to write feedback, then **Send feedback** to submit it. If a request requires an answer, enter it before choosing either action. Confirming a proposal never sends an unfinished revision draft.

If you confirmed work before a restart, the assistant can pick up the saved decision in the original conversation. For example, one stalled goal no longer holds up all the other goals waiting for their decisions.

## Work in a goal conversation

Select a goal and use **Tasks** to review the work or **Conversation** to read the discussion. Both tabs share the same message box. Sending from **Tasks** opens the conversation for that goal. If you switch goals before sending, return to the original goal to continue its draft.

On a wide screen, select **Goals** again to hide or show the list. Collapse **Progress** to move it into the tab bar. Narrow windows use this tab automatically. Updates are grouped by day. Risk and insight labels appear below the time. Select a task name to open the task, or an update title to read the full report.

Choose **… → Run history** at the top of a goal. **All** includes runs started by the system. Choose **From me** to see only your requests. Expand a run to read the latest reply available in this chat. Choose **Run details** to inspect the execution. Select **Back** or press Esc to return to the tab you were reading.

If you widen the window while reading the **Progress** tab, it stays open. Use **Show progress alongside tasks** to move it back to the right. The full report shows its goal and any related task below the text. Long reports scroll inside the window.

From **Progress** in the main navigation, select a goal or task name to open it in **Goals**. Select the title, summary or thumbnail to open the update. Select an image in the details to enlarge it. Press Escape to return to the details.

To continue a goal conversation, open **Goals**, select the goal and choose **Conversation**. You can switch between the progress sidebar and tab even before the first update is published.

## Give the assistant an update

In the goal conversation, say what changed and what you want recorded. For example: “I verified the checksum against the release record. Mark that task complete and publish an update listing any remaining checks.” Read the task state and the update separately. Completing one task can still leave the goal open.

## Let a goal prepare the next step

For an active message follow-up goal, a new message from a connected source can unblock work you asked the assistant to track. If you were waiting for someone to sign a report before replying, the goal can verify the update, check your earlier request, and save a reply draft with the report link in the goal's updates. It checks that the earlier evidence applies to the current matter and follows your existing reminder preferences. You can review and send the draft yourself.

Before the assistant marks a goal achieved, it checks for open, in-progress and waiting tasks. It must publish an update explaining the outcome after the last goal or task change. Deleting a task also changes the work covered by the report. Retrying the earlier publication returns its original receipt. Publish a fresh update after deletion or when an older report lacks a goal or task revision. A risk report alone cannot close the goal. Review the update against the completion conditions.

## Pause or finish tracking

Open the goal row’s **…** menu. Choose **Pause tracking** if you plan to return. Work already in progress may finish. **End goal** stops tracking without marking the goal achieved. To find a saved update, open **Progress** and filter by goal. See the [illustrated first goal](first-goal.md).

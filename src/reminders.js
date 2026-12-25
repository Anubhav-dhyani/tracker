import { Task } from './models.js';
import { getWhatsAppStatus } from './whatsapp.js';
import { notifyTaskOverdue } from './notify.js';
import { addLog } from './store.js';

// Every few minutes: find pending tasks past their deadline that haven't had a
// reminder in the last 24h, and send one to the assignee (plus an alert to the
// assigner). Repeats every 24h until the task is marked done.
//
// On Render's free plan the server sleeps when nobody visits. Reminders that
// fall due while it sleeps are sent as soon as it wakes up (the check also runs
// at startup), so nothing is lost, only delayed. See README for keeping it awake.

const CHECK_EVERY_MS = Math.max(1, Number(process.env.REMINDER_CHECK_MINUTES || 5)) * 60_000;
const REMIND_EVERY_MS = Math.max(1, Number(process.env.OVERDUE_REMINDER_HOURS || 24)) * 60 * 60_000;
const BATCH_LIMIT = 50;

let running = false;

export async function runOverdueCheck() {
  if (running) return;
  running = true;
  try {
    // No connected WhatsApp number: skip this round, try again next round,
    // and don't mark anything as reminded.
    if (!getWhatsAppStatus().ready) return;

    const now = new Date();
    const cutoff = new Date(now.getTime() - REMIND_EVERY_MS);
    const due = await Task.find({
      status: 'pending',
      deadline: { $lt: now },
      $or: [{ lastReminderAt: null }, { lastReminderAt: { $lte: cutoff } }],
    })
      .sort({ deadline: 1 })
      .limit(BATCH_LIMIT)
      .populate('assignedTo assignedBy');

    for (const task of due) {
      const previous = task.lastReminderAt;
      // Claim the task first so a slow send can't cause a duplicate reminder.
      const claimed = await Task.findOneAndUpdate(
        { _id: task._id, status: 'pending', lastReminderAt: previous },
        { $set: { lastReminderAt: now }, $inc: { reminderCount: 1 } },
        { returnDocument: 'after' }
      );
      if (!claimed) continue;

      const { assigneeResult } = await notifyTaskOverdue(task, task.assignedTo, task.assignedBy);

      // If the send itself failed (WhatsApp disconnected mid-way), undo the
      // claim so the reminder is retried on the next round instead of in 24h.
      if (assigneeResult && !assigneeResult.ok && !assigneeResult.skipped) {
        await Task.updateOne(
          { _id: task._id, lastReminderAt: now },
          { $set: { lastReminderAt: previous }, $inc: { reminderCount: -1 } }
        );
      } else {
        addLog({
          source: 'Reminders',
          event: 'reminder_sent',
          status: 'warn',
          detail: `Overdue: "${task.title}" → ${task.assignedTo?.name || 'unknown'}`,
        });
      }
    }
  } catch (err) {
    console.error('Overdue reminder check failed:', err?.message || err);
  } finally {
    running = false;
  }
}

export function startReminderJob() {
  // First run shortly after startup (gives WhatsApp time to reconnect).
  setTimeout(runOverdueCheck, 45_000).unref();
  setInterval(runOverdueCheck, CHECK_EVERY_MS).unref();
}

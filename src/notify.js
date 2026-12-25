import { User } from './models.js';
import { sendWhatsAppMessage } from './whatsapp.js';
import { addLog } from './store.js';

// Public URL of the site, added to messages so people can tap through.
// RENDER_EXTERNAL_URL is set automatically on Render.
const APP_URL = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
const TIME_ZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

export function formatDateTime(value) {
  return dateFormatter.format(new Date(value));
}

export function formatDuration(ms) {
  const totalMinutes = Math.max(1, Math.round(Math.abs(ms) / 60_000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days} day${days === 1 ? '' : 's'}${hours ? ` ${hours} hr` : ''}`;
  if (hours > 0) return `${hours} hr${minutes ? ` ${minutes} min` : ''}`;
  return `${minutes} min`;
}

const PRIORITY_LABEL = {
  high: '🔴 High',
  medium: '🟡 Medium',
  low: '🟢 Low',
};

// Builds a message from lines and line-groups (arrays); empty groups vanish.
function compose(...parts) {
  return parts.flat().join('\n');
}

function link() {
  return APP_URL ? ['', `Open tracker: ${APP_URL}`] : [];
}

function description(task) {
  const d = String(task.description || '').trim();
  if (!d) return [];
  return [d.length > 300 ? `${d.slice(0, 297)}…` : d];
}

// Sends one WhatsApp message and records the outcome in the activity log.
// Never throws: a WhatsApp problem must not break assigning/completing a task.
async function sendToUser(user, text, event) {
  if (!user) return { ok: false, skipped: true };
  if (!user.phone) {
    addLog({ source: 'WhatsApp', event: 'wa_skipped', status: 'warn', detail: `${user.name} has no phone number (${event})` });
    return { ok: false, skipped: true };
  }
  try {
    const result = await sendWhatsAppMessage({ to: user.phone, text });
    addLog({
      source: 'WhatsApp',
      event: 'wa_sent',
      status: 'ok',
      phone: user.phone,
      senderLabel: result.senderLabel || '',
      detail: `${event} → ${user.name}`,
    });
    return { ok: true };
  } catch (err) {
    addLog({
      source: 'WhatsApp',
      event: 'wa_failed',
      status: 'err',
      phone: user.phone,
      detail: `${event} → ${user.name}: ${err?.message || 'send failed'}`,
    });
    return { ok: false, error: err };
  }
}

// Run a notification without making the HTTP request wait for WhatsApp
// (the Baileys queue adds deliberate 2-8s delays between messages).
export function inBackground(promise) {
  Promise.resolve(promise).catch((err) => console.error('Notification error:', err?.message || err));
}

export async function notifyTaskAssigned(task, assignee, assigner, { reassigned = false } = {}) {
  const text = compose(
    reassigned ? '📋 *Task assigned to you*' : '📋 *New task assigned*',
    '',
    `*${task.title}*`,
    description(task),
    '',
    `Priority: ${PRIORITY_LABEL[task.priority] || task.priority}`,
    `Deadline: ${formatDateTime(task.deadline)}`,
    `Assigned by: ${assigner?.name || 'Admin'}`,
    link()
  );
  return sendToUser(assignee, text, 'task_assigned');
}

export async function notifyTaskCompleted(task, completer, assigner) {
  const late = task.completedAt && task.deadline && task.completedAt > task.deadline;
  const timing = late
    ? `⚠️ Finished ${formatDuration(task.completedAt - task.deadline)} after the deadline`
    : '✔️ Finished on time';

  const text = compose(
    '✅ *Task completed*',
    '',
    `*${task.title}*`,
    `Completed by: ${completer?.name || 'Unknown'}`,
    `Completed at: ${formatDateTime(task.completedAt || new Date())}`,
    `Deadline was: ${formatDateTime(task.deadline)}`,
    timing,
    link()
  );

  // The assigner and every admin get it, each person once. The person who
  // completed the task doesn't need to be told about it.
  const admins = await User.find({ role: { $in: ['admin', 'superadmin'] } });
  const recipients = new Map();
  for (const person of [assigner, ...admins]) {
    if (!person) continue;
    const id = String(person._id);
    if (completer && id === String(completer._id)) continue;
    recipients.set(id, person);
  }

  const results = [];
  for (const person of recipients.values()) {
    results.push(await sendToUser(person, text, 'task_completed'));
  }
  return results;
}

export async function notifyTaskReopened(task, assignee, admin) {
  const text = compose(
    '🔁 *Task reopened*',
    '',
    `*${task.title}*`,
    `Reopened by: ${admin?.name || 'Admin'}`,
    `Deadline: ${formatDateTime(task.deadline)}`,
    '',
    'Please take another look and mark it done again when finished.',
    link()
  );
  return sendToUser(assignee, text, 'task_reopened');
}

export async function notifyTaskOverdue(task, assignee, assigner) {
  const overdueBy = formatDuration(Date.now() - new Date(task.deadline).getTime());

  const toAssignee = compose(
    '⏰ *Task overdue*',
    '',
    `*${task.title}*`,
    `Deadline was: ${formatDateTime(task.deadline)} (${overdueBy} ago)`,
    `Priority: ${PRIORITY_LABEL[task.priority] || task.priority}`,
    '',
    'Please finish it and mark it done in the tracker.',
    link()
  );

  const assigneeResult = await sendToUser(assignee, toAssignee, 'task_overdue');

  let assignerResult = null;
  if (assigner && (!assignee || String(assigner._id) !== String(assignee._id))) {
    const toAssigner = compose(
      '⏰ *Overdue task alert*',
      '',
      `*${task.title}*`,
      `Assigned to: ${assignee?.name || 'Unknown'}`,
      `Deadline was: ${formatDateTime(task.deadline)} (${overdueBy} ago)`,
      link()
    );
    assignerResult = await sendToUser(assigner, toAssigner, 'task_overdue_alert');
  }

  return { assigneeResult, assignerResult };
}

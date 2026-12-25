import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { Priority, Role, Task } from '../types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function isAdminRole(role: Role | undefined): boolean {
  return role === 'admin' || role === 'superadmin';
}

export function isOverdue(task: Task, now = Date.now()): boolean {
  return task.status === 'pending' && Date.parse(task.deadline) < now;
}

export type TaskState = 'pending' | 'overdue' | 'done';

export function taskState(task: Task, now = Date.now()): TaskState {
  if (task.status === 'done') return 'done';
  return isOverdue(task, now) ? 'overdue' : 'pending';
}

const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return dateTimeFormatter.format(new Date(iso));
}

export function formatDuration(ms: number): string {
  const totalMinutes = Math.max(1, Math.round(Math.abs(ms) / 60_000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d${hours ? ` ${hours}h` : ''}`;
  if (hours > 0) return `${hours}h${minutes ? ` ${minutes}m` : ''}`;
  return `${minutes}m`;
}

// "due in 2d 3h" / "overdue by 5h" / "done 3h ago"
export function deadlineHint(task: Task, now = Date.now()): string {
  if (task.status === 'done') {
    if (!task.completedAt) return 'Done';
    const late = Date.parse(task.completedAt) > Date.parse(task.deadline);
    return late ? 'Done late' : 'Done on time';
  }
  const diff = Date.parse(task.deadline) - now;
  return diff >= 0 ? `Due in ${formatDuration(diff)}` : `Overdue by ${formatDuration(diff)}`;
}

// Value for <input type="datetime-local"> in the browser's local time zone.
export function toLocalInputValue(iso: string | Date): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString('en-IN');
}

export function formatPhone(phone: string | null | undefined): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return 'No WhatsApp number';
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
}

export const PRIORITY_META: Record<Priority, { label: string; cls: string; rank: number }> = {
  high: { label: 'High', cls: 'border-red-200 bg-red-50 text-red-700', rank: 0 },
  medium: { label: 'Medium', cls: 'border-amber-200 bg-amber-50 text-amber-800', rank: 1 },
  low: { label: 'Low', cls: 'border-zinc-200 bg-zinc-50 text-zinc-600', rank: 2 },
};

export const STATE_META: Record<TaskState, { label: string; cls: string }> = {
  pending: { label: 'Pending', cls: 'border-sky-200 bg-sky-50 text-sky-700' },
  overdue: { label: 'Overdue', cls: 'border-red-200 bg-red-50 text-red-700' },
  done: { label: 'Done', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
};

export const ROLE_META: Record<Role, { label: string; cls: string }> = {
  superadmin: { label: 'Super Admin', cls: 'border-violet-200 bg-violet-50 text-violet-700' },
  admin: { label: 'Admin', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  user: { label: 'User', cls: 'border-zinc-200 bg-zinc-50 text-zinc-600' },
};

export const EVENT_META: Record<string, { label: string; tone: 'ok' | 'warn' | 'err' | 'neutral' }> = {
  login: { label: 'Login', tone: 'ok' },
  login_failed: { label: 'Bad Login', tone: 'err' },
  password_changed: { label: 'Password', tone: 'neutral' },
  user_created: { label: 'User Added', tone: 'ok' },
  user_updated: { label: 'User Edited', tone: 'neutral' },
  user_deleted: { label: 'User Removed', tone: 'warn' },
  task_created: { label: 'Assigned', tone: 'ok' },
  task_updated: { label: 'Edited', tone: 'neutral' },
  task_completed: { label: 'Completed', tone: 'ok' },
  task_reopened: { label: 'Reopened', tone: 'warn' },
  task_deleted: { label: 'Deleted', tone: 'warn' },
  reminder_sent: { label: 'Reminder', tone: 'warn' },
  wa_sent: { label: 'WA Sent', tone: 'ok' },
  wa_failed: { label: 'WA Failed', tone: 'err' },
  wa_skipped: { label: 'WA Skipped', tone: 'warn' },
  settings_updated: { label: 'Settings', tone: 'neutral' },
  pairing_requested: { label: 'Pairing Code', tone: 'neutral' },
  sender_paused: { label: 'Paused', tone: 'warn' },
  sender_resumed: { label: 'Resumed', tone: 'ok' },
  sender_banned: { label: 'Banned', tone: 'err' },
  sender_failover: { label: 'Failover', tone: 'warn' },
  disconnected: { label: 'Disconnected', tone: 'warn' },
};

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    } catch {
      return false;
    }
  }
}

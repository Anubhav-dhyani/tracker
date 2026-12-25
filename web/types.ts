export type Role = 'superadmin' | 'admin' | 'user';
export type Priority = 'low' | 'medium' | 'high';
export type TaskStatus = 'pending' | 'done';

export type ViewId = 'dashboard' | 'my' | 'all' | 'team' | 'whatsapp' | 'account';

export interface UserRef {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface AppUser extends UserRef {
  phone: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  pendingTasks?: number;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  deadline: string;
  status: TaskStatus;
  // null when the referenced account has been deleted
  assignedTo: UserRef | null;
  assignedBy: UserRef | null;
  completedBy: UserRef | null;
  completedAt: string | null;
  reopenedAt: string | null;
  lastReminderAt: string | null;
  reminderCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskPayload {
  title: string;
  description: string;
  priority: Priority;
  deadline: string; // ISO
  assignedTo: string; // user id
}

export interface UserPayload {
  name: string;
  email: string;
  phone: string;
  role: 'admin' | 'user';
  password?: string;
}

export type SenderState =
  | 'active'
  | 'cooldown'
  | 'paused'
  | 'connecting'
  | 'awaiting_code'
  | 'disconnected'
  | 'banned';

export interface SenderInfo {
  id: string;
  label: string;
  phone: string | null;
  status: SenderState;
  paused: boolean;
  ready: boolean;
  hasSession: boolean;
  pairingCode: string | null;
  pairingPhone: string | null;
  cooldownUntil: string | null;
  lastError: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  hourCount: number;
  dayCount: number;
  totalSent: number;
  totalFailed: number;
  maxPerHour: number;
  dailyCap: number;
}

export interface SenderPoolSnapshot {
  provider: 'baileys' | 'dev';
  ready: boolean;
  activeCount: number;
  cooldownCount: number;
  bannedCount: number;
  totalCount: number;
  rotationMode: string;
  senders: SenderInfo[];
}

export interface WhatsAppStatus {
  provider: 'baileys' | 'dev';
  status: string;
  ready: boolean;
  activeCount: number;
  totalCount: number;
  cooldownCount: number;
  bannedCount: number;
  rotationMode: string;
}

export interface SenderSettings {
  minDelayMs: number;
  maxDelayMs: number;
  maxPerHour: number;
  dailyCap: number;
}

export interface ActivityLog {
  id: string;
  ts: string;
  source: string;
  event: string;
  status: 'ok' | 'warn' | 'err';
  phone: string;
  senderLabel?: string;
  detail: string;
}

import crypto from 'node:crypto';
import { Activity, GatewayState } from './models.js';

// The WhatsApp sender pool is read on every send, so it lives in memory and is
// written through to MongoDB (debounced). Free hosts like Render have no disk,
// so nothing here touches the filesystem.

export function getDefaultSettings() {
  return {
    minDelayMs: Math.max(500, Number(process.env.BAILEYS_MIN_DELAY_MS || 2500)),
    maxDelayMs: Math.max(1000, Number(process.env.BAILEYS_MAX_DELAY_MS || 7500)),
    maxPerHour: Math.max(1, Number(process.env.BAILEYS_MAX_PER_HOUR || 30)),
    dailyCap: Math.max(1, Number(process.env.BAILEYS_DAILY_CAP || 150)),
  };
}

function getHourKey(date = new Date()) {
  return date.toISOString().slice(0, 13); // YYYY-MM-DDTHH
}

function getDayKey(date = new Date()) {
  return date.toISOString().slice(0, 10); // YYYY-MM-DD
}

function createEmptyCounters() {
  const now = new Date();
  return {
    hourKey: getHourKey(now),
    hourCount: 0,
    dayKey: getDayKey(now),
    dayCount: 0,
    totalSent: 0,
    totalFailed: 0,
  };
}

let state = {
  senders: [],
  rotationState: { lastSenderId: null },
  settings: getDefaultSettings(),
};

let saveTimer = null;
let savePromise = Promise.resolve();

function pickSettings(raw = {}) {
  const defaults = getDefaultSettings();
  return {
    minDelayMs: Number.isFinite(raw.minDelayMs) ? raw.minDelayMs : defaults.minDelayMs,
    maxDelayMs: Number.isFinite(raw.maxDelayMs) ? raw.maxDelayMs : defaults.maxDelayMs,
    maxPerHour: Number.isFinite(raw.maxPerHour) ? raw.maxPerHour : defaults.maxPerHour,
    dailyCap: Number.isFinite(raw.dailyCap) ? raw.dailyCap : defaults.dailyCap,
  };
}

export async function initStore() {
  const doc = await GatewayState.findById('gateway').lean();
  if (doc) {
    state = {
      senders: Array.isArray(doc.senders) ? doc.senders : [],
      rotationState: { lastSenderId: doc.rotationState?.lastSenderId || null },
      settings: pickSettings(doc.settings || {}),
    };
  } else {
    await GatewayState.create({ _id: 'gateway', ...state });
  }
}

async function persistNow() {
  const snapshot = JSON.parse(JSON.stringify(state));
  await GatewayState.updateOne(
    { _id: 'gateway' },
    { $set: { senders: snapshot.senders, rotationState: snapshot.rotationState, settings: snapshot.settings } },
    { upsert: true }
  );
}

function saveDb() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    savePromise = savePromise
      .then(persistNow)
      .catch((err) => console.error('Failed to persist WhatsApp gateway state:', err?.message || err));
  }, 300);
}

export async function flushStore() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    savePromise = savePromise.then(persistNow).catch(() => {});
  }
  await savePromise;
}

function normalizeSenderCounters(sender) {
  const now = new Date();
  const hKey = getHourKey(now);
  const dKey = getDayKey(now);
  const c = sender.counters || createEmptyCounters();
  let changed = false;

  if (c.hourKey !== hKey) {
    c.hourKey = hKey;
    c.hourCount = 0;
    changed = true;
  }
  if (c.dayKey !== dKey) {
    c.dayKey = dKey;
    c.dayCount = 0;
    changed = true;
  }
  sender.counters = c;

  // Release cooldown automatically if its timer has elapsed
  if (sender.status === 'cooldown' && sender.cooldownUntil && Date.now() >= Date.parse(sender.cooldownUntil)) {
    sender.cooldownUntil = null;
    if (!sender.paused) {
      sender.status = 'disconnected';
    }
    changed = true;
  }
  return changed;
}

// ---------- Helpers ----------
export function normalizePhone(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length <= 4) return '••••';
  const last4 = digits.slice(-4);
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ••••••${last4}`;
  }
  return `+${digits.slice(0, Math.min(2, digits.length - 4))} ••••••${last4}`;
}

// ---------- Settings ----------
export function getSettings() {
  return { ...state.settings };
}

export function updateSettings(input = {}) {
  const next = { ...state.settings };

  if (input.minDelayMs !== undefined) {
    const val = Number(input.minDelayMs);
    if (Number.isFinite(val)) next.minDelayMs = Math.min(Math.max(Math.round(val), 0), 30_000);
  }
  if (input.maxDelayMs !== undefined) {
    const val = Number(input.maxDelayMs);
    if (Number.isFinite(val)) next.maxDelayMs = Math.min(Math.max(Math.round(val), next.minDelayMs), 60_000);
  }
  if (next.maxDelayMs < next.minDelayMs) {
    next.maxDelayMs = next.minDelayMs;
  }
  if (input.maxPerHour !== undefined) {
    const val = Number(input.maxPerHour);
    if (Number.isFinite(val)) next.maxPerHour = Math.min(Math.max(Math.round(val), 1), 1000);
  }
  if (input.dailyCap !== undefined) {
    const val = Number(input.dailyCap);
    if (Number.isFinite(val)) next.dailyCap = Math.min(Math.max(Math.round(val), 1), 5000);
  }

  state.settings = next;
  saveDb();
  return getSettings();
}

// ---------- Multi-Sender Pool ----------
export function sanitizeSender(sender) {
  normalizeSenderCounters(sender);
  const c = sender.counters || createEmptyCounters();
  return {
    id: sender.id,
    label: sender.label,
    phone: sender.phone || null,
    status: sender.paused ? 'paused' : sender.status,
    paused: Boolean(sender.paused),
    cooldownUntil: sender.cooldownUntil || null,
    lastError: sender.lastError || null,
    lastUsedAt: sender.lastUsedAt || null,
    createdAt: sender.createdAt,
    hourCount: c.hourCount || 0,
    dayCount: c.dayCount || 0,
    totalSent: c.totalSent || 0,
    totalFailed: c.totalFailed || 0,
  };
}

export function listRawSenders() {
  let dirty = false;
  for (const s of state.senders) {
    if (normalizeSenderCounters(s)) dirty = true;
  }
  if (dirty) saveDb();
  return state.senders;
}

export function listSenders() {
  return listRawSenders().map(sanitizeSender);
}

export function getSenderById(id) {
  const s = state.senders.find((x) => x.id === id) || null;
  if (s && normalizeSenderCounters(s)) saveDb();
  return s;
}

export function createSenderRecord({ label, phone = null }) {
  const cleanLabel = String(label || '').trim().slice(0, 40) || `Sender ${state.senders.length + 1}`;
  const id = `sender_${crypto.randomBytes(6).toString('hex')}`;
  const sender = {
    id,
    label: cleanLabel,
    phone,
    jid: null,
    status: 'disconnected',
    paused: false,
    cooldownUntil: null,
    lastError: null,
    lastUsedAt: null,
    createdAt: new Date().toISOString(),
    counters: createEmptyCounters(),
  };
  state.senders.push(sender);
  saveDb();
  return sender;
}

export function updateSenderRecord(id, patch = {}) {
  const sender = getSenderById(id);
  if (!sender) return null;
  if (patch.label !== undefined) {
    const label = String(patch.label).trim().slice(0, 40);
    if (label) sender.label = label;
  }
  if (patch.phone !== undefined) sender.phone = patch.phone;
  if (patch.jid !== undefined) sender.jid = patch.jid;
  if (patch.status !== undefined) sender.status = patch.status;
  if (typeof patch.paused === 'boolean') {
    sender.paused = patch.paused;
    if (!patch.paused && sender.status === 'paused') {
      sender.status = 'disconnected';
    }
  }
  if (patch.cooldownUntil !== undefined) sender.cooldownUntil = patch.cooldownUntil;
  if (patch.lastError !== undefined) sender.lastError = patch.lastError;
  if (patch.lastUsedAt !== undefined) sender.lastUsedAt = patch.lastUsedAt;
  saveDb();
  return sender;
}

export function recordSenderSendSuccess(id) {
  const sender = getSenderById(id);
  if (!sender) return;
  normalizeSenderCounters(sender);
  sender.counters.hourCount += 1;
  sender.counters.dayCount += 1;
  sender.counters.totalSent += 1;
  sender.lastUsedAt = new Date().toISOString();
  sender.lastError = null;
  state.rotationState.lastSenderId = id;

  const { maxPerHour, dailyCap } = state.settings;
  if (sender.counters.dayCount >= dailyCap) {
    const tomorrow = new Date();
    tomorrow.setUTCHours(24, 0, 0, 0);
    sender.status = 'cooldown';
    sender.cooldownUntil = tomorrow.toISOString();
    sender.lastError = `Daily cap reached (${dailyCap}/${dailyCap})`;
  } else if (sender.counters.hourCount >= maxPerHour) {
    const nextHour = new Date();
    nextHour.setUTCHours(nextHour.getUTCHours() + 1, 0, 0, 0);
    sender.status = 'cooldown';
    sender.cooldownUntil = nextHour.toISOString();
    sender.lastError = `Hourly cap reached (${maxPerHour}/${maxPerHour})`;
  }
  saveDb();
}

export function recordSenderSendFailure(id, reason, { markStatus = null, cooldownMinutes = 0 } = {}) {
  const sender = getSenderById(id);
  if (!sender) return;
  normalizeSenderCounters(sender);
  sender.counters.totalFailed += 1;
  sender.lastError = String(reason || 'Send failed').slice(0, 180);
  if (markStatus) {
    sender.status = markStatus;
  }
  if (cooldownMinutes > 0) {
    sender.status = 'cooldown';
    sender.cooldownUntil = new Date(Date.now() + cooldownMinutes * 60_000).toISOString();
  }
  saveDb();
}

export function deleteSenderRecord(id) {
  const idx = state.senders.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  const [removed] = state.senders.splice(idx, 1);
  if (state.rotationState.lastSenderId === id) {
    state.rotationState.lastSenderId = null;
  }
  saveDb();
  return removed;
}

export function getLastUsedSenderId() {
  return state.rotationState?.lastSenderId || null;
}

// ---------- Activity log ----------
// Fire-and-forget: logging must never break a request or a WhatsApp send.
export function addLog({ source = 'System', event, status = 'ok', phone = '', detail = '', senderLabel = '' }) {
  Activity.create({
    source: String(source || 'System').slice(0, 40),
    event: String(event || 'event').slice(0, 40),
    status: ['ok', 'warn', 'err'].includes(status) ? status : 'ok',
    phone: phone ? maskPhone(phone) : '',
    senderLabel: String(senderLabel || '').slice(0, 40),
    detail: String(detail || '').slice(0, 200),
  }).catch((err) => console.error('Failed to write activity log:', err?.message || err));
}

export async function listLogs(limit = 50) {
  const rows = await Activity.find().sort({ ts: -1 }).limit(limit);
  return rows.map((r) => r.toJSON());
}

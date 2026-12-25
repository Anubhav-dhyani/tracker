import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDatabase, isDatabaseReady } from './db.js';
import { User, Task, ASSIGNABLE_ROLES, PRIORITIES } from './models.js';
import {
  MIN_PASSWORD_LENGTH,
  hashPassword,
  checkPassword,
  burnPasswordCheck,
  signSessionToken,
  revokeSessionToken,
  extractSessionToken,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireAdmin,
  isAdminRole,
  checkLoginLockout,
  recordFailedLogin,
  clearFailedLogins,
  normalizeClientIp,
  corsMiddleware,
  securityHeadersMiddleware,
  syncSuperAdminFromEnv,
} from './auth.js';
import { initStore, flushStore, addLog, listLogs, getSettings, updateSettings, normalizePhone } from './store.js';
import {
  initWhatsApp,
  getWhatsAppStatus,
  getSenderPoolSnapshot,
  addAndPairSender,
  pairExistingSender,
  toggleSenderPause,
  updateSenderLabel,
  removeSender,
} from './whatsapp.js';
import {
  inBackground,
  notifyTaskAssigned,
  notifyTaskCompleted,
  notifyTaskReopened,
} from './notify.js';
import { startReminderJob } from './reminders.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const PORT = Number(process.env.PORT || 3000);

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use(corsMiddleware);
app.use(express.json({ limit: '64kb' }));
app.use(express.static(DIST_DIR));

// Express 4 doesn't catch rejected promises from async handlers.
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// WhatsApp/pairing errors carry useful messages (e.g. "Timed out waiting for
// pairing"), so surface them instead of a generic "Server error".
const ahWhatsApp = (fn) =>
  ah(async (req, res, next) => {
    try {
      await fn(req, res, next);
    } catch (err) {
      if (!err.status) err.status = 502;
      throw err;
    }
  });

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// ---------- Input helpers (always coerce: never pass raw JSON values into queries) ----------
function str(value, max) {
  if (value === null || value === undefined || typeof value === 'object') return '';
  return String(value).trim().slice(0, max);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseEmail(value) {
  const email = str(value, 120).toLowerCase();
  if (!EMAIL_RE.test(email)) throw httpError(400, 'Enter a valid email address.');
  return email;
}

function parsePhone(value) {
  const raw = str(value, 20);
  if (!raw) return '';
  const phone = normalizePhone(raw);
  if (phone.length < 11 || phone.length > 15) {
    throw httpError(400, 'Enter a WhatsApp number with country code, e.g. 919876543210 (or a 10-digit Indian number).');
  }
  return phone;
}

function parsePassword(value) {
  if (typeof value !== 'string' || value.length < MIN_PASSWORD_LENGTH) {
    throw httpError(400, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (value.length > 128) throw httpError(400, 'Password is too long (max 128 characters).');
  return value;
}

function parseName(value) {
  const name = str(value, 60);
  if (name.length < 2) throw httpError(400, 'Name must be at least 2 characters.');
  return name;
}

function parseObjectId(value, label = 'id') {
  const id = str(value, 40);
  if (!mongoose.isValidObjectId(id)) throw httpError(400, `Invalid ${label}.`);
  return id;
}

function parseDeadline(value) {
  const d = new Date(str(value, 40));
  if (Number.isNaN(d.getTime())) throw httpError(400, 'Enter a valid deadline date and time.');
  return d;
}

async function loadAssignee(id) {
  const user = await User.findById(parseObjectId(id, 'assignee'));
  if (!user || !ASSIGNABLE_ROLES.includes(user.role)) {
    throw httpError(400, 'Tasks can only be assigned to an admin or a user.');
  }
  return user;
}

const USER_FIELDS = 'name email role';

function populateTask(query) {
  return query
    .populate('assignedTo', USER_FIELDS)
    .populate('assignedBy', USER_FIELDS)
    .populate('completedBy', USER_FIELDS);
}

// ---------- Rate limiters ----------
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many login attempts. Please wait 15 minutes.' },
});

const pairingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many pairing requests. Wait a moment and try again.' },
});

const writeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many requests. Slow down a little.' },
});

// ---------- Health (used by Render and uptime pingers) ----------
function healthHandler(_req, res) {
  const wa = getWhatsAppStatus();
  res.json({
    ok: true,
    service: 'wa-task-tracker',
    database: isDatabaseReady() ? 'connected' : 'disconnected',
    whatsappReady: wa.ready,
    activeSenders: wa.activeCount,
  });
}
app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

// ---------- Auth ----------
app.post(
  '/api/auth/login',
  loginLimiter,
  ah(async (req, res) => {
    const email = str(req.body?.email, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) {
      return res.status(400).json({ ok: false, error: 'Enter your email and password.' });
    }

    const clientIp = normalizeClientIp(req.ip || req.socket?.remoteAddress);
    const lockKey = `${clientIp}|${email}`;
    const lock = checkLoginLockout(lockKey);
    if (lock.locked) {
      return res.status(429).json({
        ok: false,
        error: `Too many failed attempts. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} min.`,
        retryAfter: lock.retryAfterSeconds,
      });
    }

    const user = await User.findOne({ email });
    const valid = user ? await checkPassword(password, user.passwordHash) : (await burnPasswordCheck(password), false);
    if (!valid) {
      recordFailedLogin(lockKey);
      addLog({ source: 'Auth', event: 'login_failed', status: 'err', detail: `Failed login for ${email} from ${clientIp}` });
      return res.status(401).json({ ok: false, error: 'Wrong email or password.' });
    }

    clearFailedLogins(lockKey);
    user.lastLoginAt = new Date();
    await user.save();
    const session = signSessionToken(user);
    setSessionCookie(res, session.token, session.maxAgeMs);
    addLog({ source: 'Auth', event: 'login', status: 'ok', detail: `${user.name} signed in` });
    return res.json({ ok: true, user: user.toJSON() });
  })
);

app.post('/api/auth/logout', (req, res) => {
  const token = extractSessionToken(req);
  if (token) revokeSessionToken(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get(
  '/api/auth/me',
  requireAuth,
  ah(async (req, res) => {
    res.json({ ok: true, user: req.user.toJSON() });
  })
);

app.post(
  '/api/auth/change-password',
  requireAuth,
  writeLimiter,
  ah(async (req, res) => {
    if (req.user.role === 'superadmin') {
      throw httpError(400, 'The super admin password is set in .env (SUPERADMIN_PASSWORD).');
    }
    const current = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    if (!(await checkPassword(current, req.user.passwordHash))) {
      throw httpError(400, 'Current password is wrong.');
    }
    const next = parsePassword(req.body?.newPassword);
    req.user.passwordHash = await hashPassword(next);
    req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
    await req.user.save();

    // Old sessions are now invalid; give this browser a fresh one.
    const session = signSessionToken(req.user);
    setSessionCookie(res, session.token, session.maxAgeMs);
    addLog({ source: 'Auth', event: 'password_changed', status: 'ok', detail: `${req.user.name} changed their password` });
    res.json({ ok: true });
  })
);

// ---------- Team (admins manage admins + users) ----------
app.get(
  '/api/users',
  requireAuth,
  requireAdmin,
  ah(async (_req, res) => {
    const [users, pendingCounts] = await Promise.all([
      User.find().sort({ createdAt: 1 }),
      Task.aggregate([{ $match: { status: 'pending' } }, { $group: { _id: '$assignedTo', count: { $sum: 1 } } }]),
    ]);
    const pendingByUser = new Map(pendingCounts.map((p) => [String(p._id), p.count]));
    const roleOrder = { superadmin: 0, admin: 1, user: 2 };
    const list = users
      .map((u) => ({ ...u.toJSON(), pendingTasks: pendingByUser.get(String(u._id)) || 0 }))
      .sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || a.name.localeCompare(b.name));
    res.json({ ok: true, users: list });
  })
);

app.post(
  '/api/users',
  requireAuth,
  requireAdmin,
  writeLimiter,
  ah(async (req, res) => {
    const role = str(req.body?.role, 10);
    if (!ASSIGNABLE_ROLES.includes(role)) throw httpError(400, 'Role must be "admin" or "user".');

    const user = await User.create({
      name: parseName(req.body?.name),
      email: parseEmail(req.body?.email),
      phone: parsePhone(req.body?.phone),
      role,
      passwordHash: await hashPassword(parsePassword(req.body?.password)),
      createdBy: req.user._id,
    });
    addLog({ source: 'Team', event: 'user_created', status: 'ok', detail: `${req.user.name} added ${user.name} (${role})` });
    res.status(201).json({ ok: true, user: user.toJSON() });
  })
);

app.patch(
  '/api/users/:id',
  requireAuth,
  requireAdmin,
  writeLimiter,
  ah(async (req, res) => {
    const target = await User.findById(parseObjectId(req.params.id, 'user id'));
    if (!target) throw httpError(404, 'User not found.');
    if (target.role === 'superadmin') {
      throw httpError(403, 'The super admin is managed from .env and cannot be edited here.');
    }

    const body = req.body || {};
    if (body.name !== undefined) target.name = parseName(body.name);
    if (body.email !== undefined) target.email = parseEmail(body.email);
    if (body.phone !== undefined) target.phone = parsePhone(body.phone);
    if (body.role !== undefined) {
      const role = str(body.role, 10);
      if (!ASSIGNABLE_ROLES.includes(role)) throw httpError(400, 'Role must be "admin" or "user".');
      if (String(target._id) === String(req.user._id) && role !== target.role) {
        throw httpError(400, "You can't change your own role.");
      }
      target.role = role;
    }
    if (body.password !== undefined && body.password !== '') {
      target.passwordHash = await hashPassword(parsePassword(body.password));
      target.tokenVersion = (target.tokenVersion || 0) + 1; // signs them out everywhere
    }
    await target.save();
    addLog({ source: 'Team', event: 'user_updated', status: 'ok', detail: `${req.user.name} updated ${target.name}` });
    res.json({ ok: true, user: target.toJSON() });
  })
);

app.delete(
  '/api/users/:id',
  requireAuth,
  requireAdmin,
  writeLimiter,
  ah(async (req, res) => {
    const target = await User.findById(parseObjectId(req.params.id, 'user id'));
    if (!target) throw httpError(404, 'User not found.');
    if (target.role === 'superadmin') throw httpError(403, 'The super admin cannot be deleted.');
    if (String(target._id) === String(req.user._id)) throw httpError(400, "You can't delete your own account.");

    const pending = await Task.countDocuments({ assignedTo: target._id, status: 'pending' });
    if (pending > 0) {
      throw httpError(409, `${target.name} still has ${pending} pending task(s). Reassign or delete them first.`);
    }
    await target.deleteOne();
    addLog({ source: 'Team', event: 'user_deleted', status: 'warn', detail: `${req.user.name} removed ${target.name}` });
    res.json({ ok: true });
  })
);

// ---------- Tasks ----------
app.get(
  '/api/tasks',
  requireAuth,
  ah(async (req, res) => {
    const scope = str(req.query.scope, 10) === 'all' ? 'all' : 'mine';
    if (scope === 'all' && !isAdminRole(req.user.role)) {
      throw httpError(403, 'Only admins can see all tasks.');
    }
    const filter = scope === 'mine' ? { assignedTo: req.user._id } : {};
    const tasks = await populateTask(Task.find(filter)).limit(1000);

    // Pending first (closest deadline first), then done (most recent first).
    const list = tasks
      .map((t) => t.toJSON())
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
        if (a.status === 'pending') return new Date(a.deadline) - new Date(b.deadline);
        return new Date(b.completedAt || 0) - new Date(a.completedAt || 0);
      });
    res.json({ ok: true, scope, tasks: list });
  })
);

app.post(
  '/api/tasks',
  requireAuth,
  requireAdmin,
  writeLimiter,
  ah(async (req, res) => {
    const body = req.body || {};
    const title = str(body.title, 120);
    if (title.length < 2) throw httpError(400, 'Title must be at least 2 characters.');
    const priority = PRIORITIES.includes(body.priority) ? body.priority : 'medium';
    const assignee = await loadAssignee(body.assignedTo);

    const created = await Task.create({
      title,
      description: str(body.description, 2000),
      priority,
      deadline: parseDeadline(body.deadline),
      assignedTo: assignee._id,
      assignedBy: req.user._id,
    });
    addLog({ source: 'Tasks', event: 'task_created', status: 'ok', detail: `"${title}" → ${assignee.name}` });
    inBackground(notifyTaskAssigned(created, assignee, req.user));

    const task = await populateTask(Task.findById(created._id));
    res.status(201).json({ ok: true, task: task.toJSON() });
  })
);

app.patch(
  '/api/tasks/:id',
  requireAuth,
  requireAdmin,
  writeLimiter,
  ah(async (req, res) => {
    const task = await Task.findById(parseObjectId(req.params.id, 'task id'));
    if (!task) throw httpError(404, 'Task not found.');
    const body = req.body || {};

    if (body.title !== undefined) {
      const title = str(body.title, 120);
      if (title.length < 2) throw httpError(400, 'Title must be at least 2 characters.');
      task.title = title;
    }
    if (body.description !== undefined) task.description = str(body.description, 2000);
    if (body.priority !== undefined) {
      if (!PRIORITIES.includes(body.priority)) throw httpError(400, 'Priority must be low, medium or high.');
      task.priority = body.priority;
    }
    if (body.deadline !== undefined) {
      const deadline = parseDeadline(body.deadline);
      if (deadline.getTime() !== task.deadline.getTime()) {
        task.deadline = deadline;
        // New deadline: overdue reminders start again from scratch.
        task.lastReminderAt = null;
        task.reminderCount = 0;
      }
    }

    let newAssignee = null;
    if (body.assignedTo !== undefined && String(body.assignedTo) !== String(task.assignedTo)) {
      newAssignee = await loadAssignee(body.assignedTo);
      task.assignedTo = newAssignee._id;
      task.lastReminderAt = null;
      task.reminderCount = 0;
    }

    await task.save();
    addLog({ source: 'Tasks', event: 'task_updated', status: 'ok', detail: `${req.user.name} edited "${task.title}"` });
    if (newAssignee && task.status === 'pending') {
      inBackground(notifyTaskAssigned(task, newAssignee, req.user, { reassigned: true }));
    }

    const fresh = await populateTask(Task.findById(task._id));
    res.json({ ok: true, task: fresh.toJSON() });
  })
);

app.post(
  '/api/tasks/:id/complete',
  requireAuth,
  writeLimiter,
  ah(async (req, res) => {
    const id = parseObjectId(req.params.id, 'task id');
    // Atomic: only the assignee, only while still pending (prevents double notifications).
    const task = await Task.findOneAndUpdate(
      { _id: id, assignedTo: req.user._id, status: 'pending' },
      { $set: { status: 'done', completedAt: new Date(), completedBy: req.user._id } },
      { returnDocument: 'after' }
    );
    if (!task) {
      const exists = await Task.findById(id);
      if (!exists) throw httpError(404, 'Task not found.');
      if (String(exists.assignedTo) !== String(req.user._id)) {
        throw httpError(403, 'Only the person this task is assigned to can mark it done.');
      }
      throw httpError(409, 'This task is already done.');
    }

    addLog({ source: 'Tasks', event: 'task_completed', status: 'ok', detail: `${req.user.name} finished "${task.title}"` });
    const assigner = await User.findById(task.assignedBy);
    inBackground(notifyTaskCompleted(task, req.user, assigner));

    const fresh = await populateTask(Task.findById(task._id));
    res.json({ ok: true, task: fresh.toJSON() });
  })
);

app.post(
  '/api/tasks/:id/reopen',
  requireAuth,
  requireAdmin,
  writeLimiter,
  ah(async (req, res) => {
    const id = parseObjectId(req.params.id, 'task id');
    const task = await Task.findOneAndUpdate(
      { _id: id, status: 'done' },
      {
        $set: {
          status: 'pending',
          completedAt: null,
          completedBy: null,
          reopenedAt: new Date(),
          lastReminderAt: null,
          reminderCount: 0,
        },
      },
      { returnDocument: 'after' }
    );
    if (!task) {
      const exists = await Task.findById(id);
      if (!exists) throw httpError(404, 'Task not found.');
      throw httpError(409, 'This task is not done, so it cannot be reopened.');
    }

    addLog({ source: 'Tasks', event: 'task_reopened', status: 'warn', detail: `${req.user.name} reopened "${task.title}"` });
    const assignee = await User.findById(task.assignedTo);
    inBackground(notifyTaskReopened(task, assignee, req.user));

    const fresh = await populateTask(Task.findById(task._id));
    res.json({ ok: true, task: fresh.toJSON() });
  })
);

app.delete(
  '/api/tasks/:id',
  requireAuth,
  requireAdmin,
  writeLimiter,
  ah(async (req, res) => {
    const task = await Task.findByIdAndDelete(parseObjectId(req.params.id, 'task id'));
    if (!task) throw httpError(404, 'Task not found.');
    addLog({ source: 'Tasks', event: 'task_deleted', status: 'warn', detail: `${req.user.name} deleted "${task.title}"` });
    res.json({ ok: true });
  })
);

// ---------- WhatsApp sender (every admin) ----------
app.get(
  '/api/whatsapp',
  requireAuth,
  requireAdmin,
  (_req, res) => {
    res.json({ ok: true, pool: getSenderPoolSnapshot(), whatsapp: getWhatsAppStatus(), settings: getSettings() });
  }
);

app.post(
  '/api/whatsapp/senders',
  requireAuth,
  requireAdmin,
  pairingLimiter,
  ahWhatsApp(async (req, res) => {
    const result = await addAndPairSender({ label: str(req.body?.label, 40), phone: str(req.body?.phone, 20) });
    res.status(201).json({ ok: true, ...result, whatsapp: getWhatsAppStatus() });
  })
);

app.post(
  '/api/whatsapp/senders/:id/pair',
  requireAuth,
  requireAdmin,
  pairingLimiter,
  ahWhatsApp(async (req, res) => {
    const result = await pairExistingSender(str(req.params.id, 40), str(req.body?.phone, 20));
    res.json({ ok: true, ...result, whatsapp: getWhatsAppStatus() });
  })
);

app.patch(
  '/api/whatsapp/senders/:id',
  requireAuth,
  requireAdmin,
  ahWhatsApp(async (req, res) => {
    const id = str(req.params.id, 40);
    let pool = null;
    if (typeof req.body?.paused === 'boolean') pool = await toggleSenderPause(id, req.body.paused);
    if (req.body?.label !== undefined) pool = await updateSenderLabel(id, str(req.body.label, 40));
    res.json({ ok: true, pool: pool || getSenderPoolSnapshot(), whatsapp: getWhatsAppStatus() });
  })
);

app.delete(
  '/api/whatsapp/senders/:id',
  requireAuth,
  requireAdmin,
  ahWhatsApp(async (req, res) => {
    const pool = await removeSender(str(req.params.id, 40));
    res.json({ ok: true, pool, whatsapp: getWhatsAppStatus() });
  })
);

app.patch('/api/whatsapp/settings', requireAuth, requireAdmin, (req, res) => {
  const settings = updateSettings(req.body || {});
  addLog({ source: 'WhatsApp', event: 'settings_updated', status: 'ok', detail: `${req.user.name} changed anti-ban settings` });
  res.json({ ok: true, settings });
});

// ---------- Activity ----------
app.get(
  '/api/activity',
  requireAuth,
  requireAdmin,
  ah(async (_req, res) => {
    res.json({ ok: true, logs: await listLogs(60) });
  })
);

app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, error: 'API route not found.' });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(DIST_DIR, 'index.html'), (err) => {
    if (err) res.status(404).send('Frontend not built. Run "npm run build" first.');
  });
});

// ---------- Error handler ----------
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, error: 'Invalid JSON body.' });
  }
  if (err?.code === 11000) {
    return res.status(409).json({ ok: false, error: 'That email is already used by another account.' });
  }
  if (err?.name === 'ValidationError' || err?.name === 'CastError') {
    return res.status(400).json({ ok: false, error: err.message });
  }
  const status = Number(err?.status) || 500;
  if (status >= 500) console.error(err);
  return res.status(status).json({ ok: false, error: status >= 500 && !err?.status ? 'Server error.' : err.message });
});

// ---------- Startup ----------
async function main() {
  await connectDatabase();
  await initStore();
  await syncSuperAdminFromEnv();

  const server = app.listen(PORT, () => {
    console.log(`Task tracker running on port ${PORT} (env: ${process.env.NODE_ENV || 'development'})`);
    initWhatsApp().catch((err) => console.error('WhatsApp startup failed:', err));
    startReminderJob();
  });

  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down…`);
    server.close();
    await flushStore().catch(() => {});
    await mongoose.disconnect().catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('Startup failed:', err?.message || err);
  process.exit(1);
});

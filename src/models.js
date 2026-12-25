import mongoose from 'mongoose';

const { Schema } = mongoose;

export const ROLES = ['superadmin', 'admin', 'user'];
export const ASSIGNABLE_ROLES = ['admin', 'user'];
export const PRIORITIES = ['low', 'medium', 'high'];
export const TASK_STATUSES = ['pending', 'done'];

// ---------- User ----------
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    // Digits only, with country code (e.g. 919876543210). Empty = no WhatsApp notifications.
    phone: { type: String, default: '', trim: true, maxlength: 15 },
    role: { type: String, enum: ROLES, required: true, default: 'user' },
    passwordHash: { type: String, required: true },
    // Bumped on password change/reset so older sessions stop working.
    tokenVersion: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

userSchema.set('toJSON', {
  transform(_doc, ret) {
    ret.id = String(ret._id);
    delete ret._id;
    delete ret.__v;
    delete ret.passwordHash;
    delete ret.tokenVersion;
    return ret;
  },
});

export const User = mongoose.model('User', userSchema);

// ---------- Task ----------
const taskSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', trim: true, maxlength: 2000 },
    priority: { type: String, enum: PRIORITIES, default: 'medium' },
    deadline: { type: Date, required: true },
    status: { type: String, enum: TASK_STATUSES, default: 'pending', index: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    completedAt: { type: Date, default: null },
    completedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reopenedAt: { type: Date, default: null },
    // Overdue reminders: one every 24h while the task stays pending past its deadline.
    lastReminderAt: { type: Date, default: null },
    reminderCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

taskSchema.index({ status: 1, deadline: 1 });

taskSchema.set('toJSON', {
  virtuals: false,
  transform(_doc, ret) {
    ret.id = String(ret._id);
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Task = mongoose.model('Task', taskSchema);

// ---------- Activity log (auto-deleted after 30 days) ----------
const activitySchema = new Schema({
  ts: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 },
  source: { type: String, default: 'System', maxlength: 40 },
  event: { type: String, required: true, maxlength: 40 },
  status: { type: String, enum: ['ok', 'warn', 'err'], default: 'ok' },
  phone: { type: String, default: '', maxlength: 24 },
  senderLabel: { type: String, default: '', maxlength: 40 },
  detail: { type: String, default: '', maxlength: 200 },
});

activitySchema.set('toJSON', {
  transform(_doc, ret) {
    ret.id = String(ret._id);
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export const Activity = mongoose.model('Activity', activitySchema);

// ---------- WhatsApp gateway state (sender pool + anti-ban settings), single document ----------
const gatewayStateSchema = new Schema(
  {
    _id: { type: String, default: 'gateway' },
    senders: { type: Array, default: [] },
    rotationState: { type: Object, default: () => ({ lastSenderId: null }) },
    settings: { type: Object, default: () => ({}) },
  },
  { minimize: false, timestamps: true }
);

export const GatewayState = mongoose.model('GatewayState', gatewayStateSchema);

// ---------- Baileys auth keys (so the WhatsApp login survives restarts on hosts without a disk) ----------
const authKeySchema = new Schema(
  {
    _id: { type: String }, // `${senderId}|${type}|${id}`
    senderId: { type: String, required: true, index: true },
    type: { type: String, required: true },
    keyId: { type: String, required: true },
    value: { type: String, required: true }, // JSON serialised with BufferJSON.replacer
  },
  { timestamps: false }
);

authKeySchema.index({ senderId: 1, type: 1 });

export const AuthKey = mongoose.model('AuthKey', authKeySchema);

import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User } from './models.js';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const SESSION_COOKIE_NAME = 'tracker_session';
const TOKEN_TTL_SECONDS = Math.max(300, Number(process.env.SESSION_TTL_SECONDS || 60 * 60 * 12));
const BCRYPT_ROUNDS = 12;

export const MIN_PASSWORD_LENGTH = 8;

// ---------- JWT secret ----------
function loadJwtSecret() {
  const fromEnv = process.env.JWT_SECRET || '';
  if (fromEnv.length >= 32) return fromEnv;
  if (IS_PRODUCTION) {
    throw new Error('JWT_SECRET must be set (32+ characters) in production.');
  }
  console.warn('[auth] JWT_SECRET not set: using a random secret. Sessions will reset on every restart.');
  return crypto.randomBytes(48).toString('base64url');
}

const JWT_SECRET = loadJwtSecret();

// In-memory revoked token IDs (cleaned periodically)
const revokedJtis = new Map();

setInterval(() => {
  const now = Math.floor(Date.now() / 1000);
  for (const [jti, exp] of revokedJtis.entries()) {
    if (exp <= now) revokedJtis.delete(jti);
  }
}, 60_000).unref();

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(str) {
  return Buffer.from(str, 'base64url').toString('utf8');
}

function safeCompare(a, b) {
  const hashA = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const hashB = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

// ---------- Passwords ----------
export async function hashPassword(plain) {
  return bcrypt.hash(String(plain), BCRYPT_ROUNDS);
}

export async function checkPassword(plain, hash) {
  if (!hash || typeof plain !== 'string' || !plain) return false;
  return bcrypt.compare(plain, hash);
}

// Spend the same time on unknown emails as on wrong passwords, so login timing
// doesn't reveal which emails have accounts.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);
export async function burnPasswordCheck(plain) {
  await bcrypt.compare(String(plain || ''), DUMMY_HASH);
}

// ---------- Tokens ----------
export function signSessionToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + TOKEN_TTL_SECONDS;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: String(user._id),
      tv: user.tokenVersion || 0,
      jti: crypto.randomBytes(12).toString('hex'),
      iat: now,
      exp,
    })
  );
  const signature = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  return {
    token: `${header}.${payload}.${signature}`,
    expiresAt: new Date(exp * 1000).toISOString(),
    maxAgeMs: TOKEN_TTL_SECONDS * 1000,
  };
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [header, payload, signature] = parts;
  const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  if (!safeCompare(signature, expectedSig)) return null;

  try {
    const parsedHeader = JSON.parse(base64UrlDecode(header));
    if (parsedHeader.alg !== 'HS256') return null;
    const claims = JSON.parse(base64UrlDecode(payload));
    const now = Math.floor(Date.now() / 1000);
    if (typeof claims.sub !== 'string' || !mongoose.isValidObjectId(claims.sub)) return null;
    if (typeof claims.exp !== 'number' || claims.exp <= now) return null;
    if (claims.jti && revokedJtis.has(claims.jti)) return null;
    return claims;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token) {
  const claims = verifySessionToken(token);
  if (claims?.jti && claims?.exp) {
    revokedJtis.set(claims.jti, claims.exp);
  }
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(value);
      } catch {
        cookies[key] = value;
      }
    }
  }
  return cookies;
}

export function extractSessionToken(req) {
  const cookies = parseCookies(req.headers?.cookie || '');
  return cookies[SESSION_COOKIE_NAME] || '';
}

export function setSessionCookie(res, token, maxAgeMs) {
  const secure = IS_PRODUCTION || res.req?.secure ? '; Secure' : '';
  const maxAge = Math.floor(maxAgeMs / 1000);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
  );
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

// ---------- Middleware ----------
export function isAdminRole(role) {
  return role === 'admin' || role === 'superadmin';
}

// Loads the user from MongoDB on every request, so a deleted user, a role change
// or a password reset takes effect immediately.
export async function requireAuth(req, res, next) {
  try {
    const claims = verifySessionToken(extractSessionToken(req));
    if (!claims) {
      return res.status(401).json({ ok: false, authRequired: true, error: 'Please sign in.' });
    }
    const user = await User.findById(claims.sub);
    if (!user || (user.tokenVersion || 0) !== claims.tv) {
      clearSessionCookie(res);
      return res.status(401).json({ ok: false, authRequired: true, error: 'Session expired. Please sign in again.' });
    }
    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user || !isAdminRole(req.user.role)) {
    return res.status(403).json({ ok: false, error: 'Only admins can do this.' });
  }
  return next();
}

// ---------- Brute-force lockout (per email, in addition to the per-IP rate limit) ----------
const failedLogins = new Map();
const MAX_FAILED_BEFORE_LOCK = 6;
const LOCK_DURATION_MS = 15 * 60 * 1000;

setInterval(() => {
  const now = Date.now();
  for (const [key, rec] of failedLogins.entries()) {
    if ((rec.lockedUntil && rec.lockedUntil <= now) || rec.firstAt + LOCK_DURATION_MS <= now) {
      failedLogins.delete(key);
    }
  }
}, 60_000).unref();

export function checkLoginLockout(key) {
  const rec = failedLogins.get(key);
  if (!rec?.lockedUntil) return { locked: false };
  if (Date.now() < rec.lockedUntil) {
    return { locked: true, retryAfterSeconds: Math.ceil((rec.lockedUntil - Date.now()) / 1000) };
  }
  failedLogins.delete(key);
  return { locked: false };
}

export function recordFailedLogin(key) {
  const rec = failedLogins.get(key) || { count: 0, lockedUntil: null, firstAt: Date.now() };
  rec.count += 1;
  if (rec.count >= MAX_FAILED_BEFORE_LOCK) {
    rec.lockedUntil = Date.now() + LOCK_DURATION_MS;
  }
  failedLogins.set(key, rec);
  return rec;
}

export function clearFailedLogins(key) {
  failedLogins.delete(key);
}

// ---------- Misc middleware ----------
export function normalizeClientIp(rawIp) {
  const ip = String(rawIp || '').trim();
  if (ip.startsWith('::ffff:')) return ip.slice(7);
  return ip;
}

// Same-origin only: the React app is served by this same server.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

export function corsMiddleware(req, res, next) {
  const origin = (req.get('origin') || '').replace(/\/+$/, '');
  if (!origin) return next();

  const requestHostOrigin = `${req.protocol}://${req.get('host')}`;
  if (origin === requestHostOrigin || ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
  }

  if (req.method === 'OPTIONS' || req.path.startsWith('/api/')) {
    return res.status(403).json({ ok: false, error: 'CORS origin not allowed.' });
  }
  return next();
}

export function securityHeadersMiddleware(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

// ---------- Super admin from .env ----------
// The super admin lives in MongoDB too (so tasks can reference it), but its
// email, name, phone and password always come from .env and are re-applied on
// every start. It can't be edited or deleted through the app.
export async function syncSuperAdminFromEnv() {
  const email = String(process.env.SUPERADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.SUPERADMIN_PASSWORD || '');
  const name = String(process.env.SUPERADMIN_NAME || 'Super Admin').trim().slice(0, 60) || 'Super Admin';
  const phone = String(process.env.SUPERADMIN_PHONE || '').replace(/\D/g, '');

  if (!email || !password) {
    const msg = 'SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD must be set in .env.';
    if (IS_PRODUCTION) throw new Error(msg);
    console.warn(`[auth] ${msg} Nobody can log in until they are set.`);
    return null;
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`SUPERADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  const clash = await User.findOne({ email, role: { $ne: 'superadmin' } });
  if (clash) {
    throw new Error(`SUPERADMIN_EMAIL ${email} is already used by a normal account. Change one of them.`);
  }

  let admin = await User.findOne({ role: 'superadmin' });
  if (!admin) {
    admin = await User.create({
      name,
      email,
      phone: phone.length === 10 ? `91${phone}` : phone,
      role: 'superadmin',
      passwordHash: await hashPassword(password),
    });
    console.log(`Super admin created: ${email}`);
    return admin;
  }

  let changed = false;
  if (admin.email !== email) {
    admin.email = email;
    changed = true;
  }
  if (admin.name !== name) {
    admin.name = name;
    changed = true;
  }
  const normPhone = phone.length === 10 ? `91${phone}` : phone;
  if (admin.phone !== normPhone) {
    admin.phone = normPhone;
    changed = true;
  }
  if (!(await checkPassword(password, admin.passwordHash))) {
    admin.passwordHash = await hashPassword(password);
    admin.tokenVersion = (admin.tokenVersion || 0) + 1;
    changed = true;
  }
  if (changed) {
    await admin.save();
    console.log('Super admin updated from .env');
  }
  return admin;
}

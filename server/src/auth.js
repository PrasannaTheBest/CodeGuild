import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import express from 'express';

/**
 * Accounts and sessions.
 *
 * Four kinds of user:
 *   superadmin  registers themselves; sees every dashboard (client + all reviewers)
 *   client      posts projects and sees their own billing
 *   senior      accepts projects, submits reviews, adds juniors
 *   junior      sees the reviews they help on
 *
 * Passwords are hashed with scrypt. The session is a signed cookie holding the
 * user id and an expiry (HMAC-SHA256), so no session table is needed.
 */

const COOKIE = 'cg_session';
const SESSION_DAYS = 7;
export const ROLES = ['superadmin', 'client', 'senior', 'junior'];

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(String(password), salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [kind, saltHex, hashHex] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(String(password), Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(expected, actual);
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const publicUser = (u) => u && ({
  id: u.id, role: u.role, name: u.name, email: u.email, clientId: u.client_id ?? null, reviewerId: u.reviewer_id ?? null,
});

export function createAuth({ db, config, now = Date.now }) {
  // A stable secret keeps people signed in across restarts; falls back to one derived
  // from the GitHub webhook secret (always set on Render), then to a random one.
  const secret = config.sessionSecret
    || (config.github?.webhookSecret ? createHmac('sha256', config.github.webhookSecret).update('cg-session').digest('hex') : '')
    || randomBytes(32).toString('hex');
  const sign = (v) => createHmac('sha256', secret).update(v).digest('base64url');

  const q = {
    byId: db.prepare('SELECT * FROM users WHERE id = ?'),
    byEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    insert: db.prepare(`INSERT INTO users (role, name, email, password_hash, client_id, reviewer_id, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?)`),
  };

  function sessionCookie(userId, secure) {
    const exp = now() + SESSION_DAYS * 86_400_000;
    const value = `${userId}.${exp}`;
    const token = `${value}.${sign(value)}`;
    return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure ? '; Secure' : ''}`;
  }

  function userFromRequest(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) return null;
    const [id, exp, mac] = token.split('.');
    if (!id || !exp || !mac) return null;
    const good = Buffer.from(sign(`${id}.${exp}`));
    const got = Buffer.from(mac);
    if (good.length !== got.length || !timingSafeEqual(good, got) || Number(exp) < now()) return null;
    return q.byId.get(Number(id)) ?? null;
  }

  /** Attaches req.user (or null) on every request. */
  const attach = (req, _res, next) => {
    req.user = userFromRequest(req);
    next();
  };

  /** Create the demo client/senior/junior logins for the seeded accounts, once. */
  function seedDemoUsers(password) {
    const pw = hashPassword(password);
    const client = db.prepare('SELECT * FROM clients ORDER BY id LIMIT 1').get();
    const add = (role, name, email, clientId, reviewerId) => {
      if (!q.byEmail.get(email)) q.insert.run(role, name, email, pw, clientId, reviewerId, now());
    };
    if (client) add('client', client.name, 'client@codeguild.dev', client.id, null);
    for (const r of db.prepare('SELECT * FROM reviewers WHERE active = 1 ORDER BY id').all()) {
      const email = `${r.github_login.split('-')[0].toLowerCase()}@codeguild.dev`;
      add(r.level, r.name, email, null, r.id);
    }
  }

  function demoAccounts() {
    return db.prepare(`SELECT role, name, email FROM users WHERE role != 'superadmin' ORDER BY
      CASE role WHEN 'client' THEN 0 WHEN 'senior' THEN 1 ELSE 2 END, id`).all();
  }

  const router = express.Router();
  router.use(express.json());
  const secure = (req) => req.secure || req.get('x-forwarded-proto') === 'https';

  /** Anyone can register a super admin account (it sees every dashboard). */
  router.post('/register', (req, res) => {
    const { name, email, password } = req.body ?? {};
    const cleanEmail = String(email ?? '').trim().toLowerCase();
    if (!String(name ?? '').trim()) return res.status(400).json({ error: 'Enter your name' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return res.status(400).json({ error: 'Enter a valid email' });
    if (String(password ?? '').length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    if (q.byEmail.get(cleanEmail)) return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
    const { lastInsertRowid } = q.insert.run('superadmin', String(name).trim(), cleanEmail, hashPassword(password), null, null, now());
    res.setHeader('Set-Cookie', sessionCookie(lastInsertRowid, secure(req)));
    res.json({ user: publicUser(q.byId.get(lastInsertRowid)) });
  });

  /** Sign in. `role` is the slot the person used on the login page; it must match the account. */
  router.post('/login', (req, res) => {
    const { email, password, role } = req.body ?? {};
    const user = q.byEmail.get(String(email ?? '').trim().toLowerCase());
    if (!user || !verifyPassword(password ?? '', user.password_hash)) {
      return res.status(401).json({ error: 'Wrong email or password' });
    }
    if (role && ROLES.includes(role) && user.role !== role) {
      const label = { superadmin: 'super admin', client: 'client', senior: 'senior dev', junior: 'junior dev' }[user.role];
      return res.status(403).json({ error: `This is a ${label} account. Use the ${label} sign-in.` });
    }
    res.setHeader('Set-Cookie', sessionCookie(user.id, secure(req)));
    res.json({ user: publicUser(user) });
  });

  router.post('/logout', (req, res) => {
    res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure(req) ? '; Secure' : ''}`);
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => res.json({ user: publicUser(req.user) }));

  /** Demo logins shown on the login page (test mode only). */
  router.get('/demo-accounts', (_req, res) => {
    res.json(config.demoMode ? { password: config.demoPassword, accounts: demoAccounts() } : { accounts: [] });
  });

  return { attach, router, seedDemoUsers, publicUser, sessionCookie };
}

/* ---------- Route guards ---------- */

export class AuthError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export function requireUser(req, roles) {
  if (!req.user) throw new AuthError('Please sign in', 401);
  if (roles && !roles.includes(req.user.role)) throw new AuthError('Your account cannot do this', 403);
  return req.user;
}

/**
 * The reviewer a request acts as: a senior/junior always acts as themselves; a
 * super admin (combined dashboard) may act as any reviewer by passing its id.
 */
export function actingReviewerId(req, requestedId) {
  const user = requireUser(req, ['superadmin', 'senior', 'junior']);
  if (user.role === 'superadmin') return Number(requestedId);
  if (requestedId != null && requestedId !== '' && Number(requestedId) !== user.reviewer_id) {
    throw new AuthError('You can only act as yourself', 403);
  }
  return user.reviewer_id;
}

/** The client a request acts as: a client is limited to their own; a super admin may pick. */
export function actingClientId(req, requestedId) {
  const user = requireUser(req, ['superadmin', 'client']);
  if (user.role === 'client') {
    if (requestedId != null && requestedId !== '' && Number(requestedId) !== user.client_id) {
      throw new AuthError('You can only see your own projects', 403);
    }
    return user.client_id;
  }
  return requestedId != null && requestedId !== '' ? Number(requestedId) : null;
}

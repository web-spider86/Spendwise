import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { getDb } from '../db/database.js';
import { AuthRequest, clearAuthCookie, requireAuth, setAuthCookie, signToken } from '../middleware/auth.js';
import { parseBody } from '../utils/validate.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts, please try again later.' },
});

const signupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  currency: z.string().trim().min(3).max(5).optional().default('USD'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

const profileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  currency: z.string().trim().min(3).max(5).optional(),
  monthly_income: z.number().min(0).max(100000000).optional(),
  cooling_off_threshold: z.number().min(0).max(1000000).optional(),
  small_expense_threshold: z.number().min(0.01).max(100000).nullable().optional(),
  daily_limit: z.number().min(1).max(10000000).nullable().optional(),
  weekly_limit: z.number().min(1).max(10000000).nullable().optional(),
  plan: z.enum(['free', 'premium']).optional(),
  onboarded: z.boolean().optional(),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters').max(128),
});

const onboardingSchema = z.object({
  currency: z.string().trim().min(3).max(5),
  monthly_income: z.number().min(0),
  account_name: z.string().trim().min(1).max(60).optional(),
  account_balance: z.number().optional(),
  first_budget_category_id: z.number().int().positive().optional(),
  first_budget_limit: z.number().positive().optional(),
});

router.post('/signup', authLimiter, (req, res) => {
  const data = parseBody(signupSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(data.email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists' });
    return;
  }

  const hash = bcrypt.hashSync(data.password, 10);
  const tx = db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, currency, plan, onboarded)
         VALUES (?, ?, ?, ?, 'free', 0)`
      )
      .run(data.name, data.email, hash, data.currency.toUpperCase());
    const userId = Number(result.lastInsertRowid);

    // Seed starter accounts
    db.prepare('INSERT INTO accounts (user_id, name, type, balance) VALUES (?, ?, ?, ?)').run(
      userId,
      'Cash Wallet',
      'cash',
      0
    );
    db.prepare('INSERT INTO accounts (user_id, name, type, balance) VALUES (?, ?, ?, ?)').run(
      userId,
      'Main Bank',
      'bank',
      0
    );
    return userId;
  });

  const userId = tx();
  const user = db
    .prepare(
      `SELECT id, name, email, currency, monthly_income, plan, cooling_off_threshold,
              small_expense_threshold, daily_limit, weekly_limit, onboarded, created_at
       FROM users WHERE id = ?`
    )
    .get(userId);

  const token = signToken(userId);
  setAuthCookie(res, token);
  res.status(201).json({ user });
});

router.post('/login', authLimiter, (req, res) => {
  const data = parseBody(loginSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(data.email) as (Record<string, any> & { id: number; password_hash: string }) | undefined;

  if (!row || !bcrypt.compareSync(data.password, row.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  const token = signToken(row.id);
  setAuthCookie(res, token);

  const { password_hash: _, ...user } = row;
  res.json({ user });
});

router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  res.json({ user: req.user });
});

router.patch('/profile', requireAuth, (req: AuthRequest, res) => {
  const data = parseBody(profileSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const current = req.user!;
  db.prepare(
    `UPDATE users SET
      name = ?,
      currency = ?,
      monthly_income = ?,
      cooling_off_threshold = ?,
      small_expense_threshold = ?,
      daily_limit = ?,
      weekly_limit = ?,
      plan = ?,
      onboarded = ?
     WHERE id = ?`
  ).run(
    data.name ?? current.name,
    (data.currency ?? current.currency).toUpperCase(),
    data.monthly_income ?? current.monthly_income,
    data.cooling_off_threshold ?? current.cooling_off_threshold,
    data.small_expense_threshold !== undefined ? data.small_expense_threshold : current.small_expense_threshold,
    data.daily_limit !== undefined ? data.daily_limit : current.daily_limit,
    data.weekly_limit !== undefined ? data.weekly_limit : current.weekly_limit,
    data.plan ?? current.plan,
    data.onboarded !== undefined ? (data.onboarded ? 1 : 0) : current.onboarded,
    current.id
  );

  const updated = db
    .prepare(
      `SELECT id, name, email, currency, monthly_income, plan, cooling_off_threshold,
              small_expense_threshold, daily_limit, weekly_limit, onboarded, created_at
       FROM users WHERE id = ?`
    )
    .get(current.id);

  res.json({ user: updated });
});

router.post('/password', requireAuth, (req: AuthRequest, res) => {
  const data = parseBody(passwordSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as {
    password_hash: string;
  };

  if (!bcrypt.compareSync(data.currentPassword, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect' });
    return;
  }

  const newHash = bcrypt.hashSync(data.newPassword, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, req.user!.id);
  res.json({ ok: true });
});

router.post('/onboarding', requireAuth, (req: AuthRequest, res) => {
  const data = parseBody(onboardingSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const userId = req.user!.id;

  db.transaction(() => {
    db.prepare('UPDATE users SET currency = ?, monthly_income = ?, onboarded = 1 WHERE id = ?').run(
      data.currency.toUpperCase(),
      data.monthly_income,
      userId
    );

    if (data.account_balance !== undefined) {
      const bankAcc = db
        .prepare("SELECT id FROM accounts WHERE user_id = ? AND type = 'bank' ORDER BY id ASC LIMIT 1")
        .get(userId) as { id: number } | undefined;
      if (bankAcc) {
        db.prepare('UPDATE accounts SET name = COALESCE(?, name), balance = ? WHERE id = ?').run(
          data.account_name ?? null,
          data.account_balance,
          bankAcc.id
        );
      } else {
        db.prepare('INSERT INTO accounts (user_id, name, type, balance) VALUES (?, ?, ?, ?)').run(
          userId,
          data.account_name || 'Main Bank',
          'bank',
          data.account_balance
        );
      }
    }

    if (data.first_budget_category_id && data.first_budget_limit) {
      db.prepare(
        `INSERT INTO budgets (user_id, category_id, monthly_limit)
         VALUES (?, ?, ?)
         ON CONFLICT(user_id, category_id) DO UPDATE SET monthly_limit = excluded.monthly_limit`
      ).run(userId, data.first_budget_category_id, data.first_budget_limit);
    }
  })();

  const updated = db
    .prepare(
      `SELECT id, name, email, currency, monthly_income, plan, cooling_off_threshold,
              small_expense_threshold, daily_limit, weekly_limit, onboarded, created_at
       FROM users WHERE id = ?`
    )
    .get(userId);
  res.json({ user: updated });
});

router.delete('/account', requireAuth, (req: AuthRequest, res) => {
  const db = getDb();
  db.prepare('DELETE FROM users WHERE id = ?').run(req.user!.id);
  clearAuthCookie(res);
  res.json({ ok: true });
});

export default router;

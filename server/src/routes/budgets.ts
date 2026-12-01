import { Router } from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { getDb } from '../db/database.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';
import { parseBody } from '../utils/validate.js';
import { evaluateUserAlertsAndBadges } from '../services/alerts.js';

const router = Router();
router.use(requireAuth);

const budgetSchema = z.object({
  category_id: z.number().int().positive(),
  monthly_limit: z.number().positive('Monthly limit must be positive').max(100000000),
});

const shareSchema = z.object({
  invited_email: z.string().trim().email().toLowerCase(),
  category_ids: z.array(z.number().int().positive()).min(1, 'Select at least one category to share'),
});

const acceptShareSchema = z.object({
  invite_code: z.string().trim().min(4).max(32),
});

router.get('/', (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const curMonth = new Date().toISOString().slice(0, 7);

  const budgets = db
    .prepare(
      `SELECT b.id, b.user_id, b.category_id, b.monthly_limit,
              c.name as category_name, c.color as category_color, c.kind as category_kind,
              COALESCE((
                SELECT SUM(e.amount) FROM expenses e
                WHERE e.user_id = b.user_id AND e.category_id = b.category_id AND substr(e.date, 1, 7) = ?
              ), 0) as spent
       FROM budgets b
       JOIN categories c ON c.id = b.category_id
       WHERE b.user_id = ?
       ORDER BY (spent / b.monthly_limit) DESC`
    )
    .all(curMonth, userId) as Array<{
      id: number;
      user_id: number;
      category_id: number;
      monthly_limit: number;
      category_name: string;
      category_color: string;
      category_kind: string;
      spent: number;
    }>;

  const enriched = budgets.map((b) => {
    const pct = b.monthly_limit > 0 ? Math.round((b.spent / b.monthly_limit) * 100) : 0;
    const status = pct >= 100 ? 'red' : pct >= 80 ? 'amber' : 'green';
    return {
      ...b,
      spent: Math.round(b.spent * 100) / 100,
      pct,
      status,
    };
  });

  res.json({ budgets: enriched });
});

router.post('/', (req: AuthRequest, res) => {
  const data = parseBody(budgetSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const userId = req.user!.id;

  const cat = db
    .prepare('SELECT id FROM categories WHERE id = ? AND (user_id IS NULL OR user_id = ?)')
    .get(data.category_id, userId);
  if (!cat) {
    res.status(400).json({ error: 'Category not found' });
    return;
  }

  db.prepare(
    `INSERT INTO budgets (user_id, category_id, monthly_limit)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id, category_id) DO UPDATE SET monthly_limit = excluded.monthly_limit`
  ).run(userId, data.category_id, data.monthly_limit);

  evaluateUserAlertsAndBadges(db, userId);

  const saved = db
    .prepare(
      `SELECT b.*, c.name as category_name, c.color as category_color
       FROM budgets b JOIN categories c ON c.id = b.category_id
       WHERE b.user_id = ? AND b.category_id = ?`
    )
    .get(userId, data.category_id);

  res.status(201).json({ budget: saved });
});

router.delete('/:id', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const info = db.prepare('DELETE FROM budgets WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Budget not found' });
    return;
  }
  res.json({ ok: true });
});

// Family / shared budgets
router.get('/shared', (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const curMonth = new Date().toISOString().slice(0, 7);

  const owned = db
    .prepare(
      `SELECT sb.*, u.name as accepted_user_name
       FROM shared_budgets sb
       LEFT JOIN users u ON u.id = sb.accepted_user_id
       WHERE sb.owner_user_id = ?
       ORDER BY sb.created_at DESC`
    )
    .all(userId) as any[];

  const incoming = db
    .prepare(
      `SELECT sb.*, u.name as owner_name, u.email as owner_email, u.currency as owner_currency
       FROM shared_budgets sb
       JOIN users u ON u.id = sb.owner_user_id
       WHERE sb.accepted_user_id = ?`
    )
    .all(userId) as any[];

  const incomingWithSummary = incoming.map((sb) => {
    let catIds: number[] = [];
    try {
      catIds = JSON.parse(sb.category_ids || '[]');
    } catch {
      catIds = [];
    }
    if (catIds.length === 0) return { ...sb, categories: [] };
    const placeholders = catIds.map(() => '?').join(',');
    const cats = db
      .prepare(
        `SELECT c.id, c.name, c.color,
                COALESCE(b.monthly_limit, 0) as monthly_limit,
                COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.user_id = ? AND e.category_id = c.id AND substr(e.date, 1, 7) = ?), 0) as spent
         FROM categories c
         LEFT JOIN budgets b ON b.user_id = ? AND b.category_id = c.id
         WHERE c.id IN (${placeholders})`
      )
      .all(sb.owner_user_id, curMonth, sb.owner_user_id, ...catIds);
    return { ...sb, category_ids: catIds, categories: cats };
  });

  res.json({
    owned: owned.map((o) => ({ ...o, category_ids: JSON.parse(o.category_ids || '[]') })),
    sharedWithMe: incomingWithSummary,
  });
});

router.post('/share', (req: AuthRequest, res) => {
  const data = parseBody(shareSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const code = 'SW-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const result = db
    .prepare(
      `INSERT INTO shared_budgets (owner_user_id, invite_code, invited_email, category_ids)
       VALUES (?, ?, ?, ?)`
    )
    .run(req.user!.id, code, data.invited_email, JSON.stringify(data.category_ids));

  const created = db.prepare('SELECT * FROM shared_budgets WHERE id = ?').get(result.lastInsertRowid) as any;
  res.status(201).json({
    sharedBudget: { ...created, category_ids: data.category_ids },
  });
});

router.post('/share/accept', (req: AuthRequest, res) => {
  const data = parseBody(acceptShareSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const row = db
    .prepare('SELECT * FROM shared_budgets WHERE UPPER(invite_code) = UPPER(?)')
    .get(data.invite_code) as { id: number; owner_user_id: number } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Invite code not found' });
    return;
  }
  if (row.owner_user_id === req.user!.id) {
    res.status(400).json({ error: 'Cannot accept your own invite code' });
    return;
  }

  db.prepare('UPDATE shared_budgets SET accepted_user_id = ? WHERE id = ?').run(req.user!.id, row.id);
  res.json({ ok: true });
});

export default router;

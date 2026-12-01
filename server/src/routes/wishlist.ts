import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';
import { parseBody } from '../utils/validate.js';
import { evaluateUserAlertsAndBadges } from '../services/alerts.js';

const router = Router();
router.use(requireAuth);

const wishlistCreateSchema = z.object({
  account_id: z.number().int().positive(),
  category_id: z.number().int().positive(),
  amount: z.number().positive(),
  merchant: z.string().trim().max(100).optional().default(''),
  note: z.string().trim().max(300).optional().default(''),
  hours: z.number().min(1).max(168).optional().default(24),
});

router.get('/', (req: AuthRequest, res) => {
  const db = getDb();
  const items = db
    .prepare(
      `SELECT w.*, c.name as category_name, c.color as category_color, a.name as account_name
       FROM wishlist_items w
       JOIN categories c ON c.id = w.category_id
       JOIN accounts a ON a.id = w.account_id
       WHERE w.user_id = ? AND w.status = 'waiting'
       ORDER BY w.remind_at ASC`
    )
    .all(req.user!.id);
  res.json({ items });
});

router.post('/', (req: AuthRequest, res) => {
  const data = parseBody(wishlistCreateSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const userId = req.user!.id;

  const acc = db.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?').get(data.account_id, userId);
  if (!acc) {
    res.status(400).json({ error: 'Account not found' });
    return;
  }

  const remindAt = new Date(Date.now() + data.hours * 60 * 60 * 1000).toISOString();
  const result = db
    .prepare(
      `INSERT INTO wishlist_items (user_id, account_id, category_id, amount, merchant, note, remind_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting')`
    )
    .run(userId, data.account_id, data.category_id, data.amount, data.merchant, data.note, remindAt);

  const item = db
    .prepare(
      `SELECT w.*, c.name as category_name, c.color as category_color, a.name as account_name
       FROM wishlist_items w
       JOIN categories c ON c.id = w.category_id
       JOIN accounts a ON a.id = w.account_id
       WHERE w.id = ?`
    )
    .get(result.lastInsertRowid);

  res.status(201).json({ item });
});

router.post('/:id/confirm', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const userId = req.user!.id;

  const item = db
    .prepare("SELECT * FROM wishlist_items WHERE id = ? AND user_id = ? AND status = 'waiting'")
    .get(id, userId) as any;

  if (!item) {
    res.status(404).json({ error: 'Wishlist item not found' });
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const expenseId = db.transaction(() => {
    const expRes = db
      .prepare(
        `INSERT INTO expenses (user_id, account_id, category_id, amount, merchant, note, date, is_recurring)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .run(userId, item.account_id, item.category_id, item.amount, item.merchant, item.note, today);

    db.prepare('UPDATE accounts SET balance = balance - ? WHERE id = ?').run(item.amount, item.account_id);
    db.prepare("UPDATE wishlist_items SET status = 'confirmed' WHERE id = ?").run(id);
    return Number(expRes.lastInsertRowid);
  })();

  evaluateUserAlertsAndBadges(db, userId);

  const expense = db.prepare('SELECT * FROM expenses WHERE id = ?').get(expenseId);
  res.json({ ok: true, expense });
});

router.delete('/:id', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const info = db
    .prepare("UPDATE wishlist_items SET status = 'deleted' WHERE id = ? AND user_id = ?")
    .run(id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Wishlist item not found' });
    return;
  }
  res.json({ ok: true });
});

export default router;

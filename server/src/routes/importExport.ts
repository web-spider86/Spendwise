import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';
import { parseBody } from '../utils/validate.js';
import { autoCategorize, CategoryRef, LearnedRule } from '../analysis/categorizer.js';
import { evaluateUserAlertsAndBadges } from '../services/alerts.js';

const router = Router();
router.use(requireAuth);

const csvImportSchema = z.object({
  defaultAccountId: z.number().int().positive(),
  rows: z
    .array(
      z.object({
        date: z.string().min(4),
        amount: z.number().positive(),
        merchant: z.string().optional().default(''),
        note: z.string().optional().default(''),
        category: z.string().optional().default(''),
      })
    )
    .min(1)
    .max(2000),
});

function normalizeDate(input: string): string {
  const trimmed = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

router.post('/csv-import', (req: AuthRequest, res) => {
  const data = parseBody(csvImportSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const userId = req.user!.id;

  const acc = db.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?').get(data.defaultAccountId, userId);
  if (!acc) {
    res.status(400).json({ error: 'Selected account not found' });
    return;
  }

  const categories = db
    .prepare('SELECT id, name, kind FROM categories WHERE user_id IS NULL OR user_id = ?')
    .all(userId) as CategoryRef[];
  const rules = db
    .prepare('SELECT keyword, category_id, hits FROM categorization_rules WHERE user_id = ?')
    .all(userId) as LearnedRule[];

  const catByName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
  const otherId = catByName.get('other') || categories[0]?.id;

  const insertExp = db.prepare(
    `INSERT INTO expenses (user_id, account_id, category_id, amount, merchant, note, date, is_recurring)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0)`
  );
  const updateAcc = db.prepare('UPDATE accounts SET balance = balance - ? WHERE id = ?');

  let imported = 0;
  db.transaction(() => {
    for (const row of data.rows) {
      let categoryId = row.category ? catByName.get(row.category.trim().toLowerCase()) : undefined;
      if (!categoryId) {
        const guessed = autoCategorize(`${row.merchant} ${row.note} ${row.category}`, categories, rules);
        categoryId = guessed?.id ?? otherId;
      }
      insertExp.run(
        userId,
        data.defaultAccountId,
        categoryId,
        row.amount,
        row.merchant.trim(),
        row.note.trim(),
        normalizeDate(row.date)
      );
      updateAcc.run(row.amount, data.defaultAccountId);
      imported++;
    }
  })();

  evaluateUserAlertsAndBadges(db, userId);
  res.status(201).json({ imported });
});

router.get('/expenses.csv', (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : null;

  const rows = month
    ? (db
        .prepare(
          `SELECT e.date, e.amount, e.merchant, e.note, c.name as category, c.kind, a.name as account, e.worth_it
           FROM expenses e
           JOIN categories c ON c.id = e.category_id
           JOIN accounts a ON a.id = e.account_id
           WHERE e.user_id = ? AND substr(e.date, 1, 7) = ?
           ORDER BY e.date DESC`
        )
        .all(userId, month) as any[])
    : (db
        .prepare(
          `SELECT e.date, e.amount, e.merchant, e.note, c.name as category, c.kind, a.name as account, e.worth_it
           FROM expenses e
           JOIN categories c ON c.id = e.category_id
           JOIN accounts a ON a.id = e.account_id
           WHERE e.user_id = ?
           ORDER BY e.date DESC`
        )
        .all(userId) as any[]);

  const header = ['date', 'amount', 'category', 'kind', 'merchant', 'account', 'note', 'worth_it'];
  const lines = [
    header.join(','),
    ...rows.map((r) =>
      [r.date, r.amount, r.category, r.kind, r.merchant, r.account, r.note, r.worth_it || '']
        .map(escapeCsvCell)
        .join(',')
    ),
  ];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="spendwise-expenses${month ? '-' + month : ''}.csv"`);
  res.send(lines.join('\n'));
});

router.get('/all-data.json', (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;

  const payload = {
    exportedAt: new Date().toISOString(),
    user: req.user,
    accounts: db.prepare('SELECT * FROM accounts WHERE user_id = ?').all(userId),
    categories: db.prepare('SELECT * FROM categories WHERE user_id = ?').all(userId),
    expenses: db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY date DESC').all(userId),
    budgets: db.prepare('SELECT * FROM budgets WHERE user_id = ?').all(userId),
    goals: db.prepare('SELECT * FROM goals WHERE user_id = ?').all(userId),
    suggestions: db.prepare('SELECT * FROM suggestions WHERE user_id = ?').all(userId),
    wishlist: db.prepare('SELECT * FROM wishlist_items WHERE user_id = ?').all(userId),
    badges: db.prepare('SELECT * FROM badges WHERE user_id = ?').all(userId),
  };

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="spendwise-full-export.json"');
  res.json(payload);
});

export default router;

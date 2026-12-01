import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';
import { parseBody } from '../utils/validate.js';
import { autoCategorize, extractMerchantKey, parseVoiceExpense, CategoryRef, LearnedRule } from '../analysis/categorizer.js';
import { addRecurrencePeriod } from '../services/recurring.js';
import { evaluateUserAlertsAndBadges } from '../services/alerts.js';

const router = Router();
router.use(requireAuth);

const expenseCreateSchema = z.object({
  account_id: z.number().int().positive(),
  category_id: z.number().int().positive().optional(),
  category_overridden: z.boolean().optional().default(false),
  amount: z.number().positive('Amount must be greater than 0').max(100000000),
  merchant: z.string().trim().max(100).optional().default(''),
  note: z.string().trim().max(300).optional().default(''),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD').optional(),
  is_recurring: z.boolean().optional().default(false),
  recurrence: z.enum(['weekly', 'monthly', 'yearly']).nullable().optional(),
  worth_it: z.enum(['worth', 'regret']).nullable().optional(),
});

const expenseUpdateSchema = expenseCreateSchema.partial();

const categorizeSchema = z.object({
  text: z.string().trim().min(1).max(300),
  isVoice: z.boolean().optional().default(false),
});

function learnRule(db: ReturnType<typeof getDb>, userId: number, merchant: string, note: string, categoryId: number): void {
  const key = extractMerchantKey(merchant, note);
  if (!key || key.length < 2) return;
  db.prepare(
    `INSERT INTO categorization_rules (user_id, keyword, category_id, hits)
     VALUES (?, ?, ?, 1)
     ON CONFLICT(user_id, keyword) DO UPDATE SET
       category_id = excluded.category_id,
       hits = categorization_rules.hits + 1`
  ).run(userId, key, categoryId);
}

function getUserCategoriesAndRules(db: ReturnType<typeof getDb>, userId: number) {
  const categories = db
    .prepare('SELECT id, name, kind FROM categories WHERE user_id IS NULL OR user_id = ?')
    .all(userId) as CategoryRef[];
  const rules = db
    .prepare('SELECT keyword, category_id, hits FROM categorization_rules WHERE user_id = ?')
    .all(userId) as LearnedRule[];
  return { categories, rules };
}

router.get('/', (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const { search, categoryId, accountId, startDate, endDate, worthIt, sortBy, sortDir, limit, offset } = req.query;

  const conditions: string[] = ['e.user_id = ?'];
  const params: unknown[] = [userId];

  if (typeof search === 'string' && search.trim()) {
    const q = `%${search.trim().toLowerCase()}%`;
    conditions.push('(LOWER(e.merchant) LIKE ? OR LOWER(e.note) LIKE ? OR LOWER(c.name) LIKE ?)');
    params.push(q, q, q);
  }
  if (categoryId && !Number.isNaN(Number(categoryId))) {
    conditions.push('e.category_id = ?');
    params.push(Number(categoryId));
  }
  if (accountId && !Number.isNaN(Number(accountId))) {
    conditions.push('e.account_id = ?');
    params.push(Number(accountId));
  }
  if (typeof startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    conditions.push('e.date >= ?');
    params.push(startDate);
  }
  if (typeof endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    conditions.push('e.date <= ?');
    params.push(endDate);
  }
  if (worthIt === 'worth' || worthIt === 'regret') {
    conditions.push('e.worth_it = ?');
    params.push(worthIt);
  }

  const sortColMap: Record<string, string> = {
    date: 'e.date',
    amount: 'e.amount',
    merchant: 'LOWER(e.merchant)',
    created_at: 'e.id',
  };
  const orderCol = sortColMap[String(sortBy || 'date')] || 'e.date';
  const orderDir = String(sortDir || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  const lim = Math.min(Math.max(Number(limit) || 200, 1), 1000);
  const off = Math.max(Number(offset) || 0, 0);

  const whereClause = conditions.join(' AND ');
  const expenses = db
    .prepare(
      `SELECT e.*, c.name as category_name, c.color as category_color, c.icon as category_icon, c.kind as category_kind,
              a.name as account_name, a.type as account_type
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
       JOIN accounts a ON a.id = e.account_id
       WHERE ${whereClause}
       ORDER BY ${orderCol} ${orderDir}, e.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, lim, off);

  const countRow = db
    .prepare(
      `SELECT COUNT(*) as total, COALESCE(SUM(e.amount), 0) as sum_amount
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
       WHERE ${whereClause}`
    )
    .get(...params) as { total: number; sum_amount: number };

  res.json({ expenses, total: countRow.total, sumAmount: countRow.sum_amount });
});

router.get('/recurring', (req: AuthRequest, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT e.*, c.name as category_name, c.color as category_color, a.name as account_name
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
       JOIN accounts a ON a.id = e.account_id
       WHERE e.user_id = ? AND e.is_recurring = 1 AND e.recurrence_source_id IS NULL
       ORDER BY e.next_due_date ASC`
    )
    .all(req.user!.id);
  res.json({ recurring: rows });
});

router.post('/categorize', (req: AuthRequest, res) => {
  const data = parseBody(categorizeSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const { categories, rules } = getUserCategoriesAndRules(db, req.user!.id);

  if (data.isVoice) {
    const parsed = parseVoiceExpense(data.text, categories, rules);
    res.json(parsed);
    return;
  }

  const matched = autoCategorize(data.text, categories, rules);
  res.json({
    categoryId: matched?.id ?? null,
    categoryName: matched?.name ?? null,
  });
});

router.post('/', (req: AuthRequest, res) => {
  const data = parseBody(expenseCreateSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const userId = req.user!.id;

  // Verify account belongs to user
  const account = db.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?').get(data.account_id, userId);
  if (!account) {
    res.status(400).json({ error: 'Selected account not found' });
    return;
  }

  const { categories, rules } = getUserCategoriesAndRules(db, userId);
  let categoryId = data.category_id;
  const guessed = autoCategorize(`${data.merchant} ${data.note}`, categories, rules);
  if (!categoryId) {
    categoryId = guessed?.id ?? categories[0]?.id;
  }

  const catExists = categories.find((c) => c.id === categoryId);
  if (!catExists) {
    res.status(400).json({ error: 'Selected category not found' });
    return;
  }

  const dateStr = data.date || new Date().toISOString().slice(0, 10);
  const recurrence = data.is_recurring ? data.recurrence || 'monthly' : null;
  const nextDue = data.is_recurring && recurrence ? addRecurrencePeriod(dateStr, recurrence) : null;

  const expenseId = db.transaction(() => {
    const result = db
      .prepare(
        `INSERT INTO expenses (user_id, account_id, category_id, amount, merchant, note, date, is_recurring, recurrence, next_due_date, worth_it)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        data.account_id,
        categoryId,
        data.amount,
        data.merchant,
        data.note,
        dateStr,
        data.is_recurring ? 1 : 0,
        recurrence,
        nextDue,
        data.worth_it ?? null
      );

    db.prepare('UPDATE accounts SET balance = balance - ? WHERE id = ?').run(data.amount, data.account_id);

    // Learn rule only when user explicitly selected/overrode the category
    if (data.merchant && data.category_overridden && (!guessed || guessed.id !== categoryId)) {
      learnRule(db, userId, data.merchant, data.note, categoryId!);
    }

    return Number(result.lastInsertRowid);
  })();

  evaluateUserAlertsAndBadges(db, userId);

  const created = db
    .prepare(
      `SELECT e.*, c.name as category_name, c.color as category_color, c.icon as category_icon, c.kind as category_kind,
              a.name as account_name, a.type as account_type
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
       JOIN accounts a ON a.id = e.account_id
       WHERE e.id = ?`
    )
    .get(expenseId);

  res.status(201).json({ expense: created });
});

router.patch('/:id', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const data = parseBody(expenseUpdateSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const userId = req.user!.id;
  const existing = db
    .prepare('SELECT * FROM expenses WHERE id = ? AND user_id = ?')
    .get(id, userId) as any;

  if (!existing) {
    res.status(404).json({ error: 'Expense not found' });
    return;
  }

  const nextAccountId = data.account_id ?? existing.account_id;
  const accCheck = db.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?').get(nextAccountId, userId);
  if (!accCheck) {
    res.status(400).json({ error: 'Account not found' });
    return;
  }

  const nextCategoryId = data.category_id ?? existing.category_id;
  const nextAmount = data.amount ?? existing.amount;
  const nextMerchant = data.merchant ?? existing.merchant;
  const nextNote = data.note ?? existing.note;
  const nextDate = data.date ?? existing.date;
  const nextIsRec = data.is_recurring !== undefined ? (data.is_recurring ? 1 : 0) : existing.is_recurring;
  const nextRecurrence = nextIsRec ? (data.recurrence ?? existing.recurrence ?? 'monthly') : null;
  const nextDue =
    nextIsRec && nextRecurrence
      ? existing.next_due_date || addRecurrencePeriod(nextDate, nextRecurrence)
      : null;
  const nextWorthIt = data.worth_it !== undefined ? data.worth_it : existing.worth_it;

  db.transaction(() => {
    // Restore old balance and deduct new balance
    db.prepare('UPDATE accounts SET balance = balance + ? WHERE id = ?').run(existing.amount, existing.account_id);
    db.prepare('UPDATE accounts SET balance = balance - ? WHERE id = ?').run(nextAmount, nextAccountId);

    db.prepare(
      `UPDATE expenses SET
        account_id = ?, category_id = ?, amount = ?, merchant = ?, note = ?,
        date = ?, is_recurring = ?, recurrence = ?, next_due_date = ?, worth_it = ?
       WHERE id = ?`
    ).run(
      nextAccountId,
      nextCategoryId,
      nextAmount,
      nextMerchant,
      nextNote,
      nextDate,
      nextIsRec,
      nextRecurrence,
      nextDue,
      nextWorthIt,
      id
    );

    if (data.category_id && data.category_id !== existing.category_id) {
      learnRule(db, userId, nextMerchant, nextNote, nextCategoryId);
    }
  })();

  evaluateUserAlertsAndBadges(db, userId);

  const updated = db
    .prepare(
      `SELECT e.*, c.name as category_name, c.color as category_color, c.icon as category_icon, c.kind as category_kind,
              a.name as account_name, a.type as account_type
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
       JOIN accounts a ON a.id = e.account_id
       WHERE e.id = ?`
    )
    .get(id);

  res.json({ expense: updated });
});

router.delete('/:id', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const userId = req.user!.id;

  const existing = db
    .prepare('SELECT id, account_id, amount FROM expenses WHERE id = ? AND user_id = ?')
    .get(id, userId) as { id: number; account_id: number; amount: number } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Expense not found' });
    return;
  }

  db.transaction(() => {
    db.prepare('UPDATE accounts SET balance = balance + ? WHERE id = ?').run(existing.amount, existing.account_id);
    db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
  })();

  res.json({ ok: true });
});

export default router;

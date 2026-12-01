import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';
import { parseBody } from '../utils/validate.js';

const router = Router();
router.use(requireAuth);

const goalSchema = z.object({
  name: z.string().trim().min(1, 'Goal name is required').max(80),
  target_amount: z.number().positive('Target amount must be positive').max(100000000),
  saved_amount: z.number().min(0).optional().default(0),
  target_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Target date must be YYYY-MM-DD'),
});

const addSavingsSchema = z.object({
  amount: z.number().positive('Amount must be positive').max(100000000),
});

router.get('/', (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;

  const goals = db.prepare('SELECT * FROM goals WHERE user_id = ? ORDER BY target_date ASC').all(userId) as Array<{
    id: number;
    user_id: number;
    name: string;
    target_amount: number;
    saved_amount: number;
    target_date: string;
    created_at: string;
  }>;

  const acceptedCuts = db
    .prepare("SELECT id, title, monthly_saving, goal_id FROM suggestions WHERE user_id = ? AND status = 'accepted'")
    .all(userId) as Array<{ id: number; title: string; monthly_saving: number; goal_id: number | null }>;

  const now = new Date();
  const enriched = goals.map((g) => {
    const linkedCuts = acceptedCuts.filter((c) => c.goal_id === g.id);
    const linkedMonthlySaving = Math.round(linkedCuts.reduce((s, c) => s + c.monthly_saving, 0) * 100) / 100;
    const remaining = Math.max(0, Math.round((g.target_amount - g.saved_amount) * 100) / 100);
    const pct = g.target_amount > 0 ? Math.min(100, Math.round((g.saved_amount / g.target_amount) * 100)) : 0;

    let predictedMonths: number | null = null;
    let predictedDate: string | null = null;
    if (remaining === 0) {
      predictedMonths = 0;
      predictedDate = now.toISOString().slice(0, 10);
    } else if (linkedMonthlySaving > 0) {
      predictedMonths = Math.ceil(remaining / linkedMonthlySaving);
      const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + predictedMonths, now.getUTCDate()));
      predictedDate = dt.toISOString().slice(0, 10);
    }

    return {
      ...g,
      remaining,
      pct,
      linked_cuts: linkedCuts,
      linked_monthly_saving: linkedMonthlySaving,
      predicted_months: predictedMonths,
      predicted_date: predictedDate,
    };
  });

  res.json({ goals: enriched });
});

router.post('/', (req: AuthRequest, res) => {
  const data = parseBody(goalSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const result = db
    .prepare('INSERT INTO goals (user_id, name, target_amount, saved_amount, target_date) VALUES (?, ?, ?, ?, ?)')
    .run(req.user!.id, data.name, data.target_amount, data.saved_amount, data.target_date);

  const goal = db.prepare('SELECT * FROM goals WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ goal });
});

router.patch('/:id', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const data = parseBody(goalSchema.partial(), req.body, res);
  if (!data) return;

  const db = getDb();
  const existing = db.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?').get(id, req.user!.id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Goal not found' });
    return;
  }

  db.prepare(
    'UPDATE goals SET name = ?, target_amount = ?, saved_amount = ?, target_date = ? WHERE id = ?'
  ).run(
    data.name ?? existing.name,
    data.target_amount ?? existing.target_amount,
    data.saved_amount ?? existing.saved_amount,
    data.target_date ?? existing.target_date,
    id
  );

  const goal = db.prepare('SELECT * FROM goals WHERE id = ?').get(id);
  res.json({ goal });
});

router.post('/:id/add-savings', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const data = parseBody(addSavingsSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const existing = db.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?').get(id, req.user!.id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Goal not found' });
    return;
  }

  const nextSaved = Math.round((existing.saved_amount + data.amount) * 100) / 100;
  db.prepare('UPDATE goals SET saved_amount = ? WHERE id = ?').run(nextSaved, id);

  const goal = db.prepare('SELECT * FROM goals WHERE id = ?').get(id);
  res.json({ goal });
});

router.delete('/:id', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const info = db.prepare('DELETE FROM goals WHERE id = ? AND user_id = ?').run(id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Goal not found' });
    return;
  }
  res.json({ ok: true });
});

export default router;

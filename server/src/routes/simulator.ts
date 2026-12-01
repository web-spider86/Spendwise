import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';
import { parseBody } from '../utils/validate.js';

const router = Router();
router.use(requireAuth);

const previewSchema = z.object({
  reductions: z.record(z.string(), z.number().min(0).max(100)),
  goalId: z.number().int().positive().nullable().optional(),
  baselineMonthlySaving: z.number().min(0).optional().default(0),
});

const applySchema = z.object({
  reductions: z.record(z.string(), z.number().min(0).max(100)),
});

function getMonthlyCategoryBaseline(db: ReturnType<typeof getDb>, userId: number) {
  const curMonth = new Date().toISOString().slice(0, 7);
  const categories = db
    .prepare('SELECT id, name, color, kind FROM categories WHERE user_id IS NULL OR user_id = ? ORDER BY id ASC')
    .all(userId) as Array<{ id: number; name: string; color: string; kind: string }>;

  const spendRows = db
    .prepare(
      `SELECT category_id, COALESCE(SUM(amount), 0) as total
       FROM expenses
       WHERE user_id = ? AND substr(date, 1, 7) = ?
       GROUP BY category_id`
    )
    .all(userId, curMonth) as Array<{ category_id: number; total: number }>;

  const spendMap = new Map(spendRows.map((r) => [r.category_id, Math.round(r.total * 100) / 100]));

  return categories
    .map((c) => ({
      category_id: c.id,
      name: c.name,
      color: c.color,
      kind: c.kind,
      current_spend: spendMap.get(c.id) || 0,
    }))
    .filter((c) => c.current_spend > 0);
}

router.get('/', (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const baseline = getMonthlyCategoryBaseline(db, userId);
  const goals = db.prepare('SELECT * FROM goals WHERE user_id = ? ORDER BY id ASC').all(userId);
  res.json({ categories: baseline, goals });
});

router.post('/preview', (req: AuthRequest, res) => {
  const data = parseBody(previewSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const userId = req.user!.id;
  const baseline = getMonthlyCategoryBaseline(db, userId);

  let currentMonthlySpend = 0;
  let newMonthlySpend = 0;

  const breakdown = baseline.map((cat) => {
    const pct = data.reductions[String(cat.category_id)] ?? 0;
    const clampedPct = Math.min(Math.max(pct, 0), 100);
    const saving = Math.round(cat.current_spend * (clampedPct / 100) * 100) / 100;
    const simulated = Math.round((cat.current_spend - saving) * 100) / 100;
    currentMonthlySpend += cat.current_spend;
    newMonthlySpend += simulated;
    return {
      ...cat,
      reduction_pct: clampedPct,
      simulated_spend: simulated,
      monthly_saving: saving,
    };
  });

  const monthlySaving = Math.round((currentMonthlySpend - newMonthlySpend) * 100) / 100;
  const yearlySaving = Math.round(monthlySaving * 12 * 100) / 100;

  let goalImpact: {
    goal_id: number;
    goal_name: string;
    remaining: number;
    months_before: number | null;
    months_after: number | null;
    months_sooner: number | null;
  } | null = null;

  if (data.goalId) {
    const goal = db.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?').get(data.goalId, userId) as
      | { id: number; name: string; target_amount: number; saved_amount: number; target_date: string }
      | undefined;

    if (goal) {
      const remaining = Math.max(0, goal.target_amount - goal.saved_amount);
      const baseRate =
        data.baselineMonthlySaving > 0
          ? data.baselineMonthlySaving
          : Math.max(100, (req.user!.monthly_income || 0) * 0.1);
      const newRate = baseRate + monthlySaving;
      const monthsBefore = remaining > 0 ? Math.ceil(remaining / baseRate) : 0;
      const monthsAfter = remaining > 0 && newRate > 0 ? Math.ceil(remaining / newRate) : 0;
      goalImpact = {
        goal_id: goal.id,
        goal_name: goal.name,
        remaining: Math.round(remaining * 100) / 100,
        months_before: monthsBefore,
        months_after: monthsAfter,
        months_sooner: Math.max(0, monthsBefore - monthsAfter),
      };
    }
  }

  res.json({
    current_monthly_spend: Math.round(currentMonthlySpend * 100) / 100,
    new_monthly_spend: Math.round(newMonthlySpend * 100) / 100,
    monthly_saving: monthlySaving,
    yearly_saving: yearlySaving,
    breakdown,
    goal_impact: goalImpact,
  });
});

router.post('/apply-budget', (req: AuthRequest, res) => {
  const data = parseBody(applySchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const userId = req.user!.id;
  const baseline = getMonthlyCategoryBaseline(db, userId);

  const upsert = db.prepare(
    `INSERT INTO budgets (user_id, category_id, monthly_limit)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id, category_id) DO UPDATE SET monthly_limit = excluded.monthly_limit`
  );

  let updatedCount = 0;
  db.transaction(() => {
    for (const cat of baseline) {
      const pct = Math.min(Math.max(data.reductions[String(cat.category_id)] ?? 0, 0), 100);
      const limit = Math.max(1, Math.round(cat.current_spend * (1 - pct / 100) * 100) / 100);
      upsert.run(userId, cat.category_id, limit);
      updatedCount++;
    }
  })();

  res.json({ ok: true, updatedCount });
});

export default router;

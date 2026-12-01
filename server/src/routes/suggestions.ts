import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';
import { parseBody } from '../utils/validate.js';
import { analyzeSpending, CategoryRecord, ExpenseRecord } from '../analysis/detectors.js';
import { evaluateUserAlertsAndBadges } from '../services/alerts.js';

const router = Router();
router.use(requireAuth);

const actionSchema = z.object({
  action: z.enum(['accept', 'dismiss', 'snooze', 'reset']),
  goal_id: z.number().int().positive().nullable().optional(),
  snooze_days: z.number().int().min(1).max(90).optional().default(7),
});

router.get('/', (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);

  const expenses = db.prepare('SELECT * FROM expenses WHERE user_id = ?').all(userId) as ExpenseRecord[];
  const categories = db
    .prepare('SELECT id, name, kind, color, icon FROM categories WHERE user_id IS NULL OR user_id = ?')
    .all(userId) as CategoryRecord[];

  const detected = analyzeSpending(expenses, categories, {
    now,
    smallThresholdOverride: req.user!.small_expense_threshold,
  });

  // Sync detected suggestions while preserving user actions
  const upsert = db.prepare(
    `INSERT INTO suggestions
     (user_id, fingerprint, type, title, detail, monthly_saving, yearly_saving, confidence, trigger_expense_ids, alternative_hint, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new')
     ON CONFLICT(user_id, fingerprint) DO UPDATE SET
       type = excluded.type,
       title = excluded.title,
       detail = excluded.detail,
       monthly_saving = excluded.monthly_saving,
       yearly_saving = excluded.yearly_saving,
       confidence = excluded.confidence,
       trigger_expense_ids = excluded.trigger_expense_ids,
       alternative_hint = excluded.alternative_hint`
  );

  db.transaction(() => {
    // Re-open expired snoozes
    db.prepare(
      "UPDATE suggestions SET status = 'new', snooze_until = NULL WHERE user_id = ? AND status = 'snoozed' AND snooze_until IS NOT NULL AND snooze_until <= ?"
    ).run(userId, todayStr);

    for (const d of detected) {
      upsert.run(
        userId,
        d.fingerprint,
        d.type,
        d.title,
        d.detail,
        d.monthly_saving,
        d.yearly_saving,
        d.confidence,
        JSON.stringify(d.trigger_expense_ids),
        d.alternative_hint
      );
    }
  })();

  const rows = db
    .prepare(
      `SELECT s.*, g.name as goal_name
       FROM suggestions s
       LEFT JOIN goals g ON g.id = s.goal_id
       WHERE s.user_id = ?
       ORDER BY s.monthly_saving DESC`
    )
    .all(userId) as any[];

  // Attach preview of triggering expenses
  const expById = new Map(expenses.map((e) => [e.id, e]));
  const catById = new Map(categories.map((c) => [c.id, c]));
  const enriched = rows.map((row) => {
    let ids: number[] = [];
    try {
      ids = JSON.parse(row.trigger_expense_ids || '[]');
    } catch {
      ids = [];
    }
    const trigger_expenses = ids
      .map((id) => expById.get(id))
      .filter((e): e is ExpenseRecord => Boolean(e))
      .slice(0, 8)
      .map((e) => ({
        id: e.id,
        date: e.date,
        merchant: e.merchant,
        amount: e.amount,
        note: e.note,
        category_name: catById.get(e.category_id)?.name || '',
      }));

    return {
      ...row,
      trigger_expense_ids: ids,
      trigger_expenses,
    };
  });

  const activeSuggestions = enriched.filter((s) => s.status === 'new');
  const acceptedCuts = enriched.filter((s) => s.status === 'accepted');

  const totalMonthlySaving = Math.round(activeSuggestions.reduce((s, r) => s + r.monthly_saving, 0) * 100) / 100;
  const totalYearlySaving = Math.round(totalMonthlySaving * 12 * 100) / 100;
  const acceptedMonthlySaving = Math.round(acceptedCuts.reduce((s, r) => s + r.monthly_saving, 0) * 100) / 100;

  res.json({
    suggestions: enriched,
    total_monthly_saving: totalMonthlySaving,
    total_yearly_saving: totalYearlySaving,
    accepted_monthly_saving: acceptedMonthlySaving,
    accepted_yearly_saving: Math.round(acceptedMonthlySaving * 12 * 100) / 100,
  });
});

router.post('/:id/action', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const data = parseBody(actionSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const userId = req.user!.id;
  const existing = db.prepare('SELECT * FROM suggestions WHERE id = ? AND user_id = ?').get(id, userId) as any;
  if (!existing) {
    res.status(404).json({ error: 'Suggestion not found' });
    return;
  }

  let status = existing.status;
  let snoozeUntil: string | null = null;
  let goalId: number | null = data.goal_id !== undefined ? data.goal_id : existing.goal_id;

  if (data.action === 'accept') {
    status = 'accepted';
  } else if (data.action === 'dismiss') {
    status = 'dismissed';
    goalId = null;
  } else if (data.action === 'snooze') {
    status = 'snoozed';
    const dt = new Date();
    dt.setUTCDate(dt.getUTCDate() + data.snooze_days);
    snoozeUntil = dt.toISOString().slice(0, 10);
  } else if (data.action === 'reset') {
    status = 'new';
    snoozeUntil = null;
  }

  if (goalId) {
    const gCheck = db.prepare('SELECT id FROM goals WHERE id = ? AND user_id = ?').get(goalId, userId);
    if (!gCheck) {
      res.status(400).json({ error: 'Goal not found' });
      return;
    }
  }

  db.prepare('UPDATE suggestions SET status = ?, snooze_until = ?, goal_id = ? WHERE id = ?').run(
    status,
    snoozeUntil,
    goalId,
    id
  );

  evaluateUserAlertsAndBadges(db, userId);

  const updated = db
    .prepare(
      `SELECT s.*, g.name as goal_name
       FROM suggestions s
       LEFT JOIN goals g ON g.id = s.goal_id
       WHERE s.id = ?`
    )
    .get(id);

  res.json({ suggestion: updated });
});

export default router;

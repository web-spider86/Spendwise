import { Router } from 'express';
import { getDb } from '../db/database.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';
import { evaluateUserAlertsAndBadges } from '../services/alerts.js';

const router = Router();
router.use(requireAuth);

function getMonthStrings(now = new Date()) {
  const curY = now.getUTCFullYear();
  const curM = now.getUTCMonth();
  const curKey = `${curY}-${String(curM + 1).padStart(2, '0')}`;
  const prevDate = new Date(Date.UTC(curY, curM - 1, 1));
  const prevKey = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, '0')}`;
  return { curKey, prevKey };
}

router.get('/', (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const { curKey, prevKey } = getMonthStrings(now);

  evaluateUserAlertsAndBadges(db, userId, todayStr);

  // Current month & last month totals
  const thisMonthTotal = (
    db
      .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE user_id = ? AND substr(date, 1, 7) = ?')
      .get(userId, curKey) as { total: number }
  ).total;

  const lastMonthTotal = (
    db
      .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE user_id = ? AND substr(date, 1, 7) = ?')
      .get(userId, prevKey) as { total: number }
  ).total;

  const totalBudget = (
    db.prepare('SELECT COALESCE(SUM(monthly_limit), 0) as total FROM budgets WHERE user_id = ?').get(userId) as {
      total: number;
    }
  ).total;

  const budgetedSpent = (
    db
      .prepare(
        `SELECT COALESCE(SUM(e.amount), 0) as total
         FROM expenses e
         JOIN budgets b ON b.user_id = e.user_id AND b.category_id = e.category_id
         WHERE e.user_id = ? AND substr(e.date, 1, 7) = ?`
      )
      .get(userId, curKey) as { total: number }
  ).total;

  const remainingBudget = totalBudget > 0 ? Math.round((totalBudget - budgetedSpent) * 100) / 100 : null;

  // Category breakdown for current month
  const categoryBreakdown = db
    .prepare(
      `SELECT c.id as category_id, c.name, c.color, c.kind, COALESCE(SUM(e.amount), 0) as total
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
       WHERE e.user_id = ? AND substr(e.date, 1, 7) = ?
       GROUP BY c.id
       ORDER BY total DESC`
    )
    .all(userId, curKey) as Array<{
      category_id: number;
      name: string;
      color: string;
      kind: 'need' | 'want' | 'saving';
      total: number;
    }>;

  const topCategories = categoryBreakdown.slice(0, 5);

  // Top 5 merchants this month
  const topMerchants = db
    .prepare(
      `SELECT CASE WHEN TRIM(merchant) = '' THEN 'Unspecified' ELSE merchant END as merchant,
              COUNT(*) as count,
              SUM(amount) as total
       FROM expenses
       WHERE user_id = ? AND substr(date, 1, 7) = ?
       GROUP BY LOWER(CASE WHEN TRIM(merchant) = '' THEN 'Unspecified' ELSE merchant END)
       ORDER BY total DESC
       LIMIT 5`
    )
    .all(userId, curKey);

  // Daily spending for current month
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const dailyRows = db
    .prepare(
      `SELECT date, SUM(amount) as total
       FROM expenses
       WHERE user_id = ? AND substr(date, 1, 7) = ?
       GROUP BY date`
    )
    .all(userId, curKey) as Array<{ date: string; total: number }>;
  const dailyMap = new Map(dailyRows.map((r) => [r.date, r.total]));
  const dailySpending = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${curKey}-${String(d).padStart(2, '0')}`;
    dailySpending.push({
      date: dateStr,
      day: d,
      total: Math.round((dailyMap.get(dateStr) || 0) * 100) / 100,
    });
  }

  // 6-month trend
  const sixMonthKeys: string[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    sixMonthKeys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  const trendRows = db
    .prepare(
      `SELECT substr(e.date, 1, 7) as month, c.kind, SUM(e.amount) as total
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
       WHERE e.user_id = ? AND substr(e.date, 1, 7) >= ?
       GROUP BY month, c.kind`
    )
    .all(userId, sixMonthKeys[0]) as Array<{ month: string; kind: string; total: number }>;

  const sixMonthTrend = sixMonthKeys.map((mk) => {
    const rows = trendRows.filter((r) => r.month === mk);
    const needs = rows.filter((r) => r.kind === 'need').reduce((s, r) => s + r.total, 0);
    const wants = rows.filter((r) => r.kind === 'want').reduce((s, r) => s + r.total, 0);
    const saving = rows.filter((r) => r.kind === 'saving').reduce((s, r) => s + r.total, 0);
    const dt = new Date(mk + '-01T00:00:00Z');
    const label = dt.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
    return {
      month: mk,
      label,
      total: Math.round((needs + wants + saving) * 100) / 100,
      needs: Math.round(needs * 100) / 100,
      wants: Math.round(wants * 100) / 100,
    };
  });

  // Needs vs Wants split
  const needsTotal = categoryBreakdown.filter((c) => c.kind === 'need').reduce((s, c) => s + c.total, 0);
  const wantsTotal = categoryBreakdown.filter((c) => c.kind === 'want').reduce((s, c) => s + c.total, 0);
  const savingTotal = categoryBreakdown.filter((c) => c.kind === 'saving').reduce((s, c) => s + c.total, 0);
  const splitDenom = needsTotal + wantsTotal + savingTotal;

  // Small-spend total (under threshold: default 10% of average expense)
  const avgRow = db
    .prepare('SELECT COALESCE(AVG(amount), 0) as avg_amt FROM expenses WHERE user_id = ?')
    .get(userId) as { avg_amt: number };
  const threshold =
    req.user!.small_expense_threshold && req.user!.small_expense_threshold > 0
      ? req.user!.small_expense_threshold
      : Math.round(avgRow.avg_amt * 0.1 * 100) / 100;

  const smallStats = db
    .prepare(
      `SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total
       FROM expenses
       WHERE user_id = ? AND substr(date, 1, 7) = ? AND amount <= ?`
    )
    .get(userId, curKey, threshold > 0 ? threshold : -1) as { cnt: number; total: number };

  const dayOfMonth = Math.max(1, now.getUTCDate());
  const projectedSmallMonthly = Math.round(((smallStats.total / dayOfMonth) * daysInMonth) * 100) / 100;

  // Weekly summary with one clear recommended action
  const sevenDaysAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6))
    .toISOString()
    .slice(0, 10);
  const fourteenDaysAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 13))
    .toISOString()
    .slice(0, 10);
  const eightDaysAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 7))
    .toISOString()
    .slice(0, 10);

  const thisWeekTotal = (
    db
      .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE user_id = ? AND date >= ? AND date <= ?')
      .get(userId, sevenDaysAgo, todayStr) as { total: number }
  ).total;
  const prevWeekTotal = (
    db
      .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE user_id = ? AND date >= ? AND date <= ?')
      .get(userId, fourteenDaysAgo, eightDaysAgo) as { total: number }
  ).total;

  const topSuggestion = db
    .prepare(
      `SELECT title, detail, monthly_saving, alternative_hint
       FROM suggestions
       WHERE user_id = ? AND status = 'new'
       ORDER BY monthly_saving DESC
       LIMIT 1`
    )
    .get(userId) as { title: string; detail: string; monthly_saving: number; alternative_hint: string } | undefined;

  const recommendedAction = topSuggestion
    ? `${topSuggestion.title}: ${topSuggestion.alternative_hint || topSuggestion.detail}`
    : wantsTotal > needsTotal * 0.6
      ? 'Review your top "want" category this week and set a monthly cap.'
      : 'Keep logging every expense—you are building a clear picture of your habits.';

  const badges = db.prepare('SELECT * FROM badges WHERE user_id = ? ORDER BY earned_at DESC').all(userId);
  const notifications = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(userId);

  res.json({
    thisMonthTotal: Math.round(thisMonthTotal * 100) / 100,
    lastMonthTotal: Math.round(lastMonthTotal * 100) / 100,
    totalBudget: Math.round(totalBudget * 100) / 100,
    remainingBudget,
    categoryBreakdown,
    topCategories,
    topMerchants,
    dailySpending,
    sixMonthTrend,
    needsVsWants: {
      needs: Math.round(needsTotal * 100) / 100,
      wants: Math.round(wantsTotal * 100) / 100,
      saving: Math.round(savingTotal * 100) / 100,
      needsPct: splitDenom > 0 ? Math.round((needsTotal / splitDenom) * 100) : 0,
      wantsPct: splitDenom > 0 ? Math.round((wantsTotal / splitDenom) * 100) : 0,
      savingPct: splitDenom > 0 ? Math.round((savingTotal / splitDenom) * 100) : 0,
    },
    smallSpend: {
      threshold,
      count: smallStats.cnt,
      thisMonthTotal: Math.round(smallStats.total * 100) / 100,
      projectedMonthly: projectedSmallMonthly,
      projectedYearly: Math.round(projectedSmallMonthly * 12 * 100) / 100,
    },
    weeklySummary: {
      thisWeekTotal: Math.round(thisWeekTotal * 100) / 100,
      prevWeekTotal: Math.round(prevWeekTotal * 100) / 100,
      recommendedAction,
    },
    badges,
    notifications,
  });
});

router.get('/monthly', (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const month =
    typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : new Date().toISOString().slice(0, 7);

  const expenses = db
    .prepare(
      `SELECT e.*, c.name as category_name, c.kind as category_kind, a.name as account_name
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
       JOIN accounts a ON a.id = e.account_id
       WHERE e.user_id = ? AND substr(e.date, 1, 7) = ?
       ORDER BY e.date DESC`
    )
    .all(userId, month) as any[];

  const byCategory = db
    .prepare(
      `SELECT c.name, c.kind, COUNT(*) as count, SUM(e.amount) as total
       FROM expenses e
       JOIN categories c ON c.id = e.category_id
       WHERE e.user_id = ? AND substr(e.date, 1, 7) = ?
       GROUP BY c.id
       ORDER BY total DESC`
    )
    .all(userId, month);

  const total = expenses.reduce((s, e) => s + e.amount, 0);

  res.json({
    month,
    total: Math.round(total * 100) / 100,
    count: expenses.length,
    byCategory,
    expenses,
  });
});

router.get('/notifications', (req: AuthRequest, res) => {
  const db = getDb();
  const notifications = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
    .all(req.user!.id);
  res.json({ notifications });
});

router.post('/notifications/read', (req: AuthRequest, res) => {
  const db = getDb();
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

export default router;

import Database from 'better-sqlite3';

export function evaluateUserAlertsAndBadges(db: Database.Database, userId: number, todayStr = new Date().toISOString().slice(0, 10)): void {
  const monthPrefix = todayStr.slice(0, 7);

  // 1. Budget 80% and 100% alerts
  const budgets = db
    .prepare(
      `SELECT b.category_id, b.monthly_limit, c.name as category_name,
              COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.user_id = b.user_id AND e.category_id = b.category_id AND substr(e.date, 1, 7) = ?), 0) as spent
       FROM budgets b
       JOIN categories c ON c.id = b.category_id
       WHERE b.user_id = ?`
    )
    .all(monthPrefix, userId) as Array<{
      category_id: number;
      monthly_limit: number;
      category_name: string;
      spent: number;
    }>;

  const insertNotif = db.prepare(
    `INSERT OR IGNORE INTO notifications (user_id, type, title, message, unique_key)
     VALUES (?, ?, ?, ?, ?)`
  );

  for (const b of budgets) {
    if (b.monthly_limit <= 0) continue;
    const pct = (b.spent / b.monthly_limit) * 100;
    if (pct >= 100) {
      insertNotif.run(
        userId,
        'budget_exceeded',
        `${b.category_name} budget reached 100%`,
        `You've spent ${b.spent.toFixed(2)} of your ${b.monthly_limit.toFixed(2)} monthly limit for ${b.category_name}.`,
        `budget_100_${b.category_id}_${monthPrefix}`
      );
    } else if (pct >= 80) {
      insertNotif.run(
        userId,
        'budget_warning',
        `${b.category_name} budget at ${Math.round(pct)}%`,
        `You've used ${b.spent.toFixed(2)} of your ${b.monthly_limit.toFixed(2)} limit for ${b.category_name}.`,
        `budget_80_${b.category_id}_${monthPrefix}`
      );
    }
  }

  // 2. Daily and weekly spending limits
  const user = db
    .prepare('SELECT daily_limit, weekly_limit FROM users WHERE id = ?')
    .get(userId) as { daily_limit: number | null; weekly_limit: number | null } | undefined;

  if (user?.daily_limit && user.daily_limit > 0) {
    const dailyRow = db
      .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE user_id = ? AND date = ?')
      .get(userId, todayStr) as { total: number };
    if (dailyRow.total > user.daily_limit) {
      insertNotif.run(
        userId,
        'daily_limit',
        'Daily spending limit exceeded',
        `Today's spending (${dailyRow.total.toFixed(2)}) exceeded your daily limit of ${user.daily_limit.toFixed(2)}.`,
        `daily_limit_${todayStr}`
      );
    }
  }

  if (user?.weekly_limit && user.weekly_limit > 0) {
    const dt = new Date(todayStr + 'T00:00:00Z');
    const dayOfWeek = dt.getUTCDay(); // 0=Sun
    const diffToMon = (dayOfWeek + 6) % 7;
    const weekStart = new Date(dt);
    weekStart.setUTCDate(dt.getUTCDate() - diffToMon);
    const weekStartStr = weekStart.toISOString().slice(0, 10);

    const weeklyRow = db
      .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE user_id = ? AND date >= ? AND date <= ?')
      .get(userId, weekStartStr, todayStr) as { total: number };
    if (weeklyRow.total > user.weekly_limit) {
      insertNotif.run(
        userId,
        'weekly_limit',
        'Weekly spending limit exceeded',
        `This week's spending (${weeklyRow.total.toFixed(2)}) exceeded your weekly limit of ${user.weekly_limit.toFixed(2)}.`,
        `weekly_limit_${weekStartStr}`
      );
    }
  }

  // 3. Evaluate badges & streaks
  const insertBadge = db.prepare(
    `INSERT OR IGNORE INTO badges (user_id, code, name, description) VALUES (?, ?, ?, ?)`
  );

  const expCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM expenses WHERE user_id = ?').get(userId) as { cnt: number }
  ).cnt;
  if (expCount >= 1) {
    insertBadge.run(userId, 'first_expense', 'First Step', 'Logged your first expense in SpendWise');
  }

  const acceptedCuts = (
    db.prepare("SELECT COUNT(*) as cnt FROM suggestions WHERE user_id = ? AND status = 'accepted'").get(userId) as {
      cnt: number;
    }
  ).cnt;
  if (acceptedCuts >= 1) {
    insertBadge.run(userId, 'first_cut', 'First Cut Accepted', 'Accepted your first savings suggestion');
  }

  const worthTagged = (
    db.prepare('SELECT COUNT(*) as cnt FROM expenses WHERE user_id = ? AND worth_it IS NOT NULL').get(userId) as {
      cnt: number;
    }
  ).cnt;
  if (worthTagged >= 5) {
    insertBadge.run(userId, 'mindful_spender', 'Mindful Tracker', 'Reflected on 5+ purchases with Worth It / Regret');
  }

  // Check 7 days within total monthly budget (if budgets exist)
  if (budgets.length > 0) {
    const totalLimit = budgets.reduce((s, b) => s + b.monthly_limit, 0);
    const totalSpent = budgets.reduce((s, b) => s + b.spent, 0);
    const daysCount = (
      db
        .prepare('SELECT COUNT(DISTINCT date) as cnt FROM expenses WHERE user_id = ? AND substr(date, 1, 7) = ?')
        .get(userId, monthPrefix) as { cnt: number }
    ).cnt;
    if (totalSpent <= totalLimit && daysCount >= 7) {
      insertBadge.run(userId, 'streak_7d', '7 Days Within Budget', 'Tracked 7+ active days this month staying under budget');
    }
  }
}

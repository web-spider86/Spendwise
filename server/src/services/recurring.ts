import Database from 'better-sqlite3';

export function addRecurrencePeriod(dateStr: string, recurrence: 'weekly' | 'monthly' | 'yearly'): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  if (recurrence === 'weekly') {
    dt.setUTCDate(dt.getUTCDate() + 7);
  } else if (recurrence === 'monthly') {
    const targetMonth = dt.getUTCMonth() + 1;
    dt.setUTCMonth(targetMonth);
  } else if (recurrence === 'yearly') {
    dt.setUTCFullYear(dt.getUTCFullYear() + 1);
  }
  return dt.toISOString().slice(0, 10);
}

/**
 * Generates due recurring expenses up to `todayStr` (YYYY-MM-DD) and advances `next_due_date`
 * on the template row so each cycle is generated at most once.
 * Also creates bill due-date reminder notifications for bills due within the next 3 days.
 */
export function processRecurringExpenses(db: Database.Database, todayStr = new Date().toISOString().slice(0, 10)): number {
  let createdCount = 0;

  const templates = db
    .prepare(
      `SELECT id, user_id, account_id, category_id, amount, merchant, note, date, recurrence, next_due_date
       FROM expenses
       WHERE is_recurring = 1 AND recurrence IS NOT NULL AND recurrence_source_id IS NULL`
    )
    .all() as Array<{
      id: number;
      user_id: number;
      account_id: number;
      category_id: number;
      amount: number;
      merchant: string;
      note: string;
      date: string;
      recurrence: 'weekly' | 'monthly' | 'yearly';
      next_due_date: string | null;
    }>;

  const insertExpense = db.prepare(
    `INSERT INTO expenses (user_id, account_id, category_id, amount, merchant, note, date, is_recurring, recurrence, next_due_date, recurrence_source_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?)`
  );
  const updateAccount = db.prepare('UPDATE accounts SET balance = balance - ? WHERE id = ?');
  const updateTemplateNext = db.prepare('UPDATE expenses SET next_due_date = ? WHERE id = ?');
  const insertNotif = db.prepare(
    `INSERT OR IGNORE INTO notifications (user_id, type, title, message, unique_key)
     VALUES (?, 'bill_reminder', ?, ?, ?)`
  );

  const tx = db.transaction(() => {
    for (const tpl of templates) {
      let nextDue = tpl.next_due_date || addRecurrencePeriod(tpl.date, tpl.recurrence);
      let safety = 0;
      while (nextDue <= todayStr && safety < 24) {
        insertExpense.run(
          tpl.user_id,
          tpl.account_id,
          tpl.category_id,
          tpl.amount,
          tpl.merchant,
          tpl.note ? `${tpl.note} (Auto-recurring)` : 'Auto-recurring',
          nextDue,
          tpl.id
        );
        updateAccount.run(tpl.amount, tpl.account_id);
        createdCount++;
        nextDue = addRecurrencePeriod(nextDue, tpl.recurrence);
        safety++;
      }
      updateTemplateNext.run(nextDue, tpl.id);

      // Check if upcoming bill is within 3 days
      const dueMs = Date.parse(nextDue + 'T00:00:00Z');
      const todayMs = Date.parse(todayStr + 'T00:00:00Z');
      const diffDays = Math.round((dueMs - todayMs) / (1000 * 60 * 60 * 24));
      if (diffDays >= 0 && diffDays <= 3) {
        const label = tpl.merchant || 'Recurring bill';
        insertNotif.run(
          tpl.user_id,
          `Upcoming bill: ${label}`,
          `${label} (${tpl.amount.toFixed(2)}) is due on ${nextDue}.`,
          `bill_${tpl.id}_${nextDue}`
        );
      }
    }
  });

  tx();
  return createdCount;
}

export function startRecurringJob(db: Database.Database): NodeJS.Timeout {
  // Run immediately on startup
  try {
    processRecurringExpenses(db);
  } catch (err) {
    console.error('Recurring expense job startup error:', err);
  }
  // Run daily (every 24 hours)
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  return setInterval(() => {
    try {
      processRecurringExpenses(db);
    } catch (err) {
      console.error('Recurring expense job interval error:', err);
    }
  }, ONE_DAY_MS);
}

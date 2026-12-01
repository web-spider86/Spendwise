import bcrypt from 'bcryptjs';
import { getDb, closeDb } from './database.js';
import { analyzeSpending } from '../analysis/detectors.js';
import { evaluateUserAlertsAndBadges } from '../services/alerts.js';

function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function daysAgo(n: number, base = new Date()): string {
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() - n));
  return formatDate(d);
}

function monthsAgoDay(monthsBack: number, dayOfMonth: number, base = new Date()): string {
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth() - monthsBack;
  const maxDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const clampedDay = Math.min(dayOfMonth, maxDay, monthsBack === 0 ? base.getUTCDate() : maxDay);
  const d = new Date(Date.UTC(y, m, clampedDay));
  return formatDate(d);
}

export function runSeed(forceReset = true): void {
  const db = getDb();
  const now = new Date();
  const demoEmail = 'demo@spendwise.local';

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(demoEmail) as { id: number } | undefined;
  if (existing) {
    if (!forceReset) return;
    db.prepare('DELETE FROM users WHERE id = ?').run(existing.id);
  }

  const passwordHash = bcrypt.hashSync('demo1234', 10);

  const userResult = db
    .prepare(
      `INSERT INTO users (name, email, password_hash, currency, monthly_income, plan, cooling_off_threshold, daily_limit, weekly_limit, onboarded)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    )
    .run('Alex Demo', demoEmail, passwordHash, 'USD', 4200, 'premium', 60, 150, 600);

  const userId = Number(userResult.lastInsertRowid);

  // Accounts
  const accInsert = db.prepare('INSERT INTO accounts (user_id, name, type, balance) VALUES (?, ?, ?, ?)');
  const cashId = Number(accInsert.run(userId, 'Cash Wallet', 'cash', 285).lastInsertRowid);
  const bankId = Number(accInsert.run(userId, 'Main Checking', 'bank', 4320).lastInsertRowid);
  const cardId = Number(accInsert.run(userId, 'Rewards Card', 'card', 1240).lastInsertRowid);
  const walletId = Number(accInsert.run(userId, 'Digital Wallet', 'wallet', 195).lastInsertRowid);

  // Categories map
  const cats = db.prepare('SELECT id, name, kind FROM categories WHERE user_id IS NULL').all() as Array<{
    id: number;
    name: string;
    kind: 'need' | 'want' | 'saving';
  }>;
  const catId = (name: string): number => {
    const found = cats.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!found) throw new Error(`Missing default category: ${name}`);
    return found.id;
  };

  const expInsert = db.prepare(
    `INSERT INTO expenses (user_id, account_id, category_id, amount, merchant, note, date, is_recurring, recurrence, next_due_date, worth_it)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const addExp = (
    accountId: number,
    categoryName: string,
    amount: number,
    merchant: string,
    note: string,
    date: string,
    opts: {
      isRecurring?: boolean;
      recurrence?: 'weekly' | 'monthly' | 'yearly' | null;
      nextDueDate?: string | null;
      worthIt?: 'worth' | 'regret' | null;
    } = {}
  ) => {
    expInsert.run(
      userId,
      accountId,
      catId(categoryName),
      amount,
      merchant,
      note,
      date,
      opts.isRecurring ? 1 : 0,
      opts.recurrence ?? null,
      opts.nextDueDate ?? null,
      opts.worthIt ?? null
    );
  };

  // Next month date helper for upcoming bills
  const nextMonthDate = (day: number): string => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, day));
    return formatDate(d);
  };

  const tx = db.transaction(() => {
    // 6 months of baseline expenses (monthsBack = 5 down to 0)
    for (let m = 5; m >= 0; m--) {
      // Rent (recurring template on m === 0)
      addExp(bankId, 'Rent', 1200, 'Oakwood Apartments', 'Monthly rent', monthsAgoDay(m, 1, now), {
        isRecurring: m === 0,
        recurrence: m === 0 ? 'monthly' : null,
        nextDueDate: m === 0 ? nextMonthDate(1) : null,
        worthIt: 'worth',
      });

      // Utilities
      addExp(bankId, 'Utilities', 92 + (m % 3) * 8, 'City Power & Water', 'Electric & water bill', monthsAgoDay(m, 5, now), {
        worthIt: 'worth',
      });
      addExp(bankId, 'Utilities', 55, 'FiberNet', 'Home internet', monthsAgoDay(m, 10, now), {
        worthIt: 'worth',
      });

      // Groceries (weekly-ish trips)
      addExp(cardId, 'Groceries', 78.4, 'FreshMart', 'Weekly groceries', monthsAgoDay(m, 3, now), { worthIt: 'worth' });
      addExp(cardId, 'Groceries', 84.2, 'FreshMart', 'Weekly groceries', monthsAgoDay(m, 12, now), { worthIt: 'worth' });
      if (m > 0 || now.getUTCDate() >= 18) {
        addExp(cardId, 'Groceries', 71.5, 'GreenGrocer', 'Produce and pantry', monthsAgoDay(m, 18, now), { worthIt: 'worth' });
      }
      if (m > 0 || now.getUTCDate() >= 25) {
        addExp(cardId, 'Groceries', 69.9, 'FreshMart', 'Groceries restock', monthsAgoDay(m, 25, now), { worthIt: 'worth' });
      }

      // Transport
      addExp(walletId, 'Transport', 32, 'Metro Transit', 'Monthly transit pass top-up', monthsAgoDay(m, 2, now), {
        worthIt: 'worth',
      });
      addExp(cardId, 'Transport', 18.5, 'Uber', 'Airport / late ride', monthsAgoDay(m, 14, now));

      // Health (every 2 months)
      if (m % 2 === 0) {
        addExp(cardId, 'Health', 28, 'CarePlus Pharmacy', 'Vitamins & pharmacy', monthsAgoDay(m, 9, now), { worthIt: 'worth' });
      }

      // 3 Forgotten Subscriptions (2 overlapping streaming + 1 price hike) + 1 valued sub
      // Streaming #1: StreamFlix (no worth_it signal)
      addExp(cardId, 'Subscriptions', 15.99, 'StreamFlix', 'Streaming plan', monthsAgoDay(m, 4, now), {
        isRecurring: m === 0,
        recurrence: m === 0 ? 'monthly' : null,
        nextDueDate: m === 0 ? nextMonthDate(4) : null,
      });

      // Streaming #2 (overlapping in Subscriptions): CineBox+ (no worth_it signal)
      addExp(cardId, 'Subscriptions', 14.99, 'CineBox+', 'Movie streaming', monthsAgoDay(m, 8, now), {
        isRecurring: m === 0,
        recurrence: m === 0 ? 'monthly' : null,
        nextDueDate: m === 0 ? nextMonthDate(8) : null,
      });

      // Subscription #3 with price hike: CloudFit Pro ($19.99 -> $29.99 in recent 2 months)
      const cloudFitAmt = m <= 1 ? 29.99 : 19.99;
      addExp(cardId, 'Subscriptions', cloudFitAmt, 'CloudFit Pro', 'Fitness app membership', monthsAgoDay(m, 11, now), {
        isRecurring: m === 0,
        recurrence: m === 0 ? 'monthly' : null,
        nextDueDate: m === 0 ? nextMonthDate(11) : null,
      });

      // Valued subscription: Spotify (marked worth)
      addExp(cardId, 'Subscriptions', 10.99, 'Spotify', 'Music streaming (used daily)', monthsAgoDay(m, 15, now), {
        worthIt: 'worth',
      });

      // Baseline Food Delivery in prior months (~$65-80/mo)
      if (m > 0) {
        addExp(cardId, 'Food Delivery', 34.5, 'Uber Eats', 'Weeknight dinner delivery', monthsAgoDay(m, 7, now));
        addExp(cardId, 'Food Delivery', 38.0, 'DoorDash', 'Weekend takeout', monthsAgoDay(m, 20, now));
      }

      // Dining Out
      addExp(cardId, 'Dining Out', 46.0, 'Bistro Corner', 'Dinner with friends', monthsAgoDay(m, 16, now), {
        worthIt: 'worth',
      });
      if (m === 1 || m === 2) {
        addExp(cardId, 'Dining Out', 52.0, 'Urban Grill', 'Impulse late dinner', monthsAgoDay(m, 22, now), {
          worthIt: 'regret',
        });
      }

      // Small daily tea/snack purchases (4-5 times a month at Corner Chai & Tea)
      const teaDays = [2, 6, 10, 14, 19, 24];
      for (const td of teaDays) {
        if (m === 0 && td > now.getUTCDate()) continue;
        addExp(cashId, 'Dining Out', 4.5, 'Corner Chai & Tea', 'Afternoon tea and samosa', monthsAgoDay(m, td, now));
      }

      // Entertainment / Shopping occasional regrets
      if (m === 2 || m === 0) {
        addExp(cardId, 'Shopping', 68.0, 'MegaMart Online', 'Impulse gadget accessory', monthsAgoDay(m, 6, now), {
          worthIt: 'regret',
        });
      }
      if (m === 1) {
        addExp(cardId, 'Shopping', 54.0, 'TrendWear', 'Flash sale jacket never worn', monthsAgoDay(m, 17, now), {
          worthIt: 'regret',
        });
      }
    }

    // Current-month Food Delivery SPIKE (well above 1.4x prior ~$72.50 average!)
    const spikeDays = [0, 1, 2, 3, 4, 5, 6];
    const deliveryItems = [
      { amt: 39.5, merch: 'Uber Eats', note: 'Thai takeout delivery', regret: false },
      { amt: 44.0, merch: 'DoorDash', note: 'Late night burgers', regret: true },
      { amt: 36.75, merch: 'Uber Eats', note: 'Lunch bowl delivery', regret: false },
      { amt: 48.2, merch: 'DoorDash', note: 'Pizza night delivery', regret: true },
      { amt: 35.0, merch: 'Uber Eats', note: 'Sushi delivery', regret: false },
      { amt: 42.5, merch: 'GrubHub', note: 'Weekend brunch delivery', regret: false },
    ];
    deliveryItems.forEach((item, idx) => {
      const day = Math.max(1, now.getUTCDate() - spikeDays[idx]);
      addExp(cardId, 'Food Delivery', item.amt, item.merch, item.note, monthsAgoDay(0, day, now), {
        worthIt: item.regret ? 'regret' : null,
      });
    });

    // Extra recent small tea/coffee runs this week so small-expense detector pops clearly
    for (let d = 0; d <= 4; d++) {
      addExp(cashId, 'Dining Out', 4.75, 'Corner Chai & Tea', 'Daily tea & snack', daysAgo(d, now));
    }

    // Extra recent Shopping regret
    addExp(cardId, 'Shopping', 89.0, 'MegaMart Online', 'Impulse desk lamp', daysAgo(2, now), {
      worthIt: 'regret',
    });

    // Budgets (crafted so Groceries=green, Dining Out=amber ~85%, Food Delivery=red >100%)
    const budgetInsert = db.prepare('INSERT INTO budgets (user_id, category_id, monthly_limit) VALUES (?, ?, ?)');
    budgetInsert.run(userId, catId('Rent'), 1200);
    budgetInsert.run(userId, catId('Groceries'), 380);
    budgetInsert.run(userId, catId('Dining Out'), 110);
    budgetInsert.run(userId, catId('Food Delivery'), 120);
    budgetInsert.run(userId, catId('Subscriptions'), 60);
    budgetInsert.run(userId, catId('Shopping'), 100);
    budgetInsert.run(userId, catId('Transport'), 90);

    // Savings Goals
    const goalInsert = db.prepare(
      'INSERT INTO goals (user_id, name, target_amount, saved_amount, target_date) VALUES (?, ?, ?, ?, ?)'
    );
    const future6m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 6, 15));
    const future4m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 4, 1));
    goalInsert.run(userId, 'Emergency Fund', 5000, 1850, formatDate(future6m));
    goalInsert.run(userId, 'Summer Getaway', 1500, 420, formatDate(future4m));

    // Wishlist cooling-off item
    const remindAt = new Date(now.getTime() + 18 * 60 * 60 * 1000).toISOString();
    db.prepare(
      `INSERT INTO wishlist_items (user_id, account_id, category_id, amount, merchant, note, remind_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting')`
    ).run(userId, cardId, catId('Shopping'), 149.99, 'TechZone', 'Noise-canceling earbuds (cooling off)', remindAt);
  });

  tx();

  // Generate suggestions and alerts right away
  const allExpenses = db.prepare('SELECT * FROM expenses WHERE user_id = ?').all(userId) as any[];
  const allCats = db.prepare('SELECT * FROM categories WHERE user_id IS NULL OR user_id = ?').all(userId) as any[];
  const detected = analyzeSpending(allExpenses, allCats, { now });

  const insertSug = db.prepare(
    `INSERT OR IGNORE INTO suggestions
     (user_id, fingerprint, type, title, detail, monthly_saving, yearly_saving, confidence, trigger_expense_ids, alternative_hint, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new')`
  );
  for (const s of detected) {
    insertSug.run(
      userId,
      s.fingerprint,
      s.type,
      s.title,
      s.detail,
      s.monthly_saving,
      s.yearly_saving,
      s.confidence,
      JSON.stringify(s.trigger_expense_ids),
      s.alternative_hint
    );
  }

  evaluateUserAlertsAndBadges(db, userId, formatDate(now));
  console.log(`Seeded demo user (${demoEmail} / demo1234) with ${allExpenses.length} expenses and ${detected.length} suggestions.`);
}

// Run when executed directly as `tsx src/db/seed.ts`
const isMain = process.argv[1] && process.argv[1].includes('seed');
if (isMain) {
  runSeed(true);
  closeDb();
}

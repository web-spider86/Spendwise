import Database from 'better-sqlite3';
import { AuthUser } from '../middleware/auth.js';
import { analyzeSpending, CategoryRecord, ExpenseRecord } from '../analysis/detectors.js';

export interface ChatResponse {
  reply: string;
  metrics: Array<{ label: string; value: string }>;
  followUps: string[];
}

function fmt(amount: number, currency: string): string {
  const code = (currency || 'USD').toUpperCase();
  try {
    const locale = code === 'PKR' ? 'en-PK' : 'en-US';
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      maximumFractionDigits: code === 'PKR' || code === 'JPY' || code === 'KRW' ? 0 : 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}

export function generateChatReply(
  db: Database.Database,
  user: AuthUser,
  rawMessage: string,
  now: Date = new Date()
): ChatResponse {
  const msg = rawMessage.trim();
  const lower = msg.toLowerCase();
  const cur = user.currency || 'USD';
  const curMonth = now.toISOString().slice(0, 7);
  const prevDt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const prevMonth = `${prevDt.getUTCFullYear()}-${String(prevDt.getUTCMonth() + 1).padStart(2, '0')}`;

  const expenses = db.prepare('SELECT * FROM expenses WHERE user_id = ?').all(user.id) as ExpenseRecord[];
  const categories = db
    .prepare('SELECT id, name, kind, color, icon FROM categories WHERE user_id IS NULL OR user_id = ?')
    .all(user.id) as CategoryRecord[];
  const catMap = new Map(categories.map((c) => [c.id, c]));

  const thisMonthExpenses = expenses.filter((e) => e.date.startsWith(curMonth));
  const lastMonthExpenses = expenses.filter((e) => e.date.startsWith(prevMonth));

  const thisMonthTotal = thisMonthExpenses.reduce((s, e) => s + e.amount, 0);
  const lastMonthTotal = lastMonthExpenses.reduce((s, e) => s + e.amount, 0);

  const needsTotal = thisMonthExpenses
    .filter((e) => catMap.get(e.category_id)?.kind === 'need')
    .reduce((s, e) => s + e.amount, 0);
  const wantsTotal = thisMonthExpenses
    .filter((e) => catMap.get(e.category_id)?.kind === 'want')
    .reduce((s, e) => s + e.amount, 0);
  const wantsPct = thisMonthTotal > 0 ? Math.round((wantsTotal / thisMonthTotal) * 100) : 0;

  const budgets = db
    .prepare(
      `SELECT b.category_id, b.monthly_limit, c.name as category_name
       FROM budgets b JOIN categories c ON c.id = b.category_id
       WHERE b.user_id = ?`
    )
    .all(user.id) as Array<{ category_id: number; monthly_limit: number; category_name: string }>;

  const goals = db
    .prepare('SELECT id, name, target_amount, saved_amount, target_date FROM goals WHERE user_id = ?')
    .all(user.id) as Array<{
      id: number;
      name: string;
      target_amount: number;
      saved_amount: number;
      target_date: string;
    }>;

  const suggestions = analyzeSpending(expenses, categories, {
    now,
    smallThresholdOverride: user.small_expense_threshold,
  });

  // 1. Check What-If percentage cut simulation e.g. "what if I cut food delivery by 50%"
  const whatIfMatch = lower.match(/(?:cut|reduce|save|trim)\s+([a-z\s]+?)\s+(?:by\s+)?(\d{1,3})\s*%/i);
  if (whatIfMatch) {
    const targetText = whatIfMatch[1].trim().toLowerCase();
    const pct = Math.min(100, Math.max(1, Number(whatIfMatch[2])));
    const matchedCat = categories.find((c) => targetText.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(targetText));

    if (matchedCat) {
      const catSpend = thisMonthExpenses
        .filter((e) => e.category_id === matchedCat.id)
        .reduce((s, e) => s + e.amount, 0);
      const monthlySave = (catSpend * pct) / 100;
      const yearlySave = monthlySave * 12;
      const firstGoal = goals[0];
      let goalNote = '';
      if (firstGoal && monthlySave > 0) {
        const rem = Math.max(0, firstGoal.target_amount - firstGoal.saved_amount);
        const months = Math.ceil(rem / monthlySave);
        goalNote = ` At that pace alone, it covers the remaining ${fmt(rem, cur)} for "${firstGoal.name}" in ~${months} months.`;
      }

      return {
        reply: `If you cut **${matchedCat.name}** (currently ${fmt(catSpend, cur)} this month) by **${pct}%**, you would save **${fmt(monthlySave, cur)}/month** (${fmt(yearlySave, cur)}/year).${goalNote}`,
        metrics: [
          { label: `${matchedCat.name} now`, value: fmt(catSpend, cur) },
          { label: `Monthly saving (${pct}%)`, value: fmt(monthlySave, cur) },
          { label: 'Yearly saving', value: fmt(yearlySave, cur) },
        ],
        followUps: ['What can I stop right now?', 'How are my budgets doing?', 'Show my goals progress'],
      };
    }
  }

  // 2. Check specific category or merchant inquiry
  const matchedCategory = categories.find((c) => lower.includes(c.name.toLowerCase()));
  if (
    matchedCategory &&
    /(how much|spend|spent|total|about|check|show|why|high|spike)/i.test(lower)
  ) {
    const catExpenses = thisMonthExpenses.filter((e) => e.category_id === matchedCategory.id);
    const catTotal = catExpenses.reduce((s, e) => s + e.amount, 0);
    const budget = budgets.find((b) => b.category_id === matchedCategory.id);
    const budgetNote = budget
      ? ` Your monthly budget is ${fmt(budget.monthly_limit, cur)} (${Math.round((catTotal / budget.monthly_limit) * 100)}% used).`
      : ' You do not have a budget set for this category yet.';

    return {
      reply: `This month you've spent **${fmt(catTotal, cur)}** on **${matchedCategory.name}** across ${catExpenses.length} transaction(s).${budgetNote}`,
      metrics: [
        { label: matchedCategory.name, value: fmt(catTotal, cur) },
        { label: 'Transactions', value: String(catExpenses.length) },
        ...(budget ? [{ label: 'Budget limit', value: fmt(budget.monthly_limit, cur) }] : []),
      ],
      followUps: [
        `What if I cut ${matchedCategory.name} by 30%?`,
        'What can I stop?',
        'How is my needs vs wants split?',
      ],
    };
  }

  // Dynamic merchant search if user asks about a specific merchant
  const merchantNames = Array.from(new Set(expenses.map((e) => e.merchant.trim()).filter((m) => m.length >= 3)));
  const matchedMerchant = merchantNames.find((m) => lower.includes(m.toLowerCase()));
  if (matchedMerchant) {
    const mExps = expenses.filter((e) => e.merchant.trim().toLowerCase() === matchedMerchant.toLowerCase());
    const mTotalAll = mExps.reduce((s, e) => s + e.amount, 0);
    const mThisMonth = mExps.filter((e) => e.date.startsWith(curMonth)).reduce((s, e) => s + e.amount, 0);
    return {
      reply: `You have **${mExps.length}** logged purchases at **${matchedMerchant}** totaling **${fmt(mTotalAll, cur)}** overall (**${fmt(mThisMonth, cur)}** this month).`,
      metrics: [
        { label: `${matchedMerchant} (this mo)`, value: fmt(mThisMonth, cur) },
        { label: 'All-time total', value: fmt(mTotalAll, cur) },
        { label: 'Visits/charges', value: String(mExps.length) },
      ],
      followUps: ['What can I stop?', 'Show my top spending this month', 'How are my budgets?'],
    };
  }

  // 3. "What can I stop?" / Leaks / Save money / Advice
  if (/(stop|cut|leak|save|saving|waste|subscription|regret|trim|reduce)/i.test(lower)) {
    if (suggestions.length === 0) {
      return {
        reply: `Right now I don't see major leaks in your history. Keep logging expenses (and tagging non-essentials as Worth It or Regret) so I can spot patterns!`,
        metrics: [{ label: 'This month spent', value: fmt(thisMonthTotal, cur) }],
        followUps: ['How much did I spend this month?', 'Check my budgets', 'How are my goals?'],
      };
    }

    const top3 = suggestions.slice(0, 3);
    const totalPotential = suggestions.reduce((s, x) => s + x.monthly_saving, 0);
    const lines = top3
      .map((s, i) => `${i + 1}. **${s.title}** — save **${fmt(s.monthly_saving, cur)}/mo** (${s.alternative_hint})`)
      .join('\n');

    return {
      reply: `Based on your spending, you could free up **${fmt(totalPotential, cur)}/month** (${fmt(totalPotential * 12, cur)}/year). Here are your top cuts:\n${lines}`,
      metrics: [
        { label: 'Potential / month', value: fmt(totalPotential, cur) },
        { label: 'Potential / year', value: fmt(totalPotential * 12, cur) },
        { label: 'Detected leaks', value: String(suggestions.length) },
      ],
      followUps: ['What if I cut Food Delivery by 40%?', 'How does this help my goals?', 'Show my regret purchases'],
    };
  }

  // 4. Budgets & Overspending
  if (/(budget|limit|alert|over|overspend|warning)/i.test(lower)) {
    if (budgets.length === 0) {
      return {
        reply: `You haven't set any monthly category budgets yet. Head to **Budgets** or use the **What-If Simulator** to auto-create budgets from your spending!`,
        metrics: [{ label: 'Spent this month', value: fmt(thisMonthTotal, cur) }],
        followUps: ['How much did I spend this month?', 'What can I stop?'],
      };
    }

    const statuses = budgets.map((b) => {
      const spent = thisMonthExpenses
        .filter((e) => e.category_id === b.category_id)
        .reduce((s, e) => s + e.amount, 0);
      const pct = Math.round((spent / b.monthly_limit) * 100);
      return { name: b.category_name, spent, limit: b.monthly_limit, pct };
    });
    const over = statuses.filter((s) => s.pct >= 100);
    const warn = statuses.filter((s) => s.pct >= 80 && s.pct < 100);

    const summary =
      over.length > 0
        ? `Over 100%: ${over.map((o) => `${o.name} (${o.pct}%)`).join(', ')}. `
        : 'No categories are over 100% yet. ';
    const warnSummary =
      warn.length > 0 ? `Near limit (80-99%): ${warn.map((w) => `${w.name} (${w.pct}%)`).join(', ')}.` : '';

    return {
      reply: `${summary}${warnSummary || 'All remaining budgeted categories are in the green zone.'}`,
      metrics: statuses.slice(0, 3).map((s) => ({
        label: s.name,
        value: `${fmt(s.spent, cur)} / ${fmt(s.limit, cur)} (${s.pct}%)`,
      })),
      followUps: ['What can I stop?', 'How is my needs vs wants split?'],
    };
  }

  // 5. Goals discussion
  if (/(goal|target|emergency|fund|save for|reach)/i.test(lower)) {
    if (goals.length === 0) {
      return {
        reply: `You don't have any savings goals yet. Creating an Emergency Fund goal (targeting 3-6 months of essential needs, around ${fmt(Math.max(needsTotal * 3, 1000), cur)}) is a great first step.`,
        metrics: [{ label: 'Monthly needs', value: fmt(needsTotal, cur) }],
        followUps: ['What can I stop?', 'How much did I spend this month?'],
      };
    }

    const totalTarget = goals.reduce((s, g) => s + g.target_amount, 0);
    const totalSaved = goals.reduce((s, g) => s + g.saved_amount, 0);
    const topSug = suggestions[0];
    const extraTip = topSug
      ? ` Accepting "${topSug.title}" adds ${fmt(topSug.monthly_saving, cur)}/month toward your goals.`
      : '';

    return {
      reply: `You have ${goals.length} active goal(s) with **${fmt(totalSaved, cur)}** saved out of **${fmt(totalTarget, cur)}** (${Math.round((totalSaved / Math.max(1, totalTarget)) * 100)}%).${extraTip}`,
      metrics: goals.slice(0, 3).map((g) => ({
        label: g.name,
        value: `${fmt(g.saved_amount, cur)} / ${fmt(g.target_amount, cur)}`,
      })),
      followUps: ['What can I stop?', 'What if I cut Shopping by 50%?'],
    };
  }

  // 6. Pakistan / Currency / Purchase decision / General financial advice
  if (/(pakistan|pkr|rupee|currency|buy|afford|should i|advice|tip|rule|50\/30\/20)/i.test(lower)) {
    const income = user.monthly_income || 0;
    const headroom = income > 0 ? income - thisMonthTotal : null;
    const headroomMsg =
      headroom !== null
        ? ` With your monthly income of ${fmt(income, cur)} and current spending of ${fmt(thisMonthTotal, cur)}, your remaining monthly cashflow is **${fmt(headroom, cur)}**.`
        : '';

    return {
      reply: `A calm rule of thumb (whether budgeting in **${cur}**, Pakistan, or internationally) is **50% Needs / 30% Wants / 20% Savings**. Right now your Wants are **${wantsPct}%** of this month's spending.${headroomMsg} Before any big non-essential purchase above ${fmt(user.cooling_off_threshold, cur)}, try the 24h Wishlist cooling-off check!`,
      metrics: [
        { label: 'Current Wants %', value: `${wantsPct}% (target ≤ 30%)` },
        { label: 'Currency', value: cur },
        ...(headroom !== null ? [{ label: 'Monthly headroom', value: fmt(headroom, cur) }] : []),
      ],
      followUps: ['What can I stop?', 'How much did I spend this month?', 'Check my budgets'],
    };
  }

  // 7. Spending summary / Needs vs Wants / Default overview
  const delta = thisMonthTotal - lastMonthTotal;
  const deltaLabel = delta >= 0 ? `+${fmt(delta, cur)} vs last month` : `${fmt(Math.abs(delta), cur)} less than last month`;

  // Top category this month
  const catTotals = new Map<number, number>();
  for (const e of thisMonthExpenses) {
    catTotals.set(e.category_id, (catTotals.get(e.category_id) || 0) + e.amount);
  }
  const topCatEntry = Array.from(catTotals.entries()).sort((a, b) => b[1] - a[1])[0];
  const topCatName = topCatEntry ? catMap.get(topCatEntry[0])?.name || 'Other' : 'None';

  return {
    reply: `Hello ${user.name.split(' ')[0]}! This month you've spent **${fmt(thisMonthTotal, cur)}** (${deltaLabel}). Your Needs vs Wants split is **${100 - wantsPct}% Needs / ${wantsPct}% Wants**, and your highest category is **${topCatName}**. Ask me anything about your leaks, budgets, goals, or a "what if I cut X by 30%" scenario!`,
    metrics: [
      { label: 'This Month', value: fmt(thisMonthTotal, cur) },
      { label: 'Last Month', value: fmt(lastMonthTotal, cur) },
      { label: 'Wants Split', value: `${wantsPct}%` },
    ],
    followUps: [
      'What can I stop?',
      'How are my budgets doing?',
      'What if I cut Food Delivery by 40%?',
      'How are my goals?',
    ],
  };
}

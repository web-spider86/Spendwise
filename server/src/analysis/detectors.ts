import alternativesData from './alternatives.json' with { type: 'json' };

export interface ExpenseRecord {
  id: number;
  user_id: number;
  account_id: number;
  category_id: number;
  amount: number;
  merchant: string;
  note: string;
  date: string; // YYYY-MM-DD
  is_recurring: number;
  recurrence: 'weekly' | 'monthly' | 'yearly' | null;
  worth_it: 'worth' | 'regret' | null;
}

export interface CategoryRecord {
  id: number;
  name: string;
  kind: 'need' | 'want' | 'saving';
  color?: string;
  icon?: string;
}

export type ConfidenceLevel = 'low' | 'medium' | 'high';

export interface DetectorResult {
  fingerprint: string;
  type:
    | 'subscription_leak'
    | 'recurring_charge'
    | 'category_spike'
    | 'wants_overspend'
    | 'small_expenses'
    | 'regret_pattern';
  title: string;
  detail: string;
  monthly_saving: number;
  yearly_saving: number;
  confidence: ConfidenceLevel;
  trigger_expense_ids: number[];
  alternative_hint: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseDateUTC(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

function daysBetween(a: string, b: string): number {
  const da = parseDateUTC(a).getTime();
  const db = parseDateUTC(b).getTime();
  return Math.abs(db - da) / (1000 * 60 * 60 * 24);
}

function monthKey(dateStr: string): string {
  return dateStr.slice(0, 7); // YYYY-MM
}

function getPreviousMonthKeys(now: Date, count: number): string[] {
  const keys: string[] = [];
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth(); // 0-indexed
  for (let i = 1; i <= count; i++) {
    const d = new Date(Date.UTC(y, m - i, 1));
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

function getCurrentMonthKey(now: Date): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function normalizeMerchant(merchant: string): string {
  return merchant.toLowerCase().trim().replace(/\s+/g, ' ');
}

export function findAlternativeHint(categoryName?: string, text = ''): string {
  const lowerText = text.toLowerCase();
  for (const rule of alternativesData.byKeyword) {
    if (rule.keywords.some((kw) => lowerText.includes(kw))) {
      return rule.hint;
    }
  }
  if (categoryName) {
    const byCat = alternativesData.byCategory as Record<string, string>;
    if (byCat[categoryName]) {
      return byCat[categoryName];
    }
  }
  return 'Review whether this expense aligns with your top priorities this month.';
}

function getMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function isRegularInterval(sortedAscDates: string[]): {
  regular: boolean;
  cycle: 'weekly' | 'monthly' | 'yearly' | null;
  avgGap: number;
} {
  if (sortedAscDates.length < 2) {
    return { regular: false, cycle: null, avgGap: 0 };
  }
  const gaps: number[] = [];
  for (let i = 1; i < sortedAscDates.length; i++) {
    gaps.push(daysBetween(sortedAscDates[i - 1], sortedAscDates[i]));
  }
  const avgGap = gaps.reduce((s, g) => s + g, 0) / gaps.length;

  // Weekly: 5..9 days
  if (avgGap >= 5 && avgGap <= 9 && gaps.every((g) => g >= 4 && g <= 11)) {
    return { regular: true, cycle: 'weekly', avgGap };
  }
  // Monthly: 24..37 days
  if (avgGap >= 24 && avgGap <= 37 && gaps.every((g) => g >= 20 && g <= 42)) {
    return { regular: true, cycle: 'monthly', avgGap };
  }
  // Yearly: 350..380 days
  if (avgGap >= 350 && avgGap <= 380) {
    return { regular: true, cycle: 'yearly', avgGap };
  }
  return { regular: false, cycle: null, avgGap };
}

function toMonthlyEquivalent(amount: number, cycle: 'weekly' | 'monthly' | 'yearly' | null): number {
  if (cycle === 'weekly') return (amount * 52) / 12;
  if (cycle === 'yearly') return amount / 12;
  return amount;
}

/**
 * 1. Subscription leak detector:
 * Finds merchants charged at regular intervals; flags those with:
 * - duplicates in the same category (e.g. 2+ streaming/subscription services)
 * - price increases over time
 * - no related use signal (never marked "worth", no companion activity)
 */
export function detectSubscriptionLeaks(
  expenses: ExpenseRecord[],
  categories: CategoryRecord[],
  now: Date = new Date()
): DetectorResult[] {
  const results: DetectorResult[] = [];
  const catMap = new Map(categories.map((c) => [c.id, c]));

  // Group by normalized merchant
  const byMerchant = new Map<string, ExpenseRecord[]>();
  for (const exp of expenses) {
    const key = normalizeMerchant(exp.merchant);
    if (!key) continue;
    const list = byMerchant.get(key) || [];
    list.push(exp);
    byMerchant.set(key, list);
  }

  interface SubCandidate {
    merchantKey: string;
    displayMerchant: string;
    categoryId: number;
    categoryName: string;
    expenses: ExpenseRecord[];
    cycle: 'weekly' | 'monthly' | 'yearly';
    latestAmount: number;
    firstAmount: number;
    monthlyCost: number;
    hasPriceIncrease: boolean;
    hasUseSignal: boolean;
  }

  const candidates: SubCandidate[] = [];
  const currentMonth = getCurrentMonthKey(now);
  const recentMonths = new Set([currentMonth, ...getPreviousMonthKeys(now, 2)]);

  for (const [merchantKey, list] of byMerchant.entries()) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const latest = sorted[sorted.length - 1];
    // Only consider active subscriptions (charged within recent 2-3 months or marked recurring)
    const isActive = recentMonths.has(monthKey(latest.date)) || sorted.some((e) => e.is_recurring === 1);
    if (!isActive) continue;

    const cat = catMap.get(latest.category_id);
    if (!cat) continue;

    const interval = isRegularInterval(sorted.map((e) => e.date));
    const explicitlyRecurring = sorted.some((e) => e.is_recurring === 1 && e.recurrence);
    const isSubCategory = cat.name.toLowerCase() === 'subscriptions' || cat.name.toLowerCase() === 'entertainment';

    if (!interval.regular && !(explicitlyRecurring && isSubCategory)) continue;
    // Skip essential needs like Rent unless duplicate/weird
    if (cat.kind === 'need') continue;

    const cycle = interval.cycle || latest.recurrence || 'monthly';
    const firstAmount = sorted[0].amount;
    const latestAmount = latest.amount;
    const hasPriceIncrease = sorted.length >= 2 && latestAmount > firstAmount * 1.05;
    const hasUseSignal = sorted.some(
      (e) => e.worth_it === 'worth' || /\b(used|watched|active|essential|family)\b/i.test(e.note)
    );

    candidates.push({
      merchantKey,
      displayMerchant: latest.merchant.trim(),
      categoryId: cat.id,
      categoryName: cat.name,
      expenses: sorted,
      cycle,
      latestAmount,
      firstAmount,
      monthlyCost: round2(toMonthlyEquivalent(latestAmount, cycle)),
      hasPriceIncrease,
      hasUseSignal,
    });
  }

  // Group candidates by category to find duplicates in same category
  const byCategory = new Map<number, SubCandidate[]>();
  for (const c of candidates) {
    const list = byCategory.get(c.categoryId) || [];
    list.push(c);
    byCategory.set(c.categoryId, list);
  }

  const flaggedMerchants = new Set<string>();

  // Flag overlapping/duplicate subscriptions in the same category
  for (const [catId, group] of byCategory.entries()) {
    if (group.length >= 2) {
      // Sort ascending by monthlyCost so we suggest keeping the top/first or cutting the cheaper/duplicate ones
      const sortedGroup = [...group].sort((a, b) => b.monthlyCost - a.monthlyCost);
      const duplicates = sortedGroup.slice(1);
      const totalDuplicateMonthly = round2(duplicates.reduce((s, d) => s + d.monthlyCost, 0));
      const allIds = sortedGroup.flatMap((g) => g.expenses.map((e) => e.id));
      const names = sortedGroup.map((g) => g.displayMerchant).join(', ');
      const catName = sortedGroup[0].categoryName;

      results.push({
        fingerprint: `sub_duplicate_${catId}`,
        type: 'subscription_leak',
        title: `Overlapping ${catName} subscriptions (${sortedGroup.length} services)`,
        detail: `You are paying for ${sortedGroup.length} recurring services in ${catName} (${names}). Keeping just one could save ~${totalDuplicateMonthly.toFixed(2)}/month.`,
        monthly_saving: totalDuplicateMonthly,
        yearly_saving: round2(totalDuplicateMonthly * 12),
        confidence: 'high',
        trigger_expense_ids: allIds,
        alternative_hint: findAlternativeHint(catName, names),
      });

      for (const d of duplicates) {
        flaggedMerchants.add(d.merchantKey);
      }
    }
  }

  // Flag individual subscriptions with price increases or no use signal
  for (const c of candidates) {
    if (c.hasPriceIncrease) {
      const increase = round2(c.latestAmount - c.firstAmount);
      results.push({
        fingerprint: `sub_price_hike_${c.merchantKey}`,
        type: 'subscription_leak',
        title: `${c.displayMerchant} price increased`,
        detail: `${c.displayMerchant} rose from ${c.firstAmount.toFixed(2)} to ${c.latestAmount.toFixed(2)} (+${increase.toFixed(2)}/${c.cycle}). Cancel or downgrade if you aren't getting extra value.`,
        monthly_saving: c.monthlyCost,
        yearly_saving: round2(c.monthlyCost * 12),
        confidence: 'high',
        trigger_expense_ids: c.expenses.map((e) => e.id),
        alternative_hint: findAlternativeHint(c.categoryName, c.displayMerchant),
      });
      flaggedMerchants.add(c.merchantKey);
    } else if (!c.hasUseSignal && !flaggedMerchants.has(c.merchantKey)) {
      results.push({
        fingerprint: `sub_unused_${c.merchantKey}`,
        type: 'subscription_leak',
        title: `Possible unused subscription: ${c.displayMerchant}`,
        detail: `${c.displayMerchant} charges ${c.latestAmount.toFixed(2)} every ${c.cycle === 'weekly' ? 'week' : c.cycle === 'yearly' ? 'year' : 'month'} with no recent "worth it" or usage signal.`,
        monthly_saving: c.monthlyCost,
        yearly_saving: round2(c.monthlyCost * 12),
        confidence: c.expenses.length >= 3 ? 'medium' : 'low',
        trigger_expense_ids: c.expenses.map((e) => e.id),
        alternative_hint: findAlternativeHint(c.categoryName, c.displayMerchant),
      });
    }
  }

  return results;
}

/**
 * 2. Recurring charge detector:
 * Same merchant and similar amount repeated 3+ times in a regular cycle.
 */
export function detectRecurringCharges(
  expenses: ExpenseRecord[],
  categories: CategoryRecord[]
): DetectorResult[] {
  const results: DetectorResult[] = [];
  const catMap = new Map(categories.map((c) => [c.id, c]));

  const byMerchant = new Map<string, ExpenseRecord[]>();
  for (const exp of expenses) {
    const key = normalizeMerchant(exp.merchant);
    if (!key) continue;
    const list = byMerchant.get(key) || [];
    list.push(exp);
    byMerchant.set(key, list);
  }

  for (const [merchantKey, list] of byMerchant.entries()) {
    if (list.length < 3) continue;
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));
    const cat = catMap.get(sorted[sorted.length - 1].category_id);
    // Exclude essential needs like Rent/Utilities from "cut" recommendations unless tagged want
    if (cat && cat.kind === 'need') continue;

    const amounts = sorted.map((e) => e.amount);
    const med = getMedian(amounts);
    if (med <= 0) continue;

    const similarAmounts = amounts.every((a) => Math.abs(a - med) / med <= 0.15);
    if (!similarAmounts) continue;

    const interval = isRegularInterval(sorted.map((e) => e.date));
    if (!interval.regular || !interval.cycle) continue;

    const monthlySaving = round2(toMonthlyEquivalent(med, interval.cycle));
    const displayMerchant = sorted[sorted.length - 1].merchant.trim();

    results.push({
      fingerprint: `recurring_${merchantKey}`,
      type: 'recurring_charge',
      title: `Recurring ${interval.cycle} charge: ${displayMerchant}`,
      detail: `${displayMerchant} has billed ~${med.toFixed(2)} ${sorted.length} times at a regular ${interval.cycle} interval.`,
      monthly_saving: monthlySaving,
      yearly_saving: round2(monthlySaving * 12),
      confidence: sorted.length >= 4 ? 'high' : 'medium',
      trigger_expense_ids: sorted.map((e) => e.id),
      alternative_hint: findAlternativeHint(cat?.name, displayMerchant),
    });
  }

  return results;
}

/**
 * 3. Spike detector:
 * Category total this month > 1.4x the user's 3-month average.
 */
export function detectSpikes(
  expenses: ExpenseRecord[],
  categories: CategoryRecord[],
  now: Date = new Date()
): DetectorResult[] {
  const results: DetectorResult[] = [];
  const currentMonth = getCurrentMonthKey(now);
  const prev3Months = getPreviousMonthKeys(now, 3);
  const prevSet = new Set(prev3Months);
  const catMap = new Map(categories.map((c) => [c.id, c]));

  // Sum per category per month
  const currentByCat = new Map<number, { total: number; ids: number[] }>();
  const prevByCatMonth = new Map<number, Map<string, number>>();

  for (const exp of expenses) {
    const mk = monthKey(exp.date);
    if (mk === currentMonth) {
      const entry = currentByCat.get(exp.category_id) || { total: 0, ids: [] };
      entry.total += exp.amount;
      entry.ids.push(exp.id);
      currentByCat.set(exp.category_id, entry);
    } else if (prevSet.has(mk)) {
      const mMap = prevByCatMonth.get(exp.category_id) || new Map<string, number>();
      mMap.set(mk, (mMap.get(mk) || 0) + exp.amount);
      prevByCatMonth.set(exp.category_id, mMap);
    }
  }

  for (const [catId, cur] of currentByCat.entries()) {
    const cat = catMap.get(catId);
    if (!cat) continue;
    // Skip Rent since rent spikes are rare/non-discretionary unless real
    const prevMonthsMap = prevByCatMonth.get(catId);
    if (!prevMonthsMap || prevMonthsMap.size === 0) continue;

    // 3-month average across the 3 prior months (if user has data in at least 1 prior month, divide by 3 or active months? Prompt: "3-month average")
    // Count how many of the 3 prior months exist across ANY expense so new users aren't unfairly divided by 3 if they only have 2 months
    const sumPrev = Array.from(prevMonthsMap.values()).reduce((s, v) => s + v, 0);
    const threeMonthAvg = sumPrev / 3;
    if (threeMonthAvg <= 0) continue;

    if (cur.total > threeMonthAvg * 1.4) {
      const ratio = cur.total / threeMonthAvg;
      const excess = round2(cur.total - threeMonthAvg);
      results.push({
        fingerprint: `spike_${catId}_${currentMonth}`,
        type: 'category_spike',
        title: `${cat.name} spending spiked ${ratio.toFixed(1)}x this month`,
        detail: `You spent ${cur.total.toFixed(2)} on ${cat.name} this month vs a 3-month average of ${threeMonthAvg.toFixed(2)}. Returning to average saves ${excess.toFixed(2)}/month.`,
        monthly_saving: excess,
        yearly_saving: round2(excess * 12),
        confidence: prevMonthsMap.size >= 2 ? 'high' : 'medium',
        trigger_expense_ids: cur.ids,
        alternative_hint: findAlternativeHint(cat.name, cat.name),
      });
    }
  }

  return results;
}

/**
 * 4. Wants-overspend detector:
 * Wants exceed 30% of total spending (current month).
 */
export function detectWantsOverspend(
  expenses: ExpenseRecord[],
  categories: CategoryRecord[],
  now: Date = new Date()
): DetectorResult[] {
  const currentMonth = getCurrentMonthKey(now);
  const catMap = new Map(categories.map((c) => [c.id, c]));

  const monthExpenses = expenses.filter((e) => monthKey(e.date) === currentMonth);
  if (monthExpenses.length === 0) return [];

  let total = 0;
  let wantsTotal = 0;
  const wantIds: number[] = [];

  for (const exp of monthExpenses) {
    total += exp.amount;
    const cat = catMap.get(exp.category_id);
    if (cat?.kind === 'want') {
      wantsTotal += exp.amount;
      wantIds.push(exp.id);
    }
  }

  if (total <= 0) return [];
  const wantsPct = wantsTotal / total;
  if (wantsPct <= 0.3) return [];

  const targetWants = total * 0.3;
  const overspend = round2(wantsTotal - targetWants);
  if (overspend <= 0) return [];

  return [
    {
      fingerprint: `wants_overspend_${currentMonth}`,
      type: 'wants_overspend',
      title: `Wants are ${Math.round(wantsPct * 100)}% of your spending (target ≤ 30%)`,
      detail: `Non-essential wants reached ${wantsTotal.toFixed(2)} out of ${total.toFixed(2)} this month. Trimming wants back to 30% frees ${overspend.toFixed(2)}/month.`,
      monthly_saving: overspend,
      yearly_saving: round2(overspend * 12),
      confidence: 'high',
      trigger_expense_ids: wantIds,
      alternative_hint: 'Follow the 50/30/20 rule: keep wants under 30% of spending by pausing impulse purchases.',
    },
  ];
}

/**
 * 5. Small-expense detector:
 * Frequent low-value purchases at the same merchant or category; compute monthly and yearly total.
 * Default threshold = 10% of average expense.
 */
export function detectSmallExpenses(
  expenses: ExpenseRecord[],
  categories: CategoryRecord[],
  now: Date = new Date(),
  thresholdOverride?: number | null
): DetectorResult[] {
  if (expenses.length === 0) return [];

  const avgExpense = expenses.reduce((s, e) => s + e.amount, 0) / expenses.length;
  const threshold = thresholdOverride && thresholdOverride > 0 ? thresholdOverride : avgExpense * 0.1;
  if (threshold <= 0) return [];

  const catMap = new Map(categories.map((c) => [c.id, c]));
  const currentMonth = getCurrentMonthKey(now);
  const recentKeys = new Set([currentMonth, ...getPreviousMonthKeys(now, 2)]);

  const recentSmall = expenses.filter(
    (e) => recentKeys.has(monthKey(e.date)) && e.amount <= threshold
  );

  // Group by merchant first (if merchant present and >= 3 occurrences)
  const byMerchant = new Map<string, ExpenseRecord[]>();
  for (const exp of recentSmall) {
    const cat = catMap.get(exp.category_id);
    if (cat?.kind === 'need') continue;
    const key = normalizeMerchant(exp.merchant) || `cat:${exp.category_id}`;
    const list = byMerchant.get(key) || [];
    list.push(exp);
    byMerchant.set(key, list);
  }

  const results: DetectorResult[] = [];
  for (const [key, list] of byMerchant.entries()) {
    if (list.length < 4) continue;

    // Distinct months covered (at least 1)
    const months = new Set(list.map((e) => monthKey(e.date)));
    const totalSum = list.reduce((s, e) => s + e.amount, 0);
    const monthlyAvg = round2(totalSum / Math.max(1, months.size));
    const cat = catMap.get(list[0].category_id);
    const label = key.startsWith('cat:') ? (cat?.name || 'Small purchases') : list[0].merchant.trim();

    results.push({
      fingerprint: `small_exp_${key}`,
      type: 'small_expenses',
      title: `Frequent small purchases at ${label} (${list.length}x)`,
      detail: `${list.length} small purchases under ${threshold.toFixed(2)} each add up to ${monthlyAvg.toFixed(2)}/month (${(monthlyAvg * 12).toFixed(2)}/year).`,
      monthly_saving: monthlyAvg,
      yearly_saving: round2(monthlyAvg * 12),
      confidence: list.length >= 8 ? 'high' : 'medium',
      trigger_expense_ids: list.map((e) => e.id),
      alternative_hint: findAlternativeHint(cat?.name, `${label} ${list.map((e) => e.note).join(' ')}`),
    });
  }

  return results;
}

/**
 * 6. Regret detector:
 * Categories or merchants with most expenses tagged "regret".
 */
export function detectRegrets(
  expenses: ExpenseRecord[],
  categories: CategoryRecord[],
  now: Date = new Date()
): DetectorResult[] {
  const regrets = expenses.filter((e) => e.worth_it === 'regret');
  if (regrets.length === 0) return [];

  const catMap = new Map(categories.map((c) => [c.id, c]));
  const currentMonth = getCurrentMonthKey(now);
  const recentKeys = new Set([currentMonth, ...getPreviousMonthKeys(now, 2)]);

  const recentRegrets = regrets.filter((e) => recentKeys.has(monthKey(e.date)));
  const pool = recentRegrets.length > 0 ? recentRegrets : regrets;

  // Group by category
  const byCat = new Map<number, ExpenseRecord[]>();
  for (const exp of pool) {
    const list = byCat.get(exp.category_id) || [];
    list.push(exp);
    byCat.set(exp.category_id, list);
  }

  const results: DetectorResult[] = [];
  for (const [catId, list] of byCat.entries()) {
    if (list.length < 2 && pool.length >= 2) continue;
    const cat = catMap.get(catId);
    const months = new Set(list.map((e) => monthKey(e.date)));
    const totalSum = list.reduce((s, e) => s + e.amount, 0);
    const monthlySaving = round2(totalSum / Math.max(1, months.size));
    const topMerchants = Array.from(new Set(list.map((e) => e.merchant).filter(Boolean))).slice(0, 3);

    results.push({
      fingerprint: `regret_cat_${catId}`,
      type: 'regret_pattern',
      title: `Repeated regrets in ${cat?.name || 'spending'} (${list.length} items)`,
      detail: `You tagged ${list.length} ${cat?.name || ''} purchases${topMerchants.length ? ` (${topMerchants.join(', ')})` : ''} as "Regret", averaging ${monthlySaving.toFixed(2)}/month.`,
      monthly_saving: monthlySaving,
      yearly_saving: round2(monthlySaving * 12),
      confidence: list.length >= 3 ? 'high' : 'medium',
      trigger_expense_ids: list.map((e) => e.id),
      alternative_hint: findAlternativeHint(cat?.name, topMerchants.join(' ')),
    });
  }

  return results;
}

/**
 * Run all 6 detectors and rank suggestions by monthly_saving descending.
 */
export function analyzeSpending(
  expenses: ExpenseRecord[],
  categories: CategoryRecord[],
  options: { now?: Date; smallThresholdOverride?: number | null } = {}
): DetectorResult[] {
  const now = options.now ?? new Date();

  const all: DetectorResult[] = [
    ...detectSubscriptionLeaks(expenses, categories, now),
    ...detectRecurringCharges(expenses, categories),
    ...detectSpikes(expenses, categories, now),
    ...detectWantsOverspend(expenses, categories, now),
    ...detectSmallExpenses(expenses, categories, now, options.smallThresholdOverride),
    ...detectRegrets(expenses, categories, now),
  ];

  // Deduplicate if both subscription_leak and recurring_charge flagged the exact same merchant
  const subMerchants = new Set<string>();
  for (const r of all) {
    if (r.type === 'subscription_leak' && r.fingerprint.startsWith('sub_')) {
      for (const id of r.trigger_expense_ids) {
        subMerchants.add(String(id));
      }
    }
  }

  const filtered = all.filter((r) => {
    if (r.type === 'recurring_charge') {
      const overlapsSub = r.trigger_expense_ids.some((id) => subMerchants.has(String(id)));
      if (overlapsSub) return false;
    }
    return r.monthly_saving > 0;
  });

  filtered.sort((a, b) => b.monthly_saving - a.monthly_saving);
  return filtered;
}

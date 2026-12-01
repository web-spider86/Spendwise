import { describe, expect, it } from 'vitest';
import {
  analyzeSpending,
  CategoryRecord,
  detectRecurringCharges,
  detectRegrets,
  detectSmallExpenses,
  detectSpikes,
  detectSubscriptionLeaks,
  detectWantsOverspend,
  ExpenseRecord,
} from './detectors.js';
import { autoCategorize, CategoryRef, parseVoiceExpense } from './categorizer.js';

const CATEGORIES: CategoryRecord[] = [
  { id: 1, name: 'Rent', kind: 'need' },
  { id: 2, name: 'Groceries', kind: 'need' },
  { id: 3, name: 'Transport', kind: 'need' },
  { id: 4, name: 'Dining Out', kind: 'want' },
  { id: 5, name: 'Food Delivery', kind: 'want' },
  { id: 6, name: 'Subscriptions', kind: 'want' },
  { id: 7, name: 'Shopping', kind: 'want' },
  { id: 8, name: 'Other', kind: 'want' },
];

const NOW = new Date('2026-12-15T00:00:00Z');

function makeExp(partial: Partial<ExpenseRecord> & { id: number; category_id: number; amount: number; date: string }): ExpenseRecord {
  return {
    user_id: 1,
    account_id: 1,
    merchant: '',
    note: '',
    is_recurring: 0,
    recurrence: null,
    worth_it: null,
    ...partial,
  };
}

describe('Auto-categorizer & Voice Parser', () => {
  const catRefs: CategoryRef[] = CATEGORIES.map((c) => ({ id: c.id, name: c.name, kind: c.kind }));

  it('matches built-in keyword rules and prefers specific matches over general ones', () => {
    expect(autoCategorize('Uber trip downtown', catRefs)?.name).toBe('Transport');
    expect(autoCategorize('Uber Eats dinner', catRefs)?.name).toBe('Food Delivery');
    expect(autoCategorize('Netflix monthly', catRefs)?.name).toBe('Subscriptions');
  });

  it('prioritizes learned user correction rules over built-in defaults', () => {
    const learned = [{ keyword: 'corner mart', category_id: 4, hits: 2 }];
    expect(autoCategorize('Corner Mart snack', catRefs, learned)?.name).toBe('Dining Out');
  });

  it('parses spoken expense phrases into amount, note, and guessed category', () => {
    const parsed = parseVoiceExpense('spent 500 on lunch', catRefs);
    expect(parsed.amount).toBe(500);
    expect(parsed.note.toLowerCase()).toContain('lunch');
    expect(parsed.categoryName).toBe('Dining Out');
  });
});

describe('What can I stop? Detectors', () => {
  it('detectSubscriptionLeaks flags overlapping subscriptions, price hikes, and unused subs', () => {
    const expenses: ExpenseRecord[] = [
      // Overlapping streaming #1
      makeExp({ id: 1, category_id: 6, amount: 15, merchant: 'StreamFlix', date: '2026-10-05' }),
      makeExp({ id: 2, category_id: 6, amount: 15, merchant: 'StreamFlix', date: '2026-11-05' }),
      makeExp({ id: 3, category_id: 6, amount: 15, merchant: 'StreamFlix', date: '2026-12-05' }),
      // Overlapping streaming #2
      makeExp({ id: 4, category_id: 6, amount: 12, merchant: 'CineBox', date: '2026-10-08' }),
      makeExp({ id: 5, category_id: 6, amount: 12, merchant: 'CineBox', date: '2026-11-08' }),
      makeExp({ id: 6, category_id: 6, amount: 12, merchant: 'CineBox', date: '2026-12-08' }),
      // Price hike subscription
      makeExp({ id: 7, category_id: 6, amount: 20, merchant: 'CloudFit', date: '2026-10-12' }),
      makeExp({ id: 8, category_id: 6, amount: 20, merchant: 'CloudFit', date: '2026-11-12' }),
      makeExp({ id: 9, category_id: 6, amount: 30, merchant: 'CloudFit', date: '2026-12-12' }),
      // Valued subscription (worth_it = worth, no price hike, though still in same cat for overlap test)
    ];

    const res = detectSubscriptionLeaks(expenses, CATEGORIES, NOW);
    expect(res.some((r) => r.fingerprint.startsWith('sub_duplicate_'))).toBe(true);
    expect(res.some((r) => r.fingerprint === 'sub_price_hike_cloudfit')).toBe(true);
    const hike = res.find((r) => r.fingerprint === 'sub_price_hike_cloudfit')!;
    expect(hike.monthly_saving).toBe(30);
    expect(hike.yearly_saving).toBe(360);
  });

  it('detectRecurringCharges detects 3+ regular charges with similar amount', () => {
    const expenses: ExpenseRecord[] = [
      makeExp({ id: 10, category_id: 7, amount: 25, merchant: 'BoxClub', date: '2026-09-10' }),
      makeExp({ id: 11, category_id: 7, amount: 25, merchant: 'BoxClub', date: '2026-10-10' }),
      makeExp({ id: 12, category_id: 7, amount: 26, merchant: 'BoxClub', date: '2026-11-10' }),
      makeExp({ id: 13, category_id: 7, amount: 25, merchant: 'BoxClub', date: '2026-12-10' }),
    ];

    const res = detectRecurringCharges(expenses, CATEGORIES);
    expect(res.length).toBe(1);
    expect(res[0].monthly_saving).toBe(25);
    expect(res[0].trigger_expense_ids).toEqual([10, 11, 12, 13]);
  });

  it('detectSpikes flags category spending > 1.4x 3-month average', () => {
    const expenses: ExpenseRecord[] = [
      makeExp({ id: 20, category_id: 5, amount: 50, merchant: 'Uber Eats', date: '2026-09-10' }),
      makeExp({ id: 21, category_id: 5, amount: 50, merchant: 'Uber Eats', date: '2026-10-10' }),
      makeExp({ id: 22, category_id: 5, amount: 50, merchant: 'Uber Eats', date: '2026-11-10' }),
      makeExp({ id: 23, category_id: 5, amount: 150, merchant: 'Uber Eats', date: '2026-12-05' }),
    ];

    const res = detectSpikes(expenses, CATEGORIES, NOW);
    expect(res.length).toBe(1);
    expect(res[0].type).toBe('category_spike');
    expect(res[0].monthly_saving).toBe(100); // 150 - 50 avg
  });

  it('detectWantsOverspend flags when wants exceed 30% of monthly total', () => {
    const expenses: ExpenseRecord[] = [
      makeExp({ id: 30, category_id: 1, amount: 500, merchant: 'Landlord', date: '2026-12-01' }), // need
      makeExp({ id: 31, category_id: 7, amount: 500, merchant: 'Mall', date: '2026-12-03' }), // want (50%)
    ];

    const res = detectWantsOverspend(expenses, CATEGORIES, NOW);
    expect(res.length).toBe(1);
    expect(res[0].monthly_saving).toBe(200); // 500 - 30% of 1000
    expect(res[0].yearly_saving).toBe(2400);
  });

  it('detectSmallExpenses detects frequent low-value purchases', () => {
    const expenses: ExpenseRecord[] = [
      makeExp({ id: 40, category_id: 1, amount: 1000, merchant: 'Landlord', date: '2026-12-01' }),
      makeExp({ id: 41, category_id: 4, amount: 4, merchant: 'Tea Stand', date: '2026-12-02' }),
      makeExp({ id: 42, category_id: 4, amount: 4, merchant: 'Tea Stand', date: '2026-12-03' }),
      makeExp({ id: 43, category_id: 4, amount: 4, merchant: 'Tea Stand', date: '2026-12-04' }),
      makeExp({ id: 44, category_id: 4, amount: 4, merchant: 'Tea Stand', date: '2026-12-05' }),
      makeExp({ id: 45, category_id: 4, amount: 4, merchant: 'Tea Stand', date: '2026-12-06' }),
    ];

    const res = detectSmallExpenses(expenses, CATEGORIES, NOW);
    expect(res.length).toBe(1);
    expect(res[0].monthly_saving).toBe(20);
    expect(res[0].yearly_saving).toBe(240);
  });

  it('detectRegrets flags categories with expenses tagged regret', () => {
    const expenses: ExpenseRecord[] = [
      makeExp({ id: 50, category_id: 7, amount: 60, merchant: 'Gadgets', date: '2026-12-02', worth_it: 'regret' }),
      makeExp({ id: 51, category_id: 7, amount: 40, merchant: 'Fashion', date: '2026-12-04', worth_it: 'regret' }),
    ];

    const res = detectRegrets(expenses, CATEGORIES, NOW);
    expect(res.length).toBe(1);
    expect(res[0].monthly_saving).toBe(100);
    expect(res[0].trigger_expense_ids).toEqual([50, 51]);
  });

  it('analyzeSpending ranks suggestions by monthly_saving descending', () => {
    const expenses: ExpenseRecord[] = [
      makeExp({ id: 60, category_id: 1, amount: 500, merchant: 'Landlord', date: '2026-12-01' }),
      makeExp({ id: 61, category_id: 5, amount: 50, merchant: 'Uber Eats', date: '2026-09-10' }),
      makeExp({ id: 62, category_id: 5, amount: 50, merchant: 'Uber Eats', date: '2026-10-10' }),
      makeExp({ id: 63, category_id: 5, amount: 50, merchant: 'Uber Eats', date: '2026-11-10' }),
      makeExp({ id: 64, category_id: 5, amount: 300, merchant: 'Uber Eats', date: '2026-12-05', worth_it: 'regret' }),
      makeExp({ id: 65, category_id: 7, amount: 80, merchant: 'Impulse', date: '2026-12-06', worth_it: 'regret' }),
    ];

    const ranked = analyzeSpending(expenses, CATEGORIES, { now: NOW });
    expect(ranked.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i - 1].monthly_saving).toBeGreaterThanOrEqual(ranked[i].monthly_saving);
    }
  });
});

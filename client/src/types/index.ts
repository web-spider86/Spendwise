export interface User {
  id: number;
  name: string;
  email: string;
  currency: string;
  monthly_income: number;
  plan: 'free' | 'premium';
  cooling_off_threshold: number;
  small_expense_threshold: number | null;
  daily_limit: number | null;
  weekly_limit: number | null;
  onboarded: number;
  created_at: string;
}

export interface Account {
  id: number;
  user_id: number;
  name: string;
  type: 'cash' | 'bank' | 'wallet' | 'card';
  balance: number;
}

export interface Category {
  id: number;
  user_id: number | null;
  name: string;
  icon: string;
  color: string;
  kind: 'need' | 'want' | 'saving';
}

export interface Expense {
  id: number;
  user_id: number;
  account_id: number;
  category_id: number;
  amount: number;
  merchant: string;
  note: string;
  date: string;
  is_recurring: number;
  recurrence: 'weekly' | 'monthly' | 'yearly' | null;
  next_due_date: string | null;
  worth_it: 'worth' | 'regret' | null;
  category_name?: string;
  category_color?: string;
  category_icon?: string;
  category_kind?: 'need' | 'want' | 'saving';
  account_name?: string;
  account_type?: string;
}

export interface Suggestion {
  id: number;
  type: string;
  title: string;
  detail: string;
  monthly_saving: number;
  yearly_saving: number;
  confidence: 'low' | 'medium' | 'high';
  alternative_hint: string;
  status: 'new' | 'accepted' | 'dismissed' | 'snoozed';
  snooze_until: string | null;
  goal_id: number | null;
  goal_name: string | null;
  trigger_expense_ids: number[];
  trigger_expenses: Array<{
    id: number;
    date: string;
    merchant: string;
    amount: number;
    note: string;
    category_name: string;
  }>;
}

export interface Budget {
  id: number;
  category_id: number;
  monthly_limit: number;
  category_name: string;
  category_color: string;
  category_kind: string;
  spent: number;
  pct: number;
  status: 'green' | 'amber' | 'red';
}

export interface Goal {
  id: number;
  name: string;
  target_amount: number;
  saved_amount: number;
  target_date: string;
  remaining: number;
  pct: number;
  linked_cuts: Array<{ id: number; title: string; monthly_saving: number }>;
  linked_monthly_saving: number;
  predicted_months: number | null;
  predicted_date: string | null;
}

export interface WishlistItem {
  id: number;
  account_id: number;
  category_id: number;
  amount: number;
  merchant: string;
  note: string;
  remind_at: string;
  status: string;
  category_name: string;
  category_color: string;
  account_name: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

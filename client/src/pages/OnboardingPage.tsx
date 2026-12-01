import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { CurrencySelector } from '../components/CurrencySelector';
import { User } from '../types';

export const OnboardingPage: React.FC = () => {
  const { user, setUser, categories, refreshCoreData, showToast } = useApp();
  const navigate = useNavigate();

  const [currency, setCurrency] = useState(user?.currency || 'USD');
  const [income, setIncome] = useState('3500');
  const [balance, setBalance] = useState('2000');
  const [budgetCatId, setBudgetCatId] = useState<number>(categories[0]?.id || 0);
  const [budgetLimit, setBudgetLimit] = useState('300');
  const [saving, setSaving] = useState(false);

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api<{ user: User }>('/api/auth/onboarding', {
        method: 'POST',
        body: JSON.stringify({
          currency,
          monthly_income: Number(income) || 0,
          account_balance: Number(balance) || 0,
          first_budget_category_id: budgetCatId || categories[0]?.id,
          first_budget_limit: Number(budgetLimit) || undefined,
        }),
      });
      setUser(res.user);
      await refreshCoreData();
      showToast('Setup complete!', 'success');
      navigate('/');
    } catch (err: any) {
      showToast(err.message || 'Onboarding failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl shadow-xl border border-slate-200 dark:border-slate-800 p-7">
        <h1 className="text-2xl font-bold mb-1">Let&apos;s set up SpendWise</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">
          Customize your currency, monthly income, and first spending budget.
        </p>

        <form onSubmit={handleComplete} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Display Currency (Pakistan & Global)</label>
              <CurrencySelector value={currency} onChange={setCurrency} />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Monthly Income</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={income}
                onChange={(e) => setIncome(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Starting Main Bank Balance</label>
            <input
              type="number"
              step="0.01"
              value={balance}
              onChange={(e) => setBalance(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">First Monthly Budget</div>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={budgetCatId || categories[0]?.id || ''}
                onChange={(e) => setBudgetCatId(Number(e.target.value))}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="1"
                value={budgetLimit}
                onChange={(e) => setBudgetLimit(e.target.value)}
                placeholder="Limit"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition"
          >
            {saving ? 'Saving...' : 'Go to Dashboard'}
          </button>
        </form>
      </div>
    </div>
  );
};

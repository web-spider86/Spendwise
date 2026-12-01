import React, { useEffect, useState } from 'react';
import { Target, Plus, Trash2, Sparkles } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { Goal } from '../types';
import { formatMoney } from '../utils/currency';

export const GoalsPage: React.FC = () => {
  const { user, dataVersion, bumpDataVersion, showToast } = useApp();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [name, setName] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [savedAmount, setSavedAmount] = useState('0');
  const [targetDate, setTargetDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 6);
    return d.toISOString().slice(0, 10);
  });
  const [addAmounts, setAddAmounts] = useState<Record<number, string>>({});

  const cur = user?.currency || 'USD';

  useEffect(() => {
    api<{ goals: Goal[] }>('/api/goals').then((res) => setGoals(res.goals));
  }, [dataVersion]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/goals', {
        method: 'POST',
        body: JSON.stringify({
          name,
          target_amount: Number(targetAmount),
          saved_amount: Number(savedAmount) || 0,
          target_date: targetDate,
        }),
      });
      setName('');
      setTargetAmount('');
      setSavedAmount('0');
      showToast('Savings goal created!', 'success');
      bumpDataVersion();
    } catch (err: any) {
      showToast(err.message || 'Failed to create goal', 'error');
    }
  };

  const handleAddSavings = async (goalId: number) => {
    const amt = Number(addAmounts[goalId]);
    if (!amt || amt <= 0) {
      showToast('Enter a positive amount to add', 'error');
      return;
    }
    await api(`/api/goals/${goalId}/add-savings`, {
      method: 'POST',
      body: JSON.stringify({ amount: amt }),
    });
    setAddAmounts((prev) => ({ ...prev, [goalId]: '' }));
    showToast(`Added ${formatMoney(amt, cur)} to goal!`, 'success');
    bumpDataVersion();
  };

  const handleDelete = async (id: number) => {
    await api(`/api/goals/${id}`, { method: 'DELETE' });
    showToast('Goal deleted', 'info');
    bumpDataVersion();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Target className="w-6 h-6 text-indigo-600" />
          Savings Goals
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Link accepted cuts from Insights to predict when you&apos;ll hit each goal.
        </p>
      </div>

      {/* Create Goal */}
      <form
        onSubmit={handleCreate}
        className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
      >
        <div>
          <label className="block text-xs text-slate-500 mb-1">Goal Name</label>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Emergency Fund"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Target Amount ({cur})</label>
          <input
            type="number"
            min="1"
            step="0.01"
            required
            value={targetAmount}
            onChange={(e) => setTargetAmount(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Already Saved</label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={savedAmount}
            onChange={(e) => setSavedAmount(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Target Date</label>
          <input
            type="date"
            required
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center justify-center gap-1"
        >
          <Plus className="w-4 h-4" /> Create Goal
        </button>
      </form>

      {/* Goals Grid */}
      <div className="grid md:grid-cols-2 gap-4">
        {goals.length === 0 ? (
          <div className="md:col-span-2 bg-white dark:bg-slate-900 rounded-2xl p-8 text-center text-sm text-slate-500 border border-slate-200 dark:border-slate-800">
            No goals yet. Create your first savings goal above.
          </div>
        ) : (
          goals.map((g) => (
            <div
              key={g.id}
              className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-bold text-base">{g.name}</h3>
                  <div className="text-xs text-slate-500">Target date: {g.target_date}</div>
                </div>
                <button onClick={() => handleDelete(g.id)} className="text-slate-400 hover:text-rose-600 p-1">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="h-3 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  style={{ width: `${g.pct}%` }}
                  className="h-full rounded-full bg-indigo-600 transition-all"
                />
              </div>

              <div className="flex justify-between text-xs">
                <span>
                  Saved: <strong>{formatMoney(g.saved_amount, cur)}</strong> ({g.pct}%)
                </span>
                <span>
                  Target: <strong>{formatMoney(g.target_amount, cur)}</strong>
                </span>
              </div>

              {g.linked_cuts.length > 0 && (
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs">
                  <div className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" />
                    Linked Cuts: +{formatMoney(g.linked_monthly_saving, cur)}/mo
                  </div>
                  {g.predicted_date && (
                    <div className="text-emerald-600 dark:text-emerald-400 mt-0.5">
                      Predicted completion: <strong>{g.predicted_date}</strong> ({g.predicted_months} months)
                    </div>
                  )}
                </div>
              )}

              <div className="flex gap-2 pt-1">
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={addAmounts[g.id] || ''}
                  onChange={(e) => setAddAmounts((prev) => ({ ...prev, [g.id]: e.target.value }))}
                  placeholder="Add savings amount"
                  className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
                <button
                  onClick={() => handleAddSavings(g.id)}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                >
                  + Add Savings
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Trash2, BellRing, Users, CalendarClock } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { Budget, Expense } from '../types';
import { formatMoney } from '../utils/currency';

export const BudgetsPage: React.FC = () => {
  const { user, setUser, categories, dataVersion, bumpDataVersion, showToast } = useApp();
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [recurring, setRecurring] = useState<Expense[]>([]);
  const [shared, setShared] = useState<{ owned: any[]; sharedWithMe: any[] }>({ owned: [], sharedWithMe: [] });

  const [catId, setCatId] = useState<number>(0);
  const [limit, setLimit] = useState('250');

  const [dailyLimit, setDailyLimit] = useState(user?.daily_limit ? String(user.daily_limit) : '');
  const [weeklyLimit, setWeeklyLimit] = useState(user?.weekly_limit ? String(user.weekly_limit) : '');

  // Shared budget invite
  const [inviteEmail, setInviteEmail] = useState('');
  const [shareCatIds, setShareCatIds] = useState<number[]>([]);
  const [acceptCode, setAcceptCode] = useState('');

  const cur = user?.currency || 'USD';

  const loadAll = async () => {
    const [bRes, rRes, sRes] = await Promise.all([
      api<{ budgets: Budget[] }>('/api/budgets'),
      api<{ recurring: Expense[] }>('/api/expenses/recurring'),
      api<{ owned: any[]; sharedWithMe: any[] }>('/api/budgets/shared'),
    ]);
    setBudgets(bRes.budgets);
    setRecurring(rRes.recurring);
    setShared(sRes);
  };

  useEffect(() => {
    loadAll();
  }, [dataVersion]);

  useEffect(() => {
    if (categories.length > 0 && !catId) {
      setCatId(categories[0].id);
    }
  }, [categories, catId]);

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/budgets', {
        method: 'POST',
        body: JSON.stringify({ category_id: catId, monthly_limit: Number(limit) }),
      });
      showToast('Budget saved', 'success');
      bumpDataVersion();
    } catch (err: any) {
      showToast(err.message || 'Failed to save budget', 'error');
    }
  };

  const handleDeleteBudget = async (id: number) => {
    await api(`/api/budgets/${id}`, { method: 'DELETE' });
    showToast('Budget removed', 'info');
    bumpDataVersion();
  };

  const handleSaveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api<{ user: any }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        daily_limit: dailyLimit ? Number(dailyLimit) : null,
        weekly_limit: weeklyLimit ? Number(weeklyLimit) : null,
      }),
    });
    setUser(res.user);
    showToast('Daily/weekly limits updated', 'success');
  };

  const enableBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') {
      showToast('Browser notifications are not supported here.', 'error');
      return;
    }
    const perm = await Notification.requestPermission();
    showToast(
      perm === 'granted' ? 'Browser budget alerts enabled!' : 'Browser notification permission denied.',
      perm === 'granted' ? 'success' : 'info'
    );
  };

  const handleCreateShare = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/budgets/share', {
        method: 'POST',
        body: JSON.stringify({ invited_email: inviteEmail, category_ids: shareCatIds }),
      });
      setInviteEmail('');
      setShareCatIds([]);
      showToast('Shared budget invite created!', 'success');
      loadAll();
    } catch (err: any) {
      showToast(err.message || 'Failed to share', 'error');
    }
  };

  const handleAcceptShare = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/budgets/share/accept', {
        method: 'POST',
        body: JSON.stringify({ invite_code: acceptCode }),
      });
      setAcceptCode('');
      showToast('Joined shared budget!', 'success');
      loadAll();
    } catch (err: any) {
      showToast(err.message || 'Invalid invite code', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Budgets & Alerts</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Amber alert at 80%, red alert at 100%, plus bill reminders and shared budgets.
          </p>
        </div>
        <button
          onClick={enableBrowserNotifications}
          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
        >
          <BellRing className="w-4 h-4 text-indigo-600" />
          Enable Browser Alerts
        </button>
      </div>

      {/* Add/Update Monthly Budget */}
      <form
        onSubmit={handleSaveBudget}
        className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 flex flex-wrap gap-3 items-end"
      >
        <div className="flex-1 min-w-[180px]">
          <label className="block text-xs text-slate-500 mb-1">Category</label>
          <select
            value={catId}
            onChange={(e) => setCatId(Number(e.target.value))}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="w-40">
          <label className="block text-xs text-slate-500 mb-1">Monthly Limit ({cur})</label>
          <input
            type="number"
            min="1"
            step="0.01"
            required
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          />
        </div>
        <button
          type="submit"
          className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
        >
          Set Budget
        </button>
      </form>

      {/* Budget Progress Cards */}
      <div className="grid md:grid-cols-2 gap-4">
        {budgets.length === 0 ? (
          <div className="md:col-span-2 bg-white dark:bg-slate-900 rounded-2xl p-8 text-center text-sm text-slate-500 border border-slate-200 dark:border-slate-800">
            No category budgets set yet.
          </div>
        ) : (
          budgets.map((b) => {
            const barColor =
              b.status === 'red' ? 'bg-rose-500' : b.status === 'amber' ? 'bg-amber-500' : 'bg-emerald-500';
            const badgeColor =
              b.status === 'red'
                ? 'text-rose-700 bg-rose-100 dark:bg-rose-950 dark:text-rose-300'
                : b.status === 'amber'
                  ? 'text-amber-700 bg-amber-100 dark:bg-amber-950 dark:text-amber-300'
                  : 'text-emerald-700 bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-300';
            return (
              <div
                key={b.id}
                className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: b.category_color }} />
                    <span className="font-semibold text-sm">{b.category_name}</span>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${badgeColor}`}>
                      {b.pct}%
                    </span>
                  </div>
                  <button
                    onClick={() => handleDeleteBudget(b.id)}
                    className="text-slate-400 hover:text-rose-600 p-1"
                    aria-label="Delete budget"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="h-3 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    style={{ width: `${Math.min(100, b.pct)}%` }}
                    className={`h-full rounded-full transition-all ${barColor}`}
                  />
                </div>

                <div className="flex justify-between text-xs text-slate-500">
                  <span>Spent: {formatMoney(b.spent, cur)}</span>
                  <span>Limit: {formatMoney(b.monthly_limit, cur)}</span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Daily/Weekly Limits + Recurring Bill Reminders */}
      <div className="grid md:grid-cols-2 gap-4">
        <form
          onSubmit={handleSaveLimits}
          className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3"
        >
          <h2 className="font-semibold text-sm">Optional Daily & Weekly Spending Limits</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Daily Limit</label>
              <input
                type="number"
                min="1"
                step="0.01"
                value={dailyLimit}
                onChange={(e) => setDailyLimit(e.target.value)}
                placeholder="None"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Weekly Limit</label>
              <input
                type="number"
                min="1"
                step="0.01"
                value={weeklyLimit}
                onChange={(e) => setWeeklyLimit(e.target.value)}
                placeholder="None"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold"
          >
            Save Limits
          </button>
        </form>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-indigo-600" />
            Upcoming Bill Due-Date Reminders
          </h2>
          {recurring.length === 0 ? (
            <p className="text-xs text-slate-500">Mark any expense as recurring to track upcoming due dates.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {recurring.map((r) => (
                <li key={r.id} className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800 last:border-0">
                  <span>
                    <strong>{r.merchant || r.category_name}</strong> ({r.recurrence})
                  </span>
                  <span className="text-slate-500">
                    Due {r.next_due_date || '—'} · <strong>{formatMoney(r.amount, cur)}</strong>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Family / Shared Budget */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
        <h2 className="font-semibold text-base flex items-center gap-2">
          <Users className="w-5 h-5 text-indigo-600" />
          Family / Shared Budgets
        </h2>
        <div className="grid md:grid-cols-2 gap-6">
          <form onSubmit={handleCreateShare} className="space-y-3">
            <div className="text-xs font-semibold text-slate-500">Invite by Email Code</div>
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="partner@example.com"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
            <div className="flex flex-wrap gap-1.5">
              {categories.slice(0, 8).map((c) => {
                const selected = shareCatIds.includes(c.id);
                return (
                  <button
                    type="button"
                    key={c.id}
                    onClick={() =>
                      setShareCatIds((prev) =>
                        selected ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                      )
                    }
                    className={`px-2.5 py-1 rounded-full text-xs border ${
                      selected
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
            <button
              type="submit"
              disabled={shareCatIds.length === 0}
              className="px-4 py-2 rounded-xl bg-indigo-600 disabled:opacity-50 text-white text-xs font-semibold"
            >
              Generate Share Code
            </button>

            {shared.owned.length > 0 && (
              <div className="pt-2 space-y-1.5 text-xs">
                {shared.owned.map((o) => (
                  <div key={o.id} className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800 flex justify-between">
                    <span>
                      Code: <strong className="font-mono">{o.invite_code}</strong> ({o.invited_email})
                    </span>
                    <span className="text-emerald-600">{o.accepted_user_name ? `Joined by ${o.accepted_user_name}` : 'Pending'}</span>
                  </div>
                ))}
              </div>
            )}
          </form>

          <div className="space-y-3">
            <form onSubmit={handleAcceptShare} className="flex gap-2">
              <input
                type="text"
                required
                value={acceptCode}
                onChange={(e) => setAcceptCode(e.target.value)}
                placeholder="Enter invite code (e.g. SW-1A2B3C)"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">
                Join
              </button>
            </form>

            {shared.sharedWithMe.length > 0 && (
              <div className="space-y-2">
                {shared.sharedWithMe.map((s) => (
                  <div key={s.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs space-y-1.5">
                    <div className="font-semibold">Shared by {s.owner_name}</div>
                    {s.categories.map((c: any) => (
                      <div key={c.id} className="flex justify-between">
                        <span>{c.name}</span>
                        <span>
                          {formatMoney(c.spent, s.owner_currency)} / {formatMoney(c.monthly_limit, s.owner_currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

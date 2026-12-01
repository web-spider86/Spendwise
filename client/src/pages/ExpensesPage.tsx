import React, { useEffect, useState } from 'react';
import { Search, Pencil, Trash2, ThumbsUp, ThumbsDown, Repeat, Plus, Wallet } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { Expense } from '../types';
import { formatMoney } from '../utils/currency';

export const ExpensesPage: React.FC = () => {
  const { user, accounts, categories, openAddExpense, dataVersion, bumpDataVersion, showToast } = useApp();
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortBy, setSortBy] = useState('date');
  const [sortDir, setSortDir] = useState('desc');

  // New Account modal
  const [showNewAcc, setShowNewAcc] = useState(false);
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<'cash' | 'bank' | 'wallet' | 'card'>('cash');
  const [accBalance, setAccBalance] = useState('0');

  const cur = user?.currency || 'USD';

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (categoryId) params.set('categoryId', categoryId);
    if (accountId) params.set('accountId', accountId);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    params.set('sortBy', sortBy);
    params.set('sortDir', sortDir);

    api<{ expenses: Expense[] }>(`/api/expenses?${params.toString()}`)
      .then((res) => {
        if (active) setExpenses(res.expenses);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [search, categoryId, accountId, startDate, endDate, sortBy, sortDir, dataVersion]);

  const handleDelete = async (id: number) => {
    try {
      await api(`/api/expenses/${id}`, { method: 'DELETE' });
      showToast('Expense deleted', 'info');
      bumpDataVersion();
    } catch (err: any) {
      showToast(err.message || 'Delete failed', 'error');
    }
  };

  const handleWorthToggle = async (exp: Expense, next: 'worth' | 'regret') => {
    const val = exp.worth_it === next ? null : next;
    await api(`/api/expenses/${exp.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ worth_it: val }),
    });
    bumpDataVersion();
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/accounts', {
        method: 'POST',
        body: JSON.stringify({ name: accName, type: accType, balance: Number(accBalance) || 0 }),
      });
      setShowNewAcc(false);
      setAccName('');
      setAccBalance('0');
      showToast('Account created', 'success');
      bumpDataVersion();
    } catch (err: any) {
      showToast(err.message || 'Failed to create account', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Expenses & Accounts</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Search, filter, and tag purchases as worth it or regret.
          </p>
        </div>
        <button
          onClick={() => openAddExpense(null)}
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> Add Expense
        </button>
      </div>

      {/* Accounts Strip */}
      <div className="flex items-center gap-3 overflow-x-auto pb-1">
        {accounts.map((acc) => (
          <div
            key={acc.id}
            onClick={() => setAccountId(accountId === String(acc.id) ? '' : String(acc.id))}
            className={`min-w-[160px] cursor-pointer rounded-2xl p-3.5 border transition ${
              accountId === String(acc.id)
                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-slate-500 uppercase">
              <span>{acc.type}</span>
              <Wallet className="w-3.5 h-3.5" />
            </div>
            <div className="font-semibold text-sm mt-1 truncate">{acc.name}</div>
            <div className="text-base font-bold mt-0.5">{formatMoney(acc.balance, cur)}</div>
          </div>
        ))}
        <button
          onClick={() => setShowNewAcc(true)}
          className="min-w-[130px] h-[88px] rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-500 hover:text-indigo-600 hover:border-indigo-400 flex items-center justify-center gap-1"
        >
          <Plus className="w-4 h-4" /> New Account
        </button>
      </div>

      {showNewAcc && (
        <form
          onSubmit={handleCreateAccount}
          className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 grid sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-xs text-slate-500 mb-1">Account Name</label>
            <input
              required
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              placeholder="e.g. Travel Cash"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Type</label>
            <select
              value={accType}
              onChange={(e) => setAccType(e.target.value as any)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            >
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
              <option value="wallet">Wallet</option>
              <option value="card">Card</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Starting Balance</label>
            <input
              type="number"
              step="0.01"
              value={accBalance}
              onChange={(e) => setAccBalance(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="flex-1 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold">
              Add
            </button>
            <button
              type="button"
              onClick={() => setShowNewAcc(false)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 grid sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search merchant, note, category..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          />
        </div>
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          aria-label="Start date"
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
        />
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          aria-label="End date"
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
        />
        <select
          value={`${sortBy}:${sortDir}`}
          onChange={(e) => {
            const [b, d] = e.target.value.split(':');
            setSortBy(b);
            setSortDir(d);
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
        >
          <option value="date:desc">Newest first</option>
          <option value="date:asc">Oldest first</option>
          <option value="amount:desc">Highest amount</option>
          <option value="amount:asc">Lowest amount</option>
          <option value="merchant:asc">Merchant A-Z</option>
        </select>
      </div>

      {/* Expenses List */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {loading ? (
          <div className="p-5 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-14 skeleton" />
            ))}
          </div>
        ) : expenses.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No matching expenses found.</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {expenses.map((exp) => (
              <div key={exp.id} className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-3 h-10 rounded-full shrink-0"
                    style={{ backgroundColor: exp.category_color || '#64748b' }}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm truncate">
                        {exp.merchant || exp.category_name}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {exp.category_name}
                      </span>
                      {exp.is_recurring === 1 && (
                        <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300">
                          <Repeat className="w-3 h-3" /> {exp.recurrence}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {exp.date} · {exp.account_name}
                      {exp.note ? ` · ${exp.note}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleWorthToggle(exp, 'worth')}
                      title="Worth it"
                      className={`p-1.5 rounded-lg transition ${
                        exp.worth_it === 'worth'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleWorthToggle(exp, 'regret')}
                      title="Regret"
                      className={`p-1.5 rounded-lg transition ${
                        exp.worth_it === 'regret'
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                          : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <ThumbsDown className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="font-bold text-sm min-w-[75px] text-right">
                    {formatMoney(exp.amount, cur)}
                  </div>

                  <button
                    onClick={() => openAddExpense(exp)}
                    aria-label="Edit expense"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(exp.id)}
                    aria-label="Delete expense"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

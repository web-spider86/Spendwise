import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  LineChart,
  Line,
  CartesianGrid,
} from 'recharts';
import { TrendingDown, TrendingUp, Award, Sparkles, ArrowRight } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { formatMoney } from '../utils/currency';
import { en } from '../i18n/en';

interface DashboardData {
  thisMonthTotal: number;
  lastMonthTotal: number;
  totalBudget: number;
  remainingBudget: number | null;
  categoryBreakdown: Array<{ category_id: number; name: string; color: string; kind: string; total: number }>;
  topCategories: Array<{ category_id: number; name: string; color: string; total: number }>;
  topMerchants: Array<{ merchant: string; count: number; total: number }>;
  dailySpending: Array<{ date: string; day: number; total: number }>;
  sixMonthTrend: Array<{ month: string; label: string; total: number; needs: number; wants: number }>;
  needsVsWants: {
    needs: number;
    wants: number;
    saving: number;
    needsPct: number;
    wantsPct: number;
    savingPct: number;
  };
  smallSpend: {
    threshold: number;
    count: number;
    thisMonthTotal: number;
    projectedMonthly: number;
    projectedYearly: number;
  };
  weeklySummary: {
    thisWeekTotal: number;
    prevWeekTotal: number;
    recommendedAction: string;
  };
  badges: Array<{ id: number; code: string; name: string; description: string }>;
}

export const DashboardPage: React.FC = () => {
  const { user, dataVersion, openAddExpense, showToast } = useApp();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api<DashboardData>('/api/dashboard')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err: any) => {
        if (active) {
          const msg = err?.message || 'Failed to load dashboard';
          setError(msg);
          showToast(msg, 'error');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dataVersion, showToast]);

  const cur = user?.currency || 'USD';

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 skeleton" />
          ))}
        </div>
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="h-72 skeleton" />
          <div className="h-72 skeleton" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-rose-200 dark:border-rose-900 text-center text-sm text-rose-600">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const delta = data.thisMonthTotal - data.lastMonthTotal;
  const deltaPct = data.lastMonthTotal > 0 ? Math.round((delta / data.lastMonthTotal) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Overview</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track your monthly flow and spot where money leaks.
          </p>
        </div>
        <Link
          to="/insights"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition"
        >
          <Sparkles className="w-4 h-4" />
          What Can I Stop?
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{en.dashboard.thisMonth}</div>
          <div className="text-2xl font-bold mt-1">{formatMoney(data.thisMonthTotal, cur)}</div>
          <div className="flex items-center gap-1 text-xs mt-2">
            {delta <= 0 ? (
              <TrendingDown className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <TrendingUp className="w-3.5 h-3.5 text-rose-500" />
            )}
            <span className={delta <= 0 ? 'text-emerald-600' : 'text-rose-600'}>
              {delta >= 0 ? '+' : ''}
              {deltaPct}% {en.dashboard.lastMonth}
            </span>
            <span className="text-slate-400">({formatMoney(data.lastMonthTotal, cur)})</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{en.dashboard.remainingBudget}</div>
          <div className="text-2xl font-bold mt-1">
            {data.remainingBudget !== null ? formatMoney(data.remainingBudget, cur) : 'No budgets'}
          </div>
          <div className="text-xs text-slate-400 mt-2">
            {data.totalBudget > 0 ? `Out of ${formatMoney(data.totalBudget, cur)} budgeted` : 'Set category limits in Budgets'}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{en.dashboard.smallSpend}</div>
          <div className="text-2xl font-bold mt-1">{formatMoney(data.smallSpend.projectedMonthly, cur)}/mo</div>
          <div className="text-xs text-slate-400 mt-2">
            {data.smallSpend.count} purchases ≤ {formatMoney(data.smallSpend.threshold, cur)} ({formatMoney(data.smallSpend.projectedYearly, cur)}/yr)
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Weekly Pulse</div>
          <div className="text-2xl font-bold mt-1">{formatMoney(data.weeklySummary.thisWeekTotal, cur)}</div>
          <div className="text-xs text-slate-400 mt-2">
            Prev 7 days: {formatMoney(data.weeklySummary.prevWeekTotal, cur)}
          </div>
        </div>
      </div>

      {/* Weekly Summary Banner + Needs vs Wants */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 rounded-2xl p-5">
          <div className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            {en.dashboard.weeklySummary}
          </div>
          <p className="text-sm font-medium mt-2 text-slate-800 dark:text-slate-100">
            {data.weeklySummary.recommendedAction}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-semibold">{en.dashboard.needsVsWants}</span>
            <span className="text-xs text-slate-400">Target wants ≤ 30%</span>
          </div>
          <div className="h-4 w-full rounded-full overflow-hidden bg-slate-100 dark:bg-slate-800 flex">
            <div
              style={{ width: `${data.needsVsWants.needsPct}%` }}
              className="bg-emerald-500 transition-all"
              title={`Needs ${data.needsVsWants.needsPct}%`}
            />
            <div
              style={{ width: `${data.needsVsWants.wantsPct}%` }}
              className="bg-amber-500 transition-all"
              title={`Wants ${data.needsVsWants.wantsPct}%`}
            />
            <div
              style={{ width: `${data.needsVsWants.savingPct}%` }}
              className="bg-indigo-500 transition-all"
              title={`Savings ${data.needsVsWants.savingPct}%`}
            />
          </div>
          <div className="flex flex-wrap gap-4 mt-3 text-xs">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              Needs: <strong>{data.needsVsWants.needsPct}%</strong> ({formatMoney(data.needsVsWants.needs, cur)})
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
              Wants: <strong>{data.needsVsWants.wantsPct}%</strong> ({formatMoney(data.needsVsWants.wants, cur)})
            </span>
          </div>
        </div>
      </div>

      {/* Charts Row */}
      {data.thisMonthTotal === 0 && data.sixMonthTrend.every((m) => m.total === 0) ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-10 border border-slate-200 dark:border-slate-800 text-center">
          <p className="text-slate-500 mb-4">No expenses logged yet. Add your first purchase to unlock charts and insights.</p>
          <button
            onClick={() => openAddExpense(null)}
            className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold text-sm"
          >
            + Add Your First Expense
          </button>
        </div>
      ) : (
        <div className="grid lg:grid-cols-2 gap-4">
          {/* Category Breakdown Donut */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
            <h2 className="text-sm font-semibold mb-4">{en.dashboard.categoryBreakdown}</h2>
            {data.categoryBreakdown.length === 0 ? (
              <p className="text-xs text-slate-400 py-16 text-center">No expenses this month yet.</p>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={data.categoryBreakdown}
                      dataKey="total"
                      nameKey="name"
                      innerRadius={58}
                      outerRadius={90}
                      paddingAngle={2}
                    >
                      {data.categoryBreakdown.map((entry) => (
                        <Cell key={entry.category_id} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: number) => formatMoney(v, cur)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Daily Spending Bar */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
            <h2 className="text-sm font-semibold mb-4">{en.dashboard.dailySpending}</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.dailySpending}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatMoney(v, cur)} />
                  <Bar dataKey="total" fill="#6366f1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 6-Month Trend Line */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm lg:col-span-2">
            <h2 className="text-sm font-semibold mb-4">{en.dashboard.sixMonthTrend}</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.sixMonthTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(v: number) => formatMoney(v, cur)} />
                  <Line type="monotone" dataKey="total" name="Total" stroke="#4f46e5" strokeWidth={2.5} dot={{ r: 4 }} />
                  <Line type="monotone" dataKey="wants" name="Wants" stroke="#f59e0b" strokeWidth={2} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="needs" name="Needs" stroke="#10b981" strokeWidth={2} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Top 5 Categories, Top 5 Merchants & Badges */}
      <div className="grid md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
          <h2 className="text-sm font-semibold mb-3">{en.dashboard.topCategories}</h2>
          {data.topCategories.length === 0 ? (
            <p className="text-xs text-slate-400">No data this month.</p>
          ) : (
            <ul className="space-y-2.5">
              {data.topCategories.map((c) => (
                <li key={c.category_id} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                    {c.name}
                  </span>
                  <span className="font-semibold">{formatMoney(c.total, cur)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
          <h2 className="text-sm font-semibold mb-3">{en.dashboard.topMerchants}</h2>
          {data.topMerchants.length === 0 ? (
            <p className="text-xs text-slate-400">No data this month.</p>
          ) : (
            <ul className="space-y-2.5">
              {data.topMerchants.map((m, idx) => (
                <li key={idx} className="flex items-center justify-between text-sm">
                  <span className="truncate">
                    {m.merchant} <span className="text-xs text-slate-400">({m.count}x)</span>
                  </span>
                  <span className="font-semibold">{formatMoney(m.total, cur)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
          <h2 className="text-sm font-semibold mb-3">{en.dashboard.badges}</h2>
          {data.badges.length === 0 ? (
            <p className="text-xs text-slate-400">Keep logging & accepting cuts to earn badges.</p>
          ) : (
            <div className="space-y-2">
              {data.badges.map((b) => (
                <div
                  key={b.id}
                  className="flex items-start gap-2.5 p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900"
                >
                  <Award className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="text-xs font-semibold">{b.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{b.description}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

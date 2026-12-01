import React, { useEffect, useState } from 'react';
import { Sparkles, CheckCircle2, Clock, XCircle, ChevronDown, ChevronUp, Lightbulb, RotateCcw } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { Goal, Suggestion } from '../types';
import { formatMoney } from '../utils/currency';
import { en } from '../i18n/en';
import { PremiumGate } from '../components/PremiumGate';

interface SuggestionsResponse {
  suggestions: Suggestion[];
  total_monthly_saving: number;
  total_yearly_saving: number;
  accepted_monthly_saving: number;
  accepted_yearly_saving: number;
}

export const InsightsPage: React.FC = () => {
  const { user, dataVersion, bumpDataVersion, showToast } = useApp();
  const [data, setData] = useState<SuggestionsResponse | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'new' | 'accepted' | 'archived'>('new');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [goalChoice, setGoalChoice] = useState<Record<number, number | ''>>({});

  const cur = user?.currency || 'USD';

  const loadData = async () => {
    setLoading(true);
    try {
      const [sugRes, goalRes] = await Promise.all([
        api<SuggestionsResponse>('/api/suggestions'),
        api<{ goals: Goal[] }>('/api/goals'),
      ]);
      setData(sugRes);
      setGoals(goalRes.goals);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.plan === 'premium') {
      loadData();
    } else {
      setLoading(false);
    }
  }, [user?.plan, dataVersion]);

  if (user?.plan !== 'premium') {
    return <PremiumGate featureName={en.insights.title} />;
  }

  const handleAction = async (id: number, action: 'accept' | 'dismiss' | 'snooze' | 'reset') => {
    try {
      const gid = goalChoice[id] ? Number(goalChoice[id]) : null;
      await api(`/api/suggestions/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, goal_id: action === 'accept' ? gid : undefined }),
      });
      showToast(
        action === 'accept'
          ? 'Added to My Cuts!'
          : action === 'snooze'
            ? 'Snoozed for 7 days'
            : action === 'dismiss'
              ? 'Suggestion dismissed'
              : 'Restored to active suggestions',
        'success'
      );
      bumpDataVersion();
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Action failed', 'error');
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-32 skeleton" />
        <div className="h-40 skeleton" />
        <div className="h-40 skeleton" />
      </div>
    );
  }

  const list = data?.suggestions || [];
  const visible = list.filter((s) =>
    tab === 'new' ? s.status === 'new' : tab === 'accepted' ? s.status === 'accepted' : s.status === 'dismissed' || s.status === 'snoozed'
  );

  const confidenceStyle: Record<string, string> = {
    high: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
    medium: 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
    low: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-indigo-600" />
          {en.insights.title}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">{en.insights.subtitle}</p>
      </div>

      {/* Total Potential Savings Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white p-6 shadow-lg flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-wider text-indigo-100 font-semibold">
            {en.insights.potentialBanner}
          </div>
          <div className="flex items-baseline gap-3 mt-1 flex-wrap">
            <span className="text-3xl font-extrabold">
              {formatMoney(data?.total_monthly_saving || 0, cur)}
            </span>
            <span className="text-sm text-indigo-100">{en.insights.monthly}</span>
            <span className="text-lg font-semibold text-indigo-100">
              · {formatMoney(data?.total_yearly_saving || 0, cur)} {en.insights.yearly}
            </span>
          </div>
        </div>
        <div className="bg-white/15 backdrop-blur rounded-2xl px-4 py-3 text-sm">
          <div className="text-xs text-indigo-100">Locked in &ldquo;My Cuts&rdquo;</div>
          <div className="text-lg font-bold">
            {formatMoney(data?.accepted_monthly_saving || 0, cur)}/mo
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <button
          onClick={() => setTab('new')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${
            tab === 'new' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          Suggestions ({list.filter((s) => s.status === 'new').length})
        </button>
        <button
          onClick={() => setTab('accepted')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${
            tab === 'accepted' ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          {en.insights.myCuts} ({list.filter((s) => s.status === 'accepted').length})
        </button>
        <button
          onClick={() => setTab('archived')}
          className={`px-4 py-2 rounded-xl text-sm font-semibold transition ${
            tab === 'archived' ? 'bg-slate-700 text-white' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          Snoozed / Dismissed ({list.filter((s) => s.status === 'dismissed' || s.status === 'snoozed').length})
        </button>
      </div>

      {visible.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
          {tab === 'new'
            ? 'No active spending leaks detected right now. Keep logging expenses!'
            : 'Nothing in this list yet.'}
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map((s) => {
            const isExpanded = expandedId === s.id;
            return (
              <div
                key={s.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-[220px]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full uppercase ${confidenceStyle[s.confidence]}`}>
                        {s.confidence} confidence
                      </span>
                      <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">
                        {s.type.replace('_', ' ')}
                      </span>
                      {s.goal_name && (
                        <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300">
                          Linked to: {s.goal_name}
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-bold">{s.title}</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{s.detail}</p>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
                      {formatMoney(s.monthly_saving, cur)}
                      <span className="text-xs font-medium text-slate-400">/mo</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {formatMoney(s.yearly_saving, cur)}/yr
                    </div>
                  </div>
                </div>

                {s.alternative_hint && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
                    <Lightbulb className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                    <span>
                      <strong>Alternative:</strong> {s.alternative_hint}
                    </span>
                  </div>
                )}

                {/* Triggering expenses toggle */}
                {s.trigger_expenses.length > 0 && (
                  <div>
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : s.id)}
                      className="text-xs font-medium text-indigo-600 dark:text-indigo-400 flex items-center gap-1"
                    >
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      View triggering expenses ({s.trigger_expense_ids.length})
                    </button>
                    {isExpanded && (
                      <div className="mt-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3 space-y-1.5 text-xs">
                        {s.trigger_expenses.map((te) => (
                          <div key={te.id} className="flex justify-between">
                            <span>
                              {te.date} · <strong>{te.merchant || te.category_name}</strong>{' '}
                              {te.note ? `(${te.note})` : ''}
                            </span>
                            <span className="font-semibold">{formatMoney(te.amount, cur)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Actions */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  {tab === 'new' ? (
                    <>
                      <div className="flex items-center gap-2">
                        {goals.length > 0 && (
                          <select
                            value={goalChoice[s.id] ?? ''}
                            onChange={(e) =>
                              setGoalChoice((prev) => ({
                                ...prev,
                                [s.id]: e.target.value ? Number(e.target.value) : '',
                              }))
                            }
                            className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                          >
                            <option value="">Link to goal (optional)</option>
                            {goals.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleAction(s.id, 'snooze')}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1"
                        >
                          <Clock className="w-3.5 h-3.5" /> {en.insights.snooze}
                        </button>
                        <button
                          onClick={() => handleAction(s.id, 'dismiss')}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> {en.insights.dismiss}
                        </button>
                        <button
                          onClick={() => handleAction(s.id, 'accept')}
                          className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> {en.insights.accept}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-between w-full text-xs text-slate-500">
                      <span>
                        Status: <strong className="uppercase">{s.status}</strong>
                        {s.snooze_until ? ` until ${s.snooze_until}` : ''}
                      </span>
                      <button
                        onClick={() => handleAction(s.id, 'reset')}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 font-medium"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Move back to active
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

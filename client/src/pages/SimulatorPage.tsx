import React, { useEffect, useState } from 'react';
import { Sliders, Check, Target } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { Goal } from '../types';
import { formatMoney } from '../utils/currency';
import { PremiumGate } from '../components/PremiumGate';

interface SimCategory {
  category_id: number;
  name: string;
  color: string;
  kind: string;
  current_spend: number;
}

interface PreviewResult {
  current_monthly_spend: number;
  new_monthly_spend: number;
  monthly_saving: number;
  yearly_saving: number;
  goal_impact: {
    goal_id: number;
    goal_name: string;
    remaining: number;
    months_before: number | null;
    months_after: number | null;
    months_sooner: number | null;
  } | null;
}

export const SimulatorPage: React.FC = () => {
  const { user, dataVersion, bumpDataVersion, showToast } = useApp();
  const [categories, setCategories] = useState<SimCategory[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [reductions, setReductions] = useState<Record<string, number>>({});
  const [selectedGoalId, setSelectedGoalId] = useState<number | ''>('');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [applying, setApplying] = useState(false);

  const cur = user?.currency || 'USD';

  useEffect(() => {
    if (user?.plan !== 'premium') return;
    api<{ categories: SimCategory[]; goals: Goal[] }>('/api/simulator').then((res) => {
      setCategories(res.categories);
      setGoals(res.goals);
      if (res.goals.length > 0 && !selectedGoalId) {
        setSelectedGoalId(res.goals[0].id);
      }
      const init: Record<string, number> = {};
      for (const c of res.categories) {
        init[String(c.category_id)] = c.kind === 'want' ? 20 : 0;
      }
      setReductions(init);
    });
  }, [user?.plan, dataVersion]);

  useEffect(() => {
    if (user?.plan !== 'premium' || categories.length === 0) return;
    const timer = setTimeout(() => {
      api<PreviewResult>('/api/simulator/preview', {
        method: 'POST',
        body: JSON.stringify({
          reductions,
          goalId: selectedGoalId ? Number(selectedGoalId) : null,
        }),
      }).then(setPreview);
    }, 120);
    return () => clearTimeout(timer);
  }, [reductions, selectedGoalId, categories, user?.plan]);

  if (user?.plan !== 'premium') {
    return <PremiumGate featureName="What-If Simulator" />;
  }

  const handleApplyAsBudget = async () => {
    setApplying(true);
    try {
      const res = await api<{ updatedCount: number }>('/api/simulator/apply-budget', {
        method: 'POST',
        body: JSON.stringify({ reductions }),
      });
      bumpDataVersion();
      showToast(`Applied budgets to ${res.updatedCount} categories!`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to apply budgets', 'error');
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Sliders className="w-6 h-6 text-indigo-600" />
            What-If Simulator
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Slide each category to see how small cuts accelerate your savings goals.
          </p>
        </div>
        <button
          onClick={handleApplyAsBudget}
          disabled={applying || categories.length === 0}
          className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2"
        >
          <Check className="w-4 h-4" />
          {applying ? 'Applying...' : 'Apply as budget'}
        </button>
      </div>

      {/* Live Summary Banner */}
      {preview && (
        <div className="grid sm:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500">New Monthly Spend</div>
            <div className="text-2xl font-bold mt-1">{formatMoney(preview.new_monthly_spend, cur)}</div>
            <div className="text-xs text-slate-400 mt-1">
              Down from {formatMoney(preview.current_monthly_spend, cur)}
            </div>
          </div>
          <div className="bg-emerald-50 dark:bg-emerald-950/40 rounded-2xl p-4 border border-emerald-200 dark:border-emerald-900">
            <div className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">Simulated Savings</div>
            <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-1">
              {formatMoney(preview.monthly_saving, cur)}/mo
            </div>
            <div className="text-xs text-emerald-600 dark:text-emerald-400 mt-1">
              {formatMoney(preview.yearly_saving, cur)} per year
            </div>
          </div>
          <div className="bg-indigo-50 dark:bg-indigo-950/40 rounded-2xl p-4 border border-indigo-200 dark:border-indigo-900">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-indigo-700 dark:text-indigo-300 font-medium flex items-center gap-1">
                <Target className="w-3.5 h-3.5" /> Goal Impact
              </span>
              {goals.length > 0 && (
                <select
                  value={selectedGoalId}
                  onChange={(e) => setSelectedGoalId(e.target.value ? Number(e.target.value) : '')}
                  className="text-xs px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800"
                >
                  {goals.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {preview.goal_impact ? (
              <div className="mt-1.5">
                <div className="text-2xl font-extrabold text-indigo-700 dark:text-indigo-300">
                  {preview.goal_impact.months_sooner} months sooner
                </div>
                <div className="text-xs text-indigo-600 dark:text-indigo-400">
                  {preview.goal_impact.months_after} mo instead of {preview.goal_impact.months_before} mo
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500 mt-2">Create a goal to see timeline impact.</div>
            )}
          </div>
        </div>
      )}

      {/* Sliders */}
      {categories.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 text-center text-sm text-slate-500 border border-slate-200 dark:border-slate-800">
          Log some expenses this month to simulate reductions.
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          {categories.map((c) => {
            const pct = reductions[String(c.category_id)] ?? 0;
            const saved = c.current_spend * (pct / 100);
            const simulated = c.current_spend - saved;
            return (
              <div key={c.category_id} className="p-4 space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: c.color }} />
                    <span className="font-semibold">{c.name}</span>
                    <span className="text-[11px] uppercase px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">
                      {c.kind}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-bold">{formatMoney(simulated, cur)}</span>
                    <span className="text-xs text-slate-400"> / {formatMoney(c.current_spend, cur)}</span>
                    {pct > 0 && (
                      <span className="ml-2 text-xs font-semibold text-emerald-600">
                        (-{pct}%, save {formatMoney(saved, cur)})
                      </span>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={pct}
                  onChange={(e) =>
                    setReductions((prev) => ({ ...prev, [String(c.category_id)]: Number(e.target.value) }))
                  }
                  className="w-full accent-indigo-600 cursor-pointer"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

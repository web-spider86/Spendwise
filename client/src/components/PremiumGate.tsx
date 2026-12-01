import React from 'react';
import { Link } from 'react-router-dom';
import { Lock, Sparkles } from 'lucide-react';
import { en } from '../i18n/en';

export const PremiumGate: React.FC<{ featureName: string }> = ({ featureName }) => (
  <div className="bg-white dark:bg-slate-900 rounded-3xl border border-indigo-200 dark:border-indigo-900 p-8 text-center max-w-lg mx-auto my-8 shadow-sm">
    <div className="w-12 h-12 rounded-2xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto mb-4">
      <Lock className="w-6 h-6" />
    </div>
    <h2 className="text-xl font-bold mb-2">{en.insights.premiumTitle}</h2>
    <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">
      <strong>{featureName}</strong> is part of SpendWise Premium. {en.insights.premiumDesc}
    </p>
    <Link
      to="/settings"
      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition"
    >
      <Sparkles className="w-4 h-4" />
      {en.insights.goToSettings}
    </Link>
  </div>
);

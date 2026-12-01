import React, { useMemo, useState } from 'react';
import { Search, Globe } from 'lucide-react';
import { ALL_CURRENCIES } from '../utils/currency';

interface CurrencySelectorProps {
  value: string;
  onChange: (code: string) => void;
  compact?: boolean;
}

const QUICK_CODES = ['PKR', 'USD', 'EUR', 'GBP', 'AED', 'SAR'];

export const CurrencySelector: React.FC<CurrencySelectorProps> = ({ value, onChange, compact = false }) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  const normalizedVal = (value || 'USD').toUpperCase();
  const currentOption = ALL_CURRENCIES.find((c) => c.code === normalizedVal);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ALL_CURRENCIES.slice(0, 60);
    return ALL_CURRENCIES.filter(
      (c) => c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
    ).slice(0, 60);
  }, [query]);

  const customCandidate = query.trim().toUpperCase();
  const canUseCustom = /^[A-Z]{3,5}$/.test(customCandidate) && !ALL_CURRENCIES.some((c) => c.code === customCandidate);

  return (
    <div className="space-y-2 relative">
      {/* Quick popular pills */}
      {!compact && (
        <div className="flex flex-wrap gap-1.5">
          {QUICK_CODES.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => {
                onChange(code);
                setOpen(false);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                normalizedVal === code
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      )}

      {/* Selected display button */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-left"
      >
        <span className="flex items-center gap-2 truncate">
          <Globe className="w-4 h-4 text-indigo-500 shrink-0" />
          <strong>{normalizedVal}</strong>
          <span className="text-slate-500 dark:text-slate-400 truncate">
            {currentOption ? `— ${currentOption.name}` : '— Custom currency'}
          </span>
        </span>
        <span className="text-xs text-indigo-600 font-medium ml-2">Change</span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 p-2.5 space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search any currency (PKR, USD, AED, Euro, or custom code)..."
              autoFocus
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
          </div>

          {canUseCustom && (
            <button
              type="button"
              onClick={() => {
                onChange(customCandidate);
                setQuery('');
                setOpen(false);
              }}
              className="w-full text-left px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-xs font-semibold"
            >
              Use custom currency code: &ldquo;{customCandidate}&rdquo;
            </button>
          )}

          <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => {
                  onChange(c.code);
                  setQuery('');
                  setOpen(false);
                }}
                className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg ${
                  normalizedVal === c.code ? 'font-bold text-indigo-600' : ''
                }`}
              >
                <span>
                  <strong>{c.code}</strong> · {c.name}
                </span>
                {normalizedVal === c.code && <span>✓</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

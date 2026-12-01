import React, { useEffect, useState } from 'react';
import { Hourglass, Check, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { WishlistItem } from '../types';
import { formatMoney } from '../utils/currency';

export const WishlistPage: React.FC = () => {
  const { user, dataVersion, bumpDataVersion, showToast } = useApp();
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const cur = user?.currency || 'USD';

  useEffect(() => {
    setLoading(true);
    api<{ items: WishlistItem[] }>('/api/wishlist')
      .then((res) => setItems(res.items))
      .finally(() => setLoading(false));
  }, [dataVersion]);

  const handleConfirm = async (id: number) => {
    await api(`/api/wishlist/${id}/confirm`, { method: 'POST' });
    showToast('Converted wishlist item into an expense', 'info');
    bumpDataVersion();
  };

  const handleDelete = async (id: number) => {
    await api(`/api/wishlist/${id}`, { method: 'DELETE' });
    showToast('Impulse skipped! You saved that money.', 'success');
    bumpDataVersion();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Hourglass className="w-6 h-6 text-amber-500" />
          24h Cooling-Off Wishlist
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Wait 24 hours before buying big wants—confirm if you still need it, or delete to keep the savings.
        </p>
      </div>

      {loading ? (
        <div className="h-32 skeleton" />
      ) : items.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-10 text-center text-sm text-slate-500 border border-slate-200 dark:border-slate-800">
          Your cooling-off wishlist is empty. Want purchases above your threshold will offer a 24h pause.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {items.map((item) => {
            const remindDate = new Date(item.remind_at);
            const isReady = remindDate.getTime() <= Date.now();
            return (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-bold text-base">{item.merchant || item.category_name}</div>
                    <div className="text-xs text-slate-500">
                      {item.category_name} · {item.account_name}
                    </div>
                  </div>
                  <div className="text-lg font-extrabold">{formatMoney(item.amount, cur)}</div>
                </div>
                {item.note && <p className="text-xs text-slate-600 dark:text-slate-300">{item.note}</p>}
                <div className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                  {isReady ? '24h wait complete — ready to decide!' : `Reminder at ${remindDate.toLocaleString()}`}
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => handleConfirm(item.id)}
                    className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center justify-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" /> Confirm & Buy
                  </button>
                  <button
                    onClick={() => handleDelete(item.id)}
                    className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Skip & Save
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

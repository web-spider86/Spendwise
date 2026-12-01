import React, { useEffect, useState } from 'react';
import { Mic, MicOff, Camera, X, ThumbsUp, ThumbsDown, Hourglass, Loader2 } from 'lucide-react';
import { createWorker } from 'tesseract.js';
import { api } from '../api/client';
import { useApp } from '../context/AppContext';
import { formatMoney } from '../utils/currency';

function parseReceiptText(text: string): { amount?: string; date?: string; merchant?: string } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Merchant: first non-numeric line with letters
  const merchantLine = lines.find((l) => /[a-zA-Z]{3,}/.test(l) && !/total|date|tax|subtotal|cash|visa/i.test(l));

  // Date: YYYY-MM-DD or MM/DD/YYYY or DD/MM/YYYY
  let date: string | undefined;
  const isoMatch = text.match(/(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) {
    date = isoMatch[1];
  } else {
    const slashMatch = text.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})/);
    if (slashMatch) {
      const m = slashMatch[1].padStart(2, '0');
      const d = slashMatch[2].padStart(2, '0');
      const y = slashMatch[3];
      date = `${y}-${m}-${d}`;
    }
  }

  // Total amount: look for "total" line first, else max currency-like decimal number
  let amount: string | undefined;
  const totalLine = lines.find((l) => /\b(total|amount due|grand total)\b/i.test(l));
  if (totalLine) {
    const num = totalLine.match(/(\d+(?:[.,]\d{2}))/);
    if (num) amount = num[1].replace(',', '.');
  }
  if (!amount) {
    const nums = Array.from(text.matchAll(/(\d+\.\d{2})/g)).map((m) => parseFloat(m[1]));
    if (nums.length > 0) {
      amount = Math.max(...nums).toFixed(2);
    }
  }

  return {
    amount,
    date,
    merchant: merchantLine ? merchantLine.slice(0, 40) : undefined,
  };
}

export const AddExpenseSheet: React.FC = () => {
  const {
    user,
    accounts,
    categories,
    addSheetOpen,
    editingExpense,
    closeAddExpense,
    showToast,
    bumpDataVersion,
  } = useApp();

  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState<number>(0);
  const [accountId, setAccountId] = useState<number>(0);
  const [merchant, setMerchant] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrence, setRecurrence] = useState<'weekly' | 'monthly' | 'yearly'>('monthly');
  const [submitting, setSubmitting] = useState(false);
  const [listening, setListening] = useState(false);
  const [scanningOcr, setScanningOcr] = useState(false);

  // Behavioral prompts
  const [coolingOffPrompt, setCoolingOffPrompt] = useState(false);
  const [worthPromptExpenseId, setWorthPromptExpenseId] = useState<number | null>(null);
  const [categoryTouched, setCategoryTouched] = useState(false);

  useEffect(() => {
    if (!addSheetOpen) return;
    setCoolingOffPrompt(false);
    setWorthPromptExpenseId(null);

    if (editingExpense) {
      setAmount(String(editingExpense.amount));
      setCategoryId(editingExpense.category_id);
      setAccountId(editingExpense.account_id);
      setMerchant(editingExpense.merchant);
      setNote(editingExpense.note);
      setDate(editingExpense.date);
      setIsRecurring(editingExpense.is_recurring === 1);
      setRecurrence(editingExpense.recurrence || 'monthly');
      setCategoryTouched(true);
    } else {
      setAmount('');
      setMerchant('');
      setNote('');
      setDate(new Date().toISOString().slice(0, 10));
      setIsRecurring(false);
      setRecurrence('monthly');
      setCategoryTouched(false);
      setAccountId(accounts[0]?.id || 0);
      setCategoryId(categories[0]?.id || 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addSheetOpen, editingExpense]);

  useEffect(() => {
    if (!addSheetOpen) return;
    if (!accountId && accounts.length > 0) setAccountId(accounts[0].id);
    if (!categoryId && categories.length > 0) setCategoryId(categories[0].id);
  }, [addSheetOpen, accounts, categories, accountId, categoryId]);

  // Auto-categorize when merchant/note changes (only for new expenses when user hasn't manually picked)
  useEffect(() => {
    if (!addSheetOpen || editingExpense || categoryTouched) return;
    const text = `${merchant} ${note}`.trim();
    if (text.length < 3) return;
    const timer = setTimeout(async () => {
      try {
        const res = await api<{ categoryId: number | null }>('/api/expenses/categorize', {
          method: 'POST',
          body: JSON.stringify({ text }),
        });
        if (res.categoryId) setCategoryId(res.categoryId);
      } catch {
        // ignore
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [merchant, note, addSheetOpen, editingExpense, categoryTouched]);

  if (!addSheetOpen) return null;

  const selectedCategory = categories.find((c) => c.id === categoryId);

  const handleVoiceEntry = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      showToast('Voice recognition is not supported in this browser.', 'error');
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    setListening(true);

    recognition.onresult = async (event: any) => {
      const transcript = event.results[0][0].transcript as string;
      try {
        const parsed = await api<{
          amount: number | null;
          merchant: string;
          note: string;
          categoryId: number | null;
        }>('/api/expenses/categorize', {
          method: 'POST',
          body: JSON.stringify({ text: transcript, isVoice: true }),
        });
        if (parsed.amount) setAmount(String(parsed.amount));
        if (parsed.merchant) setMerchant(parsed.merchant);
        if (parsed.note) setNote(parsed.note);
        if (parsed.categoryId) setCategoryId(parsed.categoryId);
        showToast(`Parsed: "${transcript}"`, 'success');
      } catch {
        setNote(transcript);
      } finally {
        setListening(false);
      }
    };
    recognition.onerror = () => {
      setListening(false);
      showToast('Could not hear voice input. Try again.', 'error');
    };
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  const handleReceiptScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanningOcr(true);
    try {
      const worker = await createWorker('eng');
      const { data } = await worker.recognize(file);
      await worker.terminate();

      const extracted = parseReceiptText(data.text);
      if (extracted.amount) setAmount(extracted.amount);
      if (extracted.date) setDate(extracted.date);
      if (extracted.merchant) setMerchant(extracted.merchant);
      showToast('Receipt scanned! Please confirm the extracted details.', 'success');
    } catch {
      showToast('OCR failed to read receipt. Please enter manually.', 'error');
    } finally {
      setScanningOcr(false);
    }
  };

  const submitExpense = async (bypassCoolingOff = false) => {
    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      showToast('Please enter a valid amount', 'error');
      return;
    }

    let resolvedCategoryId = categoryId;
    if (!editingExpense && !categoryTouched && `${merchant} ${note}`.trim().length >= 2) {
      try {
        const catRes = await api<{ categoryId: number | null }>('/api/expenses/categorize', {
          method: 'POST',
          body: JSON.stringify({ text: `${merchant} ${note}`.trim() }),
        });
        if (catRes.categoryId) {
          resolvedCategoryId = catRes.categoryId;
          setCategoryId(catRes.categoryId);
        }
      } catch {
        // ignore
      }
    }

    const effectiveCategory = categories.find((c) => c.id === resolvedCategoryId);

    // Cooling-off reminder for non-essential wants above threshold
    if (
      !editingExpense &&
      !bypassCoolingOff &&
      effectiveCategory?.kind === 'want' &&
      user &&
      numAmount >= user.cooling_off_threshold &&
      user.cooling_off_threshold > 0
    ) {
      setCoolingOffPrompt(true);
      return;
    }

    setSubmitting(true);
    try {
      if (editingExpense) {
        await api(`/api/expenses/${editingExpense.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            amount: numAmount,
            category_id: resolvedCategoryId,
            account_id: accountId,
            merchant,
            note,
            date,
            is_recurring: isRecurring,
            recurrence: isRecurring ? recurrence : null,
          }),
        });
        showToast('Expense updated', 'success');
        bumpDataVersion();
        closeAddExpense();
      } else {
        const res = await api<{ expense: { id: number; category_kind?: string } }>('/api/expenses', {
          method: 'POST',
          body: JSON.stringify({
            amount: numAmount,
            category_id: resolvedCategoryId,
            category_overridden: categoryTouched,
            account_id: accountId,
            merchant,
            note,
            date,
            is_recurring: isRecurring,
            recurrence: isRecurring ? recurrence : null,
          }),
        });
        bumpDataVersion();
        showToast('Expense added', 'success');

        // Worth it / Regret prompt for non-essential expenses
        if (res.expense.category_kind === 'want' || effectiveCategory?.kind === 'want') {
          setCoolingOffPrompt(false);
          setWorthPromptExpenseId(res.expense.id);
        } else {
          closeAddExpense();
        }
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to save expense', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveToWishlist = async () => {
    setSubmitting(true);
    try {
      await api('/api/wishlist', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(amount),
          category_id: categoryId,
          account_id: accountId,
          merchant,
          note,
          hours: 24,
        }),
      });
      bumpDataVersion();
      showToast('Saved to 24h Wishlist! We will remind you tomorrow.', 'success');
      closeAddExpense();
    } catch (err: any) {
      showToast(err.message || 'Failed to save to wishlist', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTagWorth = async (tag: 'worth' | 'regret') => {
    if (!worthPromptExpenseId) return;
    try {
      await api(`/api/expenses/${worthPromptExpenseId}`, {
        method: 'PATCH',
        body: JSON.stringify({ worth_it: tag }),
      });
      bumpDataVersion();
      showToast(tag === 'worth' ? 'Tagged as Worth It' : 'Tagged as Regret — Insights will learn from this', 'info');
    } finally {
      closeAddExpense();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-slate-950/50 backdrop-blur-sm">
      <div className="w-full md:max-w-lg bg-white dark:bg-slate-900 rounded-t-3xl md:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-h-[92vh] overflow-y-auto p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold">{editingExpense ? 'Edit Expense' : 'Quick Add Expense'}</h2>
          <button
            onClick={closeAddExpense}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Post-save Worth It / Regret Prompt */}
        {worthPromptExpenseId ? (
          <div className="py-6 text-center space-y-4">
            <div className="text-base font-semibold">Quick check-in: Was this purchase worth it?</div>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Tagging non-essential spending helps SpendWise spot regret patterns.
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={() => handleTagWorth('worth')}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
              >
                <ThumbsUp className="w-4 h-4" /> Worth it
              </button>
              <button
                onClick={() => handleTagWorth('regret')}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold"
              >
                <ThumbsDown className="w-4 h-4" /> Regret
              </button>
            </div>
            <button onClick={closeAddExpense} className="text-xs text-slate-400 hover:text-slate-600 underline">
              Dismiss
            </button>
          </div>
        ) : coolingOffPrompt ? (
          <div className="py-5 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950 text-amber-600 flex items-center justify-center mx-auto">
              <Hourglass className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold">Wait 24h before buying?</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              This want expense ({formatMoney(Number(amount), user?.currency)}) is above your{' '}
              {formatMoney(user?.cooling_off_threshold || 50, user?.currency)} cooling-off threshold.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
              <button
                onClick={handleSaveToWishlist}
                disabled={submitting}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold"
              >
                Save to Wishlist (24h)
              </button>
              <button
                onClick={() => submitExpense(true)}
                disabled={submitting}
                className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
              >
                Proceed Anyway
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitExpense(false);
            }}
            className="space-y-4"
          >
            {/* Voice + Receipt Scan shortcuts */}
            {!editingExpense && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleVoiceEntry}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl border text-xs font-semibold transition ${
                    listening
                      ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  {listening ? 'Listening...' : 'Voice ("spent 25 on lunch")'}
                </button>
                <label className="flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer">
                  {scanningOcr ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                  {scanningOcr ? 'Scanning OCR...' : 'Scan Receipt'}
                  <input type="file" accept="image/*" onChange={handleReceiptScan} className="hidden" />
                </label>
              </div>
            )}

            {/* Amount */}
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Amount ({user?.currency || 'USD'})</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full text-2xl font-bold px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* Category quick pills */}
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1.5">Category</label>
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setCategoryId(cat.id);
                      setCategoryTouched(true);
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                      categoryId === cat.id
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Merchant</label>
                <input
                  type="text"
                  value={merchant}
                  onChange={(e) => setMerchant(e.target.value)}
                  placeholder="e.g. Starbucks, Uber"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Account</label>
                <select
                  value={accountId}
                  onChange={(e) => setAccountId(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.type})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Note</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional note"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                />
              </div>
            </div>

            {/* Recurring option */}
            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={isRecurring}
                  onChange={(e) => setIsRecurring(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Recurring expense</span>
              </label>
              {isRecurring && (
                <select
                  value={recurrence}
                  onChange={(e) => setRecurrence(e.target.value as 'weekly' | 'monthly' | 'yearly')}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                >
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold transition"
            >
              {submitting ? 'Saving...' : editingExpense ? 'Save Changes' : 'Save Expense'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

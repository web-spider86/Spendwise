import React, { useState } from 'react';
import { Shield, Download, Trash2, Sparkles, Lock, Palette, Sun, Moon } from 'lucide-react';
import { api } from '../api/client';
import { useApp, ThemeMode } from '../context/AppContext';
import { CurrencySelector } from '../components/CurrencySelector';
import { clearPinLock, hasPinLock, setPinLock } from '../utils/pin';
import { User } from '../types';

export const SettingsPage: React.FC = () => {
  const { user, setUser, theme, setTheme, showToast, logout } = useApp();

  const [name, setName] = useState(user?.name || '');
  const [currency, setCurrency] = useState(user?.currency || 'USD');
  const [income, setIncome] = useState(String(user?.monthly_income || 0));
  const [coolingOff, setCoolingOff] = useState(String(user?.cooling_off_threshold ?? 50));
  const [smallThresh, setSmallThresh] = useState(user?.small_expense_threshold ? String(user.small_expense_threshold) : '');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [pinEnabled, setPinEnabled] = useState(() => hasPinLock());
  const [newPin, setNewPin] = useState('');

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api<{ user: User }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          currency,
          monthly_income: Number(income) || 0,
          cooling_off_threshold: Number(coolingOff) || 0,
          small_expense_threshold: smallThresh ? Number(smallThresh) : null,
        }),
      });
      setUser(res.user);
      showToast('Profile settings saved', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to update profile', 'error');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      showToast('Password updated', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to update password', 'error');
    }
  };

  const handleTogglePlan = async () => {
    const nextPlan = user?.plan === 'premium' ? 'free' : 'premium';
    const res = await api<{ user: User }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ plan: nextPlan }),
    });
    setUser(res.user);
    showToast(`Switched to ${nextPlan.toUpperCase()} plan`, 'success');
  };

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin.length < 4) {
      showToast('PIN must be at least 4 digits', 'error');
      return;
    }
    await setPinLock(newPin);
    setPinEnabled(true);
    setNewPin('');
    showToast('Client PIN lock enabled', 'success');
  };

  const handleRemovePin = () => {
    clearPinLock();
    setPinEnabled(false);
    showToast('Client PIN lock removed', 'info');
  };

  const handleDeleteAccount = async () => {
    if (!window.confirm('Permanently delete your account and all financial data? This cannot be undone.')) {
      return;
    }
    await api('/api/auth/account', { method: 'DELETE' });
    clearPinLock();
    await logout();
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold">Settings & Privacy</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          All your data stays locally on this machine in SQLite.
        </p>
      </div>

      {/* Profile & Preferences */}
      <form
        onSubmit={handleSaveProfile}
        className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <h2 className="font-semibold text-base">Profile & Thresholds</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Display Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Currency (Pakistan & International)</label>
            <CurrencySelector value={currency} onChange={setCurrency} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Monthly Income</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={income}
              onChange={(e) => setIncome(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">24h Cooling-Off Want Threshold</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={coolingOff}
              onChange={(e) => setCoolingOff(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs text-slate-500 mb-1">
              Small-Expense Threshold Override (leave blank for automatic 10% of average expense)
            </label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={smallThresh}
              onChange={(e) => setSmallThresh(e.target.value)}
              placeholder="Auto (10% of average)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
          </div>
        </div>
        <button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold">
          Save Profile
        </button>
      </form>

      {/* Appearance Theme Studio & Dev Mode Premium Toggle */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Palette className="w-5 h-5 text-indigo-600" />
            <div>
              <div className="font-semibold text-sm">Theme Studio</div>
              <div className="text-xs text-slate-500">Choose Light, Dark, or Creative studio theme</div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {(
              [
                {
                  id: 'light',
                  label: 'Light',
                  desc: 'Clean & calm',
                  icon: Sun,
                  preview: 'bg-slate-50 border-slate-200 text-slate-900',
                },
                {
                  id: 'dark',
                  label: 'Dark',
                  desc: 'Low-glare night',
                  icon: Moon,
                  preview: 'bg-slate-900 border-slate-700 text-slate-100',
                },
                {
                  id: 'creative',
                  label: 'Creative',
                  desc: 'Aurora studio',
                  icon: Sparkles,
                  preview: 'bg-gradient-to-br from-fuchsia-500/20 via-violet-500/20 to-emerald-400/20 border-violet-300 text-violet-950',
                },
              ] as Array<{ id: ThemeMode; label: string; desc: string; icon: any; preview: string }>
            ).map((opt) => {
              const Icon = opt.icon;
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`theme-option-${opt.id}`}
                  onClick={() => setTheme(opt.id)}
                  className={`p-3 rounded-2xl border-2 text-left transition ${opt.preview} ${
                    active ? 'ring-2 ring-indigo-500 border-indigo-600' : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <Icon className="w-4 h-4" />
                    {active && <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-600 text-white">Active</span>}
                  </div>
                  <div className="text-sm font-bold">{opt.label}</div>
                  <div className="text-[11px] opacity-75">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Sparkles className="w-5 h-5 text-indigo-600" />
            <div>
              <div className="font-semibold text-sm">Dev Mode: Premium Plan</div>
              <div className="text-xs text-slate-500">
                Toggle free/premium to test gating on Insights, Simulator & Exports
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleTogglePlan}
            data-testid="toggle-premium-btn"
            className={`px-4 py-1.5 rounded-full text-xs font-semibold ${
              user?.plan === 'premium'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            {user?.plan === 'premium' ? 'Premium Active' : 'Free (Enable Premium)'}
          </button>
        </div>
      </div>

      {/* Password & Client PIN Lock */}
      <div className="grid md:grid-cols-2 gap-4">
        <form
          onSubmit={handleChangePassword}
          className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3"
        >
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Shield className="w-4 h-4 text-indigo-600" /> Change Password
          </h2>
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          />
          <input
            type="password"
            required
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 6 chars)"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold">
            Update Password
          </button>
        </form>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 space-y-3">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Lock className="w-4 h-4 text-indigo-600" /> Client PIN Lock
          </h2>
          <p className="text-xs text-slate-500">Stored locally as a cryptographic SHA-256 hash.</p>
          {pinEnabled ? (
            <button
              type="button"
              onClick={handleRemovePin}
              className="px-4 py-2 rounded-xl border border-rose-200 text-rose-600 text-xs font-semibold"
            >
              Disable PIN Lock
            </button>
          ) : (
            <form onSubmit={handleSetPin} className="flex gap-2">
              <input
                type="password"
                inputMode="numeric"
                minLength={4}
                required
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="4+ digit PIN"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold">
                Set PIN
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Data Export & Delete Account */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <a
          href="/api/import-export/all-data.json"
          className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-2"
        >
          <Download className="w-4 h-4" /> Export all my data (JSON)
        </a>

        <button
          type="button"
          onClick={handleDeleteAccount}
          className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-2"
        >
          <Trash2 className="w-4 h-4" /> Delete my account and data
        </button>
      </div>
    </div>
  );
};

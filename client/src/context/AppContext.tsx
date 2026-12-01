import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../api/client';
import { Account, Category, Expense, NotificationItem, User } from '../types';
import { hasPinLock } from '../utils/pin';

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

export type ThemeMode = 'light' | 'dark' | 'creative';

interface AppContextValue {
  user: User | null;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
  loadingAuth: boolean;
  accounts: Account[];
  categories: Category[];
  notifications: NotificationItem[];
  refreshCoreData: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  darkMode: boolean;
  toggleDarkMode: () => void;
  showToast: (message: string, type?: Toast['type']) => void;
  addSheetOpen: boolean;
  editingExpense: Expense | null;
  openAddExpense: (expense?: Expense | null) => void;
  closeAddExpense: () => void;
  pinLocked: boolean;
  unlockPin: () => void;
  dataVersion: number;
  bumpDataVersion: () => void;
  markNotificationsRead: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [pinLocked, setPinLocked] = useState<boolean>(() => hasPinLock());
  const [dataVersion, setDataVersion] = useState(0);

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('spendwise_theme');
    if (saved === 'dark' || saved === 'light' || saved === 'creative') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'theme-creative');
    if (theme === 'dark') root.classList.add('dark');
    else if (theme === 'creative') root.classList.add('theme-creative');
    root.setAttribute('data-theme', theme);
  }, [theme]);

  const setTheme = (next: ThemeMode) => {
    localStorage.setItem('spendwise_theme', next);
    setThemeState(next);
  };

  const darkMode = theme === 'dark';

  const toggleDarkMode = () => {
    const order: ThemeMode[] = ['light', 'dark', 'creative'];
    const idx = order.indexOf(theme);
    setTheme(order[(idx + 1) % order.length]);
  };

  const showToast = useCallback((message: string, type: Toast['type'] = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  const refreshCoreData = useCallback(async () => {
    try {
      const [accRes, catRes, notifRes] = await Promise.all([
        api<{ accounts: Account[] }>('/api/accounts'),
        api<{ categories: Category[] }>('/api/categories'),
        api<{ notifications: NotificationItem[] }>('/api/reports/notifications'),
      ]);
      setAccounts(accRes.accounts);
      setCategories(catRes.categories);
      setNotifications(notifRes.notifications);

      // Fire browser notification for unread budget alerts if permission granted
      const unreadBudget = notifRes.notifications.filter(
        (n) => !n.is_read && (n.type === 'budget_warning' || n.type === 'budget_exceeded')
      );
      if (unreadBudget.length > 0 && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const latest = unreadBudget[0];
        const seenKey = `sw_browser_notif_${latest.id}`;
        if (!sessionStorage.getItem(seenKey)) {
          sessionStorage.setItem(seenKey, '1');
          new Notification(latest.title, { body: latest.message });
        }
      }
    } catch {
      // ignore if logged out
    }
  }, []);

  const refreshAuth = useCallback(async () => {
    setLoadingAuth(true);
    try {
      const res = await api<{ user: User }>('/api/auth/me');
      setUser(res.user);
      await refreshCoreData();
    } catch {
      setUser(null);
      setAccounts([]);
      setCategories([]);
      setNotifications([]);
    } finally {
      setLoadingAuth(false);
    }
  }, [refreshCoreData]);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const logout = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setAccounts([]);
    setNotifications([]);
  };

  const openAddExpense = (expense: Expense | null = null) => {
    setEditingExpense(expense);
    setAddSheetOpen(true);
  };

  const closeAddExpense = () => {
    setAddSheetOpen(false);
    setEditingExpense(null);
  };

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1);
    refreshCoreData();
  }, [refreshCoreData]);

  const markNotificationsRead = async () => {
    await api('/api/reports/notifications/read', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
  };

  return (
    <AppContext.Provider
      value={{
        user,
        setUser,
        loadingAuth,
        accounts,
        categories,
        notifications,
        refreshCoreData,
        refreshAuth,
        logout,
        theme,
        setTheme,
        darkMode,
        toggleDarkMode,
        showToast,
        addSheetOpen,
        editingExpense,
        openAddExpense,
        closeAddExpense,
        pinLocked,
        unlockPin: () => setPinLocked(false),
        dataVersion,
        bumpDataVersion,
        markNotificationsRead,
      }}
    >
      {children}
      {/* Toast stack */}
      <div className="fixed bottom-20 md:bottom-5 right-4 z-[60] flex flex-col gap-2 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`px-4 py-3 rounded-xl shadow-lg text-sm font-medium border transition-all ${
              t.type === 'error'
                ? 'bg-rose-50 dark:bg-rose-950 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
                : t.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                  : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

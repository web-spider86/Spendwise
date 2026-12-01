import React, { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  LayoutDashboard,
  Receipt,
  Sparkles,
  Sliders,
  PieChart,
  Target,
  Hourglass,
  FileSpreadsheet,
  Settings,
  Plus,
  Bell,
  Moon,
  Sun,
  Menu,
  X,
  LogOut,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { en } from '../i18n/en';

const navItems = [
  { to: '/', label: en.nav.dashboard, icon: LayoutDashboard },
  { to: '/expenses', label: en.nav.expenses, icon: Receipt },
  { to: '/insights', label: en.nav.insights, icon: Sparkles },
  { to: '/simulator', label: en.nav.simulator, icon: Sliders },
  { to: '/budgets', label: en.nav.budgets, icon: PieChart },
  { to: '/goals', label: en.nav.goals, icon: Target },
  { to: '/wishlist', label: en.nav.wishlist, icon: Hourglass },
  { to: '/reports', label: en.nav.reports, icon: FileSpreadsheet },
  { to: '/settings', label: en.nav.settings, icon: Settings },
];

export const Layout: React.FC = () => {
  const { user, darkMode, toggleDarkMode, openAddExpense, notifications, markNotificationsRead, logout } = useApp();
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const toggleNotifs = async () => {
    const next = !notifOpen;
    setNotifOpen(next);
    if (next && unreadCount > 0) {
      await markNotificationsRead();
    }
  };

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 z-30">
        <div className="p-5 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-lg shadow-sm">
              $
            </div>
            <div>
              <div className="font-bold text-base tracking-tight">{en.appName}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {user?.plan === 'premium' ? 'Premium' : 'Free Plan'}
              </div>
            </div>
          </div>
        </div>

        <div className="p-4">
          <button
            onClick={() => openAddExpense(null)}
            data-testid="quick-add-btn"
            className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center justify-center gap-2 shadow-sm transition"
          >
            <Plus className="w-4 h-4" />
            {en.nav.addExpense}
          </button>
        </div>

        <nav className="flex-1 px-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                    isActive
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="truncate">
            <div className="text-sm font-semibold truncate">{user?.name}</div>
            <div className="text-xs text-slate-500 truncate">{user?.email}</div>
          </div>
          <button
            onClick={logout}
            title={en.common.logout}
            className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex-1 md:pl-64 flex flex-col min-h-screen pb-20 md:pb-6">
        {/* Top bar */}
        <header className="sticky top-0 z-20 bg-white/85 dark:bg-slate-900/85 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 md:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2 md:hidden">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold">
              $
            </div>
            <span className="font-bold">{en.appName}</span>
          </div>
          <div className="hidden md:block text-sm text-slate-500 dark:text-slate-400">
            {en.tagline}
          </div>

          <div className="flex items-center gap-2 relative">
            <button
              onClick={toggleDarkMode}
              aria-label="Toggle dark mode"
              className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            <button
              onClick={toggleNotifs}
              aria-label="Notifications"
              className="relative p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
              )}
            </button>

            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="More navigation"
              className="md:hidden p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-12 w-80 max-h-96 overflow-y-auto bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-3 z-50">
                <div className="flex items-center justify-between px-1 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="font-semibold text-sm">Notifications</span>
                  <button
                    onClick={() => setNotifOpen(false)}
                    className="text-xs text-slate-400 hover:text-slate-600"
                  >
                    Close
                  </button>
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">No alerts right now.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.map((n) => (
                      <div key={n.id} className="py-2.5 px-1">
                        <div className="text-xs font-semibold">{n.title}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{n.message}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Mobile slide-down menu for secondary routes */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-3 grid grid-cols-2 gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium ${
                      isActive
                        ? 'bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800'
                    }`
                  }
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
            <button
              onClick={logout}
              className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium text-rose-600 bg-rose-50 dark:bg-rose-950/50 col-span-2 justify-center"
            >
              <LogOut className="w-4 h-4" />
              {en.common.logout}
            </button>
          </div>
        )}

        {/* Page body */}
        <main className="flex-1 p-4 md:p-6 max-w-6xl w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-around h-16 px-2">
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `flex flex-col items-center text-[11px] font-medium ${isActive ? 'text-indigo-600' : 'text-slate-500'}`
          }
        >
          <LayoutDashboard className="w-5 h-5 mb-0.5" />
          Home
        </NavLink>
        <NavLink
          to="/expenses"
          className={({ isActive }) =>
            `flex flex-col items-center text-[11px] font-medium ${isActive ? 'text-indigo-600' : 'text-slate-500'}`
          }
        >
          <Receipt className="w-5 h-5 mb-0.5" />
          Expenses
        </NavLink>
        <button
          onClick={() => openAddExpense(null)}
          aria-label="Quick add expense"
          className="w-12 h-12 -mt-5 rounded-full bg-indigo-600 text-white shadow-lg flex items-center justify-center"
        >
          <Plus className="w-6 h-6" />
        </button>
        <NavLink
          to="/insights"
          className={({ isActive }) =>
            `flex flex-col items-center text-[11px] font-medium ${isActive ? 'text-indigo-600' : 'text-slate-500'}`
          }
        >
          <Sparkles className="w-5 h-5 mb-0.5" />
          Insights
        </NavLink>
        <NavLink
          to="/budgets"
          className={({ isActive }) =>
            `flex flex-col items-center text-[11px] font-medium ${isActive ? 'text-indigo-600' : 'text-slate-500'}`
          }
        >
          <PieChart className="w-5 h-5 mb-0.5" />
          Budgets
        </NavLink>
      </nav>
    </div>
  );
};

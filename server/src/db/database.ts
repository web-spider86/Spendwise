import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve ./data/spendwise.db at the monorepo root by default
const DEFAULT_DB_PATH = path.resolve(__dirname, '../../../data/spendwise.db');

let dbInstance: Database.Database | null = null;

export function getDbPath(): string {
  return process.env.SPENDWISE_DB_PATH || DEFAULT_DB_PATH;
}

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;

  const dbPath = getDbPath();
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  dbInstance = new Database(dbPath);
  dbInstance.pragma('journal_mode = WAL');
  dbInstance.pragma('foreign_keys = ON');
  initSchema(dbInstance);
  return dbInstance;
}

export function setDbForTesting(db: Database.Database): void {
  dbInstance = db;
  db.pragma('foreign_keys = ON');
  initSchema(db);
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export interface DefaultCategorySeed {
  name: string;
  icon: string;
  color: string;
  kind: 'need' | 'want' | 'saving';
}

export const DEFAULT_CATEGORIES: DefaultCategorySeed[] = [
  { name: 'Rent', icon: 'Home', color: '#4f46e5', kind: 'need' },
  { name: 'Utilities', icon: 'Zap', color: '#0ea5e9', kind: 'need' },
  { name: 'Groceries', icon: 'ShoppingCart', color: '#10b981', kind: 'need' },
  { name: 'Transport', icon: 'Car', color: '#3b82f6', kind: 'need' },
  { name: 'Health', icon: 'HeartPulse', color: '#ef4444', kind: 'need' },
  { name: 'Education', icon: 'GraduationCap', color: '#8b5cf6', kind: 'need' },
  { name: 'Dining Out', icon: 'Utensils', color: '#f59e0b', kind: 'want' },
  { name: 'Food Delivery', icon: 'Bike', color: '#f97316', kind: 'want' },
  { name: 'Subscriptions', icon: 'Repeat', color: '#ec4899', kind: 'want' },
  { name: 'Entertainment', icon: 'Film', color: '#a855f7', kind: 'want' },
  { name: 'Shopping', icon: 'ShoppingBag', color: '#e11d48', kind: 'want' },
  { name: 'Travel', icon: 'Plane', color: '#06b6d4', kind: 'want' },
  { name: 'Personal Care', icon: 'Sparkles', color: '#14b8a6', kind: 'want' },
  { name: 'Other', icon: 'CircleDot', color: '#64748b', kind: 'want' },
];

export function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      monthly_income REAL NOT NULL DEFAULT 0,
      plan TEXT NOT NULL DEFAULT 'free' CHECK(plan IN ('free', 'premium')),
      cooling_off_threshold REAL NOT NULL DEFAULT 50,
      small_expense_threshold REAL,
      daily_limit REAL,
      weekly_limit REAL,
      onboarded INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('cash', 'bank', 'wallet', 'card')),
      balance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT 'CircleDot',
      color TEXT NOT NULL DEFAULT '#64748b',
      kind TEXT NOT NULL CHECK(kind IN ('need', 'want', 'saving')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      merchant TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      date TEXT NOT NULL,
      is_recurring INTEGER NOT NULL DEFAULT 0,
      recurrence TEXT CHECK(recurrence IN ('weekly', 'monthly', 'yearly') OR recurrence IS NULL),
      next_due_date TEXT,
      recurrence_source_id INTEGER,
      worth_it TEXT CHECK(worth_it IN ('worth', 'regret') OR worth_it IS NULL),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id)
    );

    CREATE INDEX IF NOT EXISTS idx_expenses_user_date ON expenses(user_id, date);
    CREATE INDEX IF NOT EXISTS idx_expenses_user_cat ON expenses(user_id, category_id);

    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      monthly_limit REAL NOT NULL,
      UNIQUE(user_id, category_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      target_amount REAL NOT NULL,
      saved_amount REAL NOT NULL DEFAULT 0,
      target_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS suggestions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      fingerprint TEXT NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      detail TEXT NOT NULL,
      monthly_saving REAL NOT NULL,
      yearly_saving REAL NOT NULL DEFAULT 0,
      confidence TEXT NOT NULL DEFAULT 'medium' CHECK(confidence IN ('low', 'medium', 'high')),
      trigger_expense_ids TEXT NOT NULL DEFAULT '[]',
      alternative_hint TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'accepted', 'dismissed', 'snoozed')),
      snooze_until TEXT,
      goal_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, fingerprint),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (goal_id) REFERENCES goals(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS categorization_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      keyword TEXT NOT NULL,
      category_id INTEGER NOT NULL,
      hits INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, keyword),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wishlist_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      account_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      merchant TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      remind_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting', 'confirmed', 'deleted')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
      FOREIGN KEY (category_id) REFERENCES categories(id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      unique_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, unique_key),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS shared_budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_user_id INTEGER NOT NULL,
      invite_code TEXT NOT NULL UNIQUE,
      invited_email TEXT NOT NULL,
      accepted_user_id INTEGER,
      category_ids TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (accepted_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS badges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      earned_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, code),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  seedDefaultCategories(db);
}

export function seedDefaultCategories(db: Database.Database): void {
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM categories WHERE user_id IS NULL')
    .get() as { cnt: number };

  if (countRow.cnt === 0) {
    const insert = db.prepare(
      'INSERT INTO categories (user_id, name, icon, color, kind) VALUES (NULL, ?, ?, ?, ?)'
    );
    const tx = db.transaction((cats: DefaultCategorySeed[]) => {
      for (const c of cats) {
        insert.run(c.name, c.icon, c.color, c.kind);
      }
    });
    tx(DEFAULT_CATEGORIES);
  }
}

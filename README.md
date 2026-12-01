# SpendWise

Personal expense manager and spending leak analyzer. Log daily spending across cash, bank, wallet, and card accounts, track budgets and goals, and discover **"What can I stop?"** with estimated monthly and yearly savings.

## Tech Stack
- **Frontend**: React 18, Vite, TypeScript, Tailwind CSS, React Router, Recharts, Tesseract.js (client-side receipt OCR), jsPDF (PDF export), PWA (manifest + service worker)
- **Backend**: Node.js, Express, TypeScript, Zod validation, Helmet, CORS (localhost-only), Rate limiting, bcryptjs, JWT in `httpOnly` cookie
- **Database**: SQLite via `better-sqlite3` stored locally at `./data/spendwise.db`

## Folder Structure
```text
spendwise/
├── package.json              # Root monorepo scripts (workspaces: client, server)
├── data/
│   └── spendwise.db          # Local SQLite database (created on seed/start)
├── server/
│   └── src/
│       ├── app.ts            # Express app setup & middleware
│       ├── index.ts          # Server entrypoint + daily recurring expense job
│       ├── db/
│       │   ├── database.ts   # SQLite schema & default category seeding
│       │   └── seed.ts       # Demo user & 6-month realistic dataset generator
│       ├── analysis/
│       │   ├── alternatives.json  # Local cheaper-alternative hint rules
│       │   ├── categorizer.ts     # Keyword rules, learned rules & voice parser
│       │   ├── detectors.ts       # 6 "What can I stop?" detectors + ranking
│       │   └── analysis.test.ts   # Unit tests for detectors & categorizer
│       ├── middleware/auth.ts
│       ├── services/
│       │   ├── recurring.ts       # Startup + daily recurring generator & reminders
│       │   └── alerts.ts          # 80%/100% budget alerts, limits, badges
│       └── routes/                # REST API endpoints + api.test.ts
└── client/
    ├── public/               # PWA manifest.json, icon.svg, sw.js
    └── src/
        ├── api/client.ts
        ├── i18n/en.ts
        ├── context/AppContext.tsx
        ├── components/       # Layout, AddExpenseSheet, PinLockScreen, PremiumGate
        └── pages/            # Auth, Onboarding, Dashboard, Expenses, Insights,
                              # Simulator, Budgets, Goals, Wishlist, Reports, Settings
```

## Setup & Run Instructions

```bash
# 1. Install all root, client, and server dependencies
npm install

# 2. Seed the demo account (demo@spendwise.local / demo1234) with 6 months of data
npm run seed

# 3. Start both server (port 4000) and client (port 5173)
npm run dev
```

Open **http://localhost:5173** and click **Fill Demo Account** (or sign in with `demo@spendwise.local` / `demo1234`).

### Other Scripts
- `npm test` — Run all Vitest unit and API tests
- `npm run build` — Type-check and build both server and client

## REST API Endpoints (`/api`)
- **Auth**: `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/profile`, `POST /api/auth/password`, `POST /api/auth/onboarding`, `DELETE /api/auth/account`
- **Accounts**: `GET /api/accounts`, `POST /api/accounts`, `PATCH /api/accounts/:id`, `DELETE /api/accounts/:id`
- **Categories**: `GET /api/categories`, `POST /api/categories`, `DELETE /api/categories/:id`
- **Expenses**: `GET /api/expenses`, `GET /api/expenses/recurring`, `POST /api/expenses/categorize`, `POST /api/expenses`, `PATCH /api/expenses/:id`, `DELETE /api/expenses/:id`
- **Dashboard & Reports**: `GET /api/dashboard`, `GET /api/reports/monthly`, `GET /api/reports/notifications`, `POST /api/reports/notifications/read`
- **Suggestions ("What can I stop?")**: `GET /api/suggestions`, `POST /api/suggestions/:id/action`
- **Simulator**: `GET /api/simulator`, `POST /api/simulator/preview`, `POST /api/simulator/apply-budget`
- **Budgets & Shared Budgets**: `GET /api/budgets`, `POST /api/budgets`, `DELETE /api/budgets/:id`, `GET /api/budgets/shared`, `POST /api/budgets/share`, `POST /api/budgets/share/accept`
- **Goals**: `GET /api/goals`, `POST /api/goals`, `PATCH /api/goals/:id`, `POST /api/goals/:id/add-savings`, `DELETE /api/goals/:id`
- **Wishlist**: `GET /api/wishlist`, `POST /api/wishlist`, `POST /api/wishlist/:id/confirm`, `DELETE /api/wishlist/:id`
- **Import / Export**: `POST /api/import-export/csv-import`, `GET /api/import-export/expenses.csv`, `GET /api/import-export/all-data.json`

## Feature Checklist
- [x] Email + password auth with bcrypt & JWT in `httpOnly` cookie
- [x] Onboarding flow (currency, income, starting balance, first budget)
- [x] Quick-add expense bottom sheet, edit/delete, recurring auto-generation, multi-account (including Cash)
- [x] Voice entry (Web Speech API) & client-side Receipt OCR (`tesseract.js`)
- [x] Auto-categorization with keyword rules + learning from user corrections
- [x] CSV import with column mapping & CSV/PDF report exports
- [x] Dashboard with monthly comparison, remaining budget, donut/bar/line charts, top 5 categories/merchants, needs vs wants split, small-spend projection
- [x] "What can I stop?" engine with 6 unit-tested detectors, ranked savings banner, Accept/Dismiss/Snooze, cheaper-alternative hints
- [x] What-If Simulator with per-category sliders, goal impact, and "Apply as budget"
- [x] Budgets with green/amber/red states, 80%/100% in-app & browser alerts, daily/weekly limits, bill reminders, family shared budgets
- [x] Goals with linked accepted cuts, predicted completion date, and manual add savings
- [x] Behavior tools: Worth it / Regret prompts, 24h cooling-off Wishlist, streaks & badges, weekly summary
- [x] Privacy & security: client SHA-256 PIN lock, rate-limited auth, Helmet, localhost CORS, JSON data export & account deletion
- [x] Extras: Dark mode, multi-currency display, English i18n file, PWA manifest + service worker, Dev-mode Premium plan toggle

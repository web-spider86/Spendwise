import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import authRoutes from './routes/auth.js';
import categoriesRoutes from './routes/categories.js';
import accountsRoutes from './routes/accounts.js';
import expensesRoutes from './routes/expenses.js';
import dashboardRoutes from './routes/dashboard.js';
import suggestionsRoutes from './routes/suggestions.js';
import simulatorRoutes from './routes/simulator.js';
import budgetsRoutes from './routes/budgets.js';
import goalsRoutes from './routes/goals.js';
import wishlistRoutes from './routes/wishlist.js';
import importExportRoutes from './routes/importExport.js';
import chatRoutes from './routes/chat.js';

export function createApp() {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
          return cb(null, true);
        }
        return cb(new Error('Not allowed by CORS'));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'spendwise-api' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/categories', categoriesRoutes);
  app.use('/api/accounts', accountsRoutes);
  app.use('/api/expenses', expensesRoutes);
  app.use('/api/reports', dashboardRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/suggestions', suggestionsRoutes);
  app.use('/api/simulator', simulatorRoutes);
  app.use('/api/budgets', budgetsRoutes);
  app.use('/api/goals', goalsRoutes);
  app.use('/api/wishlist', wishlistRoutes);
  app.use('/api/import-export', importExportRoutes);
  app.use('/api/chat', chatRoutes);

  // Consistent JSON 404 for /api/*
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Consistent JSON error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled error:', err.message);
    res.status(500).json({ error: err.message || 'Internal server error' });
  });

  return app;
}

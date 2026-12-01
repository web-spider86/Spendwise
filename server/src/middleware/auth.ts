import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { getDb } from '../db/database.js';

export const JWT_SECRET = process.env.JWT_SECRET || 'spendwise-local-dev-secret-change-in-prod';
export const COOKIE_NAME = 'spendwise_token';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  currency: string;
  monthly_income: number;
  plan: 'free' | 'premium';
  cooling_off_threshold: number;
  small_expense_threshold: number | null;
  daily_limit: number | null;
  weekly_limit: number | null;
  onboarded: number;
  created_at: string;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export function signToken(userId: number): string {
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: '14d' });
}

export function setAuthCookie(res: Response, token: string): void {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 14 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET) as { userId: number };
    const db = getDb();
    const user = db
      .prepare(
        `SELECT id, name, email, currency, monthly_income, plan,
                cooling_off_threshold, small_expense_threshold,
                daily_limit, weekly_limit, onboarded, created_at
         FROM users WHERE id = ?`
      )
      .get(payload.userId) as AuthUser | undefined;

    if (!user) {
      clearAuthCookie(res);
      res.status(401).json({ error: 'User not found' });
      return;
    }

    req.user = user;
    next();
  } catch {
    clearAuthCookie(res);
    res.status(401).json({ error: 'Invalid or expired session' });
  }
}

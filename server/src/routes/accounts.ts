import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';
import { parseBody } from '../utils/validate.js';

const router = Router();
router.use(requireAuth);

const accountSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required').max(60),
  type: z.enum(['cash', 'bank', 'wallet', 'card']),
  balance: z.number().default(0),
});

const updateAccountSchema = accountSchema.partial();

router.get('/', (req: AuthRequest, res) => {
  const db = getDb();
  const accounts = db
    .prepare('SELECT id, user_id, name, type, balance, created_at FROM accounts WHERE user_id = ? ORDER BY id ASC')
    .all(req.user!.id);
  res.json({ accounts });
});

router.post('/', (req: AuthRequest, res) => {
  const data = parseBody(accountSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const result = db
    .prepare('INSERT INTO accounts (user_id, name, type, balance) VALUES (?, ?, ?, ?)')
    .run(req.user!.id, data.name, data.type, data.balance);
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ account });
});

router.patch('/:id', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const data = parseBody(updateAccountSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const existing = db.prepare('SELECT * FROM accounts WHERE id = ? AND user_id = ?').get(id, req.user!.id) as
    | { id: number; name: string; type: string; balance: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }

  db.prepare('UPDATE accounts SET name = ?, type = ?, balance = ? WHERE id = ?').run(
    data.name ?? existing.name,
    data.type ?? existing.type,
    data.balance ?? existing.balance,
    id
  );
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  res.json({ account });
});

router.delete('/:id', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT id FROM accounts WHERE id = ? AND user_id = ?').get(id, req.user!.id);
  if (!existing) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }

  const totalAccounts = (
    db.prepare('SELECT COUNT(*) as cnt FROM accounts WHERE user_id = ?').get(req.user!.id) as { cnt: number }
  ).cnt;
  if (totalAccounts <= 1) {
    res.status(400).json({ error: 'You must keep at least one account' });
    return;
  }

  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
  res.json({ ok: true });
});

export default router;

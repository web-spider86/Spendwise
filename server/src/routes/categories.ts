import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';
import { parseBody } from '../utils/validate.js';

const router = Router();
router.use(requireAuth);

const categorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(40),
  icon: z.string().trim().min(1).max(30).optional().default('CircleDot'),
  color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional().default('#6366f1'),
  kind: z.enum(['need', 'want', 'saving']),
});

router.get('/', (req: AuthRequest, res) => {
  const db = getDb();
  const categories = db
    .prepare('SELECT id, user_id, name, icon, color, kind FROM categories WHERE user_id IS NULL OR user_id = ? ORDER BY id ASC')
    .all(req.user!.id);
  res.json({ categories });
});

router.post('/', (req: AuthRequest, res) => {
  const data = parseBody(categorySchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const result = db
    .prepare('INSERT INTO categories (user_id, name, icon, color, kind) VALUES (?, ?, ?, ?, ?)')
    .run(req.user!.id, data.name, data.icon, data.color, data.kind);

  const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ category });
});

router.delete('/:id', (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT id, user_id FROM categories WHERE id = ?').get(id) as
    | { id: number; user_id: number | null }
    | undefined;

  if (!existing || existing.user_id !== req.user!.id) {
    res.status(404).json({ error: 'Custom category not found' });
    return;
  }

  const used = db.prepare('SELECT COUNT(*) as cnt FROM expenses WHERE category_id = ?').get(id) as { cnt: number };
  if (used.cnt > 0) {
    res.status(400).json({ error: 'Cannot delete a category that has expenses' });
    return;
  }

  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  res.json({ ok: true });
});

export default router;

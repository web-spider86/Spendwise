import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/database.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';
import { parseBody } from '../utils/validate.js';
import { generateChatReply } from '../services/chatbot.js';

const router = Router();
router.use(requireAuth);

const chatSchema = z.object({
  message: z.string().trim().min(1, 'Please enter a message').max(1000),
});

router.post('/', (req: AuthRequest, res) => {
  const data = parseBody(chatSchema, req.body, res);
  if (!data) return;

  const db = getDb();
  const reply = generateChatReply(db, req.user!, data.message);
  res.json(reply);
});

export default router;

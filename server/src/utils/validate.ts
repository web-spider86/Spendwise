import { Response } from 'express';
import { z } from 'zod';

export function parseBody<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, body: unknown, res: Response): T | null {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.errors[0]?.message || 'Validation failed',
      details: parsed.error.flatten().fieldErrors,
    });
    return null;
  }
  return parsed.data;
}

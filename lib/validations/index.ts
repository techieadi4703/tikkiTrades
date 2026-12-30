import * as z from 'zod';

export const symbolSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9.\-]{0,14}$/, 'Invalid ticker symbol');
export const idSchema = z.uuid();
const price = z.number().positive().max(10_000_000);

export const holdingSchema = z.object({
  symbol: symbolSchema,
  shares: z.number().positive().max(1_000_000_000),
  averagePrice: price,
  datePurchased: z.coerce.date().refine((d) => d.getTime() <= Date.now() + 86_400_000, 'Purchase date is in the future'),
});
export const alertSchema = z.object({ ticker: symbolSchema, targetPrice: price, condition: z.enum(['above', 'below']) });
export const journalSchema = z.object({
  entryText: z.string().trim().min(1).max(5_000),
  ticker: symbolSchema.optional().or(z.literal('').transform(() => undefined)),
});
export const orderSchema = z.object({
  idempotencyKey: idSchema,
  symbol: symbolSchema,
  side: z.enum(['BUY', 'SELL']),
  // A decimal string, so the quantity never passes through floating point.
  quantity: z.string().trim().regex(/^\d{1,9}(\.\d{1,6})?$/, 'Enter a positive number with up to 6 decimals').refine((q) => Number(q) > 0, 'Quantity must be positive'),
});
export const chatSchema = z.object({
  query: z.string().trim().min(1).max(500),
  history: z.array(z.object({ role: z.enum(['user', 'bot']), content: z.string().max(4_000) })).max(50),
});

export const aiReviewSchema = z.object({
  emotionalBiases: z.array(z.string()).max(10),
  thesisStrength: z.number().min(1).max(10),
  keyRisks: z.array(z.string()).max(10),
  improvement: z.string().min(1),
});
export const sentinelSchema = z.object({
  score: z.number().min(0).max(100),
  verdict: z.enum(['Strong Buy', 'Buy', 'Hold', 'Sell', 'Strong Sell']),
  rationale: z.string().min(1),
  bulls: z.array(z.string()),
  bears: z.array(z.string()),
});

export const firstError = (error: z.ZodError) => error.issues[0]?.message ?? 'Invalid input';

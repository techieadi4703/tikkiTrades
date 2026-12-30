'use server';

import { count, and, eq, isNull } from 'drizzle-orm';
import { getDb } from '@/db';
import { alerts } from '@/db/schema';
import { requireUser } from '@/lib/auth/session';
import { alertSchema, firstError } from '@/lib/validations';

const MAX_ACTIVE_ALERTS = 50;

export async function createAlert(input: { ticker: string; targetPrice: number; condition: 'above' | 'below' }) {
  const { id: userId } = await requireUser();
  const parsed = alertSchema.safeParse(input);
  if (!parsed.success) return { success: false as const, error: firstError(parsed.error) };

  const db = getDb();
  const [active] = await db.select({ n: count() }).from(alerts).where(and(eq(alerts.userId, userId), isNull(alerts.triggeredAt)));
  if (active.n >= MAX_ACTIVE_ALERTS) return { success: false as const, error: `You can have up to ${MAX_ACTIVE_ALERTS} active alerts` };
  await db.insert(alerts).values({ userId, ...parsed.data });
  return { success: true as const };
}

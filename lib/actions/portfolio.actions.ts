'use server';

import { and, eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { getDb } from '@/db';
import { holdings } from '@/db/schema';
import { requireUser } from '@/lib/auth/session';
import { firstError, holdingSchema, idSchema } from '@/lib/validations';

type Result = { success: true } | { success: false; error: string };

export async function addPortfolioHolding(input: { symbol: string; shares: number; averagePrice: number; datePurchased: Date }): Promise<Result> {
  const { id: userId } = await requireUser();
  const parsed = holdingSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: firstError(parsed.error) };

  const inserted = await getDb().insert(holdings).values({ userId, ...parsed.data }).onConflictDoNothing().returning({ id: holdings.id });
  if (!inserted.length) return { success: false, error: `${parsed.data.symbol} is already in your portfolio` };
  revalidatePath('/portfolio');
  return { success: true };
}

export async function removePortfolioHolding(id: string): Promise<Result> {
  const { id: userId } = await requireUser();
  if (!idSchema.safeParse(id).success) return { success: false, error: 'Invalid holding' };
  await getDb().delete(holdings).where(and(eq(holdings.id, id), eq(holdings.userId, userId)));
  revalidatePath('/portfolio');
  return { success: true };
}

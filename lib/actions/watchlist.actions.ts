'use server';

import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { watchlist } from '@/db/schema';
import { requireUser } from '@/lib/auth/session';
import { symbolSchema } from '@/lib/validations';

export async function addToWatchlist(symbol: string, company: string) {
  const { id: userId } = await requireUser();
  const parsed = symbolSchema.safeParse(symbol);
  if (!parsed.success) return { success: false };
  const name = String(company ?? '').trim().slice(0, 200) || parsed.data;
  await getDb().insert(watchlist).values({ userId, symbol: parsed.data, company: name }).onConflictDoNothing();
  return { success: true };
}

export async function removeFromWatchlist(symbol: string) {
  const { id: userId } = await requireUser();
  const parsed = symbolSchema.safeParse(symbol);
  if (!parsed.success) return { success: false };
  await getDb().delete(watchlist).where(and(eq(watchlist.userId, userId), eq(watchlist.symbol, parsed.data)));
  return { success: true };
}

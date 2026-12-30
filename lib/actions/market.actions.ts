'use server';

import { requireUser } from '@/lib/auth/session';
import { getQuote, searchStocks as search } from '@/lib/server/market-data';
import { symbolSchema } from '@/lib/validations';

export async function searchStocks(query: string): Promise<StockWithWatchlistStatus[]> {
  await requireUser();
  return search(String(query ?? '').slice(0, 50));
}

export async function getLatestPrice(symbol: string): Promise<number | null> {
  await requireUser();
  const parsed = symbolSchema.safeParse(symbol);
  return parsed.success ? ((await getQuote(parsed.data))?.c ?? null) : null;
}

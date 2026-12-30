import 'server-only';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { watchlist } from '@/db/schema';
import { getQuote } from './market-data';

export const getWatchlistItems = (userId: string) =>
  getDb().select().from(watchlist).where(eq(watchlist.userId, userId)).orderBy(watchlist.company);

export async function getWatchlistWithQuotes(userId: string) {
  const items = await getWatchlistItems(userId);
  return Promise.all(items.map(async ({ symbol, company }) => {
    const q = await getQuote(symbol).catch(() => null);
    return { symbol, company, price: q?.c ?? null, change: q?.d ?? null, changePercent: q?.dp ?? null };
  }));
}
export type WatchlistRow = Awaited<ReturnType<typeof getWatchlistWithQuotes>>[number];

export async function isInWatchlist(userId: string, symbol: string) {
  const rows = await getDb().select({ symbol: watchlist.symbol }).from(watchlist)
    .where(and(eq(watchlist.userId, userId), eq(watchlist.symbol, symbol)));
  return rows.length > 0;
}

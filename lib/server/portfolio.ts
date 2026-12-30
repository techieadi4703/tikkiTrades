import 'server-only';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { holdings } from '@/db/schema';
import { calculatePositionMath } from '@/lib/portfolio-math';
import { getCompanyProfile, getQuote } from './market-data';

export async function getHoldings(userId: string) {
  const items = await getDb().select().from(holdings).where(eq(holdings.userId, userId)).orderBy(holdings.createdAt);
  // Finnhub's free tier has no batch quotes. Redis absorbs repeat lookups.
  return Promise.all(items.map(async (item) => {
    const [quote, profile] = await Promise.all([
      getQuote(item.symbol).catch(() => null),
      getCompanyProfile(item.symbol).catch(() => null),
    ]);
    const currentPrice = quote?.c ?? item.averagePrice;
    const previousClose = quote?.pc || currentPrice;
    return {
      id: item.id,
      symbol: item.symbol,
      name: profile?.name || item.symbol,
      shares: item.shares,
      averagePrice: item.averagePrice,
      datePurchased: item.datePurchased,
      currentPrice,
      previousClose,
      priceAvailable: quote !== null,
      ...calculatePositionMath({ currentPrice, previousClose, shares: item.shares, averagePrice: item.averagePrice }),
    };
  }));
}
export type PortfolioHolding = Awaited<ReturnType<typeof getHoldings>>[number];

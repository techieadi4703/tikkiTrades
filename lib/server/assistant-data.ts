import 'server-only';
import type { AssistantData } from '@/lib/ai/tools';
import { getQuote } from './market-data';
import { getHoldings } from './portfolio';
import { getOrderHistory, getTradingSummary } from './trading';
import { getWatchlistWithQuotes } from './watchlist';

const round = (n: number) => Math.round(n * 100) / 100;

/** Binds the assistant's tools to one user. Totals are computed here so the model does no arithmetic. */
export const assistantDataFor = (userId: string): AssistantData => ({
  watchlist: () => getWatchlistWithQuotes(userId),
  portfolio: async () => {
    const holdings = await getHoldings(userId);
    const sum = (key: 'totalValue' | 'totalCost' | 'unrealizedPnL' | 'dailyChange') => round(holdings.reduce((t, h) => t + h[key], 0));
    return {
      totalValue: sum('totalValue'), totalCost: sum('totalCost'), totalProfit: sum('unrealizedPnL'), todaysChange: sum('dailyChange'),
      holdings: holdings.map((h) => ({
        symbol: h.symbol, name: h.name, shares: h.shares, averagePrice: h.averagePrice, currentPrice: h.priceAvailable ? h.currentPrice : null,
        value: round(h.totalValue), profit: round(h.unrealizedPnL), profitPercent: round(h.unrealizedPnLPercent), todaysChangePercent: round(h.dailyChangePercent),
      })),
    };
  },
  paperAccount: () => getTradingSummary(userId),
  paperOrders: async () => (await getOrderHistory(userId, 20)).map(({ id: _id, ...order }) => order),
  quote: async (symbol) => {
    const q = await getQuote(symbol);
    return q && { symbol, price: q.c, change: q.d, changePercent: q.dp, previousClose: q.pc };
  },
});

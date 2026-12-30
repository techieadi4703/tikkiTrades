/** Fixed prices for end-to-end and load tests, so they never depend on a live market or spend API quota. */
export const usingFixtures = () => process.env.MARKET_DATA === 'fixture';

const STOCKS: Record<string, { name: string; c: number; pc: number }> = {
  AAPL: { name: 'Apple Inc', c: 200, pc: 195 },
  MSFT: { name: 'Microsoft Corp', c: 400, pc: 410 },
  NVDA: { name: 'NVIDIA Corp', c: 125.5, pc: 120 },
};

export function fixtureQuote(symbol: string) {
  const stock = STOCKS[symbol];
  if (!stock) return null;
  const d = stock.c - stock.pc;
  return { c: stock.c, pc: stock.pc, d, dp: (d / stock.pc) * 100 };
}
export const fixtureProfile = (symbol: string) => (STOCKS[symbol] ? { name: STOCKS[symbol].name } : null);
export const fixtureSearch = (query = ''): StockWithWatchlistStatus[] =>
  Object.entries(STOCKS)
    .filter(([symbol, s]) => `${symbol} ${s.name}`.toLowerCase().includes(query.toLowerCase()))
    .map(([symbol, s]) => ({ symbol, name: s.name, exchange: 'US', type: 'Common Stock', isInWatchlist: false }));

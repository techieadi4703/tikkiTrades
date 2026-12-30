import type { AssistantData } from '@/lib/ai/tools';

const quotes: Record<string, { price: number; change: number; changePercent: number; previousClose: number }> = {
  AAPL: { price: 212.4, change: 2.4, changePercent: 1.14, previousClose: 210 },
  MSFT: { price: 431.25, change: -8.75, changePercent: -1.99, previousClose: 440 },
  NVDA: { price: 131.6, change: 6.6, changePercent: 5.28, previousClose: 125 },
  TSLA: { price: 248.5, change: -11.5, changePercent: -4.42, previousClose: 260 },
  KO: { price: 63.2, change: 0.2, changePercent: 0.32, previousClose: 63 },
  AMZN: { price: 187.9, change: 1.9, changePercent: 1.02, previousClose: 186 },
};
const watch = (symbol: string, company: string) => {
  const { price, change, changePercent } = quotes[symbol];
  return { symbol, company, price, change, changePercent };
};

/** Prices are invented, so a correct answer can only come from a tool call, never from the model's memory. */
export const fixtureData: AssistantData = {
  watchlist: async () => [watch('NVDA', 'NVIDIA Corp'), watch('TSLA', 'Tesla Inc'), watch('KO', 'Coca-Cola Co'), watch('MSFT', 'Microsoft Corp')],
  portfolio: async () => ({
    totalValue: 6436.5, totalCost: 6050, totalProfit: 386.5, todaysChange: -19.75,
    holdings: [
      { symbol: 'AAPL', name: 'Apple Inc', shares: 10, averagePrice: 150, currentPrice: 212.4, value: 2124, profit: 624, profitPercent: 41.6, todaysChangePercent: 1.14 },
      { symbol: 'MSFT', name: 'Microsoft Corp', shares: 10, averagePrice: 455, currentPrice: 431.25, value: 4312.5, profit: -237.5, profitPercent: -5.22, todaysChangePercent: -1.99 },
    ],
  }),
  paperAccount: async () => ({
    startingCash: 100000, cash: 84210.75, invested: 17108, equity: 101318.75, totalReturn: 1318.75,
    positions: [
      { symbol: 'NVDA', shares: 130, price: 131.6, averageCost: 118.2, value: 17108, unrealizedPnl: 1742 },
    ],
  }),
  paperOrders: async () => [
    { symbol: 'TSLA', side: 'BUY', status: 'REJECTED', rejectReason: 'Insufficient buying power', shares: 900, price: 251, total: 225900, realizedPnl: null, createdAt: '2026-03-12T15:04:00.000Z' },
    { symbol: 'KO', side: 'SELL', status: 'FILLED', rejectReason: null, shares: 40, price: 62.1, total: 2484, realizedPnl: -423.25, createdAt: '2026-03-11T18:30:00.000Z' },
    { symbol: 'KO', side: 'BUY', status: 'FILLED', rejectReason: null, shares: 40, price: 72.68, total: 2907.2, realizedPnl: null, createdAt: '2026-03-10T14:45:00.000Z' },
    { symbol: 'NVDA', side: 'BUY', status: 'FILLED', rejectReason: null, shares: 130, price: 118.2, total: 15366, realizedPnl: null, createdAt: '2026-03-09T14:31:00.000Z' },
  ],
  quote: async (symbol) => (quotes[symbol] ? { symbol, ...quotes[symbol] } : null),
};

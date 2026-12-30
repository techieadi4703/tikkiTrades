import 'server-only';
import { getDb } from '@/db';
import { getAccount, listOrders } from '@/lib/trading/engine';
import { centsToNumber, notionalCents, priceToE4, priceToNumber, qtyToNumber } from '@/lib/trading/money';
import { getQuote } from './market-data';

/** Account view for the UI and the assistant. All maths is done in integers, then converted for display. */
export async function getTradingSummary(userId: string) {
  const { account, positions } = await getAccount(getDb(), userId);
  const rows = await Promise.all(positions.map(async (p) => {
    const quote = await getQuote(p.symbol).catch(() => null);
    const valueCents = quote ? notionalCents(p.qtyMicros, priceToE4(quote.c)) : p.costCents;
    return {
      symbol: p.symbol,
      shares: qtyToNumber(p.qtyMicros),
      price: quote?.c ?? null,
      averageCost: centsToNumber(p.costCents) / qtyToNumber(p.qtyMicros),
      valueCents,
      unrealizedCents: valueCents - p.costCents,
    };
  }));
  const investedCents = rows.reduce((sum, r) => sum + r.valueCents, 0n);
  const equityCents = account.cashCents + investedCents;
  return {
    cash: centsToNumber(account.cashCents),
    invested: centsToNumber(investedCents),
    equity: centsToNumber(equityCents),
    totalReturn: centsToNumber(equityCents - account.startingCashCents),
    startingCash: centsToNumber(account.startingCashCents),
    positions: rows.map(({ valueCents, unrealizedCents, ...r }) => ({
      ...r, value: centsToNumber(valueCents), unrealizedPnl: centsToNumber(unrealizedCents),
    })),
  };
}
export type TradingSummary = Awaited<ReturnType<typeof getTradingSummary>>;

export async function getOrderHistory(userId: string, limit = 50) {
  return (await listOrders(getDb(), userId, limit)).map((o) => ({
    id: o.id,
    symbol: o.symbol,
    side: o.side,
    status: o.status,
    rejectReason: o.rejectReason,
    shares: qtyToNumber(o.qtyMicros),
    price: priceToNumber(o.priceE4),
    total: centsToNumber(o.notionalCents),
    realizedPnl: o.realizedPnlCents === null ? null : centsToNumber(o.realizedPnlCents),
    createdAt: o.createdAt.toISOString(),
  }));
}
export type OrderRow = Awaited<ReturnType<typeof getOrderHistory>>[number];

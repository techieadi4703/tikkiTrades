'use server';

import { revalidatePath } from 'next/cache';
import { getDb } from '@/db';
import { requireUser } from '@/lib/auth/session';
import { getQuote } from '@/lib/server/market-data';
import { allowRequest } from '@/lib/server/rate-limit';
import { getTradingSummary } from '@/lib/server/trading';
import { assertSameOrder, findOrder, IdempotencyConflictError, placeOrder, resetAccount, type Order } from '@/lib/trading/engine';
import { centsToNumber, parseQty, priceToE4, priceToNumber } from '@/lib/trading/money';
import { firstError, orderSchema, symbolSchema } from '@/lib/validations';

type OrderResult =
  | { success: true; price: number; total: number; replayed: boolean }
  /** retryable: the outcome is unknown or nothing was recorded, so keep the same key and try again. */
  | { success: false; error: string; retryable: boolean };

const toResult = (order: Order, replayed: boolean): OrderResult =>
  order.status === 'FILLED'
    ? { success: true, price: priceToNumber(order.priceE4), total: centsToNumber(order.notionalCents), replayed }
    : { success: false, error: order.rejectReason ?? 'Order rejected', retryable: false };

export async function submitOrder(input: { idempotencyKey: string; symbol: string; side: 'BUY' | 'SELL'; quantity: string }): Promise<OrderResult> {
  const { id: userId } = await requireUser();
  const parsed = orderSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: firstError(parsed.error), retryable: false };
  if (!(await allowRequest('orders', userId, 60, 60))) return { success: false, error: 'Too many orders. Wait a minute.', retryable: true };

  const { idempotencyKey, symbol, side, quantity } = parsed.data;
  const qtyMicros = parseQty(quantity);
  const db = getDb();
  try {
    // A replay must return the original fill even if the price feed is now down.
    const existing = await findOrder(db, userId, idempotencyKey);
    if (existing) return toResult(assertSameOrder(existing, { symbol, side, qtyMicros }), true);

    // The price always comes from the server, never from the browser.
    const quote = await getQuote(symbol);
    if (!quote) return { success: false, error: `No price available for ${symbol}`, retryable: true };

    const { order, replayed } = await placeOrder(db, { userId, idempotencyKey, symbol, side, qtyMicros, priceE4: priceToE4(quote.c) });
    revalidatePath('/trading');
    return toResult(order, replayed);
  } catch (e) {
    if (e instanceof IdempotencyConflictError) return { success: false, error: e.message, retryable: false };
    console.error('Order failed:', e);
    return { success: false, error: 'Order could not be confirmed. Try again, it will not be placed twice.', retryable: true };
  }
}

export async function getTicketState(symbol: string) {
  const { id: userId } = await requireUser();
  const parsed = symbolSchema.parse(symbol);
  const [summary, quote] = await Promise.all([getTradingSummary(userId), getQuote(parsed)]);
  return { cash: summary.cash, sharesHeld: summary.positions.find((p) => p.symbol === parsed)?.shares ?? 0, price: quote?.c ?? null };
}

export async function resetTradingAccount() {
  const { id: userId } = await requireUser();
  await resetAccount(getDb(), userId);
  revalidatePath('/trading');
}

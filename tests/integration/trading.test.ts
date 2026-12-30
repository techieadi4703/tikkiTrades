import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '@/db';
import { ledgerEntries, orders, user } from '@/db/schema';
import {
  auditAccount, getAccount, IdempotencyConflictError, placeOrder, resetAccount, STARTING_CASH_CENTS,
} from '@/lib/trading/engine';
import { parseQty, priceToE4 } from '@/lib/trading/money';
import { createUser } from './helpers';

const db = getDb();
let userId: string;
beforeEach(async () => { userId = await createUser(); });

const order = (side: 'BUY' | 'SELL', qty: string, price: number, idempotencyKey: string = randomUUID()) =>
  placeOrder(db, { userId, idempotencyKey, symbol: 'AAPL', side, qtyMicros: parseQty(qty), priceE4: priceToE4(price) });

const expectBalanced = async () => expect((await auditAccount(db, userId)).balanced).toBe(true);

describe('single orders', () => {
  it('buys, averages cost and realizes profit on a sell', async () => {
    await order('BUY', '10', 100);
    await order('BUY', '10', 200);
    const sell = await order('SELL', '5', 300);
    expect(sell.order.realizedPnlCents).toBe(75_000n); // 5 x (300 - 150)

    const state = await getAccount(db, userId);
    expect(state.account.cashCents).toBe(STARTING_CASH_CENTS - 300_000n + 150_000n);
    expect(state.positions[0]).toMatchObject({ qtyMicros: 15_000_000n, costCents: 225_000n });
    await expectBalanced();
  });

  it('rejects overspending and overselling without moving money', async () => {
    expect((await order('BUY', '1001', 100)).order).toMatchObject({ status: 'REJECTED', rejectReason: 'Insufficient buying power' });
    expect((await order('SELL', '1', 100)).order).toMatchObject({ status: 'REJECTED', rejectReason: 'Insufficient shares' });
    expect((await getAccount(db, userId)).account.cashCents).toBe(STARTING_CASH_CENTS);
    await expectBalanced();
  });

  it('refuses a negative quantity, which used to create free cash', async () => {
    const attempt = placeOrder(db, { userId, idempotencyKey: randomUUID(), symbol: 'AAPL', side: 'BUY', qtyMicros: -1_000_000_000n, priceE4: priceToE4(100) });
    await expect(attempt).rejects.toThrow('Quantity must be positive');
    expect((await getAccount(db, userId)).account.cashCents).toBe(STARTING_CASH_CENTS);
  });
});

describe('concurrency', () => {
  it('fills exactly as many simultaneous buys as the cash covers', async () => {
    // $100,000 covers 40 orders of $2,500. Fire 100 at once.
    const results = await Promise.all(Array.from({ length: 100 }, () => order('BUY', '10', 250)));
    expect(results.filter((r) => r.order.status === 'FILLED')).toHaveLength(40);
    const state = await getAccount(db, userId);
    expect(state.account.cashCents).toBe(0n);
    expect(state.positions[0].qtyMicros).toBe(400_000_000n);
    await expectBalanced();
  });

  it('never sells the same shares twice', async () => {
    await order('BUY', '10', 100);
    const results = await Promise.all(Array.from({ length: 30 }, () => order('SELL', '1', 100)));
    expect(results.filter((r) => r.order.status === 'FILLED')).toHaveLength(10);
    const state = await getAccount(db, userId);
    expect(state.positions).toHaveLength(0);
    expect(state.account.cashCents).toBe(STARTING_CASH_CENTS);
    await expectBalanced();
  });

  it('fills a retried order once, even when all retries land together', async () => {
    const key = randomUUID();
    const results = await Promise.all(Array.from({ length: 25 }, () => order('BUY', '1', 100, key)));
    expect(new Set(results.map((r) => r.order.id)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect((await getAccount(db, userId)).account.cashCents).toBe(STARTING_CASH_CENTS - 10_000n);
  });

  it('stays balanced through 200 mixed orders and a reset', async () => {
    const jobs = Array.from({ length: 200 }, (_, i) => order(i % 3 ? 'BUY' : 'SELL', `${(i % 7) + 0.5}`, 90 + (i % 20)));
    await Promise.all([...jobs, resetAccount(db, userId)]);
    await expectBalanced();
    const entries = await db.select().from(ledgerEntries).where(eq(ledgerEntries.userId, userId)).orderBy(ledgerEntries.id);
    let running = 0n;
    for (const entry of entries) {
      running += entry.amountCents;
      expect(entry.balanceAfterCents).toBe(running);
    }
  });
});

describe('integrity', () => {
  it('rejects a reused key for a different order', async () => {
    const key = randomUUID();
    await order('BUY', '1', 100, key);
    await expect(order('BUY', '2', 100, key)).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it('rolls everything back if the last write fails', async () => {
    await getAccount(db, userId);
    await db.execute(sql.raw(`create or replace function fail_ledger() returns trigger language plpgsql as $$ begin if new.user_id = '${userId}' then raise exception 'boom'; end if; return new; end $$`));
    await db.execute(sql`create trigger fail_ledger before insert on ledger_entries for each row execute function fail_ledger()`);
    try {
      await expect(order('BUY', '1', 100)).rejects.toThrow();
    } finally {
      await db.execute(sql`drop trigger fail_ledger on ledger_entries`);
    }
    const state = await getAccount(db, userId);
    expect(state.account.cashCents).toBe(STARTING_CASH_CENTS);
    expect(state.positions).toHaveLength(0);
    expect(await db.select().from(orders).where(eq(orders.userId, userId))).toHaveLength(0);
  });

  it('blocks edits to ledger history', async () => {
    await order('BUY', '1', 100);
    await expect(db.update(ledgerEntries).set({ amountCents: 1n }).where(eq(ledgerEntries.userId, userId))).rejects.toThrow();
    await expect(db.delete(ledgerEntries).where(eq(ledgerEntries.userId, userId))).rejects.toThrow();
    await expect(db.delete(user).where(eq(user.id, userId))).rejects.toThrow();
  });
});

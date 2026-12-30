import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ user: null as { id: string; role: string } | null }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/lib/server/rate-limit', () => ({ allowRequest: async () => true }));
vi.mock('@/lib/better-auth/auth', () => ({ getAuth: () => ({ api: { getSession: async () => (session.user ? { user: session.user } : null) } }) }));

import { getDb } from '@/db';
import { alerts, holdings, journalEntries, notifications, user } from '@/db/schema';
import { createAlert } from '@/lib/actions/alert.actions';
import { askAssistant } from '@/lib/actions/assistant.actions';
import { createJournalEntry, getUserJournalEntries, retryJournalAnalysis } from '@/lib/actions/journal.actions';
import { getLatestPrice, searchStocks } from '@/lib/actions/market.actions';
import { markAllNotificationsRead, markNotificationRead } from '@/lib/actions/notification.actions';
import { addPortfolioHolding, removePortfolioHolding } from '@/lib/actions/portfolio.actions';
import { getTicketState, resetTradingAccount, submitOrder } from '@/lib/actions/trading.actions';
import { addToWatchlist, removeFromWatchlist } from '@/lib/actions/watchlist.actions';
import { fireAlert } from '@/lib/server/alerts';
import { getNewsletterRecipients, purgeOldGuests } from '@/lib/server/users';
import { placeOrder } from '@/lib/trading/engine';
import { createUser } from './helpers';

const db = getDb();
const signIn = (id: string, role = 'User') => { session.user = { id, role }; };
const holding = { symbol: 'AAPL', shares: 1, averagePrice: 100, datePurchased: new Date('2025-01-01') };
const buy = (over = {}) => ({ idempotencyKey: randomUUID(), symbol: 'AAPL', side: 'BUY' as const, quantity: '2', ...over });

beforeEach(() => { session.user = null; process.env.MARKET_DATA = 'fixture'; delete process.env.GEMINI_API_KEY; });

describe('signed-out callers', () => {
  const id = randomUUID();
  it.each<[string, () => Promise<unknown>]>([
    ['createAlert', () => createAlert({ ticker: 'AAPL', targetPrice: 1, condition: 'above' })],
    ['askAssistant', () => askAssistant('hi', [])],
    ['getUserJournalEntries', () => getUserJournalEntries()],
    ['createJournalEntry', () => createJournalEntry('x')],
    ['retryJournalAnalysis', () => retryJournalAnalysis(id)],
    ['searchStocks', () => searchStocks('a')],
    ['getLatestPrice', () => getLatestPrice('AAPL')],
    ['markNotificationRead', () => markNotificationRead(id)],
    ['markAllNotificationsRead', () => markAllNotificationsRead()],
    ['addPortfolioHolding', () => addPortfolioHolding(holding)],
    ['removePortfolioHolding', () => removePortfolioHolding(id)],
    ['submitOrder', () => submitOrder(buy())],
    ['getTicketState', () => getTicketState('AAPL')],
    ['resetTradingAccount', () => resetTradingAccount()],
    ['addToWatchlist', () => addToWatchlist('AAPL', 'Apple')],
    ['removeFromWatchlist', () => removeFromWatchlist('AAPL')],
  ])('%s is refused', async (_name, call) => {
    await expect(call()).rejects.toThrow('Not authenticated');
  });
});

describe('one user cannot touch another user’s data', () => {
  it('holdings, notifications and journal entries', async () => {
    const [alice, bob] = await Promise.all([createUser(), createUser()]);
    const [h] = await db.insert(holdings).values({ userId: alice, ...holding }).returning();
    const [n] = await db.insert(notifications).values({ userId: alice, message: 'private' }).returning();
    const [j] = await db.insert(journalEntries).values({ userId: alice, entryText: 'private' }).returning();

    signIn(bob, 'Premium User');
    await removePortfolioHolding(h.id);
    await markNotificationRead(n.id);
    await expect(retryJournalAnalysis(j.id)).rejects.toThrow('not found');

    expect(await db.select().from(holdings).where(eq(holdings.id, h.id))).toHaveLength(1);
    expect((await db.select().from(notifications).where(eq(notifications.id, n.id)))[0].read).toBe(false);
  });
});

it('enforces the journal role in the action itself, not just the page', async () => {
  signIn(await createUser());
  await expect(createJournalEntry('hello')).rejects.toThrow('Not allowed');
});

it('keeps a journal entry when the AI review fails', async () => {
  signIn(await createUser(), 'Premium User');
  const entry = await createJournalEntry('I bought because I was scared of missing out');
  expect(entry.aiReview).toBeNull();
  expect(await getUserJournalEntries()).toHaveLength(1);
});

it('reports a duplicate holding instead of claiming success', async () => {
  signIn(await createUser());
  expect(await addPortfolioHolding(holding)).toEqual({ success: true });
  expect(await addPortfolioHolding(holding)).toMatchObject({ success: false });
});

describe('submitOrder', () => {
  it('uses the server price and replays a retried key', async () => {
    signIn(await createUser());
    const order = buy();
    expect(await submitOrder({ ...order, price: 0.01 } as typeof order)).toEqual({ success: true, price: 200, total: 400, replayed: false });
    expect(await submitOrder(order)).toMatchObject({ success: true, replayed: true });
    expect(await getTicketState('AAPL')).toEqual({ cash: 99_600, sharesHeld: 2, price: 200 });
  });
  it('refuses unknown symbols and bad quantities', async () => {
    signIn(await createUser());
    expect(await submitOrder(buy({ symbol: 'ZZZZ' }))).toMatchObject({ success: false });
    expect(await submitOrder(buy({ quantity: '-1000' }))).toMatchObject({ success: false });
    expect((await getTicketState('AAPL')).cash).toBe(100_000);
  });
});

it('fires an alert once when two job runs overlap', async () => {
  const userId = await createUser();
  const [alert] = await db.insert(alerts).values({ userId, ticker: 'AAPL', targetPrice: 1, condition: 'above' }).returning();
  const results = await Promise.all(Array.from({ length: 10 }, () => fireAlert(alert.id, 'hit')));
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await db.select().from(notifications).where(eq(notifications.userId, userId))).toHaveLength(1);
});

it('purges only old guests, including their ledger', async () => {
  const old = new Date(Date.now() - 30 * 86_400_000);
  const [oldGuest, newGuest, member] = await Promise.all([
    createUser({ isGuest: true, createdAt: old }), createUser({ isGuest: true }), createUser({ createdAt: old }),
  ]);
  await placeOrder(db, { userId: oldGuest, idempotencyKey: randomUUID(), symbol: 'AAPL', side: 'BUY', qtyMicros: 1_000_000n, priceE4: 10_000n });
  expect(await purgeOldGuests()).toBe(1);
  const left = (await db.select({ id: user.id }).from(user)).map((u) => u.id);
  expect(left).not.toContain(oldGuest);
  expect(left).toEqual(expect.arrayContaining([newGuest, member]));
  expect((await getNewsletterRecipients()).map((u) => u.id)).not.toContain(newGuest);
});

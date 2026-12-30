import 'server-only';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { user, watchlist } from '@/db/schema';

/** Real users with the symbols they follow, in one query. Guests have no mailbox. */
export async function getNewsletterRecipients() {
  const rows = await getDb()
    .select({ id: user.id, email: user.email, name: user.name, symbols: sql<string[]>`coalesce(array_agg(${watchlist.symbol}) filter (where ${watchlist.symbol} is not null), '{}')` })
    .from(user).leftJoin(watchlist, eq(watchlist.userId, user.id))
    .where(eq(user.isGuest, false)).groupBy(user.id);
  return rows;
}

export const getMailableUsers = (ids: string[]) =>
  ids.length
    ? getDb().select({ id: user.id, email: user.email }).from(user).where(and(inArray(user.id, ids), eq(user.isGuest, false)))
    : Promise.resolve([]);

export async function purgeOldGuests(olderThanDays = 7) {
  const cutoff = new Date(Date.now() - olderThanDays * 86_400_000);
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`set local app.allow_ledger_purge = 'on'`);
    const removed = await tx.delete(user).where(and(eq(user.isGuest, true), lt(user.createdAt, cutoff))).returning({ id: user.id });
    return removed.length;
  });
}

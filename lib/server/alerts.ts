import 'server-only';
import { and, eq, isNull } from 'drizzle-orm';
import { getDb } from '@/db';
import { alerts, notifications } from '@/db/schema';

export const getActiveAlerts = () => getDb().select().from(alerts).where(isNull(alerts.triggeredAt));

/**
 * Marks an alert as fired and writes its notification in one transaction.
 * Returns null if another run already fired it, so a retry cannot notify twice.
 */
export async function fireAlert(alertId: string, message: string) {
  return getDb().transaction(async (tx) => {
    const [alert] = await tx.update(alerts).set({ triggeredAt: new Date() })
      .where(and(eq(alerts.id, alertId), isNull(alerts.triggeredAt))).returning();
    if (!alert) return null;
    const [notification] = await tx.insert(notifications).values({ userId: alert.userId, message }).returning();
    return notification;
  });
}

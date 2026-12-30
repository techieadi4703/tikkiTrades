import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { notifications } from '@/db/schema';

export const getUnreadNotifications = (userId: string) =>
  getDb().select().from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.read, false)))
    .orderBy(desc(notifications.createdAt)).limit(50);

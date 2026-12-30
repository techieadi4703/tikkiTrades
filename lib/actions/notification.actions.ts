'use server';

import { and, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { notifications } from '@/db/schema';
import { requireUser } from '@/lib/auth/session';
import { idSchema } from '@/lib/validations';

export async function markNotificationRead(id: string) {
  const { id: userId } = await requireUser();
  await getDb().update(notifications).set({ read: true })
    .where(and(eq(notifications.id, idSchema.parse(id)), eq(notifications.userId, userId)));
}

export async function markAllNotificationsRead() {
  const { id: userId } = await requireUser();
  await getDb().update(notifications).set({ read: true }).where(eq(notifications.userId, userId));
}

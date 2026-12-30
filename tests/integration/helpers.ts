import { randomUUID } from 'node:crypto';
import { getDb } from '@/db';
import { user } from '@/db/schema';

export async function createUser(overrides: Partial<typeof user.$inferInsert> = {}) {
  const id = randomUUID();
  await getDb().insert(user).values({ id, name: 'Test User', email: `${id}@example.test`, ...overrides });
  return id;
}

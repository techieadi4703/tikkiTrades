import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuth } from '@/lib/better-auth/auth';

export type UserRole = 'Admin' | 'Premium User' | 'User';
export const JOURNAL_ROLES: UserRole[] = ['Premium User', 'Admin'];

export class AuthError extends Error {}

/** Verified against the database. The cookie check in proxy.ts is only a fast redirect. */
export const getCurrentUser = cache(async () => {
  // Read headers first: it marks the page as per-request, so builds never need a database.
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  return session?.user ?? null;
});

/** For server actions: throws instead of redirecting. */
export async function requireUser(roles?: UserRole[]) {
  const user = await getCurrentUser();
  if (!user) throw new AuthError('Not authenticated');
  if (roles && !roles.includes(user.role as UserRole)) throw new AuthError('Not allowed');
  return user;
}

/** For pages: redirects. */
export async function requirePageRole(roles: UserRole[]) {
  const user = await getCurrentUser();
  if (!user) redirect('/sign-in');
  if (!roles.includes(user.role as UserRole)) redirect('/unauthorized');
  return user;
}

'use server';

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { headers } from 'next/headers';
import { getDb } from '@/db';
import { user } from '@/db/schema';
import { requireUser } from '@/lib/auth/session';
import { createSocketToken } from '@/lib/auth/socket-token.mjs';
import { getAuth } from '@/lib/better-auth/auth';
import { inngest } from '@/lib/inngest/client';
import { allowRequest } from '@/lib/server/rate-limit';
import { firstError } from '@/lib/validations';
import { SignInSchema, SignUpSchema } from '@/lib/validations/auth';

type Result = { success: true } | { success: false; error: string };
const TOO_MANY = 'Too many attempts. Please wait a few minutes and try again.';

// server.js sets this header itself, so a client cannot spoof it.
const clientIp = async () => (await headers()).get('x-client-ip') ?? 'unknown';
const apiMessage = (e: unknown, fallback: string) =>
  (e as { body?: { message?: string } })?.body?.message ?? fallback;

export async function signUpWithEmail(input: SignUpFormData): Promise<Result> {
  const parsed = SignUpSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: firstError(parsed.error) };
  if (!(await allowRequest('sign-up', await clientIp(), 10, 3600))) return { success: false, error: TOO_MANY };

  const { email, password, fullName } = parsed.data;
  try {
    await getAuth().api.signUpEmail({ body: { email, password, name: fullName }, headers: await headers() });
  } catch (e) {
    return { success: false, error: apiMessage(e, 'Sign up failed. Please try again.') };
  }
  // The account exists now, so a queue outage must not be reported as a failed sign-up.
  try {
    await inngest.send({ name: 'app/user.created', data: { email, name: fullName } });
  } catch (e) {
    console.error('Could not queue welcome email:', (e as Error).message);
  }
  return { success: true };
}

export async function signInWithEmail(input: SignInFormData): Promise<Result> {
  const parsed = SignInSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Invalid email or password' };

  const { email, password } = parsed.data;
  // Per IP stops one attacker trying many accounts, per email stops many IPs trying one account.
  const [ipOk, emailOk] = await Promise.all([
    allowRequest('sign-in-ip', await clientIp(), 30, 900),
    allowRequest('sign-in-email', email.toLowerCase(), 10, 900),
  ]);
  if (!ipOk || !emailOk) return { success: false, error: TOO_MANY };

  try {
    await getAuth().api.signInEmail({ body: { email, password }, headers: await headers() });
    return { success: true };
  } catch (e) {
    return { success: false, error: apiMessage(e, 'Invalid email or password') };
  }
}

/** Creates a private throwaway account per visitor, so demo users never see each other's data. */
export async function signInAsGuest(): Promise<Result> {
  if (process.env.DEMO_LOGIN_ENABLED !== 'true') return { success: false, error: 'Guest login is turned off' };
  if (!(await allowRequest('guest', await clientIp(), 10, 3600))) return { success: false, error: TOO_MANY };

  const email = `guest-${randomUUID()}@guest.invalid`;
  try {
    await getAuth().api.signUpEmail({
      body: { email, password: randomUUID() + randomUUID(), name: 'Guest Trader' },
      headers: await headers(),
    });
    await getDb().update(user).set({ isGuest: true, role: 'Premium User' }).where(eq(user.email, email));
    return { success: true };
  } catch (e) {
    console.error('Guest sign-in failed:', (e as Error).message);
    return { success: false, error: 'Guest login failed. Please try again.' };
  }
}

export async function signOut(): Promise<Result> {
  try {
    await getAuth().api.signOut({ headers: await headers() });
    return { success: true };
  } catch {
    return { success: false, error: 'Sign out failed' };
  }
}

export async function getSocketToken(): Promise<string> {
  const { id } = await requireUser();
  return createSocketToken(id, process.env.BETTER_AUTH_SECRET!);
}

import 'server-only';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { getDb } from '@/db';
import * as schema from '@/db/schema';

const createAuth = () => betterAuth({
  database: drizzleAdapter(getDb(), {
    provider: 'pg',
    schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
  }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  emailAndPassword: { enabled: true, minPasswordLength: 8, maxPasswordLength: 128, autoSignIn: true },
  user: {
    additionalFields: {
      // input: false stops a sign-up request from choosing its own role.
      role: { type: 'string', required: false, defaultValue: 'User', input: false },
      isGuest: { type: 'boolean', required: false, defaultValue: false, input: false },
    },
  },
  plugins: [nextCookies()],
});

let instance: ReturnType<typeof createAuth> | undefined;
export const getAuth = () => (instance ??= createAuth());

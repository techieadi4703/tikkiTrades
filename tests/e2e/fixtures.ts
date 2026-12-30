import { randomInt, randomUUID } from 'node:crypto';
import { expect, test as base, type Page } from '@playwright/test';

/** Every test is a separate visitor, and nothing outside the app is contacted. */
export const test = base.extend({
  context: async ({ context }, provide) => {
    const ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
    await context.route(/.*/, (route) => {
      const { hostname } = new URL(route.request().url());
      if (hostname !== 'localhost') return route.abort();
      return route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': ip } });
    });
    await provide(context);
  },
});
export { expect };

export async function guest(page: Page) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Try it as a guest' }).click();
  await page.waitForURL('**/trading');
}

export async function signUp(page: Page) {
  const credentials = { email: `${randomUUID()}@example.com`, password: 'correct-horse-battery' };
  await page.goto('/sign-up');
  await page.getByLabel('Full Name').fill('Test Person');
  await page.getByLabel('Email').fill(credentials.email);
  await page.getByLabel('Password').fill(credentials.password);
  await page.getByRole('button', { name: 'Start Your Journey' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  return credentials;
}

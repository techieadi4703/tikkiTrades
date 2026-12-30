import { io } from 'socket.io-client';
import { expect, guest, signUp, test } from './fixtures';

for (const path of ['/', '/trading', '/portfolio', '/watchlist', '/journal', '/stocks/AAPL']) {
  test(`signed-out visitor is sent from ${path} to sign-in`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(/\/sign-in$/);
  });
}

test('a made-up session cookie does not get in', async ({ page, context }) => {
  await context.addCookies([{ name: 'better-auth.session_token', value: 'forged.value', url: 'http://localhost:3100' }]);
  await page.goto('/trading');
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('sign up, sign out, wrong password, sign in', async ({ page }) => {
  const { email, password } = await signUp(page);
  await page.getByRole('button', { name: /Test/ }).click();
  await page.getByRole('menuitem', { name: 'Logout' }).click();
  await page.waitForURL('**/sign-in');

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: /^Sign In/i }).click();
  await expect(page.getByText(/invalid email or password/i)).toBeVisible();

  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: /^Sign In/i }).click();
  await page.waitForURL((url) => url.pathname === '/');
});

test('repeated failed sign-ins are blocked', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('victim@example.com');
  await page.getByLabel('Password').fill('wrong-password');
  const button = page.getByRole('button', { name: /^Sign In/i });
  for (let i = 0; i < 11; i++) {
    const response = page.waitForResponse((r) => r.request().method() === 'POST');
    await button.click();
    await response;
    await expect(button).toBeEnabled();
  }
  await expect(page.getByText(/too many attempts/i).first()).toBeVisible();
});

test('journal is closed to regular users and open to guests', async ({ page, browser }) => {
  await signUp(page);
  await page.goto('/journal');
  await expect(page.getByRole('heading', { name: 'Access Denied' })).toBeVisible();

  const other = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '10.99.0.1' } });
  const guestPage = await other.newPage();
  await guest(guestPage);
  await guestPage.goto('/journal');
  await expect(guestPage).toHaveURL(/\/journal$/);
  await other.close();
});

test('live connection rejects missing and forged tokens, and works in the app', async ({ page }) => {
  for (const auth of [{}, { token: 'a.b' }]) {
    const socket = io('http://localhost:3100', { auth, reconnection: false, transports: ['websocket'] });
    const error = await new Promise<Error>((done, fail) => {
      socket.on('connect_error', done);
      socket.on('connect', () => fail(new Error('connected without a valid token')));
    });
    expect(error.message).toBe('unauthorized');
    socket.close();
  }

  const connected = page.waitForEvent('websocket', (ws) => ws.url().includes('socket.io'));
  await guest(page);
  const ws = await connected;
  // Engine.IO "4" + Socket.IO "0" is the server accepting the connection.
  await ws.waitForEvent('framereceived', { predicate: (f) => String(f.payload).startsWith('40') });
});

test('responses carry security headers', async ({ request }) => {
  const headers = (await request.get('/sign-in')).headers();
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-powered-by']).toBeUndefined();
});

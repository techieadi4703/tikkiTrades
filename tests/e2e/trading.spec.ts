import type { Page } from '@playwright/test';
import { expect, guest, test } from './fixtures';

const ticket = (page: Page) => page.getByRole('form', { name: 'Paper trade ticket' });
async function order(page: Page, side: 'Buy' | 'Sell', shares: string) {
  await ticket(page).getByRole('button', { name: side, exact: true }).click();
  await ticket(page).getByLabel('Shares').fill(shares);
  await ticket(page).getByRole('button', { name: `${side} AAPL` }).click();
}

test('buy, sell and review the account', async ({ page }) => {
  await guest(page);
  await expect(page.getByTestId('buying-power')).toHaveText('$100,000.00');

  await page.goto('/stocks/AAPL');
  await expect(ticket(page).getByText('$200.00').first()).toBeVisible();
  await order(page, 'Buy', '10');
  await expect(page.getByText('Bought 10 AAPL at $200.00')).toBeVisible();
  await expect(ticket(page).getByText('You hold 10 shares')).toBeVisible();
  await order(page, 'Sell', '4');
  await expect(ticket(page).getByText('You hold 6 shares')).toBeVisible();

  await page.goto('/trading');
  await expect(page.getByTestId('buying-power')).toHaveText('$98,800.00');
  await expect(page.getByTestId('account-value')).toHaveText('$100,000.00');
  await expect(page.getByRole('cell', { name: 'Filled' })).toHaveCount(2);
});

test('orders beyond cash or holdings are rejected and recorded', async ({ page }) => {
  await guest(page);
  await page.goto('/stocks/AAPL');
  await order(page, 'Buy', '501');
  await expect(page.getByText(/insufficient/i).first()).toBeVisible();
  await order(page, 'Sell', '1');
  await expect(page.getByText(/insufficient shares|not enough shares/i).first()).toBeVisible();
  await page.goto('/trading');
  await expect(page.getByTestId('buying-power')).toHaveText('$100,000.00');
  await expect(page.getByRole('cell', { name: /Rejected/ })).toHaveCount(2);
});

test('retrying after a lost response does not buy twice', async ({ page }) => {
  await guest(page);
  await page.goto('/stocks/AAPL');
  await expect(ticket(page).getByRole('button', { name: 'Buy AAPL' })).toBeEnabled();

  // Let the server fill the order, then drop its reply.
  let dropped = false;
  await page.route('**/stocks/AAPL', async (route) => {
    if (!dropped && route.request().postData()?.includes('idempotencyKey')) {
      dropped = true;
      await route.fetch();
      return route.abort();
    }
    return route.fallback();
  });
  await order(page, 'Buy', '5');
  await expect(page.getByText(/will not be placed twice/)).toBeVisible();
  await ticket(page).getByRole('button', { name: 'Buy AAPL' }).click();
  await expect(page.getByText('Bought 5 AAPL')).toBeVisible();
  await expect(ticket(page).getByText('You hold 5 shares')).toBeVisible();
  expect(dropped).toBe(true);
});

test('reset returns the starting cash', async ({ page }) => {
  await guest(page);
  await page.goto('/stocks/AAPL');
  await order(page, 'Buy', '3');
  await expect(ticket(page).getByText('You hold 3 shares')).toBeVisible();
  await page.goto('/trading');
  await page.getByRole('button', { name: 'Reset account' }).click();
  await page.getByRole('button', { name: 'Close positions and reset' }).click();
  await expect(page.getByTestId('buying-power')).toHaveText('$100,000.00');
  await expect(page.getByText('No open positions.')).toBeVisible();
});

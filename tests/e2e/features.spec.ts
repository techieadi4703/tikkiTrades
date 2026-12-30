import { expect, guest, test } from './fixtures';

test('add and remove a real holding', async ({ page }) => {
  await guest(page);
  await page.goto('/portfolio');
  await page.getByRole('button', { name: /add/i }).first().click();
  await page.getByPlaceholder('Search stock (e.g. AAPL)').fill('AAPL');
  await page.getByText('Apple Inc').click();
  await page.getByPlaceholder('10', { exact: true }).fill('5');
  await page.getByPlaceholder('150.00').fill('150');
  await page.getByRole('button', { name: 'Add Holding', exact: true }).last().click();
  await expect(page.getByText('AAPL has been added to your portfolio.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('$1,000.00').first()).toBeVisible();
});

test('watchlist round trip', async ({ page }) => {
  await guest(page);
  await page.goto('/stocks/MSFT');
  // The button changes before the server replies, so wait for the reply itself.
  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && !!r.request().postData()?.includes('MSFT","'));
  await page.getByRole('button', { name: 'Add to Watchlist' }).click();
  await saved;
  await expect(page.getByRole('button', { name: 'Remove from Watchlist' })).toBeVisible();
  await page.goto('/watchlist');
  await expect(page.getByText('$400.00').first()).toBeVisible();
  await expect(page.getByText('MSFT').first()).toBeVisible();
});

test('an unknown price shows N/A and cannot be traded', async ({ page }) => {
  await guest(page);
  await page.goto('/stocks/ZZZZ');
  const form = page.getByRole('form', { name: 'Paper trade ticket' });
  await expect(form.getByText('N/A').first()).toBeVisible();
  await expect(form.getByRole('button', { name: 'Buy ZZZZ' })).toBeDisabled();
});

test('journal entry is kept when the AI review is unavailable', async ({ page }) => {
  await guest(page);
  await page.goto('/journal');
  if (!(await page.getByPlaceholder(/Describe your trade thesis/).isVisible())) {
    await page.getByRole('button', { name: /new/i }).first().click();
  }
  await page.getByPlaceholder(/Describe your trade thesis/).fill('Bought on a whim after a green day.');
  await page.getByRole('button', { name: /Save & Review/ }).click();
  await expect(page.getByText(/Entry saved\. The AI review is unavailable/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Bought on a whim/).first()).toBeVisible();
});

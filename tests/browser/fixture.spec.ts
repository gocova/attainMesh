import { expect, test } from '@playwright/test';

test('fixture remains local and labeled', async ({ page, baseURL }) => {
  const requests: { url: URL; method: string; body: string | null }[] = [];
  page.on('request', request => requests.push({ url: new URL(request.url()), method: request.method(), body: request.postData() }));
  await page.goto('/');
  const load = page.getByRole('button', { name: 'Load synthetic sample' });
  await load.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Show fixture result' }).click();
  await expect(page.getByRole('status')).toContainText('Illustrative fixture result');
  await expect(page.getByRole('status')).toContainText('No simulation ran');
  await load.click();
  await expect(page.getByRole('status')).toContainText('No results yet');
  for (const request of requests) {
    expect(request.url.origin).toBe(new URL(baseURL!).origin);
    expect(request.url.search).toBe('');
    expect(request.method).toBe('GET');
    expect(request.body).toBeNull();
  }
});

test('a rejected table edit retains the result and a committed edit invalidates it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'Show fixture result' }).click();
  const result = page.getByRole('region', { name: 'Results and diagnostics' }).getByRole('status');
  await expect(result).toContainText('Illustrative fixture result');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByRole('button', { name: 'Sort by key' }).click();
  await expect(result).toContainText('Illustrative fixture result');
  await page.getByRole('button', { name: 'Sort by key' }).click();
  const quota = page.getByRole('textbox', { name: 'Quota row 1' });
  await quota.fill('bad');
  await quota.press('Tab');
  await expect(quota).toHaveValue('500');
  await expect(result).toContainText('Illustrative fixture result');
  await quota.fill('501');
  await quota.press('Tab');
  await expect(quota).toHaveValue('501');
  await expect(result).toContainText('No results yet');
  await page.getByRole('button', { name: 'Quick', exact: true }).click();
  await page.getByRole('button', { name: 'Show fixture result' }).click();
  await expect(result).toContainText('Only the unchanged synthetic sample has a fixture result.');
});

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

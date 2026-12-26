import { expect, test } from '@playwright/test';

test('keyboard loads the sample and shows only the local labeled fixture', async ({ page, baseURL }) => {
  const requests: { url: URL; method: string; body: string | null }[] = [];
  const errors: string[] = [];
  page.on('request', request => requests.push({
    url: new URL(request.url()), method: request.method(), body: request.postData(),
  }));
  page.on('pageerror', error => errors.push(error.message));

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Show fixture result' })).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Load synthetic sample' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('row', { name: '001 500' })).toBeVisible();
  await expect(page.getByRole('row', { name: '002 750' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Show fixture result' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toHaveText(
    'Illustrative fixture result. This fixed example represents the synthetic base scenario. No simulation ran.',
  );
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Load synthetic sample' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toBeEmpty();
  expect(errors).toEqual([]);
  const origin = new URL(baseURL!).origin;
  for (const { url, method, body } of requests) {
    expect(url.origin).toBe(origin);
    expect(url.search).toBe('');
    expect(method).toBe('GET');
    expect(body).toBeNull();
  }
  const paths = requests.map(({ url }) => url.pathname);
  expect(paths).toHaveLength(3);
  expect(paths).toEqual(expect.arrayContaining(['/', expect.stringMatching(/^\/assets\/index-.+\.js$/),
    expect.stringMatching(/^\/assets\/index-.+\.css$/)]));
  console.log('Local requests:', paths.join(', '));
});

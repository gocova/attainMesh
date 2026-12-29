import { expect, test } from '@playwright/test';
import { cell, editCell } from './grid-helpers';
import { revealResultsPanel } from './results-helpers';
import type { Page } from '@playwright/test';
const gridSort = (page: Page) => page.getByRole('button', { name: 'Sort Source ID' });

test('fixture remains local and labeled', async ({ page, baseURL }) => {
  const requests: { url: URL; method: string; body: string | null }[] = [];
  page.on('request', request => requests.push({ url: new URL(request.url()), method: request.method(), body: request.postData() }));
  await page.goto('/');
  await revealResultsPanel(page);
  const load = page.getByRole('button', { name: 'Load synthetic sample' });
  await load.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Show fixture result' }).click();
  await page.getByRole('region', { name: 'Results and diagnostics' }).getByRole('button', { name: 'Expand' }).click();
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
  await revealResultsPanel(page);
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'Show fixture result' }).click();
  await page.getByRole('region', { name: 'Results and diagnostics' }).getByRole('button', { name: 'Expand' }).click();
  const result = page.getByRole('region', { name: 'Results and diagnostics' }).getByRole('status');
  await expect(result).toContainText('Illustrative fixture result');
  await page.getByRole('button', { name: 'View table' }).click();
  await gridSort(page).click();
  await expect(result).toContainText('Illustrative fixture result');
  await gridSort(page).click();
  await gridSort(page).click();
  const grid = page.locator('revo-grid');
  await editCell(grid, 1, 0, 'bad');
  await expect(cell(grid, 1, 0)).toHaveText('500');
  await expect(result).toContainText('Illustrative fixture result');
  await editCell(grid, 1, 0, '501');
  await expect(cell(grid, 1, 0)).toHaveText('501');
  await expect(result).toContainText('No results yet');
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.getByRole('button', { name: 'Show fixture result' }).click();
  await expect(result).toContainText('Only the unchanged synthetic sample has a fixture result.');
});

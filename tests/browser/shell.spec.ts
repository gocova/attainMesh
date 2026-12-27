import { expect, test } from '@playwright/test';

test('navigation preserves the sample and selection while panels collapse', async ({ page }) => {
  const paths: string[] = [];
  page.on('request', request => paths.push(new URL(request.url()).pathname));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Quick', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('complementary')).toHaveCount(0);
  expect(paths.some(path => /graph-.*\.js/.test(path))).toBe(false);
  expect(paths.some(path => /inspector-.*\.js/.test(path))).toBe(false);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByText('No project loaded. Return to Quick to load the sample.')).toBeVisible();
  await page.getByRole('button', { name: 'Quick', exact: true }).click();
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'Project tree', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Project tree' })).toBeVisible();
  await page.getByRole('button', { name: 'Graph', exact: true }).click();
  const node = page.getByRole('button', { name: /Quota source/ });
  await node.focus();
  await page.keyboard.press('Enter');
  await expect(node).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toContainText('Quota source');
  expect(paths.some(path => /inspector-.*\.js/.test(path))).toBe(true);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByRole('row', { name: '001 500' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toContainText('Quota source');
  await page.getByRole('button', { name: 'Graph', exact: true }).click();
  await expect(node).toHaveAttribute('aria-pressed', 'true');
  expect(paths.some(path => /graph-.*\.js/.test(path))).toBe(true);
  await page.getByRole('button', { name: 'Close project tree' }).click();
  await page.getByRole('button', { name: 'Close inspector' }).click();
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await page.getByRole('button', { name: 'Collapse' }).click();
  await expect(page.getByRole('button', { name: 'Expand' })).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Expand' }).click();
  await expect(page.getByRole('status')).toBeVisible();
});

test('narrow viewport keeps navigation and panels usable', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'Project tree', exact: true }).click();
  await page.getByRole('button', { name: 'Inspector', exact: true }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByRole('row', { name: '002 750' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

import { expect, test, type Page } from '@playwright/test';
import { cell } from './grid-helpers';

async function importRoster(page: Page, rows: number) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'roster.csv', mimeType: 'text/csv',
    buffer: Buffer.from(['Employee,Expected', ...Array.from({ length: rows }, (_, index) =>
      `E${index},${index % 3 + 1}`)].join('\n')),
  });
  await page.getByLabel('Type for Expected').selectOption('ratio');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
}

const form = (page: Page) => page.getByRole('form', { name: 'Generate column settings' });
const preview = (page: Page) => page.getByRole('region', { name: 'World table preview' });
const grid = (page: Page) => preview(page).getByRole('treegrid');
const world = (page: Page) => preview(page).getByLabel('Preview world', { exact: true });
const home = (page: Page) => page.getByRole('link', { name: /attainMesh/ }).click();

async function authorFixed(page: Page, name: string, bound: boolean) {
  if (bound) await page.getByRole('button', { name: 'Add generate column', exact: true }).click();
  else {
    await page.getByRole('button', { name: 'Add column', exact: true }).click();
    await page.getByRole('button', { name: 'Generate column', exact: true }).click();
  }
  const settings = form(page);
  await settings.getByLabel('Output column name').fill(name);
  await settings.getByLabel('Distribution', { exact: true }).selectOption('fixed');
  await settings.getByLabel('Value', { exact: true }).fill(bound ? '0' : '2.5');
  if (bound) {
    await settings.getByLabel('Value source').selectOption('column');
    await settings.getByLabel('Value input column').selectOption({ label: 'Expected' });
  }
  await settings.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: new RegExp(`${name} revision`) })).toBeVisible();
}

async function run(page: Page, worlds: number, batch: number) {
  await home(page);
  await page.getByLabel('World count').fill(String(worlds));
  await page.getByLabel('Batch size').fill(String(batch));
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
}

async function checkCells(page: Page, expected: number[]) {
  await page.getByRole('button', { name: 'View table', exact: true }).click();
  await page.getByRole('button', { name: 'Preview world', exact: true }).click();
  await expect(preview(page)).toContainText('Completed run');
  await world(page).fill('129');
  await expect(preview(page).getByRole('status')).toHaveText('World 129 of 129 · Rows 1–12 of 12');
  const spreadsheet = preview(page).locator('revo-grid');
  const headers = await spreadsheet.evaluate(element =>
    (element as HTMLElementTagNameMap['revo-grid']).columns.map(column => column.name));
  const flat = headers.indexOf('Flat');
  const bound = headers.indexOf('Bound');
  expect(flat).toBeGreaterThanOrEqual(0);
  expect(bound).toBeGreaterThanOrEqual(0);
  for (let row = 0; row < expected.length; row++) {
    await spreadsheet.evaluate((element, index) =>
      (element as HTMLElementTagNameMap['revo-grid']).scrollToRow(index), row);
    await expect(cell(grid(page), flat, row)).toHaveText('2.5');
    await expect(cell(grid(page), bound, row)).toHaveText(String(expected[row]));
  }
  await preview(page).getByRole('button', { name: 'Return to table' }).click();
}

test('fixed generated columns render compact previews and replay across batch sizes', async ({ page }) => {
  await importRoster(page, 12);
  await authorFixed(page, 'Flat', false);
  await authorFixed(page, 'Bound', true);
  await run(page, 129, 128);
  const metrics = page.getByText(/^129 worlds ·/);
  // Twelve bound values and validity bytes, plus two twelve-row summaries.
  const peak = `peak column buffers ${12 * 9 + 2 * 12 * 8} bytes`;
  await expect(metrics).toContainText(peak);
  const expected = Array.from({ length: 12 }, (_, index) => index % 3 + 1);
  await checkCells(page, expected);
  await run(page, 129, 37);
  await expect(metrics).toContainText(peak);
  const metric = await metrics.textContent();
  await checkCells(page, expected);
  console.log(JSON.stringify({ metric, worlds: 129, batch: [128, 37], rows: expected.length }));
});

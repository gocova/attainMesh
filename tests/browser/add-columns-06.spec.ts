import { expect, test } from '@playwright/test';
import { addBlankColumn, cell, editCell, pasteCells } from './grid-helpers';

async function setup(page: import('@playwright/test').Page) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/'); await page.getByRole('button', { name: 'Open table workspace' }).click();
  await page.locator('#workspace-table-body').getByRole('button', { name: 'Import CSV' }).click();
  await page.getByLabel('Choose CSV').setInputFiles({ name: 'data.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,A,B,R\n001,10,2,0.5\n002,0,0,0\n003,,4,\n') });
  await page.getByLabel('Type for A').selectOption('money'); await page.getByLabel('Type for B').selectOption('money'); await page.getByLabel('Type for R').selectOption('ratio');
  await page.getByRole('button', { name: 'Import table' }).click();
  return page.locator('revo-grid');
}

test('typed blank columns use the header action and validate drafts', async ({ page }) => {
  const grid = await setup(page), path = page.getByRole('navigation', { name: 'Current path' });
  const add = grid.getByRole('button', { name: 'Add column', exact: true });
  await add.press('Enter');
  await expect(page.getByRole('button', { name: 'Blank column' })).toBeFocused();
  await page.keyboard.press('Enter');
  const form = page.getByRole('group', { name: 'Blank column' });
  await expect(form.getByLabel('New column name')).toBeFocused();
  await form.getByLabel('New column name').fill('A'); await expect(form.getByRole('status', { name: 'Column preview' })).toContainText('unique');
  await form.getByLabel('New column name').fill('Bad'); await form.getByLabel('New column type').selectOption('money'); await form.getByLabel('New column currency').fill('x');
  await expect(form.getByRole('status', { name: 'Column preview' })).toContainText('currency'); await form.getByRole('button', { name: 'Cancel column' }).click();
  await expect(add).toBeFocused();
  await expect(path.getByRole('button')).toHaveCount(1);
  const longName = 'A long text column name that would crowd the add-column control';
  await addBlankColumn(page, longName); await addBlankColumn(page, 'Ratio field', 'ratio'); await addBlankColumn(page, 'Boolean field', 'boolean'); await addBlankColumn(page, 'Money field', 'money', 'EUR');
  await expect(path.getByRole('button')).toHaveCount(5);
  const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export CSV' }).click();
  const output = Buffer.concat(await (await (await download).createReadStream()).toArray()).toString();
  expect(output).toContain(`"${longName}","Ratio field","Boolean field","Money field"`);
  expect(output).toContain('"001",10,2,0.5,,,,');
});

test('calculated column previews, rejects mixed paste and revises as a sibling', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const grid = await setup(page), path = page.getByRole('navigation', { name: 'Current path' });
  await grid.getByRole('button', { name: 'Add column', exact: true }).click(); await page.getByRole('button', { name: 'Calculated column' }).click();
  const form = page.getByRole('group', { name: 'Calculated column' });
  await form.getByLabel('New column name').fill('Result');
  await form.getByLabel('Left input').selectOption({ label: 'A' }); await form.getByLabel('Right input').selectOption({ label: 'B' });
  await expect(form.getByRole('status', { name: 'Column preview' })).toContainText('money (USD): 12, 0, null');
  await form.getByLabel('Operation').selectOption('subtract'); await expect(form.getByRole('status', { name: 'Column preview' })).toContainText('money (USD): 8, 0, null');
  await form.getByLabel('Right input').selectOption({ label: 'R' }); await form.getByLabel('Operation').selectOption('multiply'); await expect(form.getByRole('status', { name: 'Column preview' })).toContainText('money (USD): 5, 0, null');
  await form.getByLabel('Right input').selectOption({ label: 'B' }); await form.getByLabel('Operation').selectOption('divide');
  await expect(form.getByRole('status', { name: 'Column preview' })).toContainText('ratio: 5, null, null');
  await expect(form.getByRole('status', { name: 'Column preview' })).toContainText('zero denominator');
  await form.getByRole('button', { name: 'Add column', exact: true }).click();
  await expect(path.getByRole('button', { name: 'Edit: calculate-column' })).toHaveAttribute('aria-current', 'step');
  await expect(cell(grid, 4, 0)).toHaveText('5');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const csv = Buffer.concat(await (await (await download).createReadStream()).toArray()).toString();
  expect(csv).toBe('"ID","A","B","R","Result"\r\n"001",10,2,0.5,5\r\n"002",0,0,0,\r\n"003",,4,,\r\n');
  await cell(grid, 4, 0).click(); await page.keyboard.press('F2'); await expect(grid.locator('revogr-edit')).toHaveCount(0);
  await pasteCells(page, grid, 3, 0, '1\t2');
  await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('read-only');
  await expect(cell(grid, 3, 0)).toHaveText('0.5'); await expect(cell(grid, 4, 0)).toHaveText('5');
  await grid.getByRole('button', { name: 'Actions Result' }).click(); await page.getByRole('button', { name: 'Move left' }).click();
  await pasteCells(page, grid, 3, 0, '2'); await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('read-only');
  await grid.getByRole('button', { name: 'Actions A' }).click(); await page.getByRole('button', { name: 'Filter column' }).click();
  const filter = page.getByRole('group', { name: 'Filter condition' }); await filter.getByLabel('Comparison').selectOption('gte'); await filter.getByLabel('Value').fill('0'); await filter.getByRole('button', { name: 'Apply filter' }).click();
  await pasteCells(page, grid, 3, 0, '2'); await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('read-only');
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Edit: calculate-column revision/ }).first().click();
  await page.getByRole('button', { name: 'Edit selected calculation' }).click(); await form.getByLabel('Operation').selectOption('add');
  await expect(form.getByRole('status', { name: 'Column preview' })).toContainText('money (USD): 12, 0, null');
  await form.getByRole('button', { name: 'Add column', exact: true }).click();
  await expect(cell(grid, 4, 0)).toHaveText('12');
  const nodes = page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Edit: calculate-column revision/ });
  await expect(nodes).toHaveCount(2); await nodes.first().click(); await expect(cell(grid, 4, 0)).toHaveText('5');
  await editCell(grid, 1, 0, '20'); await expect(cell(grid, 4, 0)).toHaveText('10');
});

test('validates all rows while limiting displayed preview', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: 'Open table workspace' }).click();
  await page.locator('#workspace-table-body').getByRole('button', { name: 'Import CSV' }).click();
  await page.getByLabel('Choose CSV').setInputFiles({ name: 'large-value.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,A,R\n001,1,2\n002,1,2\n003,1,2\n004,1,2\n005,1,2\n006,1e308,2\n') });
  await page.getByLabel('Type for A').selectOption('money'); await page.getByLabel('Type for R').selectOption('ratio'); await page.getByRole('button', { name: 'Import table' }).click();
  await page.locator('revo-grid').getByRole('button', { name: 'Add column', exact: true }).click(); await page.getByRole('button', { name: 'Calculated column' }).click();
  const form = page.getByRole('group', { name: 'Calculated column' });
  await form.getByLabel('New column name').fill('Overflow'); await form.getByLabel('Left input').selectOption({ label: 'A' }); await form.getByLabel('Right input').selectOption({ label: 'R' }); await form.getByLabel('Operation').selectOption('multiply');
  await expect(form.getByRole('status', { name: 'Column preview' })).toContainText('non-finite');
  await expect(form.getByRole('button', { name: 'Add column', exact: true })).toBeDisabled();
  await form.getByLabel('Operation').selectOption('divide');
  await expect(form.getByRole('status', { name: 'Column preview' })).toContainText('0.5, 0.5, 0.5, 0.5, 0.5');
  await form.getByRole('button', { name: 'Cancel column' }).click();
  await expect(page.getByRole('navigation', { name: 'Current path' }).getByRole('button')).toHaveCount(1);
});

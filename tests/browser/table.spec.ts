import { expect, test } from '@playwright/test';
import { addBlankColumn, cell, editCell, pasteCells } from './grid-helpers';

test('import, edit, validate and round-trip a mapped roster', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const origins = new Set<string>(); page.on('request', request => { const url = new URL(request.url()); if (url.protocol === 'http:' || url.protocol === 'https:') origins.add(url.origin); });
  await page.goto('/'); await page.getByRole('button', { name: 'Open table workspace' }).click();
  await page.locator('#workspace-table-body').getByRole('button', { name: 'Import CSV' }).click();
  const file = page.getByLabel('Choose CSV');
  await file.setInputFiles({ name: 'roster.csv', mimeType: 'text/csv', buffer: Buffer.from('Quota,ID,Note\n0,001,alpha\n7,002,beta\n') });
  await page.getByLabel('Key ID').check(); await page.getByLabel('Type for Quota').selectOption('money'); await page.getByLabel('Currency for Quota').fill('EUR'); await page.getByRole('button', { name: 'Import table' }).click();
  const table = page.getByRole('region', { name: 'roster', exact: true }), grid = table.locator('revo-grid');
  await expect(cell(grid, 1, 0)).toHaveText('001'); await expect(cell(grid, 0, 0)).toHaveText('0');
  await page.getByRole('link', { name: /attainMesh/ }).click(); await expect(page.getByText(/Table: roster · key ID · Quota \(money, EUR\)/)).toBeVisible();
  page.once('dialog', dialog => dialog.dismiss()); await page.getByRole('button', { name: 'Load synthetic sample' }).click(); await expect(page.getByText(/Table: roster · key ID/)).toBeVisible();
  await page.getByRole('button', { name: 'View table' }).click();
  await pasteCells(page, grid, 0, 0, '10\t001\t"line one\nline two"\n20\t002\t""');
  await expect(cell(grid, 0, 0)).toHaveText('10'); await expect(cell(grid, 0, 1)).toHaveText('20'); await expect(cell(grid, 2, 0)).toHaveText('line one\nline two');
  await pasteCells(page, grid, 0, 0, '30\nbad'); await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('Expected a finite money'); await expect(cell(grid, 0, 0)).toHaveText('10');
  await editCell(grid, 1, 1, '001'); await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('Duplicate keys'); await expect(cell(grid, 1, 1)).toHaveText('002');
  await editCell(grid, 0, 0, '+005'); await expect(cell(grid, 0, 0)).toHaveText('5');
  await table.getByRole('button', { name: '+ New row' }).click(); await table.getByLabel('New row ID').fill('003'); await table.getByRole('button', { name: 'Save row' }).click(); await expect(cell(grid, 1, 2)).toHaveText('003');
  await addBlankColumn(page, 'Extra');
  await grid.getByRole('button', { name: 'Actions Extra' }).click(); await table.getByLabel('Rename Extra').fill('Flag'); await table.getByLabel('Rename Extra').press('Tab'); await grid.getByRole('button', { name: 'Actions Flag' }).click(); await table.getByLabel('Change type Flag').selectOption('boolean');
  await editCell(grid, 3, 0, 'true'); await expect(cell(grid, 3, 0)).toHaveText('true');
  await grid.getByRole('button', { name: 'Remove row 003' }).click(); await expect(cell(grid, 1, 2)).toHaveCount(0);
  const downloading = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export CSV' }).click(); const data = Buffer.concat(await (await (await downloading).createReadStream()).toArray());
  expect(data.toString()).toBe('"Quota","ID","Note","Flag"\r\n5,"001","line one\nline two",true\r\n20,"002","",\r\n');
  await grid.getByRole('button', { name: 'Actions Flag' }).click(); await table.getByRole('button', { name: 'Remove column Flag' }).click(); await expect(grid.getByRole('columnheader', { name: 'Flag' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await file.setInputFiles({ name: 'roundtrip.csv', mimeType: 'text/csv', buffer: data }); await page.getByLabel('Key ID').check(); await page.getByLabel('Type for Quota').selectOption('money'); await page.getByLabel('Currency for Quota').fill('EUR'); await page.getByLabel('Type for Flag').selectOption('boolean'); await page.getByRole('button', { name: 'Import table' }).click();
  const roundtrip = page.getByRole('region', { name: 'roundtrip' }), copy = roundtrip.locator('revo-grid');
  await expect(cell(copy, 1, 0)).toHaveText('001'); await expect(cell(copy, 0, 1)).toHaveText('20'); await expect(cell(copy, 2, 0)).toHaveText('line one\nline two'); await expect(cell(copy, 3, 0)).toHaveText('true');
  await copy.getByRole('button', { name: 'Actions Quota' }).click(); await expect(roundtrip.getByLabel('Change type Quota')).toHaveValue('money'); await expect(roundtrip.getByText('EUR')).toBeVisible(); await copy.getByRole('button', { name: 'Actions Flag' }).click(); await expect(roundtrip.getByLabel('Change type Flag')).toHaveValue('boolean');
  expect([...origins]).toEqual([new URL(baseURL!).origin]);
});

test('rejects duplicate keys and invalid mapped conversions before import', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: 'Open table workspace' }).click(); await page.locator('#workspace-table-body').getByRole('button', { name: 'Import CSV' }).click(); const file = page.getByLabel('Choose CSV');
  await file.setInputFiles({ name: 'duplicate.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,Quota\n001,1\n001,2\n') }); await page.getByLabel('Type for Quota').selectOption('money'); await page.getByRole('button', { name: 'Import table' }).click(); await expect(page.getByRole('dialog').getByText(/Duplicate keys/)).toBeVisible();
  await file.setInputFiles({ name: 'invalid.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,Quota\n001,invalid\n') }); await page.getByLabel('Type for Quota').selectOption('money'); await page.getByRole('button', { name: 'Import table' }).click(); await expect(page.getByRole('dialog').getByText(/Expected a finite money/)).toBeVisible(); await expect(page.locator('revo-grid')).toHaveCount(0);
});

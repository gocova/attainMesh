import { expect, test } from '@playwright/test';
import { cell, selectOptionContaining } from './grid-helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
});

test('resize warns before removing data and Cancel discards the staged size', async ({ page }) => {
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const grid = page.locator('revo-grid');
  const add = page.getByRole('button', { name: 'Add resize table' });
  await add.click();
  await expect(inspector).toContainText('Current size: 2 rows × 2 columns');
  await inspector.getByLabel('Rows', { exact: true }).fill('1');
  await expect(inspector.getByRole('alert')).toContainText('removes 1 row');
  await expect(inspector.getByRole('alert')).toContainText('contains data');
  await expect(cell(grid, 1, 1)).toHaveText('750');
  await inspector.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(cell(grid, 1, 1)).toHaveText('750');
  await add.click();
  await inspector.getByLabel('Columns', { exact: true }).fill('0');
  await expect(inspector.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await inspector.getByLabel('Columns', { exact: true }).fill('3');
  await inspector.getByLabel('Rows', { exact: true }).fill('1');
  await inspector.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(grid.getByRole('button', { name: 'Sort Column 3', exact: true })).toBeVisible();
  await expect(cell(grid, 1, 0)).toHaveText('500');
  await expect(cell(grid, 1, 1)).toHaveCount(0);
  await inspector.getByRole('button', { name: 'Edit settings' }).click();
  await expect(inspector.getByLabel('Rows', { exact: true })).toHaveValue('1');
  await inspector.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(inspector.getByRole('button', { name: 'Edit settings' })).toBeVisible();
  await add.click();
  await inspector.getByLabel('Rows', { exact: true }).fill('2');
  await inspector.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid, 0, 0)).toHaveText('001');
  await expect(cell(grid, 0, 1)).toHaveText('');
});

test('a new sort with the same input and settings creates a sibling', async ({ page }) => {
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const add = page.getByRole('button', { name: 'Add sort rows' });
  const sorts = page.getByRole('region', { name: 'Node editor' })
    .getByRole('button', { name: /Edit: sort-rows revision/ });
  for (let count = 1; count <= 2; count++) {
    await add.click();
    await selectOptionContaining(inspector.getByRole('combobox', { name: 'Input A', exact: true }), 'Sample sources · Revision 1');
    await inspector.getByLabel('Sort key 1').selectOption({ label: 'Quota' });
    await inspector.getByRole('combobox', { name: 'Direction 1' }).selectOption('descending');
    await inspector.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(sorts).toHaveCount(count);
    await expect(cell(page.locator('revo-grid'), 1, 0)).toHaveText('750');
  }
});

test('join requires two inputs and previews composite matches, blank values and duplicate rows', async ({ page }) => {
  await page.getByRole('region', { name: 'Table editor' }).getByRole('button', { name: 'Import CSV' }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'notes.csv', mimeType: 'text/csv',
    buffer: Buffer.from('ID,Amount,Note\n001,500,alpha\n001,500,beta\n001,100,excluded\n'),
  });
  await page.getByLabel('Type for Amount').selectOption('money');
  await page.getByRole('button', { name: 'Import table' }).click();
  await page.getByLabel('Active table').selectOption({ label: 'Sample sources' });
  await page.getByRole('button', { name: 'Add join tables' }).click();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const apply = inspector.getByRole('button', { name: 'Apply', exact: true });
  await expect(apply).toBeDisabled();
  await selectOptionContaining(inspector.getByRole('combobox', { name: 'Table B', exact: true }), 'notes · Revision 1');
  await inspector.getByRole('combobox', { name: 'Column A 1', exact: true }).selectOption({ label: 'Source ID' });
  await inspector.getByRole('combobox', { name: 'Column B 1', exact: true }).selectOption({ label: 'ID' });
  await inspector.getByRole('button', { name: 'Add match rule' }).click();
  await expect(apply).toBeDisabled();
  await inspector.getByRole('combobox', { name: 'Column A 2', exact: true }).selectOption({ label: 'Quota' });
  await inspector.getByRole('combobox', { name: 'Column B 2', exact: true }).selectOption({ label: 'Amount' });
  await inspector.getByRole('checkbox', { name: 'Note', exact: true }).check();
  const preview = inspector.getByRole('region', { name: 'Join preview' });
  await expect(preview.getByRole('status')).toContainText('3 output rows · 3 columns');
  await expect(preview.getByRole('status')).toContainText('1 unmatched row');
  await expect(preview.getByRole('alert')).toContainText('1 extra row');
  await expect(preview.getByRole('cell', { name: 'beta' })).toBeVisible();
  await expect(preview.getByRole('cell', { name: 'excluded' })).toHaveCount(0);
  await expect(page.locator('revo-grid').getByRole('button', { name: 'Sort Note', exact: true })).toHaveCount(0);
  await apply.click();
  const grid = page.locator('revo-grid');
  await expect(cell(grid, 2, 0)).toHaveText('alpha');
  await expect(cell(grid, 2, 1)).toHaveText('beta');
  await expect(cell(grid, 2, 2)).toHaveText('');
  const joins = page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Join Tables revision/ });
  await expect(joins).toContainText(/Table B: #\d+ · notes/);
  await inspector.getByRole('button', { name: 'Edit settings' }).click();
  await apply.click();
  await expect(joins).toHaveCount(1);
  await inspector.getByRole('button', { name: 'Edit settings' }).click();
  await inspector.getByRole('checkbox', { name: 'Note', exact: true }).uncheck();
  await page.getByRole('button', { name: 'Rename table' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename table' });
  await rename.getByRole('textbox', { name: 'Table name' }).fill('Renamed sources');
  await rename.getByRole('button', { name: 'Save name' }).click();
  await apply.click();
  await expect(inspector.getByRole('alert').filter({ hasText: 'The join inputs changed; reopen the join editor.' })).toBeVisible();
  await expect(cell(grid, 2, 1)).toHaveText('beta');
  await inspector.getByRole('button', { name: 'Cancel', exact: true }).click();
  await inspector.getByRole('button', { name: 'Edit settings' }).click();
  await inspector.getByRole('checkbox', { name: 'Note', exact: true }).uncheck();
  await apply.click();
  await expect(joins).toHaveCount(1);
  await expect(grid.getByRole('button', { name: 'Sort Note', exact: true })).toHaveCount(0);
  await inspector.getByRole('button', { name: 'Edit settings' }).click();
  const tableA = inspector.getByRole('combobox', { name: 'Table A', exact: true });
  await tableA.locator('xpath=../..').getByRole('button', { name: 'Pick from graph' }).click();
  await expect(joins).toBeDisabled();
  const sourceNode = page.getByRole('region', { name: 'Node editor' })
    .getByRole('button', { name: /Source revision 1.*Renamed sources/ });
  await sourceNode.click();
  await expect(tableA).toBeFocused();
  await expect(inspector.getByRole('combobox', { name: 'Column A 1', exact: true })).toHaveValue('source-id');
  await expect(apply).toBeEnabled();
  await selectOptionContaining(inspector.getByRole('combobox', { name: 'Table B', exact: true }), 'Renamed sources · Revision 2');
  await inspector.getByRole('combobox', { name: 'Column B 1', exact: true }).selectOption({ label: 'Source ID' });
  await inspector.getByRole('combobox', { name: 'Column B 2', exact: true }).selectOption({ label: 'Quota' });
  await apply.click();
  await expect(inspector.getByRole('alert').filter({ hasText: 'cannot use its own output' })).toBeVisible();
  await expect(joins).toHaveCount(1);
  await inspector.getByRole('button', { name: 'Cancel', exact: true }).click();
  await inspector.getByRole('button', { name: 'Edit settings' }).click();
  await inspector.getByRole('checkbox', { name: 'Note', exact: true }).check();
  await inspector.getByRole('button', { name: 'Apply as branch', exact: true }).click();
  await expect(joins).toHaveCount(2);
  await expect(cell(grid, 2, 1)).toHaveText('beta');
});

test('join and resize keep generated group keys out of the Inspector and grid', async ({ page }) => {
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const grid = page.locator('revo-grid');
  await page.getByRole('button', { name: 'Add group by', exact: true }).click();
  await inspector.getByLabel('Source ID', { exact: true }).check();
  await inspector.getByRole('button', { name: 'Apply grouping' }).click();

  await page.getByRole('button', { name: 'Add join tables' }).click();
  await selectOptionContaining(inspector.getByRole('combobox', { name: 'Table B', exact: true }), 'Sample sources · Revision 2');
  for (const side of ['A', 'B']) {
    const column = inspector.getByRole('combobox', { name: `Column ${side} 1`, exact: true });
    await expect(column.getByRole('option', { name: 'Group key' })).toHaveCount(0);
    await column.selectOption({ label: 'Source ID' });
  }
  await expect(inspector.getByRole('checkbox', { name: 'Group key' })).toHaveCount(0);
  await inspector.getByRole('checkbox', { name: 'Count', exact: true }).check();
  const preview = inspector.getByRole('region', { name: 'Join preview' });
  await expect(preview.getByRole('status')).toContainText('2 output rows · 3 columns');
  await expect(preview.getByRole('columnheader', { name: 'Group key' })).toHaveCount(0);
  await inspector.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(grid.getByRole('button', { name: 'Sort Count (B)', exact: true })).toBeVisible();
  await expect(grid.getByRole('button', { name: 'Sort Group key' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Add resize table' }).click();
  await expect(inspector).toContainText('Current size: 2 rows × 3 columns');
  await expect(inspector.getByLabel('Columns', { exact: true })).toHaveValue('3');
  await inspector.getByLabel('Columns', { exact: true }).fill('2');
  await expect(inspector.getByRole('alert')).toContainText('removes 1 column');
  await inspector.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(inspector).toContainText('2 rows × 2 columns');
  await expect(grid.getByRole('button', { name: 'Sort Count', exact: true })).toBeVisible();
  await expect(grid.getByRole('button', { name: 'Sort Count (B)', exact: true })).toHaveCount(0);
  await expect(grid.getByRole('button', { name: 'Sort Group key' })).toHaveCount(0);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const csv = Buffer.concat(await (await (await downloaded).createReadStream()).toArray()).toString();
  expect(csv).toBe('"Source ID","Count"\r\n"001",1\r\n"002",1\r\n');
});

test('table and node names follow the same revisions into input selectors', async ({ page }) => {
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const table = page.getByRole('region', { name: 'Table editor' });
  const graph = page.getByRole('region', { name: 'Node editor' });
  const path = page.getByRole('navigation', { name: 'Current path' });
  await page.getByRole('button', { name: 'Add group by', exact: true }).click();
  await inspector.getByLabel('Source ID', { exact: true }).check();
  await inspector.getByRole('button', { name: 'Apply grouping' }).click();

  await table.getByRole('button', { name: 'Rename table' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Table name' }).fill('Sales roster');
  await dialog.getByRole('button', { name: 'Save name' }).click();
  await expect(table.getByRole('heading', { name: 'Sales roster' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand project tree' }).click();
  await expect(page.getByRole('complementary', { name: 'Project tree' }).getByRole('button', { name: 'Sales roster' })).toBeVisible();
  await page.getByRole('button', { name: 'Collapse project tree' }).click();

  await graph.getByRole('button', { name: 'Rename node' }).click();
  await dialog.getByRole('textbox', { name: 'Node name' }).fill('Counts by source');
  await dialog.getByRole('button', { name: 'Save name' }).click();
  await expect(graph.getByRole('button', { name: /Counts by source revision 2/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(path.getByRole('button', { name: 'Counts by source' })).toHaveAttribute('aria-current', 'step');
  await page.getByRole('button', { name: 'Add filter', exact: true }).click();
  const picker = inspector.getByRole('combobox', { name: 'Input revision', exact: true });
  await expect(picker.locator('option:checked')).toHaveText(/^#\d+ · Sales roster · Counts by source · Revision 2$/);
  await expect(picker.getByRole('option', { name: /^#\d+ · Sales roster · Revision 1$/, exact: true })).toHaveCount(1);
  await inspector.getByRole('button', { name: 'Cancel', exact: true }).click();
  await path.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(page.locator('revo-grid').getByRole('button', { name: 'Sort Source ID', exact: true })).toBeVisible();
  await expect(cell(page.locator('revo-grid'), 0, 0)).toHaveText('001');
});

import { expect, test } from '@playwright/test';
import { cell } from './grid-helpers';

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
  await inspector.getByRole('combobox', { name: 'Table B', exact: true }).selectOption({ label: 'notes · Revision 1' });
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
  await expect(joins).toContainText('Table B: notes');
  await inspector.getByRole('button', { name: 'Edit settings' }).click();
  await apply.click();
  await expect(joins).toHaveCount(1);
  await inspector.getByRole('button', { name: 'Edit settings' }).click();
  await inspector.getByRole('checkbox', { name: 'Note', exact: true }).uncheck();
  await apply.click();
  await expect(joins).toHaveCount(1);
  await expect(grid.getByRole('button', { name: 'Sort Note', exact: true })).toHaveCount(0);
  await inspector.getByRole('button', { name: 'Edit settings' }).click();
  await inspector.getByRole('combobox', { name: 'Table B', exact: true }).selectOption({ label: 'Sample sources · Revision 2' });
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

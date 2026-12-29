import { expect, test, type Page } from '@playwright/test';
import { cell, editCell, pasteCells } from './grid-helpers';

const sheet = (page: Page) => page.getByRole('region', { name: 'Project variables sheet' });
const grid = (page: Page) => sheet(page).getByRole('treegrid');
const openSheet = (page: Page) => page.getByRole('button', { name: 'Project variables', exact: true }).click();
const home = (page: Page) => page.getByRole('link', { name: /attainMesh/ }).click();

async function setup(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'Expand project tree' }).click();
}

async function add(page: Page, name: string, type: string, value: string) {
  const addButton = sheet(page).getByRole('button', { name: 'Add variable' });
  await addButton.click();
  const form = sheet(page).getByRole('form', { name: 'New variable' });
  await expect(form.getByLabel('Variable name')).toBeFocused();
  await form.getByLabel('Variable name').fill(name);
  await form.getByLabel('Variable type').selectOption(type);
  await form.getByLabel('Variable value').fill(value);
  await form.getByRole('button', { name: 'Save row' }).click();
  await expect(addButton).toBeFocused();
}

test('settings use the spreadsheet with atomic range validation and no dataflow changes', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setup(page);
  await page.getByRole('button', { name: 'View table' }).click();
  const path = page.getByRole('navigation', { name: 'Current path' });
  const nodes = page.getByRole('region', { name: 'Node editor' }).locator('.lineage-node');
  await expect(path.getByRole('button').first()).toBeVisible();
  await expect(nodes.first()).toBeVisible();
  const counts = [await path.getByRole('button').count(), await nodes.count()];
  expect(counts[0]).toBeGreaterThan(0);
  await openSheet(page);
  await add(page, 'Rate', 'percentage', '25%');
  await expect(grid(page).getByRole('columnheader').filter({ hasText: /variable_/ }))
    .toHaveText(['variable_name', 'variable_type', 'variable_value']);
  await expect(grid(page).getByRole('columnheader').filter({ hasText: /^(?!\s*$)/ })).toHaveCount(3);
  await expect(cell(grid(page), 2, 0)).toHaveText('0.25');
  await add(page, 'Flag', 'boolean', 'false');
  await add(page, 'Note', 'text', '');
  await pasteCells(page, grid(page), 0, 0, 'Renamed\tNumber\tbad');
  await expect(sheet(page).getByRole('alert')).toContainText('finite');
  await expect(cell(grid(page), 0, 0)).toHaveText('Rate');
  await pasteCells(page, grid(page), 0, 0, 'Renamed\tNumber\t0');
  await expect(cell(grid(page), 0, 0)).toHaveText('Renamed');
  await expect(cell(grid(page), 2, 0)).toHaveText('0');
  await editCell(grid(page), 0, 0, 'Flag');
  await expect(sheet(page).getByRole('alert')).toContainText('unique');
  await editCell(grid(page), 0, 0, '');
  await expect(sheet(page).getByRole('alert')).toContainText('required');
  await expect(cell(grid(page), 2, 1)).toHaveText('false');
  await expect(cell(grid(page), 2, 2)).toHaveText('');
  await grid(page).getByRole('button', { name: 'Row 3', exact: true }).click();
  await sheet(page).getByRole('button', { name: 'Delete rows', exact: true }).click();
  await expect(cell(grid(page), 2, 2)).toHaveCount(0);
  const addButton = sheet(page).getByRole('button', { name: 'Add variable' });
  const form = sheet(page).getByRole('form', { name: 'New variable' });
  await addButton.click();
  await cell(grid(page), 2, 1).click();
  await page.keyboard.press('Tab');
  await expect(form.getByLabel('Variable name')).toBeFocused();
  await form.getByRole('button', { name: 'Cancel new row' }).click();
  await expect(addButton).toBeFocused();
  await home(page);
  await page.getByRole('button', { name: 'Open workspace', exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(path.getByRole('button')).toHaveCount(counts[0]);
  await expect(nodes).toHaveCount(counts[1]);
  await page.getByRole('button', { name: 'Add join tables', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Table A', exact: true }).locator('option').filter({ hasText: 'Project variables' })).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Table B', exact: true }).locator('option').filter({ hasText: 'Project variables' })).toHaveCount(0);
});

test('existing draw uses stable variable bindings, warns before breaking them and replays captured values', async ({ page }) => {
  await setup(page);
  await openSheet(page);
  await add(page, 'Center assumption', 'number', '1');
  await add(page, 'Volatility', 'percentage', '0%');
  await home(page);
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const openGenerator = () => page.getByRole('button', { name: 'Edit starter generator' }).click();
  await openGenerator();
  await inspector.getByRole('combobox', { name: 'Center project variable', exact: true }).selectOption({ label: 'Center assumption' });
  await inspector.getByRole('combobox', { name: 'Standard deviation project variable', exact: true }).selectOption({ label: 'Volatility' });
  await inspector.getByRole('button', { name: 'Apply variable bindings' }).click();
  await page.getByLabel('World count').fill('4');
  await page.getByLabel('Batch size').fill('2');
  const run = () => page.getByRole('button', { name: 'Run simulation' }).click();
  const output = inspector.getByText(/Selected node sample-attainment:/);
  await run();
  await expect(output).toHaveText('Selected node sample-attainment: 1, 1');
  await openSheet(page);
  await editCell(grid(page), 0, 0, 'Renamed center');
  await editCell(grid(page), 2, 0, '2');
  await home(page);
  await openGenerator();
  await expect(inspector.getByRole('combobox', { name: 'Center project variable', exact: true }).locator('option:checked')).toHaveText('Renamed center');
  await expect(inspector.getByText('Previous run · replays captured settings')).toBeVisible();
  await inspector.getByLabel('World index').fill('1');
  await expect(inspector.getByText('From world replay')).toBeVisible();
  await expect(output).toHaveText('Selected node sample-attainment: 1, 1');
  await run();
  await expect(output).toHaveText('Selected node sample-attainment: 2, 2');
  await expect(inspector.getByText('Previous run · replays captured settings')).toHaveCount(0);

  await openSheet(page);
  await editCell(grid(page), 1, 0, 'Percentage');
  const warning = page.getByRole('dialog', { name: 'Affected node bindings' });
  await expect(warning).toContainText('Attainment generator · center');
  await expect(warning).toContainText('incompatible');
  await warning.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(cell(grid(page), 1, 0)).toHaveText('Number');
  await editCell(grid(page), 1, 0, 'Percentage');
  await warning.getByRole('button', { name: 'Apply settings change' }).click();
  await home(page);
  await openGenerator();
  await expect(inspector.getByRole('alert')).toContainText('center is missing or incompatible');
  await run();
  await expect(page.getByRole('main').getByText(/^Attainment generator: Project variable for center is missing or incompatible/)).toBeVisible();
  await expect(inspector.getByText('Previous run · replays captured settings')).toBeVisible();
  await expect(output).toHaveText('Selected node sample-attainment: 2, 2');

  await openSheet(page);
  await grid(page).getByRole('button', { name: 'Row 1', exact: true }).click();
  await sheet(page).getByRole('button', { name: 'Delete rows', exact: true }).click();
  await expect(warning).toContainText('unresolved');
  await warning.getByRole('button', { name: 'Apply settings change' }).click();
  await add(page, 'Renamed center', 'number', '3');
  await home(page);
  await openGenerator();
  const center = inspector.getByRole('combobox', { name: 'Center project variable', exact: true });
  await expect(center).toHaveValue('unresolved');
  await center.selectOption({ label: 'Renamed center' });
  await inspector.getByRole('button', { name: 'Apply variable bindings' }).click();
  await run();
  await expect(output).toHaveText('Selected node sample-attainment: 3, 3');
});

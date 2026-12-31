import { expect, test, type Page } from '@playwright/test';
import type {} from '@revolist/revogrid/loader';
import { cell, editCell } from './grid-helpers';

const grid = (page: Page) => page.getByRole('treegrid', { name: 'Materialized table' });
const form = (page: Page) => page.getByRole('form', { name: 'Generate column settings' });
const graph = (page: Page) => page.getByRole('region', { name: 'Node editor' });
const preview = (page: Page) => page.getByRole('region', { name: 'World table preview' });
const updates = (page: Page) => page.getByRole('status', { name: 'Table updates' });

async function importRoster(page: Page, rows: number) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'roster.csv', mimeType: 'text/csv',
    buffer: Buffer.from(['Employee,Expected', ...Array.from({ length: rows }, (_, index) =>
      `E${index},${index === 0 ? '0.8' : index === 1 ? '1.2' : '1'}`)].join('\n')),
  });
  await page.getByLabel('Type for Expected').selectOption('ratio');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
}

async function addUniform(page: Page, name: string, lower = '0.25', upper = '0.75', fromMenu = true) {
  if (fromMenu) {
    await page.getByRole('button', { name: 'Add column', exact: true }).click();
    await page.getByRole('button', { name: 'Generate column', exact: true }).click();
  } else {
    await page.getByRole('button', { name: 'Add generate column', exact: true }).click();
  }
  const settings = form(page);
  await settings.getByLabel('Output column name').fill(name);
  await settings.getByLabel('Distribution', { exact: true }).selectOption('uniform');
  await settings.getByLabel('Lower bound', { exact: true }).fill(lower);
  await settings.getByLabel('Upper bound', { exact: true }).fill(upper);
  await settings.getByRole('button', { name: 'Apply' }).click();
  await expect(settings.getByRole('button', { name: 'Generate new draw' })).toBeVisible();
  await expect(settings.getByRole('status')).toHaveText('Active draw 0');
}

async function columnValues(page: Page, column: number, rows: number) {
  const values: string[] = [];
  for (let row = 0; row < rows; row++) values.push((await cell(grid(page), column, row).textContent())?.trim() ?? '');
  return values;
}

test('generator Apply shows an active draw in the regular table and redraws only the selected generator', async ({ page }) => {
  await importRoster(page, 3);
  await addUniform(page, 'Draw A', '0.25', '0.75', true);
  await expect(preview(page)).toHaveCount(0);
  const a0 = await columnValues(page, 2, 3);
  expect(a0.every(value => /^\d/.test(value))).toBe(true);
  expect(new Set(a0).size).toBeGreaterThan(1);

  // Generated cells stay read-only while ordinary cells remain editable.
  await cell(grid(page), 2, 0).click();
  await page.keyboard.press('F2');
  await expect(updates(page)).toHaveText('Generated columns are read-only.');
  await editCell(grid(page), 1, 0, '0.9');
  await expect(cell(grid(page), 1, 0)).toHaveText('0.9');
  expect(await columnValues(page, 2, 3)).toEqual(a0);

  const batch = page.getByRole('group', { name: 'Edit cells batch' });
  await page.getByRole('group', { name: 'Table actions' }).getByRole('button', { name: 'Edit cells', exact: true }).click();
  await editCell(grid(page), 1, 0, '0.85');
  await batch.getByRole('button', { name: 'Apply', exact: true }).click();
  await graph(page).getByRole('button', { name: /^Edit cells revision/ }).click();
  await page.getByRole('button', { name: 'Edit batch', exact: true }).click();
  await expect(batch).toBeVisible();
  await editCell(grid(page), 1, 0, '0.95');
  await expect(cell(grid(page), 1, 0)).toHaveText('0.95');
  expect(await columnValues(page, 2, 3)).toEqual(a0);
  await batch.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(cell(grid(page), 1, 0)).toHaveText('0.85');

  // A second independent generator uses the other authoring entry point.
  await addUniform(page, 'Draw B', '0.25', '0.75', false);
  const b0 = await columnValues(page, 3, 3);
  const a1 = await columnValues(page, 2, 3);
  expect(b0.every(value => /^\d/.test(value))).toBe(true);

  // A downstream fixed generator consumes Draw A and follows it on redraw.
  await page.getByRole('button', { name: 'Add generate column', exact: true }).click();
  const settings = form(page);
  await settings.getByLabel('Output column name').fill('Follow A');
  await settings.getByLabel('Distribution', { exact: true }).selectOption('fixed');
  await settings.getByLabel('Value', { exact: true }).fill('0');
  await settings.getByLabel('Value source').selectOption('column');
  await settings.getByLabel('Value input column').selectOption({ label: 'Draw A' });
  await settings.getByRole('button', { name: 'Apply' }).click();
  await expect(cell(grid(page), 4, 0)).toHaveText(a1[0]);

  // Selecting a committed generator opens its Inspector with the scoped redraw action and its draw.
  await graph(page).getByRole('button', { name: /Draw A revision/ }).click();
  await expect(form(page).getByRole('button', { name: 'Generate new draw' })).toBeVisible();
  expect(await columnValues(page, 2, 3)).toEqual(a1);
  await form(page).getByRole('button', { name: 'Generate new draw' }).click();
  await expect.poll(async () => (await columnValues(page, 2, 3)).join(',')).not.toBe(a1.join(','));
  const a2 = await columnValues(page, 2, 3);

  // Viewing the current head recomputes the dependent generator while preserving the independent draw.
  await graph(page).getByRole('button', { name: /Follow A revision/ }).click();
  await expect.poll(async () => (await columnValues(page, 4, 3)).join(',')).toBe(a2.join(','));
  expect(await columnValues(page, 2, 3)).toEqual(a2);
  expect(await columnValues(page, 3, 3)).toEqual(b0);

  // A cancelled edit leaves the displayed active draw alone.
  await graph(page).getByRole('button', { name: /Draw A revision/ }).click();
  await form(page).getByLabel('Upper bound', { exact: true }).fill('0.9');
  await form(page).getByRole('button', { name: 'Cancel' }).click();
  expect(await columnValues(page, 2, 3)).toEqual(a2);
  await graph(page).getByRole('button', { name: /Follow A revision/ }).click();

  // Captured run replay remains pinned to the run's original world after another authoring redraw.
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.getByLabel('World count').fill('4');
  await page.getByLabel('Batch size').fill('2');
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  await page.getByRole('button', { name: 'Inspect simulation world' }).click();
  const replay = page.getByRole('region', { name: 'World replay' });
  const output = replay.getByText(/^Selected node /);
  await expect(replay.getByText('From completed batch')).toBeVisible();
  const completedValues = await output.textContent();
  await page.getByRole('button', { name: 'View table', exact: true }).click();
  await graph(page).getByRole('button', { name: /Draw A revision/ }).click();
  await form(page).getByRole('button', { name: 'Generate new draw' }).click();
  await expect.poll(async () => (await columnValues(page, 2, 3)).join(',')).not.toBe(a2.join(','));
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.getByRole('button', { name: 'Inspect simulation world' }).click();
  await expect(replay.getByText('From completed batch')).toBeVisible();
  await replay.getByRole('button', { name: 'Replay world' }).click();
  await expect(replay.getByText('From world replay')).toBeVisible();
  await expect(output).toHaveText(completedValues!);
});

test('editing a generator definition refreshes its active draw while failed and cancelled edits leave it alone', async ({ page }) => {
  await importRoster(page, 3);
  await addUniform(page, 'Draw', '0.25', '0.75', true);
  const initial = await columnValues(page, 2, 3);

  await graph(page).getByRole('button', { name: /Draw revision/ }).click();
  const settings = form(page);
  await settings.getByLabel('Upper bound', { exact: true }).fill('0.9');
  await settings.getByRole('button', { name: 'Apply' }).click();
  await expect.poll(async () => (await columnValues(page, 2, 3)).join(',')).not.toBe(initial.join(','));
  const edited = await columnValues(page, 2, 3);

  await settings.getByLabel('Lower bound', { exact: true }).fill('0.95');
  await settings.getByLabel('Upper bound', { exact: true }).fill('0.5');
  await settings.getByRole('button', { name: 'Apply' }).click();
  await expect(settings.getByRole('alert')).toContainText('Bounds must be increasing');
  expect(await columnValues(page, 2, 3)).toEqual(edited);

  await settings.getByLabel('Lower bound', { exact: true }).fill('0.1');
  await settings.getByLabel('Upper bound', { exact: true }).fill('0.9');
  await settings.getByRole('button', { name: 'Cancel' }).click();
  expect(await columnValues(page, 2, 3)).toEqual(edited);
});

test('an empty generated table initializes its active draw without rows or errors', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.from('Employee,Expected\n'),
  });
  await page.getByLabel('Type for Expected').selectOption('ratio');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Generate column', exact: true }).click();
  await form(page).getByLabel('Output column name').fill('Empty draw');
  await form(page).getByRole('button', { name: 'Apply' }).click();
  await expect(form(page).getByRole('button', { name: 'Generate new draw' })).toBeVisible();
  await expect(grid(page).getByRole('gridcell')).toHaveCount(0);
  await expect(grid(page).getByRole('columnheader', { name: /Empty draw/ })).toBeVisible();
  await expect(form(page).getByRole('alert')).toHaveCount(0);
});

test('redrawing keeps the virtualized row and local sort in view', async ({ page }) => {
  await importRoster(page, 140);
  await addUniform(page, 'Draw');
  await grid(page).getByRole('button', { name: 'Sort Employee', exact: true }).click();
  await grid(page).getByRole('button', { name: 'Sort Employee', exact: true }).click();
  await grid(page).evaluate(element => (element as HTMLElementTagNameMap['revo-grid']).scrollToRow(100));
  const employee = cell(grid(page), 0, 100), draw = cell(grid(page), 2, 100);
  await expect(employee).toBeInViewport();
  const employeeId = await employee.textContent(), initial = await draw.textContent();
  expect(initial).toMatch(/^\d/);

  await form(page).getByRole('button', { name: 'Generate new draw' }).click();
  await expect(form(page).getByRole('status')).toHaveText('Active draw 1');
  await expect(employee).toBeInViewport();
  await expect(employee).toHaveText(employeeId!);
  await expect(draw).toHaveText(/^\d/);
  await expect(draw).not.toHaveText(initial!);
});

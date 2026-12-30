import { expect, test } from '@playwright/test';
import { addBlankColumn, cell, editCell, pasteCells } from './grid-helpers';

test('table and graph share revisions, support branching and preserve navigation state', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/'); await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
  const grid = page.locator('revo-grid');
  const path = page.getByRole('navigation', { name: 'Current path' });
  const editor = page.getByRole('region', { name: 'Node editor' });
  const historicalPreview = page.getByText('Historical preview. Current results use the latest committed revision.');
  const addColumn = editor.getByRole('button', { name: /Edit: add-column/ });
  await pasteCells(page, grid, 1, 0, '10\n20');
  await expect(cell(grid, 1, 1)).toHaveText('20');
  await addBlankColumn(page, 'Notes');
  await expect(grid.getByRole('columnheader', { name: 'Notes' })).toHaveCount(1);
  await expect(editor.getByRole('button', { name: /Edit: range/ })).toHaveCount(1);
  await expect(addColumn).toHaveCount(1);
  await path.getByRole('button', { name: 'Edit: range' }).click();
  await expect(grid.getByRole('columnheader', { name: 'Notes' })).toHaveCount(0);
  await expect(cell(grid, 1, 0)).toHaveText('10');
  await expect(historicalPreview).toBeVisible();
  await addColumn.click();
  await expect(grid.getByRole('columnheader', { name: 'Notes' })).toHaveCount(1);
  await expect(historicalPreview).toBeHidden();
  await editor.getByRole('button', { name: /^Source revision/ }).click();
  await expect(cell(grid, 1, 0)).toHaveText('500');
  await editCell(grid, 1, 0, 'bad');
  await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('Expected a finite money');
  await expect(cell(grid, 1, 0)).toHaveText('500');
  await expect(editor.getByRole('button', { name: /Edit: range/ })).toHaveCount(1);
  await editCell(grid, 1, 0, '33');
  await expect(editor.getByRole('button', { name: /Edit: range/ })).toHaveCount(2);
  await expect(cell(grid, 1, 0)).toHaveText('33');
  await path.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(cell(grid, 1, 0)).toHaveText('500');
  await addColumn.click();
  await expect(cell(grid, 1, 0)).toHaveText('10');
  await expect(grid.getByRole('columnheader', { name: 'Notes' })).toHaveCount(1);
});

test('dragging nodes and panning the canvas preserve revision selection', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
  await editCell(page.locator('revo-grid'), 1, 0, '33');
  await page.getByRole('button', { name: 'Maximize node editor' }).click();
  const editor = page.getByRole('region', { name: 'Node editor' });
  const canvas = editor.locator('.node-viewport');
  const source = editor.getByRole('button', { name: /^Source revision/ });
  const revision = editor.getByRole('button', { name: /^Edit: range revision/ });
  const edge = canvas.locator('path');
  const initialPath = await edge.getAttribute('d');
  const initialSource = (await source.boundingBox())!;

  async function drag(x: number, y: number, dx: number, dy: number) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
  }

  await drag(initialSource.x + 30, initialSource.y + 20, 70, 55);
  const moved = (await source.boundingBox())!;
  expect(moved.x - initialSource.x).toBe(70);
  expect(moved.y - initialSource.y).toBe(55);
  await expect(edge).not.toHaveAttribute('d', initialPath!);
  await expect(revision).toHaveAttribute('aria-pressed', 'true');
  await expect(source).toHaveAttribute('aria-pressed', 'false');

  const program = canvas.locator('.program-nodes button').first();
  const programStart = (await program.boundingBox())!;
  await drag(programStart.x + 30, programStart.y + 20, 35, 25);
  expect((await program.boundingBox())!.x - programStart.x).toBe(35);
  await expect(revision).toHaveAttribute('aria-pressed', 'true');

  const bounds = (await canvas.boundingBox())!;
  const revisionBeforePan = (await revision.boundingBox())!;
  const movedPath = await edge.getAttribute('d');
  await drag(bounds.x + 400, bounds.y + 300, -45, 25);
  expect((await source.boundingBox())!.x - moved.x).toBe(-45);
  expect((await revision.boundingBox())!.y - revisionBeforePan.y).toBe(25);
  await expect(edge).toHaveAttribute('d', movedPath!);

  await editor.getByRole('button', { name: 'Reset layout' }).click();
  await expect(edge).toHaveAttribute('d', initialPath!);
  expect(await source.boundingBox()).toEqual(initialSource);
  await source.click();
  await expect(source).toHaveAttribute('aria-pressed', 'true');
  await expect(cell(page.locator('revo-grid'), 1, 0)).toHaveText('500');
});

test('Edit cells stages changes, validates them together, and reopens as a branch', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
  const grid = page.locator('revo-grid');
  const toolbar = page.getByRole('group', { name: 'Table actions' });
  const batch = page.getByRole('group', { name: 'Edit cells batch' });
  const nodes = page.getByRole('region', { name: 'Node editor' });
  const batchNodes = nodes.getByRole('button', { name: /^Edit cells revision/ });
  const inspector = page.getByRole('complementary', { name: 'Inspector' });

  await toolbar.getByRole('button', { name: 'Edit cells', exact: true }).click();
  await editCell(grid, 1, 0, 'bad');
  await editCell(grid, 0, 1, '003');
  await expect(batch.getByRole('status')).toHaveText('2 cell edits');
  await expect(cell(grid, 0, 1)).toHaveClass(/grid-cell-staged/);
  await expect(batchNodes).toHaveCount(0);
  await expect(batch.getByRole('button', { name: 'Apply' })).toHaveCSS('background-color', 'rgb(217, 243, 231)');
  await expect(batch.getByRole('button', { name: 'Cancel' })).toHaveCSS('background-color', 'rgb(253, 233, 233)');
  await batch.getByRole('button', { name: 'Apply' }).click();
  await expect(batch.getByRole('alert')).toContainText('Expected a finite money');
  await expect(cell(grid, 1, 0)).toHaveAttribute('aria-invalid', 'true');
  await editCell(grid, 1, 0, '125');
  await batch.getByRole('button', { name: 'Apply' }).click();
  await expect(batchNodes).toHaveCount(1);
  await expect(cell(grid, 1, 0)).toHaveText('125');
  await expect(cell(grid, 0, 1)).toHaveText('003');

  await addBlankColumn(page, 'Notes');
  await batchNodes.click();
  await inspector.getByRole('button', { name: 'Edit batch' }).click();
  await expect(cell(grid, 1, 0)).toHaveClass(/grid-cell-staged/);
  await editCell(grid, 0, 1, '002');
  await expect(batch.getByRole('status')).toHaveText('1 cell edit');
  await nodes.getByRole('button', { name: /^Source revision/ }).click();
  await page.getByRole('dialog', { name: 'Unapplied cell edits' }).getByRole('button', { name: 'Stay' }).click();
  await batch.getByRole('button', { name: 'Apply as new branch' }).click();
  await expect(batchNodes).toHaveCount(2);
  await expect(cell(grid, 0, 1)).toHaveText('002');
  await nodes.getByRole('button', { name: /^Edit: add-column revision/ }).click();
  await expect(cell(grid, 0, 1)).toHaveText('003');
  await expect(grid.getByRole('columnheader', { name: 'Notes' })).toBeVisible();

  await toolbar.getByRole('button', { name: 'Edit cells', exact: true }).click();
  await grid.getByRole('button', { name: 'Sort Quota' }).click();
  await grid.getByRole('button', { name: 'Sort Quota' }).click();
  await pasteCells(page, grid, 1, 0, '900\n200');
  await expect(batch.getByRole('status')).toHaveText('2 cell edits');
  await batch.getByRole('button', { name: 'Cancel' }).click();
  await expect(batch).toHaveCount(0);
  await expect(batchNodes).toHaveCount(2);
  await expect(cell(grid, 1, 0)).toHaveText('750');
});

test('staging and applying a sparse edit preserve the grid source', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  const csv = ['Employee,Amount', ...Array.from({ length: 1100 }, (_, index) => `ID${index},${index}`)].join('\n');
  await page.getByLabel('Choose CSV').setInputFiles({ name: 'roster.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByLabel('Type for Amount').selectOption('ratio');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();

  const grid = page.locator('revo-grid');
  const batch = page.getByRole('group', { name: 'Edit cells batch' });
  const start = page.getByRole('group', { name: 'Table actions' }).getByRole('button', { name: 'Edit cells', exact: true });
  await expect(cell(grid, 1, 0)).toHaveText('0');
  const source = await grid.evaluateHandle(node => (node as HTMLElementTagNameMap['revo-grid']).source);
  const sameSource = () => grid.evaluate((node, initial) => (node as HTMLElementTagNameMap['revo-grid']).source === initial, source);

  await start.click();
  await editCell(grid, 1, 0, '125');
  await expect(cell(grid, 1, 0)).toHaveText('125');
  await expect(cell(grid, 1, 0)).toHaveClass(/grid-cell-staged/);
  expect(await sameSource()).toBe(true);
  await batch.getByRole('button', { name: 'Cancel' }).click();
  await expect(cell(grid, 1, 0)).toHaveText('0');

  await start.click();
  await editCell(grid, 1, 0, '125');
  await batch.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(batch).toHaveCount(0);
  await expect(cell(grid, 1, 0)).toHaveText('125');
  await expect(cell(grid, 1, 0)).not.toHaveClass(/grid-cell-staged/);
  await expect(cell(grid, 1, 1)).toHaveText('1');
  expect(await sameSource()).toBe(true);
  await source.dispose();
});

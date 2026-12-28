import { expect, test } from '@playwright/test';
import { addBlankColumn, cell, editCell, pasteCells } from './grid-helpers';

test('table and graph share revisions, support branching and preserve navigation state', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/'); await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
  const grid = page.locator('revo-grid');
  await pasteCells(page, grid, 1, 0, '10\n20');
  await expect(cell(grid, 1, 1)).toHaveText('20');
  await addBlankColumn(page, 'Notes');
  await page.getByRole('button', { name: 'Undo revision' }).click(); await expect(grid.getByRole('columnheader', { name: 'Notes' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo revision' }).click(); await expect(grid.getByRole('columnheader', { name: 'Notes' })).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Edit: range/ })).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Edit: add-column/ })).toHaveCount(1);
  await page.getByRole('navigation', { name: 'Current path' }).getByRole('button', { name: 'Edit: range' }).click();
  await expect(grid.getByRole('columnheader', { name: 'Notes' })).toHaveCount(0);
  await expect(cell(grid, 1, 0)).toHaveText('10');
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /^Source revision/ }).click();
  await expect(cell(grid, 1, 0)).toHaveText('500');
  await editCell(grid, 1, 0, 'bad');
  await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('Expected a finite money');
  await expect(cell(grid, 1, 0)).toHaveText('500');
  await expect(page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Edit: range/ })).toHaveCount(1);
  await editCell(grid, 1, 0, '33');
  await expect(page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Edit: range/ })).toHaveCount(2);
  await expect(cell(grid, 1, 0)).toHaveText('33');
  await page.getByRole('button', { name: 'Undo revision' }).click(); await expect(cell(grid, 1, 0)).toHaveText('500');
  await expect(page.getByRole('button', { name: 'Redo revision' })).toBeDisabled();
  await expect(page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Edit: add-column/ })).toHaveCount(1);
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Edit: add-column/ }).click();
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

import { expect, test, type Locator, type Page } from '@playwright/test';
import type {} from '@revolist/revogrid/loader';

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const cell = (grid: Locator, x: number, y: number) => grid.getByRole('gridcell').and(
  grid.locator(`[data-rgcol="${x}"][data-rgrow="${y}"]`),
);
type GridElement = HTMLElementTagNameMap['revo-grid'];
const focus = (grid: Locator) => grid.evaluate(async element => (await (element as GridElement).getFocused())?.cell ?? null);
const range = (grid: Locator) => grid.evaluate(async element => {
  const selected = await (element as GridElement).getSelectedRange();
  return selected && [selected.x, selected.y, selected.x1, selected.y1];
});
const snapshot = (page: Page) => page.getByTestId('graph-state').textContent();
const state = async (page: Page) => JSON.parse((await snapshot(page))!);

test('keyboard navigation scrolls, wraps by row, and exits at both grid ends', async ({ page }) => {
  await page.goto('/');
  const grid = page.locator('revo-grid');
  const before = await snapshot(page);
  await expect(page.getByRole('treegrid', { name: 'Materialized table' })).toBeVisible();
  await expect(grid.getByRole('columnheader', { name: 'Quota' })).toBeVisible();
  await expect(grid.getByRole('rowheader', { name: '1', exact: true })).toBeVisible();
  await cell(grid, 0, 0).click();
  await expect.poll(() => focus(grid)).toMatchObject({ x: 0, y: 0 });
  await expect(grid.locator('revogr-focus.focused-cell')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => focus(grid)).toMatchObject({ x: 1, y: 0 });
  await page.keyboard.press('Tab');
  await expect.poll(() => focus(grid)).toMatchObject({ x: 2, y: 0 });
  await page.keyboard.press('Tab');
  await expect.poll(() => focus(grid)).toMatchObject({ x: 0, y: 1 });
  await page.keyboard.press('Shift+Tab');
  await expect.poll(() => focus(grid)).toMatchObject({ x: 2, y: 0 });

  for (let row = 1; row <= 9; row++) {
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => focus(grid)).toMatchObject({ x: 2, y: row });
  }
  await expect(cell(grid, 2, 9)).toBeInViewport();
  await page.keyboard.press(`${modifier}+ArrowDown`);
  await expect.poll(() => focus(grid)).toMatchObject({ x: 2, y: 29 });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => focus(grid)).toMatchObject({ x: 2, y: 29 });
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'After grid' })).toBeFocused();

  await page.getByRole('button', { name: 'Before grid' }).focus();
  await page.keyboard.press('Tab');
  await expect.poll(() => focus(grid)).toMatchObject({ x: 0, y: 0 });
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Before grid' })).toBeFocused();
  expect(await snapshot(page)).toBe(before);
});

test('mouse and keyboard select the same visible rectangle and copy it without editing', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  const grid = page.locator('revo-grid');
  const before = await snapshot(page);
  const first = (await cell(grid, 0, 0).boundingBox())!;
  const last = (await cell(grid, 1, 1).boundingBox())!;
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => range(grid)).toEqual([0, 0, 1, 1]);

  await cell(grid, 0, 0).click();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => range(grid)).toEqual([0, 0, 1, 0]);
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => range(grid)).toEqual([0, 0, 1, 1]);
  await expect(grid.locator('.selection-border-range')).toBeVisible();
  await expect(grid.locator('revogr-focus.focused-cell')).toBeVisible();
  await page.keyboard.press(`${modifier}+C`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('001\t500\n002\t750');
  expect(await snapshot(page)).toBe(before);

  await page.keyboard.press('ArrowRight');
  await expect.poll(() => range(grid)).toEqual([1, 0, 1, 0]);
  await cell(grid, 2, 1).click();
  await expect.poll(() => range(grid)).toEqual([2, 1, 2, 1]);
});

test('in-cell editing commits once, cancels cleanly, and validates typed input', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  const grid = page.locator('revo-grid');
  const editor = grid.locator('revogr-edit input');
  const before = await state(page);
  await cell(grid, 1, 0).dblclick();
  await expect(editor).toHaveValue('500');
  await editor.fill('125');
  await editor.press('Enter');
  await expect(cell(grid, 1, 0)).toHaveText('125');
  const committed = await state(page);
  expect(committed.graph.nodes).toHaveLength(before.graph.nodes.length + 1);
  expect(committed.graph.revisions).toHaveLength(before.graph.revisions.length + 1);
  await expect(page.getByRole('navigation', { name: 'Revision path' }).getByRole('button')).toHaveCount(2);

  await cell(grid, 1, 0).click();
  await page.keyboard.press('F2');
  await expect(editor).toHaveValue('125');
  await editor.press('Home');
  await editor.press('Shift+ArrowRight');
  await editor.press(`${modifier}+C`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('1');
  await page.evaluate(() => navigator.clipboard.writeText('8'));
  await editor.press(`${modifier}+V`);
  await expect(editor).toHaveValue('825');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(cell(grid, 1, 0)).toHaveText('125');
  expect(await state(page)).toEqual(committed);

  await cell(grid, 1, 0).click();
  await page.keyboard.press('X');
  await expect(editor).toHaveValue('X');
  await editor.press('Enter');
  await expect(page.getByRole('status')).toContainText('Expected a finite money');
  await expect(cell(grid, 1, 0)).toHaveText('125');
  expect(await state(page)).toEqual(committed);
});

test('copied cells round trip into a different range and revisions switch without stale focus or edits', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  const grid = page.locator('revo-grid');
  const nav = page.getByRole('navigation', { name: 'Revision path' });
  const status = page.getByRole('status');
  const editor = grid.locator('revogr-edit input');
  const before = await state(page);
  const clipboard = '125\t"Needs\treview"\n0\t""';
  await cell(grid, 1, 0).click();
  await page.evaluate(value => navigator.clipboard.writeText(value), clipboard);
  await page.keyboard.press(`${modifier}+V`);
  await expect(status).toHaveText('Range committed.');
  await expect(nav.getByRole('button')).toHaveCount(2);
  const seeded = await state(page);
  expect(seeded.graph.nodes).toHaveLength(before.graph.nodes.length + 1);
  expect(seeded.graph.revisions).toHaveLength(before.graph.revisions.length + 1);
  expect(seeded.graph.revisions.at(-1).table.rows[1].cells).toMatchObject({ 'source-id': '002', quota: 0, notes: '' });

  await cell(grid, 1, 0).click();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => range(grid)).toEqual([1, 0, 2, 0]);
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => range(grid)).toEqual([1, 0, 2, 1]);
  await page.keyboard.press(`${modifier}+C`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(clipboard);
  expect(await state(page)).toEqual(seeded);
  await cell(grid, 1, 2).click();
  await page.keyboard.press(`${modifier}+V`);
  await expect(nav.getByRole('button')).toHaveCount(3);
  await expect(cell(grid, 1, 2)).toHaveText('125');
  await expect(cell(grid, 1, 3)).toHaveText('0');
  const committed = await state(page);
  expect(committed.graph.nodes).toHaveLength(seeded.graph.nodes.length + 1);
  expect(committed.graph.revisions).toHaveLength(seeded.graph.revisions.length + 1);
  expect(committed.graph.revisions.at(-1).table.rows.slice(2, 4).map(row => row.cells)).toEqual([
    { 'source-id': '003', quota: 125, notes: 'Needs\treview' },
    { 'source-id': '004', quota: 0, notes: '' },
  ]);

  await cell(grid, 1, 2).dblclick();
  await editor.fill('999');
  await nav.getByRole('button', { name: 'Edit 1' }).click();
  await expect(nav.getByRole('button', { name: 'Edit 1' })).toHaveAttribute('aria-current', 'step');
  await expect(editor).toHaveCount(0);
  await expect.poll(() => focus(grid)).toBeNull();
  await expect.poll(() => range(grid)).toBeNull();
  await expect(cell(grid, 1, 2)).toHaveText('30');
  await expect(cell(grid, 1, 0)).toHaveText('125');
  await nav.getByRole('button', { name: 'Source' }).click();
  await expect(cell(grid, 1, 0)).toHaveText('500');
  await nav.getByRole('button', { name: 'Edit 2' }).click();
  await expect(cell(grid, 1, 2)).toHaveText('125');
  expect(await state(page)).toEqual(committed);
});

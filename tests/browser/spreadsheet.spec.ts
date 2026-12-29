import { expect, test, type Locator, type Page } from '@playwright/test';
import type {} from '@revolist/revogrid/loader';
import { addBlankColumn } from './grid-helpers';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const cell = (grid: Locator, x: number, y: number) => grid.getByRole('gridcell').and(grid.locator(`[data-rgcol="${x}"][data-rgrow="${y}"]`));
type Grid = HTMLElementTagNameMap['revo-grid'];
const focus = (grid: Locator) => grid.evaluate(async element => (await (element as Grid).getFocused())?.cell ?? null);
const range = (grid: Locator) => grid.evaluate(async element => { const r = await (element as Grid).getSelectedRange(); return r && [r.x, r.y, r.x1, r.y1]; });
async function setup(page: Page) {
  await page.goto('/'); await page.getByRole('button', { name: 'Open workspace' }).click();
  const rows = Array.from({ length: 30 }, (_, i) => `${String(i + 1).padStart(3, '0')},${(i + 1) * 10},`);
  await page.getByRole('region', { name: 'Table editor' }).getByRole('button', { name: 'Import CSV' }).click();
  await page.getByLabel('Choose CSV').setInputFiles({ name: 'roster.csv', mimeType: 'text/csv', buffer: Buffer.from(`ID,Quota,Note\n${rows.join('\n')}\n`) });
  await page.getByLabel('Type for Quota').selectOption('money'); await page.getByRole('button', { name: 'Import table' }).click();
  const grid = page.locator('revo-grid'); await expect(grid.getByRole('gridcell').first()).toBeVisible(); return grid;
}

test('spreadsheet scrolls both axes with the header bands fixed', async ({ page }) => {
  await page.setViewportSize({ width: 1150, height: 1000 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open workspace' }).click();
  const headers = ['ID', ...Array.from({ length: 11 }, (_, i) => `Column ${i + 1}`)];
  const rows = Array.from({ length: 35 }, (_, i) => headers.map((_, j) => `${i + 1}-${j}`).join(','));
  await page.getByRole('region', { name: 'Table editor' }).getByRole('button', { name: 'Import CSV' }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'wide.csv', mimeType: 'text/csv', buffer: Buffer.from([headers.join(','), ...rows].join('\n')),
  });
  await page.getByRole('button', { name: 'Import table' }).click();

  const grid = page.locator('revo-grid');
  const columnBand = grid.locator('.rgCol revogr-header');
  const rowBand = grid.locator('.rowHeaders');
  await expect(cell(grid, 0, 0)).toBeInViewport();
  const headerY = (await columnBand.boundingBox())!.y;
  const rowHeaderX = (await rowBand.boundingBox())!.x;
  const host = (await page.locator('.spreadsheet-grid').boundingBox())!;
  const horizontal = grid.locator('revogr-scroll-virtual.horizontal');
  const horizontalBounds = (await horizontal.boundingBox())!;
  expect(horizontalBounds.height).toBeGreaterThan(0);
  expect(horizontalBounds.y + horizontalBounds.height).toBeLessThanOrEqual(host.y + host.height);
  const pane = (await page.locator('#workspace-table-body').boundingBox())!;
  expect(horizontalBounds.y + horizontalBounds.height).toBeLessThanOrEqual(pane.y + pane.height);

  await cell(grid, 2, 2).hover();
  await page.mouse.wheel(500, 450);
  await expect.poll(() => horizontal.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await expect.poll(() => grid.locator('revogr-scroll-virtual.vertical').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(grid.getByRole('columnheader', { name: /Column 7\b/ })).toBeInViewport();
  await expect(grid.getByRole('rowheader', { name: 'Row 20', exact: true })).toBeInViewport();
  expect((await columnBand.boundingBox())!.y).toBe(headerY);
  expect((await rowBand.boundingBox())!.x).toBe(rowHeaderX);
  await expect(cell(grid, 0, 0)).not.toBeInViewport();
});

test('grid navigation, scroll, range and clipboard preserve lineage', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']); const grid = await setup(page);
  const path = page.getByRole('navigation', { name: 'Current path' });
  await expect(page.getByRole('treegrid', { name: 'Materialized table' })).toBeVisible();
  await expect(grid.getByRole('columnheader', { name: 'Quota' })).toBeVisible();
  await expect(grid.getByRole('rowheader', { name: 'Row 1', exact: true })).toBeVisible();
  await cell(grid, 0, 0).click(); await page.keyboard.press('ArrowRight'); await expect.poll(() => focus(grid)).toMatchObject({ x: 1, y: 0 });
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await expect.poll(() => focus(grid)).toMatchObject({ x: 0, y: 1 });
  await page.keyboard.press('Shift+Tab'); await expect.poll(() => focus(grid)).toMatchObject({ x: 2, y: 0 });
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowDown');
  await expect(cell(grid, 2, 10)).toBeInViewport();
  await page.keyboard.press(`${modifier}+ArrowDown`); await expect.poll(() => focus(grid)).toMatchObject({ x: 2, y: 29 });
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowRight'); await expect.poll(() => focus(grid)).toMatchObject({ x: 2, y: 29 });
  await page.keyboard.press('Tab'); await expect(page.locator('.grid-help summary')).toBeFocused();
  await grid.evaluate(element => (element as Grid).scrollToRow(0));
  await cell(grid, 0, 0).click(); await page.keyboard.press('Shift+Tab');
  await expect(grid.getByRole('button', { name: 'Actions ID' })).toBeFocused();
  await cell(grid, 0, 0).click(); const first = (await cell(grid, 0, 0).boundingBox())!, last = (await cell(grid, 1, 1).boundingBox())!;
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2); await page.mouse.down(); await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2, { steps: 10 }); await page.mouse.up();
  await expect.poll(() => range(grid)).toEqual([0, 0, 1, 1]);
  await cell(grid, 0, 0).click(); await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowDown'); await expect.poll(() => range(grid)).toEqual([0, 0, 1, 1]);
  await expect(grid.locator('.selection-border-range')).toBeVisible(); await expect(grid.locator('revogr-focus.focused-cell')).toBeVisible();
  await page.keyboard.press(`${modifier}+C`); await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('001\t10\n002\t20');
  await page.keyboard.press('ArrowRight'); await expect.poll(() => range(grid)).toEqual([1, 0, 1, 0]);
  await page.keyboard.press('Delete'); await expect(cell(grid, 1, 0)).toHaveText('10');
  await page.keyboard.press(`${modifier}+X`); await expect(cell(grid, 1, 0)).toHaveText('10');
  await expect(path.getByRole('button')).toHaveCount(1);
});
test('in-cell edit, cancel, type replacement and atomic paste follow revisions', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']); const grid = await setup(page);
  const path = page.getByRole('navigation', { name: 'Current path' }), status = page.getByRole('status', { name: 'Table updates' }), editor = grid.locator('revogr-edit input');
  const nodes = page.getByRole('region', { name: 'Node editor' }).locator('.lineage-node').filter({ has: page.getByText('roster', { exact: true }) });
  await cell(grid, 1, 0).dblclick(); await expect(editor).toHaveValue('10'); await editor.fill('125'); await editor.press('Enter');
  await expect(cell(grid, 1, 0)).toHaveText('125'); await expect.poll(() => focus(grid)).toMatchObject({ x: 1, y: 0 }); await expect(path.getByRole('button')).toHaveCount(2); await expect(nodes).toHaveCount(2);
  await cell(grid, 1, 0).dblclick(); await expect(editor).toHaveValue('125'); await editor.press('Enter');
  await expect(editor).toHaveCount(0); await expect(nodes).toHaveCount(2);
  await cell(grid, 1, 0).click(); await page.keyboard.press('F2'); await expect(editor).toHaveValue('125'); await editor.fill('999'); await editor.press('Escape');
  await expect(cell(grid, 1, 0)).toHaveText('125'); await expect(nodes).toHaveCount(2);
  await cell(grid, 1, 0).click(); await page.keyboard.press('X'); await expect(editor).toHaveValue('X'); await editor.press('Enter');
  await expect(status).toContainText('Expected a finite money'); await expect(cell(grid, 1, 0)).toHaveText('125'); await expect(nodes).toHaveCount(2);
  const clipboard = '125\t"Needs\treview"\n0\t""';
  await cell(grid, 1, 0).click(); await page.evaluate(value => navigator.clipboard.writeText(value), clipboard); await page.keyboard.press(`${modifier}+V`);
  await expect(path.getByRole('button')).toHaveCount(3); await expect.poll(() => focus(grid)).toMatchObject({ x: 1, y: 0 }); await expect(nodes).toHaveCount(3); await expect(cell(grid, 1, 1)).toHaveText('0');
  await cell(grid, 1, 0).click(); await page.keyboard.press('Shift+ArrowRight'); await expect.poll(() => range(grid)).toEqual([1, 0, 2, 0]); await page.keyboard.press('Shift+ArrowDown'); await expect.poll(() => range(grid)).toEqual([1, 0, 2, 1]); await page.keyboard.press(`${modifier}+C`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(clipboard);
  await cell(grid, 1, 2).click(); await page.keyboard.press(`${modifier}+V`); await expect(path.getByRole('button')).toHaveCount(4);
  await expect(cell(grid, 1, 2)).toHaveText('125'); await expect(cell(grid, 1, 3)).toHaveText('0');
  await cell(grid, 1, 0).click(); await page.evaluate(() => navigator.clipboard.writeText('1\nbad')); await page.keyboard.press(`${modifier}+V`);
  await expect(status).toContainText('Expected a finite money'); await expect(nodes).toHaveCount(4);
  await expect(path.getByRole('button')).toHaveCount(4);
  await expect(cell(grid, 1, 0)).toHaveText('125'); await expect(cell(grid, 1, 1)).toHaveText('0');
  await cell(grid, 2, 0).click(); await page.evaluate(() => navigator.clipboard.writeText('a\tb')); await page.keyboard.press(`${modifier}+V`);
  await expect(status).toContainText('beyond'); await expect(nodes).toHaveCount(4);
  await cell(grid, 1, 2).dblclick(); await editor.fill('999');
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /^Source revision .* roster$/ }).click();
  await expect(editor).toHaveCount(0); await expect.poll(() => focus(grid)).toBeNull(); await expect.poll(() => range(grid)).toBeNull();
  await expect(cell(grid, 1, 0)).toHaveText('10'); await expect(nodes).toHaveCount(4);
  await path.getByRole('button', { name: 'Edit: range' }).last().click();
  await expect(cell(grid, 1, 2)).toHaveText('125'); await expect(cell(grid, 1, 3)).toHaveText('0');
  await expect(nodes).toHaveCount(4); await expect(path.getByRole('button')).toHaveCount(4);
});

test('spreadsheet text keys paste as text and delayed paste cannot cross revisions', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']); const grid = await setup(page);
  const path = page.getByRole('navigation', { name: 'Current path' });
  await cell(grid, 0, 4).click(); await page.evaluate(() => navigator.clipboard.writeText('091\t45\n092\t46')); await page.keyboard.press(`${modifier}+V`);
  await expect(path.getByRole('button')).toHaveCount(2); await expect(cell(grid, 0, 4)).toHaveText('091'); await expect(cell(grid, 1, 5)).toHaveText('46');
  await cell(grid, 1, 0).click();
  await grid.evaluate(element => {
    const target = element as Grid;
    const current = target.getFocused.bind(target);
    Object.defineProperty(target, 'getFocused', { configurable: true, value: () => new Promise(resolve => { (window as unknown as { releaseFocus: () => void }).releaseFocus = () => { void current().then(resolve); }; }) });
  });
  await grid.evaluate(element => { const raw = new ClipboardEvent('paste', { cancelable: true }); element.dispatchEvent(new CustomEvent('beforepaste', { bubbles: true, cancelable: true, detail: { dataText: '777', event: raw } })); });
  await page.waitForFunction(() => typeof (window as unknown as { releaseFocus?: () => void }).releaseFocus === 'function');
  await path.getByRole('button', { name: 'Source' }).click();
  await page.evaluate(() => (window as unknown as { releaseFocus: () => void }).releaseFocus());
  await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('current revision');
  await expect(cell(grid, 1, 0)).toHaveText('10'); await expect(path.getByRole('button')).toHaveCount(2);
});

test('preserves multiline and empty text edits and copies trailing null cells', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const grid = await setup(page);
  const path = page.getByRole('navigation', { name: 'Current path' });
  const editor = grid.locator('revogr-edit textarea');
  await cell(grid, 2, 0).click();
  await page.evaluate(() => navigator.clipboard.writeText('"line one\nline two"\n""'));
  await page.keyboard.press(`${modifier}+V`);
  await expect(path.getByRole('button')).toHaveCount(2);

  await cell(grid, 2, 0).dblclick();
  await expect(editor).toHaveValue('line one\nline two');
  await editor.press(`${modifier}+A`);
  await editor.press(`${modifier}+C`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('line one\nline two');
  await editor.press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(path.getByRole('button')).toHaveCount(2);
  await cell(grid, 2, 0).dblclick();
  await editor.press(`${modifier}+A`);
  await page.evaluate(() => navigator.clipboard.writeText('uncommitted\ntext'));
  await editor.press(`${modifier}+V`);
  await expect(editor).toHaveValue('uncommitted\ntext');
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  await expect(cell(grid, 2, 0)).toHaveText('line one\nline two');
  await expect(path.getByRole('button')).toHaveCount(2);
  await cell(grid, 2, 1).dblclick();
  await expect(editor).toHaveValue('');
  await editor.press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(path.getByRole('button')).toHaveCount(2);

  // Copy a one-column rectangle ending in null, then paste it over two text cells.
  await cell(grid, 2, 1).click();
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => range(grid)).toEqual([2, 1, 2, 2]);
  await page.keyboard.press(`${modifier}+C`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('""\n\n');
  await cell(grid, 2, 0).click();
  await page.keyboard.press(`${modifier}+V`);
  await expect(path.getByRole('button')).toHaveCount(3);
  await expect(cell(grid, 2, 0)).toHaveText('');
  await cell(grid, 2, 0).click();
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(() => range(grid)).toEqual([2, 0, 2, 1]);
  await page.keyboard.press(`${modifier}+C`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('""\n\n');
  await addBlankColumn(page, 'Scratch');
  await expect(path.getByRole('button')).toHaveCount(4);
  await cell(grid, 3, 0).dblclick();
  await expect(editor).toHaveValue('');
  await editor.press('Enter');
  await expect(editor).toHaveCount(0);
  await expect(path.getByRole('button')).toHaveCount(4);
});

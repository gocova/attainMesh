import { expect, test, type Locator, type Page } from '@playwright/test';
import { cell } from './grid-helpers';

const grid = (page: Page) => page.getByRole('treegrid', { name: 'Materialized table' });
const form = (page: Page) => page.getByRole('form', { name: 'Calculated column settings' });
const guide = (formLocator: Locator) => formLocator.getByRole('group', { name: 'Formula guide', exact: true });
const canvas = (page: Page) => page.getByRole('region', { name: 'Formula canvas' });
const compact = (page: Page) => canvas(page).getByLabel('Compact formula');
const formulaText = (page: Page) => form(page).getByRole('textbox', { name: 'Formula', exact: true });

async function addVariable(page: Page, name: string, type: string, value: string) {
  await page.getByRole('button', { name: 'Expand project tree' }).click();
  await page.getByRole('button', { name: 'Project variables', exact: true }).click();
  const sheet = page.getByRole('region', { name: 'Project variables sheet' });
  await sheet.getByRole('button', { name: 'Add variable' }).click();
  const editor = sheet.getByRole('form', { name: 'New variable' });
  await editor.getByLabel('Variable name').fill(name);
  await editor.getByLabel('Variable type').selectOption(type);
  await editor.getByLabel('Variable value').fill(value);
  await editor.getByRole('button', { name: 'Save row' }).click();
  await expect(editor).toHaveCount(0);
  await page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'roster' }).click();
}

async function importRoster(page: Page, rows = 3) {
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'roster.csv', mimeType: 'text/csv',
    buffer: Buffer.from([
      'Employee,Quota,Expected,Approved,Score,Bonus',
      ...Array.from({ length: rows }, (_, index) =>
        `E${index},${(index + 1) * 100},${0.6 + index * 0.2},${index % 2 === 0},${0.5 + index * 0.2},${index + 1}`),
    ].join('\n')),
  });
  await page.getByLabel('Type for Quota', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Expected', { exact: true }).selectOption('ratio');
  await page.getByLabel('Type for Approved', { exact: true }).selectOption('boolean');
  await page.getByLabel('Type for Score', { exact: true }).selectOption('ratio');
  await page.getByLabel('Type for Bonus', { exact: true }).selectOption('money');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
}

async function authorUniformDraw(page: Page, name = 'Draw') {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Generate column', exact: true }).click();
  const generator = page.getByRole('form', { name: 'Generate column settings' });
  await generator.getByLabel('Output column name').fill(name);
  await generator.getByLabel('Distribution', { exact: true }).selectOption('uniform');
  await generator.getByLabel('Lower bound', { exact: true }).fill('0.25');
  await generator.getByLabel('Upper bound', { exact: true }).fill('0.75');
  await generator.getByRole('button', { name: 'Apply' }).click();
  await expect(generator.getByRole('button', { name: 'Generate new draw' })).toBeVisible();
}

async function openCalculated(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  const shape = form(page);
  await shape.getByLabel('Column name').fill(name);
  return shape;
}

async function drawValues(page: Page, column: number, rows: number) {
  return Promise.all(Array.from({ length: rows }, async (_, row) =>
    (await cell(grid(page), column, row).textContent())?.trim() ?? ''));
}

test('builds a nested generated-column multiplication, folds operands independently, and reopens the canvas', async ({ page }) => {
  await importRoster(page);
  await addVariable(page, 'share', 'percentage', '0.5');
  await authorUniformDraw(page);
  // Columns: Employee(0), Quota(1), Expected(2), Approved(3), Score(4), Bonus(5), Draw(6).
  const draws = await drawValues(page, 6, 3);
  expect(draws.every(value => /^\d/.test(value))).toBe(true);

  const settings = await openCalculated(page, 'Nested');
  const rootOperation = guide(settings).locator(':scope > .formula-operation');
  await rootOperation.locator(':scope > label > select').selectOption('multiply');
  const rootSlots = rootOperation.locator(':scope > .formula-slot');
  await rootSlots.nth(0).getByLabel('Left column', { exact: true }).selectOption({ label: 'Draw' });
  await rootSlots.nth(1).getByLabel('Right column', { exact: true }).selectOption({ label: 'Quota' });
  await expect(formulaText(page)).toHaveValue('[Draw] * [Quota]');
  await expect(compact(page)).toHaveText('[Draw] * [Quota]');

  // Editing the operator in place keeps both operands and reports the resulting incompatibility.
  await rootOperation.locator(':scope > label > select').selectOption('divide');
  await expect(formulaText(page)).toHaveValue('[Draw] / [Quota]');
  await expect(form(page).getByRole('alert', { name: 'Calculation error' })).toContainText('incompatible units or currencies');
  await rootOperation.locator(':scope > label > select').selectOption('multiply');
  await expect(formulaText(page)).toHaveValue('[Draw] * [Quota]');

  // Wrap the right operand and choose the project value through the nested picker.
  await rootSlots.nth(1).getByRole('button', { name: /add operation/i }).click();
  const rightSlot = rootOperation.locator(':scope > .formula-slot').nth(1);
  const nested = rightSlot.locator(':scope > .formula-operation');
  const nestedSlots = nested.locator(':scope > .formula-slot');
  await nestedSlots.nth(1).getByRole('combobox', { name: 'Right', exact: true }).selectOption('global');
  await nestedSlots.nth(1).getByLabel('Right global').selectOption({ label: 'share' });
  await expect(formulaText(page)).toHaveValue('[Draw] * ([Quota] * {share})');
  await expect(compact(page)).toHaveText('[Draw] * ([Quota] * {share})');
  await expect(settings.getByRole('region', { name: 'Calculation preview' })).toContainText('money (USD)');

  // A local Apply folds only the left operand, keeps focus there, and leaves the right operand open.
  const leftSlot = rootOperation.locator(':scope > .formula-slot').nth(0);
  await leftSlot.getByRole('button', { name: 'Apply Left', exact: true }).click();
  await expect(leftSlot.getByRole('button', { name: 'Expand expression in Left', exact: true })).toBeVisible();
  await expect(leftSlot.getByText('[Draw]', { exact: true })).toBeVisible();
  await expect(leftSlot).toBeFocused();
  await expect(rightSlot.locator(':scope > .formula-operation')).toHaveCount(1);

  // Folding the right side does not change the left side; reopening one part leaves the other compact.
  await rightSlot.getByRole('button', { name: 'Collapse expression in Right', exact: true }).click();
  await expect(rightSlot.getByRole('button', { name: 'Expand expression in Right', exact: true })).toBeVisible();
  await leftSlot.getByRole('button', { name: 'Expand expression in Left', exact: true }).click();
  await expect(leftSlot.getByLabel('Left column', { exact: true })).toBeVisible();
  await expect(rightSlot.getByRole('button', { name: 'Expand expression in Right', exact: true })).toBeVisible();
  await leftSlot.press('[');
  const columnPicker = leftSlot.getByRole('listbox', { name: 'Column suggestions' });
  await expect(columnPicker).toContainText('Draw');
  await expect(columnPicker).not.toContainText('Quota');
  await page.keyboard.press('Escape');
  await expect(columnPicker).toHaveCount(0);
  await expect(leftSlot.getByRole('textbox', { name: 'Left text' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(leftSlot).toBeFocused();
  await expect(formulaText(page)).toHaveValue('[Draw] * ([Quota] * {share})');

  await rightSlot.getByRole('button', { name: 'Expand expression in Right', exact: true }).click();
  const globalSlot = nestedSlots.nth(1);
  await globalSlot.press('{');
  await expect(globalSlot.getByRole('listbox', { name: 'Global suggestions' })).toContainText('share');
  await page.keyboard.press('Enter');
  await expect(globalSlot.getByRole('textbox', { name: 'Right text' })).toHaveValue('{share}');
  await page.keyboard.press('Enter');
  await expect(globalSlot).toBeFocused();
  // Enter on a focused slot applies/folds it.
  await leftSlot.focus();
  await page.keyboard.press('Enter');
  await expect(leftSlot.getByRole('button', { name: 'Expand expression in Left', exact: true })).toBeVisible();
  await expect(settings.getByRole('region', { name: 'Calculation preview' })).toContainText('money (USD)');

  // Keyboard reference picker: Escape dismisses suggestions; Enter chooses the highlighted option.
  await formulaText(page).fill('[Dr');
  const suggestions = settings.getByRole('listbox', { name: 'Column suggestions' });
  await expect(suggestions).toContainText('Draw');
  await page.keyboard.press('Escape');
  await expect(suggestions).toHaveCount(0);
  await formulaText(page).fill('[Dr');
  await expect(suggestions).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(formulaText(page)).toHaveValue('[Draw]');
  await expect(compact(page)).toHaveText('[Draw]');
  await formulaText(page).fill('[Draw] * ([Quota] * {share})');
  await expect(compact(page)).toHaveText('[Draw] * ([Quota] * {share})');

  await settings.getByRole('button', { name: 'Apply', exact: true }).click();
  for (let row = 0; row < 3; row++) {
    const quota = (row + 1) * 100;
    const expected = String(Number(draws[row]) * (quota * 0.5));
    await expect(cell(grid(page), 7, row)).toHaveText(expected);
  }

  await grid(page).getByRole('button', { name: 'Actions Nested' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  const reopened = form(page);
  await expect(reopened.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('[Draw] * ([Quota] * {share})');
  await expect(compact(page)).toHaveText('[Draw] * ([Quota] * {share})');
  await expect(canvas(page).getByRole('button', { name: 'Copy formula', exact: true })).toBeEnabled();

  await formulaText(page).fill('[Draw] * ([Quota] * ({share} + 0.1))');
  const reopenedRight = guide(reopened).locator(':scope > .formula-operation > .formula-slot').nth(1);
  await reopenedRight.getByRole('button', { name: 'Collapse expression in Right' }).first().click();
  await reopenedRight.getByRole('button', { name: 'Expand expression in Right' }).click();
  const immediate = reopenedRight.locator(':scope > .formula-operation');
  await expect(immediate.getByLabel('Left column')).toBeVisible();
  await expect(immediate.getByRole('button', { name: 'Expand expression in Right', exact: true })).toHaveText('{share} + 0.1');
  await expect(immediate.locator(':scope > .formula-slot > .formula-operation')).toHaveCount(0);
});

test('copies and pastes the full formula or a selected part, validates paste, and keeps the draft recoverable', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await importRoster(page);
  const settings = await openCalculated(page, 'Clipboard');
  const text = formulaText(page);

  await text.fill('MONEY(5, "USD") + [Quota]');
  await expect(compact(page)).toHaveText('MONEY(5, "USD") + [Quota]');
  await expect(canvas(page).getByLabel('Compact formula')).toBeVisible();
  await canvas(page).getByRole('button', { name: 'Copy formula', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Formula copied.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('MONEY(5, "USD") + [Quota]');

  const rootOperation = guide(settings).locator(':scope > .formula-operation');
  const rootSlots = rootOperation.locator(':scope > .formula-slot');
  await rootSlots.nth(1).focus();
  await canvas(page).getByRole('button', { name: 'Copy selected part', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Selected part copied.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('[Quota]');

  await page.evaluate(() => navigator.clipboard.writeText('[Quota] * 2'));
  await canvas(page).getByRole('button', { name: 'Paste formula', exact: true }).click();
  await expect(text).toHaveValue('[Quota] * 2');
  await expect(compact(page)).toHaveText('[Quota] * 2');

  // Platform copy and paste shortcuts operate on the focused canvas when a real editor is not focused.
  const shortcut = process.platform === 'darwin' ? 'Meta' : 'Control';
  await page.evaluate(() => navigator.clipboard.writeText('sentinel'));
  await canvas(page).focus();
  await page.keyboard.press(`${shortcut}+C`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('[Quota] * 2');
  await page.evaluate(() => navigator.clipboard.writeText('[Quota] * 3'));
  await canvas(page).focus();
  await page.keyboard.press(`${shortcut}+V`);
  await expect(text).toHaveValue('[Quota] * 3');
  await text.fill('[Quota] * 2');

  await rootSlots.nth(0).focus();
  await page.evaluate(() => navigator.clipboard.writeText('MONEY(2, "USD")'));
  await canvas(page).getByRole('button', { name: 'Paste into selected part', exact: true }).click();
  await expect(text).toHaveValue('MONEY(2, "USD") * 2');
  await expect(compact(page)).toHaveText('MONEY(2, "USD") * 2');

  // A nested leaf stays the clipboard target, even with another slot around it.
  await text.fill('[Quota] * (2 + 3)');
  const nestedLeft = rootSlots.nth(1).locator(':scope > .formula-operation > .formula-slot').first();
  await page.evaluate(() => navigator.clipboard.writeText('sentinel'));
  await nestedLeft.press(`${shortcut}+C`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('2');
  await page.evaluate(() => navigator.clipboard.writeText('4'));
  await nestedLeft.press(`${shortcut}+V`);
  await expect(text).toHaveValue('[Quota] * (4 + 3)');

  // Malformed paste leaves the draft intact and reports the problem in the canvas.
  await page.evaluate(() => navigator.clipboard.writeText('[Quota] +'));
  await canvas(page).getByRole('button', { name: 'Paste formula', exact: true }).click();
  await expect(canvas(page).getByRole('alert')).toContainText(/Unexpected token|Expected/);
  await expect(text).toHaveValue('[Quota] * (4 + 3)');
  await expect(compact(page)).toHaveText('[Quota] * (4 + 3)');

  // Incompatible paste into a selected slot also leaves the draft untouched.
  await formulaText(page).fill('[Quota] * 2');
  const rightSlot = guide(settings).locator(':scope > .formula-operation > .formula-slot').nth(1);
  await rightSlot.focus();
  await page.evaluate(() => navigator.clipboard.writeText('[Approved]'));
  await canvas(page).getByRole('button', { name: 'Paste into selected part', exact: true }).click();
  await expect(canvas(page).getByRole('alert')).toContainText(/numeric operands/i);
  await expect(text).toHaveValue('[Quota] * 2');

  const rightValue = rightSlot.getByRole('textbox', { name: 'Right value' });
  await rightValue.fill('-');
  await rightSlot.getByRole('button', { name: 'Apply Right', exact: true }).click();
  await expect(rightValue).toHaveValue('-');
  await expect(rightValue).toBeFocused();
  await expect(settings.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await rightValue.fill('2');
  await rightValue.press('Enter');
  await expect(rightSlot.getByRole('button', { name: 'Expand expression in Right', exact: true })).toBeVisible();
  await settings.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid(page), 6, 0)).toHaveText('200');
  await grid(page).getByRole('button', { name: 'Actions Clipboard' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  await formulaText(page).fill('[Quota] * 9');
  await form(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await grid(page).getByRole('button', { name: 'Actions Clipboard' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  await expect(formulaText(page)).toHaveValue('[Quota] * 2');
});

test('supports nested If / else and reopens a Range switch with fixed and global cutoffs', async ({ page }) => {
  await importRoster(page);
  await addVariable(page, 'limit', 'percentage', '0.8');

  let settings = await openCalculated(page, 'Conditional');
  await formulaText(page).fill('[Approved] ? IF([Score] >= 0.7, [Bonus], MONEY(0, "USD")) : MONEY(0, "USD")');
  await expect(compact(page)).toHaveText('[Approved] ? ([Score] >= 0.7 ? [Bonus] : MONEY(0, "USD")) : MONEY(0, "USD")');
  await expect(settings.getByLabel('Mode')).toHaveValue('conditional');
  await settings.getByRole('button', { name: 'Apply', exact: true }).click();
  // Row 0: Approved=true, Score=0.5 -> 0. Row 1: Approved=false -> 0. Row 2: Approved=true, Score=0.9 -> Bonus 3.
  await expect(cell(grid(page), 6, 0)).toHaveText('0');
  await expect(cell(grid(page), 6, 1)).toHaveText('0');
  await expect(cell(grid(page), 6, 2)).toHaveText('3');

  settings = await openCalculated(page, 'Band');
  await formulaText(page).fill('RANGE([Score], 0.2, 1, {limit}, 2, 3)');
  await expect(compact(page)).toHaveText('RANGE([Score], 0.2, 1, {limit}, 2, 3)');
  await expect(settings.getByLabel('Mode')).toHaveValue('range');
  await settings.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid(page), 7, 0)).toHaveText('2');
  await expect(cell(grid(page), 7, 1)).toHaveText('2');
  await expect(cell(grid(page), 7, 2)).toHaveText('3');

  // Reopening retains stable structured content and independent folding.
  await grid(page).getByRole('button', { name: 'Actions Band' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('RANGE([Score], 0.2, 1, {limit}, 2, 3)');
  await expect(canvas(page).getByRole('button', { name: 'Copy formula', exact: true })).toBeVisible();
});

test('canonical copy and suggestions preserve escaped column labels', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'escaped.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Employee,Price [USD]\nE0,10\nE1,20'),
  });
  await page.getByLabel(/^Type for Price/).selectOption('ratio');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
  const settings = await openCalculated(page, 'Escaped');
  await formulaText(page).fill('[Pr');
  await expect(settings.getByRole('listbox', { name: 'Column suggestions' })).toContainText('Price [USD]');
  await page.keyboard.press('Enter');
  await expect(formulaText(page)).toHaveValue('[Price \\[USD\\]]');
  await canvas(page).getByRole('button', { name: 'Copy formula', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Formula copied.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('[Price \\[USD\\]]');
});

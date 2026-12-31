import { expect, test, type Page } from '@playwright/test';
import { cell } from './grid-helpers';

const grid = (page: Page) => page.getByRole('treegrid', { name: 'Materialized table' });
const form = (page: Page) => page.getByRole('form', { name: 'Calculated column settings' });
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

const token = (page: Page, text: string, role: string) =>
  canvas(page).getByRole('button', { name: `${text} · ${role}`, exact: true });

test('builds a nested generated-column multiplication, folds operands independently, and reopens the canvas', async ({ page }) => {
  await importRoster(page);
  await addVariable(page, 'share', 'percentage', '0.5');
  await authorUniformDraw(page);
  // Columns: Employee(0), Quota(1), Expected(2), Approved(3), Score(4), Bonus(5), Draw(6).
  const draws = await drawValues(page, 6, 3);
  expect(draws.every(value => /^\d/.test(value))).toBe(true);

  await openCalculated(page, 'Nested');
  await token(page, '+', 'Operation').click();
  await form(page).getByLabel('Operation', { exact: true }).selectOption('multiply');
  await token(page, '[Quota]', 'Left operand').click();
  await form(page).getByLabel('Left operand column', { exact: true }).selectOption({ label: 'Draw' });
  await token(page, '[Bonus]', 'Right operand').click();
  await form(page).getByLabel('Right operand column', { exact: true }).selectOption({ label: 'Quota' });
  await expect(formulaText(page)).toHaveValue('[Draw] * [Quota]');
  await expect(compact(page)).toHaveText('[Draw] * [Quota]');

  // Editing the operator in place keeps both operands and reports the resulting incompatibility.
  await token(page, '*', 'Operation').click();
  await form(page).getByLabel('Operation', { exact: true }).selectOption('divide');
  await expect(formulaText(page)).toHaveValue('[Draw] / [Quota]');
  await expect(form(page).getByRole('alert', { name: 'Calculation error' })).toContainText('incompatible units or currencies');
  await form(page).getByLabel('Operation', { exact: true }).selectOption('multiply');
  await expect(formulaText(page)).toHaveValue('[Draw] * [Quota]');

  // Wrap the right operand from its focused editor and type the nested expression.
  await token(page, '[Quota]', 'Right operand').click();
  await form(page).getByLabel('Wrap Right operand in operation', { exact: true }).selectOption('multiply');
  await expect(formulaText(page)).toHaveValue('[Draw] * ([Quota] * 1)');
  const rightEditor = form(page).getByRole('textbox', { name: 'Right operand expression', exact: true });
  await expect(rightEditor).toBeVisible();
  await rightEditor.fill('[Quota] * {share}');
  await expect(formulaText(page)).toHaveValue('[Draw] * ([Quota] * {share})');
  await expect(compact(page)).toHaveText('[Draw] * ([Quota] * {share})');
  await expect(form(page).getByRole('region', { name: 'Calculation preview' })).toContainText('money (USD)');

  // Each chevron reveals exactly one level; opening one part leaves the sibling untouched.
  await expect(canvas(page).getByRole('button', { name: 'Open Right operand expression', exact: true })).toBeVisible();
  await expect(token(page, '([Quota] * {share})', 'Right operand')).toBeVisible();
  await expect(token(page, '[Quota]', 'Left operand')).toHaveCount(0);
  await canvas(page).getByRole('button', { name: 'Open Right operand expression', exact: true }).click();
  await expect(token(page, '[Quota]', 'Left operand')).toBeVisible();
  await expect(token(page, '{share}', 'Right operand')).toBeVisible();
  await expect(token(page, '[Draw]', 'Left operand')).toBeVisible();
  await canvas(page).getByRole('button', { name: 'Collapse Right operand expression', exact: true }).click();
  await expect(canvas(page).getByRole('button', { name: 'Open Right operand expression', exact: true })).toBeVisible();
  await expect(token(page, '[Quota]', 'Left operand')).toHaveCount(0);
  await canvas(page).getByRole('button', { name: 'Open Right operand expression', exact: true }).click();
  await expect(token(page, '[Quota]', 'Left operand')).toBeVisible();

  // Keyboard reference picker: Escape dismisses suggestions; Enter chooses the highlighted option.
  await formulaText(page).fill('[Dr');
  const suggestions = form(page).getByRole('listbox', { name: 'Column suggestions' });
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

  await form(page).getByRole('button', { name: 'Apply', exact: true }).click();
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
  await canvas(page).getByRole('button', { name: 'Formula actions', exact: true }).click();
  await expect(canvas(page).getByRole('button', { name: 'Copy formula', exact: true })).toBeEnabled();

  await formulaText(page).fill('[Draw] * ([Quota] * ({share} + 0.1))');
  await expect(canvas(page).getByRole('button', { name: 'Open Right operand expression', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await canvas(page).getByRole('button', { name: 'Open Right operand expression', exact: true }).click();
  await expect(token(page, '[Quota]', 'Left operand')).toBeVisible();
  await expect(token(page, '({share} + 0.1)', 'Right operand')).toBeVisible();
  await expect(canvas(page).getByRole('button', { name: '{share} · Left operand', exact: true })).toHaveCount(0);
  await canvas(page).getByRole('button', { name: 'Open Right operand expression', exact: true }).click();
  await expect(token(page, '{share}', 'Left operand')).toBeVisible();
});

test('copies and pastes the full formula or a selected part, validates paste, and keeps the draft recoverable', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await importRoster(page);
  await openCalculated(page, 'Clipboard');
  const text = formulaText(page);

  await text.fill('[Quota] * 2');
  await expect(compact(page)).toHaveText('[Quota] * 2');
  await canvas(page).getByRole('button', { name: 'Formula actions', exact: true }).click();
  await canvas(page).getByRole('button', { name: 'Copy formula', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Formula copied.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('[Quota] * 2');

  await token(page, '2', 'Right operand').click();
  await canvas(page).getByRole('button', { name: 'Copy selected part', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Selected part copied.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('2');

  await page.evaluate(() => navigator.clipboard.writeText('[Quota] * 3'));
  await canvas(page).getByRole('button', { name: 'Paste formula', exact: true }).click();
  await expect(text).toHaveValue('[Quota] * 3');
  await expect(compact(page)).toHaveText('[Quota] * 3');

  // Platform copy and paste shortcuts operate on the focused canvas when a real editor is not focused.
  const shortcut = process.platform === 'darwin' ? 'Meta' : 'Control';
  await page.evaluate(() => navigator.clipboard.writeText('sentinel'));
  await canvas(page).focus();
  await page.keyboard.press(`${shortcut}+C`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('[Quota] * 3');
  await page.evaluate(() => navigator.clipboard.writeText('[Quota] * 2'));
  await canvas(page).focus();
  await page.keyboard.press(`${shortcut}+V`);
  await expect(text).toHaveValue('[Quota] * 2');
  await text.fill('[Quota] * 2');

  await token(page, '[Quota]', 'Left operand').click();
  await page.evaluate(() => navigator.clipboard.writeText('MONEY(2, "USD")'));
  await canvas(page).getByRole('button', { name: 'Paste into selected part', exact: true }).click();
  await expect(text).toHaveValue('MONEY(2, "USD") * 2');
  await expect(compact(page)).toHaveText('MONEY(2, "USD") * 2');

  // A nested leaf stays the clipboard target, even with another slot around it.
  await text.fill('[Quota] * (2 + 3)');
  await canvas(page).getByRole('button', { name: 'Open Right operand expression', exact: true }).click();
  const nestedLeft = token(page, '2', 'Left operand');
  await nestedLeft.click();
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
  await token(page, '2', 'Right operand').click();
  await page.evaluate(() => navigator.clipboard.writeText('[Approved]'));
  await canvas(page).getByRole('button', { name: 'Paste into selected part', exact: true }).click();
  await expect(canvas(page).getByRole('alert')).toContainText(/numeric operands/i);
  await expect(text).toHaveValue('[Quota] * 2');

  await token(page, '2', 'Right operand').click();
  const rightValue = form(page).getByLabel('Right operand value', { exact: true });
  await rightValue.fill('-');
  await expect(rightValue).toHaveAttribute('aria-invalid', 'true');
  await expect(rightValue).toBeVisible();
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await rightValue.fill('2');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await form(page).getByRole('button', { name: 'Apply', exact: true }).click();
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
  await expect(compact(page)).toHaveText('[Approved] ? (([Score] >= 0.7) ? [Bonus] : MONEY(0, "USD")) : MONEY(0, "USD")');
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

  // Reopening retains stable structured content.
  await grid(page).getByRole('button', { name: 'Actions Band' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('RANGE([Score], 0.2, 1, {limit}, 2, 3)');
  await canvas(page).getByRole('button', { name: 'Formula actions', exact: true }).click();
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
  await canvas(page).getByRole('button', { name: 'Formula actions', exact: true }).click();
  await canvas(page).getByRole('button', { name: 'Copy formula', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Formula copied.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('[Price \\[USD\\]]');
});

import { expect, test, type Page } from '@playwright/test';
import { cell } from './grid-helpers';
import { setStructuredFormula } from './formula-helpers';

const grid = (page: Page) => page.getByRole('treegrid', { name: 'Materialized table' });
const form = (page: Page) => page.getByRole('form', { name: 'Calculated column settings' });
const guide = (page: Page) => form(page).getByRole('group', { name: 'Formula guide', exact: true });
const canvas = (page: Page) => page.getByRole('region', { name: 'Formula canvas' });
const rowPicker = (page: Page) => form(page).getByLabel('Preview row', { exact: true });
const rootTag = (page: Page) => canvas(page).locator('.formula-canvas-display .formula-value-tag');
const token = (page: Page, text: string, role: string) =>
  guide(page).getByRole('button', { name: `${text} · ${role}`, exact: true });
const lineTag = (page: Page, text: string, role: string) => token(page, text, role).locator('..').locator('.formula-value-tag');
const lineWarning = (page: Page, text: string, role: string) => token(page, text, role).locator('..').getByRole('img');

async function importRoster(page: Page) {
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'preview.csv', mimeType: 'text/csv',
    buffer: Buffer.from([
      'Employee,Quota,Approved,Score',
      'E0,100,true,0.5',
      'E1,200,false,0.7',
      'E2,,true,0.9',
    ].join('\n')),
  });
  await page.getByLabel('Type for Quota', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Approved', { exact: true }).selectOption('boolean');
  await page.getByLabel('Type for Score', { exact: true }).selectOption('ratio');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
}

async function authorDraw(page: Page) {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Generate column', exact: true }).click();
  const generator = page.getByRole('form', { name: 'Generate column settings' });
  await generator.getByLabel('Output column name').fill('Draw');
  await generator.getByLabel('Distribution', { exact: true }).selectOption('uniform');
  await generator.getByLabel('Lower bound', { exact: true }).fill('0.25');
  await generator.getByLabel('Upper bound', { exact: true }).fill('0.75');
  await generator.getByRole('button', { name: 'Apply' }).click();
  await expect(generator.getByRole('button', { name: 'Generate new draw' })).toBeVisible();
}

async function openCalculated(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  await form(page).getByLabel('Column name').fill(name);
  return form(page);
}

async function drawValues(page: Page, rows = 3) {
  return Promise.all(Array.from({ length: rows }, async (_, row) =>
    (await cell(grid(page), 4, row).textContent())?.trim() ?? ''));
}

test('preview row and the root/child value tags follow the active draw and null rows', async ({ page }) => {
  test.setTimeout(120000);
  await importRoster(page);
  await authorDraw(page);
  const draws = await drawValues(page);
  const settings = await openCalculated(page, 'Preview');
  await setStructuredFormula(page, '[Draw] * [Quota]');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('[Draw] * [Quota]');

  expect(await rowPicker(page).locator('option').allTextContents()).toEqual(['Row 1', 'Row 2', 'Row 3']);
  await expect(rootTag(page)).toHaveText(String(Number(draws[0]) * 100));
  await expect(lineTag(page, '[Draw]', 'Left operand')).toHaveText(draws[0]!);
  await expect(lineTag(page, '[Quota]', 'Right operand')).toHaveText('100');
  const pickerBox = await rowPicker(page).boundingBox();
  const tagBox = await rootTag(page).boundingBox();
  expect(pickerBox!.y + pickerBox!.height).toBeLessThanOrEqual(tagBox!.y);

  await rowPicker(page).selectOption({ label: 'Row 2' });
  await expect(rootTag(page)).toHaveText(String(Number(draws[1]) * 200));
  await expect(lineTag(page, '[Draw]', 'Left operand')).toHaveText(draws[1]!);
  await expect(lineTag(page, '[Quota]', 'Right operand')).toHaveText('200');
  await rowPicker(page).selectOption({ label: 'Row 3' });
  await expect(rootTag(page)).toHaveText('null');
  await expect(lineTag(page, '[Draw]', 'Left operand')).toHaveText(draws[2]!);
  await expect(lineTag(page, '[Quota]', 'Right operand')).toHaveText('null');

  // Apply, redraw the generator, and verify the reopened formula preview uses the new active draw.
  await settings.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Draw revision/ }).click();
  await page.getByRole('form', { name: 'Generate column settings' }).getByRole('button', { name: 'Generate new draw' }).click();
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Preview: Formula/ }).click();
  await expect(form(page)).toBeVisible();
  const currentDraw = await drawValues(page);
  expect(currentDraw).not.toEqual(draws);
  await expect(rootTag(page)).toHaveText(String(Number(currentDraw[0]) * 100));
  await rowPicker(page).selectOption({ label: 'Row 2' });
  await expect(rootTag(page)).toHaveText(String(Number(currentDraw[1]) * 200));
});

test('nested tags expose lazy skipped children and chevrons fold and open one level at a time', async ({ page }) => {
  test.setTimeout(120000);
  await importRoster(page);
  await authorDraw(page);
  const draws = await drawValues(page);
  await openCalculated(page, 'Branch');
  await setStructuredFormula(page, '[Approved] ? [Quota] : [Draw] * ([Quota] * 2)');
  await expect(canvas(page).getByLabel('Compact formula')).toBeVisible();

  // Row 1: approved, so the else subtree is skipped.
  await expect(rootTag(page)).toHaveText('100');
  await expect(lineTag(page, '[Approved]', 'Condition')).toHaveText('true');
  await expect(lineTag(page, '[Quota]', 'Then')).toHaveText('100');
  await expect(lineTag(page, '([Draw] * ([Quota] * 2))', 'Else')).toHaveText('Skipped');
  // Row 2: not approved, so the then subtree is skipped and the generated draw drives the else value.
  await rowPicker(page).selectOption({ label: 'Row 2' });
  const row2Expected = String(Number(draws[1]) * 200 * 2);
  await expect(rootTag(page)).toHaveText(row2Expected);
  await expect(lineTag(page, '[Approved]', 'Condition')).toHaveText('false');
  await expect(lineTag(page, '[Quota]', 'Then')).toHaveText('Skipped');
  await expect(lineTag(page, '([Draw] * ([Quota] * 2))', 'Else')).toHaveText(row2Expected);
  // Row 3: approved with a null quota.
  await rowPicker(page).selectOption({ label: 'Row 3' });
  await expect(rootTag(page)).toHaveText('null');
  await expect(lineTag(page, '[Approved]', 'Condition')).toHaveText('true');
  await expect(lineTag(page, '[Quota]', 'Then')).toHaveText('null');
  await expect(lineTag(page, '([Draw] * ([Quota] * 2))', 'Else')).toHaveText('Skipped');

  // Row 1 again; open the composite else with its chevron. Its immediate complex child stays compact.
  await rowPicker(page).selectOption({ label: 'Row 1' });
  const elseComposite = token(page, '([Draw] * ([Quota] * 2))', 'Else');
  await expect(elseComposite).toBeVisible();
  await expect(canvas(page).getByRole('button', { name: 'Open Else expression', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(token(page, '[Draw]', 'Left operand')).toHaveCount(0);
  // Chevrons expand only; selecting the skipped operand previews its subtree independently.
  await canvas(page).getByRole('button', { name: 'Open Else expression', exact: true }).click();
  await expect(lineTag(page, '[Draw]', 'Left operand')).toHaveText('Skipped');
  await elseComposite.click();
  await expect(lineTag(page, '[Draw]', 'Left operand')).toHaveText(draws[0]!);
  await expect(lineTag(page, '([Quota] * 2)', 'Right operand')).toHaveText('200');
  // The right child is itself a group and stays compact until opened.
  await expect(canvas(page).getByRole('button', { name: 'Open Right operand expression', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(token(page, '[Quota]', 'Left operand')).toHaveCount(0);
  await canvas(page).getByRole('button', { name: 'Open Right operand expression', exact: true }).click();
  await expect(lineTag(page, '[Quota]', 'Left operand')).toHaveText('100');
  await expect(lineTag(page, '2', 'Right operand')).toHaveText('2');

  // Folding a parent after a mode switch must not discard the hidden invalid child draft.
  await token(page, '2', 'Right operand').click();
  const value = form(page).getByLabel('Right operand value', { exact: true });
  const collapseElse = canvas(page).getByRole('button', { name: 'Collapse Else expression', exact: true });
  await value.fill('-');
  await collapseElse.click();
  await expect(value).toBeFocused();
  await form(page).getByLabel('Mode', { exact: true }).selectOption('expression');
  await form(page).getByLabel('Mode', { exact: true }).selectOption('conditional');
  await collapseElse.click();
  await expect(collapseElse).toHaveAttribute('aria-expanded', 'true');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await token(page, '2', 'Right operand').click();
  await expect(value).toHaveValue('-');
  await value.fill('2');

  await collapseElse.click();
  await expect(canvas(page).getByRole('button', { name: 'Open Else expression', exact: true })).toBeVisible();
  await expect(token(page, '[Draw]', 'Left operand')).toHaveCount(0);
  await canvas(page).getByRole('button', { name: 'Open Else expression', exact: true }).click();
  await expect(token(page, '[Draw]', 'Left operand')).toBeVisible();
  await expect(canvas(page).getByRole('button', { name: 'Open Right operand expression', exact: true })).toBeVisible();
  await expect(token(page, '[Quota]', 'Left operand')).toHaveCount(0);
  await canvas(page).getByRole('button', { name: 'Collapse Formula expression', exact: true }).click();
  await canvas(page).getByRole('button', { name: 'Open Formula expression', exact: true }).click();
  await expect(canvas(page).getByRole('button', { name: 'Open Else expression', exact: true })).toBeVisible();
  await expect(token(page, '[Draw]', 'Left operand')).toHaveCount(0);
});

test('pasting into a selected part refreshes only its tag while unrelated folded groups remain compact', async ({ page, context }) => {
  test.setTimeout(120000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await importRoster(page);
  await authorDraw(page);
  await openCalculated(page, 'Pasted');
  await setStructuredFormula(page, '[Approved] ? [Quota] : [Draw] * ([Quota] * 2)');

  const elseComposite = token(page, '([Draw] * ([Quota] * 2))', 'Else');
  await expect(elseComposite).toBeVisible();
  await expect(canvas(page).getByRole('button', { name: 'Open Else expression', exact: true })).toBeVisible();
  await token(page, '[Quota]', 'Then').click();
  await page.evaluate(() => navigator.clipboard.writeText('[Quota] * 2'));
  await canvas(page).getByRole('button', { name: 'Formula actions', exact: true }).click();
  await canvas(page).getByRole('button', { name: 'Paste into selected part', exact: true }).click();
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('[Approved] ? ([Quota] * 2) : ([Draw] * ([Quota] * 2))');
  await expect(canvas(page).getByRole('button', { name: 'Open Else expression', exact: true })).toBeVisible();
  await expect(token(page, '[Draw]', 'Left operand')).toHaveCount(0);
  await expect(lineTag(page, '([Quota] * 2)', 'Then')).toHaveText('200');
  await expect(lineTag(page, '([Draw] * ([Quota] * 2))', 'Else')).toHaveText('Skipped');
  await expect(canvas(page).getByRole('button', { name: 'Open Then expression', exact: true })).toBeVisible();
  await expect(rootTag(page)).toHaveText('200');
});

test('an empty input shows an empty preview picker and lets fixed formulas still validate', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.from('Employee,Quota\n'),
  });
  await page.getByLabel('Type for Quota', { exact: true }).selectOption('money');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
  await openCalculated(page, 'Empty preview');
  await expect(form(page).getByRole('status').filter({ hasText: 'No rows in the input.' })).toBeVisible();
  await expect(rowPicker(page)).toHaveCount(0);
  await setStructuredFormula(page, 'MONEY(5, "USD")');
  await expect(rootTag(page)).toHaveText('No rows');
  await expect(form(page).getByRole('region', { name: 'Calculation preview' })).toContainText('money (USD)');
});

test('the preview starts on the selected grid row and isolates warnings from a focused skipped branch', async ({ page }) => {
  await importRoster(page);
  await grid(page).getByRole('button', { name: 'Row 2', exact: true }).click();
  await openCalculated(page, 'Warnings');
  await expect(rowPicker(page).locator('option:checked')).toHaveText('Row 2');
  await setStructuredFormula(page, '[Approved] ? 1 / [Score] : 1 / ([Score] - [Score])');

  const elseText = '(1 / ([Score] - [Score]))';
  await expect(rootTag(page)).toHaveText('null');
  await expect(lineTag(page, elseText, 'Else')).toHaveText('null');
  await expect(lineWarning(page, elseText, 'Else')).toHaveAccessibleName(/Warnings: division by zero/);
  await expect(rootTag(page).locator('..').getByRole('img', { name: /Warnings/ })).toBeVisible();

  await rowPicker(page).selectOption({ label: 'Row 1' });
  await expect(rootTag(page)).toHaveText('2');
  await expect(lineTag(page, elseText, 'Else')).toHaveText('Skipped');
  await expect(rootTag(page).locator('..').getByRole('img', { name: /Warnings/ })).toHaveCount(0);

  // Selecting the skipped branch previews it independently without changing the root result.
  await token(page, elseText, 'Else').click();
  await expect(lineTag(page, elseText, 'Else')).toHaveText('null');
  await expect(lineWarning(page, elseText, 'Else')).toHaveAccessibleName(/Warnings: division by zero/);
  await expect(rootTag(page)).toHaveText('2');

  const editor = form(page).getByRole('textbox', { name: 'Else expression', exact: true });
  await expect(editor).toBeVisible();
  await editor.fill('1 /');
  await expect(editor).toHaveValue('1 /');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  // Folding the root does not silently discard the invalid local draft.
  await canvas(page).getByRole('button', { name: 'Collapse Formula expression' }).click();
  await expect(editor).toHaveValue('1 /');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
});

test('currency diagnostics identify the incompatible operand', async ({ page }) => {
  await importRoster(page);
  await openCalculated(page, 'Currency');
  await setStructuredFormula(page, '[Quota] + MONEY(1, "USD")');
  await token(page, 'MONEY(1, "USD")', 'Right operand').click();
  await form(page).getByLabel('Right operand currency', { exact: true }).fill('EUR');
  const rightLine = token(page, 'MONEY(1, "EUR")', 'Right operand').locator('..');
  await expect(rightLine.getByRole('alert')).toContainText('Operands have incompatible units or currencies for add.');
  await expect(rightLine.getByRole('alert')).toContainText('Use operands with compatible units or currencies for this operation.');
  await expect(token(page, '[Quota]', 'Left operand').locator('..').getByRole('alert')).toHaveCount(0);
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
});

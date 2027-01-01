import { expect, test, type Page } from '@playwright/test';
import { cell } from './grid-helpers';
import { chooseOperation } from './formula-helpers';
import { setStructuredFormula } from './formula-helpers';

const grid = (page: Page) => page.getByRole('treegrid', { name: 'Materialized table' });
const form = (page: Page) => page.getByRole('form', { name: 'Calculated column settings' });
const guide = (page: Page) => form(page).getByRole('group', { name: 'Formula guide', exact: true });
const canvas = (page: Page) => page.getByRole('region', { name: 'Formula canvas' });
const compact = (page: Page) => canvas(page).getByLabel('Compact formula');
const rowPicker = (page: Page) => form(page).getByLabel('Preview row', { exact: true });
const visibleEditors = (page: Page) => canvas(page).locator('.formula-inline-editor:not([hidden])');
const rootTag = (page: Page) => canvas(page).locator('.formula-canvas-display .formula-value-tag');
const rowByLabel = (page: Page, label: string) => guide(page).getByRole('group', { name: `${label} slot`, exact: true });
const lineTag = (page: Page, text: string, role: string) => tokenButton(page, text, role).locator('..').locator('.formula-value-tag');
const tokenButton = (page: Page, text: string, role: string) =>
  canvas(page).getByRole('button', { name: `${text} · ${role}`, exact: true });

async function importTable(page: Page, rows = 3) {
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  const data = [
    'Employee,Revenue,Cost,Fee,Units,Flag,Score',
    'E0,100,20,10,4,true,0.1',
    'E1,200,40,30,8,false,0.5',
    'E2,50,,25,5,true,0.9',
  ].slice(0, rows + 1);
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'plan.csv', mimeType: 'text/csv', buffer: Buffer.from(data.join('\n')),
  });
  await page.getByLabel('Type for Revenue', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Cost', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Fee', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Units', { exact: true }).selectOption('ratio');
  await page.getByLabel('Type for Flag', { exact: true }).selectOption('boolean');
  await page.getByLabel('Type for Score', { exact: true }).selectOption('ratio');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
}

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
  await page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'plan' }).click();
}

async function openCalculated(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  await form(page).getByLabel('Column name').fill(name);
  return form(page);
}

test('renders a nested formula as compact token rows with explicit grouping and one-level expansion', async ({ page }) => {
  test.setTimeout(120000);
  await importTable(page);
  await openCalculated(page, 'Margin');
  await setStructuredFormula(page, '([Revenue] + [Cost]) / [Units]');

  await expect(compact(page)).toHaveText('([Revenue] + [Cost]) / [Units]');
  await expect(rootTag(page)).toHaveText('30');
  await expect(rootTag(page)).toHaveAttribute('title', /money \(USD\)/);

  // The root is open one level: left composite, operator and right leaf are separate rows.
  const leftComposite = rowByLabel(page, 'Left operand');
  await expect(leftComposite.getByRole('button', { name: '([Revenue] + [Cost]) · Left operand', exact: true })).toBeVisible();
  await expect(leftComposite.locator('.formula-value-tag')).toHaveText('120');
  await expect(guide(page).getByRole('button', { name: '/ · Operation', exact: true })).toBeVisible();
  const rightLeaf = rowByLabel(page, 'Right operand');
  await expect(rightLeaf.getByRole('button', { name: '[Units] · Right operand', exact: true })).toBeVisible();
  await expect(rightLeaf.locator('.formula-value-tag')).toHaveText('4');
  // Opening the root did not also open its composite child.
  await expect(leftComposite.getByRole('button', { name: 'Open Left operand expression', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(guide(page).getByRole('button', { name: '[Revenue] · Left operand', exact: true })).toHaveCount(0);

  // Opening the composite reveals only its immediate children.
  await leftComposite.getByRole('button', { name: 'Open Left operand expression', exact: true }).click();
  await expect(guide(page).getByRole('button', { name: '[Revenue] · Left operand', exact: true })).toBeVisible();
  await expect(guide(page).getByRole('button', { name: '+ · Operation', exact: true })).toBeVisible();
  await expect(guide(page).getByRole('button', { name: '[Cost] · Right operand', exact: true })).toBeVisible();
  await expect(lineTag(page, '([Revenue] + [Cost])', 'Left operand')).toHaveText('120');
  await expect(lineTag(page, '[Revenue]', 'Left operand')).toHaveText('100');
  await expect(lineTag(page, '[Cost]', 'Right operand')).toHaveText('20');

  // Preview row changes refresh root and visible child tags.
  await rowPicker(page).selectOption({ label: 'Row 2' });
  await expect(rootTag(page)).toHaveText('30');
  await expect(lineTag(page, '([Revenue] + [Cost])', 'Left operand')).toHaveText('240');
  await expect(lineTag(page, '[Units]', 'Right operand')).toHaveText('8');
  await rowPicker(page).selectOption({ label: 'Row 3' });
  await expect(rootTag(page)).toHaveText('null');
  await expect(lineTag(page, '([Revenue] + [Cost])', 'Left operand')).toHaveText('null');
  await expect(lineTag(page, '[Units]', 'Right operand')).toHaveText('Skipped');
  await expect(lineTag(page, '[Revenue]', 'Left operand')).toHaveText('50');

  // The picker remains at the top of the canvas, aligned right, and does not overlap the token rail.
  const pickerBox = await rowPicker(page).boundingBox();
  const canvasBox = await canvas(page).boundingBox();
  const tagBox = await rootTag(page).boundingBox();
  expect(pickerBox!.y + pickerBox!.height).toBeLessThanOrEqual(tagBox!.y);
  const tokenBox = await tokenButton(page, '[Units]', 'Right operand').boundingBox();
  const railBox = await lineTag(page, '[Units]', 'Right operand').boundingBox();
  expect(tokenBox!.x + tokenBox!.width).toBeLessThan(railBox!.x);
  expect(railBox!.x + railBox!.width).toBeLessThanOrEqual(canvasBox!.x + canvasBox!.width);
  expect(Math.abs((pickerBox!.x + pickerBox!.width) - (canvasBox!.x + canvasBox!.width))).toBeLessThanOrEqual(24);

  // Explicit grouping remains visible even when precedence would allow omitting parentheses.
  await rowPicker(page).selectOption({ label: 'Row 1' });
  await setStructuredFormula(page, '[Revenue] + ([Cost] * 2)');
  await expect(compact(page)).toHaveText('[Revenue] + ([Cost] * 2)');
  await expect(rootTag(page)).toHaveText('140');
  await expect(guide(page).getByRole('button', { name: '([Cost] * 2) · Right operand', exact: true })).toBeVisible();

  // The removed per-slot chrome is no longer rendered.
  await expect(form(page).getByRole('button', { name: /^Apply (Left|Right|Operand|Condition|Then|Else)/ })).toHaveCount(0);
  await expect(form(page).getByRole('button', { name: /add operation/i })).toHaveCount(0);
  await expect(form(page).getByRole('button', { name: 'Edit as text', exact: true })).toHaveCount(0);
  await expect(form(page).getByRole('button', { name: /Collapse expression in/ })).toHaveCount(0);
  await expect(guide(page).locator('select[aria-label="Left"], select[aria-label="Right"], select[aria-label="Operand"], select[aria-label="Expression"]')).toHaveCount(0);
});

test('keeps one editing placeholder open and updates leaves, columns, literals and operators without losing siblings', async ({ page }) => {
  test.setTimeout(120000);
  await importTable(page);
  await openCalculated(page, 'Editable');
  await setStructuredFormula(page, '([Revenue] + [Cost]) / 4');
  await expect(visibleEditors(page)).toHaveCount(0);

  const leftComposite = rowByLabel(page, 'Left operand');
  await leftComposite.getByRole('button', { name: 'Open Left operand expression', exact: true }).click();

  // Change a column reference in the nested composite.
  await tokenButton(page, '[Revenue]', 'Left operand').click();
  await expect(visibleEditors(page)).toHaveCount(1);
  const columnPicker = form(page).getByLabel('Left operand column', { exact: true });
  await expect(columnPicker.locator('option:checked')).toHaveText('Revenue');
  await columnPicker.selectOption({ label: 'Fee' });
  await expect(compact(page)).toHaveText('([Fee] + [Cost]) / 4');
  await expect(lineTag(page, '([Fee] + [Cost])', 'Left operand')).toHaveText('30');
  await form(page).getByRole('button', { name: 'Source of Left operand: Column', exact: true }).click();
  await form(page).getByRole('menu', { name: 'Value source for Left operand', exact: true })
    .getByRole('menuitemradio', { name: 'Fixed value', exact: true }).click();
  await form(page).getByLabel('Left operand type', { exact: true }).selectOption('money');
  await form(page).getByLabel('Left operand value', { exact: true }).fill('10');
  await expect(compact(page)).toHaveText('(MONEY(10, "USD") + [Cost]) / 4');
  await form(page).getByRole('button', { name: 'Source of Left operand: Fixed value', exact: true }).click();
  await form(page).getByRole('menu', { name: 'Value source for Left operand', exact: true })
    .getByRole('menuitemradio', { name: 'Column', exact: true }).click();
  await form(page).getByLabel('Left operand column', { exact: true }).selectOption({ label: 'Fee' });
  await expect(compact(page)).toHaveText('([Fee] + [Cost]) / 4');
  await expect(form(page).getByRole('region', { name: 'Calculation preview' }).getByRole('listitem')).toHaveText(['7.5', '17.5', 'null']);

  // Select and change a literal; unrelated composite stays intact.
  await tokenButton(page, '4', 'Right operand').click();
  await expect(visibleEditors(page)).toHaveCount(1);
  const literalInput = form(page).getByLabel('Right operand value', { exact: true });
  await expect(literalInput).toBeVisible();
  await literalInput.fill('5');
  await expect(compact(page)).toHaveText('([Fee] + [Cost]) / 5');
  await expect(rootTag(page)).toHaveText('6');
  await expect(form(page).getByRole('region', { name: 'Calculation preview' }).getByRole('listitem')).toHaveText(['6', '14', 'null']);

  // Invalid literal stays visible, blocks Apply, and recovers without changing siblings.
  await literalInput.fill('-');
  await expect(literalInput).toHaveAttribute('aria-invalid', 'true');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await expect(visibleEditors(page)).toHaveCount(1);
  await literalInput.fill('5');
  await expect(literalInput).not.toHaveAttribute('aria-invalid', 'true');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await expect(compact(page)).toHaveText('([Fee] + [Cost]) / 5');

  // Select the operator; still exactly one editing placeholder.
  await guide(page).getByRole('button', { name: '/ · Operation', exact: true }).click();
  await expect(visibleEditors(page)).toHaveCount(1);
  await expect(form(page).getByLabel('Search operations', { exact: true })).toBeVisible();
  await chooseOperation(page, 'multiply');
  await expect(compact(page)).toHaveText('([Fee] + [Cost]) * 5');
  await expect(rootTag(page)).toHaveText('150');
  await expect(guide(page).getByRole('button', { name: '* · Operation', exact: true })).toBeVisible();
  await expect(leftComposite.getByRole('button', { name: '([Fee] + [Cost]) · Left operand', exact: true })).toBeVisible();

  // Wrap a leaf from its focused editor, complete the unfinished input, then edit a composite part as text.
  await tokenButton(page, '5', 'Right operand').click();
  await form(page).getByRole('button', { name: 'Apply operation', exact: true }).click();
  await chooseOperation(page, 'add');
  await expect(compact(page)).toHaveText('([Fee] + [Cost]) * (5 + …)');
  await form(page).getByRole('button', { name: 'Fixed value', exact: true }).click();
  await form(page).getByLabel('Right operand value', { exact: true }).fill('0');
  await expect(compact(page)).toHaveText('([Fee] + [Cost]) * (5 + 0)');
  await expect(visibleEditors(page)).toHaveCount(1);
  await leftComposite.getByRole('button', { name: '([Fee] + [Cost]) · Left operand', exact: true }).click();
  const partEditor = form(page).getByRole('textbox', { name: 'Left operand expression', exact: true });
  await expect(partEditor).toBeVisible();
  await partEditor.fill('[Revenue] + [Cost]');
  await expect(compact(page)).toHaveText('([Revenue] + [Cost]) * (5 + 0)');
  await expect(visibleEditors(page)).toHaveCount(1);
});

test('keeps Condition, Then, Else and range branches with cutoffs, returns and Otherwise', async ({ page }) => {
  test.setTimeout(120000);
  await importTable(page);
  await addVariable(page, 'limit', 'percentage', '0.8');
  await openCalculated(page, 'Branch');
  await setStructuredFormula(page, '[Flag] ? [Revenue] : [Cost] * 2');

  await expect(compact(page)).toHaveText('[Flag] ? [Revenue] : ([Cost] * 2)');
  await expect(guide(page).getByText('Condition', { exact: true })).toBeVisible();
  await expect(guide(page).getByText('Then', { exact: true })).toBeVisible();
  await expect(guide(page).getByText('Else', { exact: true })).toBeVisible();
  await expect(guide(page).getByRole('button', { name: '[Flag] · Condition', exact: true })).toBeVisible();
  await expect(guide(page).getByRole('button', { name: '[Revenue] · Then', exact: true })).toBeVisible();
  await expect(guide(page).getByRole('button', { name: '([Cost] * 2) · Else', exact: true })).toBeVisible();
  await expect(lineTag(page, '[Flag]', 'Condition')).toHaveText('true');
  await expect(lineTag(page, '[Revenue]', 'Then')).toHaveText('100');
  await expect(lineTag(page, '([Cost] * 2)', 'Else')).toHaveText('Skipped');

  await rowPicker(page).selectOption({ label: 'Row 2' });
  await expect(lineTag(page, '[Flag]', 'Condition')).toHaveText('false');
  await expect(lineTag(page, '[Revenue]', 'Then')).toHaveText('Skipped');
  await expect(lineTag(page, '([Cost] * 2)', 'Else')).toHaveText('80');

  // Range switch keeps meaningful labels, resolved intervals, cutoffs and Otherwise.
  await rowPicker(page).selectOption({ label: 'Row 1' });
  await setStructuredFormula(page, 'RANGE([Score], 0.2, 1, {limit}, 2, 3)');
  await expect(rootTag(page)).toHaveText('1');
  await expect(guide(page).getByText('Compare', { exact: true })).toBeVisible();
  await expect(guide(page).getByText('Cutoff 1', { exact: true })).toBeVisible();
  await expect(guide(page).getByText('Return 1', { exact: true })).toBeVisible();
  await expect(guide(page).getByText('Cutoff 2', { exact: true })).toBeVisible();
  await expect(guide(page).getByText('Return 2', { exact: true })).toBeVisible();
  await expect(guide(page).getByText('Otherwise', { exact: true })).toBeVisible();
  await expect(guide(page).getByText('≤ 0.2', { exact: true })).toBeVisible();
  await expect(guide(page).getByText('Current 80% · > 0.2 and ≤ 80%', { exact: true })).toBeVisible();
  await expect(guide(page).getByText('Otherwise > 80%', { exact: true })).toBeVisible();
  await expect(guide(page).getByRole('button', { name: '0.2 · Cutoff 1', exact: true })).toBeVisible();
  await expect(guide(page).getByRole('button', { name: '{limit} · Cutoff 2', exact: true })).toBeVisible();
  await expect(guide(page).getByRole('button', { name: '1 · Return 1', exact: true })).toBeVisible();
  await expect(guide(page).getByRole('button', { name: '3 · Otherwise', exact: true })).toBeVisible();

  await rowPicker(page).selectOption({ label: 'Row 2' });
  await expect(rootTag(page)).toHaveText('2');
  await rowPicker(page).selectOption({ label: 'Row 3' });
  await expect(rootTag(page)).toHaveText('3');
  await expect(lineTag(page, '3', 'Otherwise')).toHaveText('3');

  // Edit a cutoff through its focused token editor.
  await guide(page).getByRole('button', { name: '{limit} · Cutoff 2', exact: true }).click();
  await expect(visibleEditors(page)).toHaveCount(1);
  await form(page).getByLabel('Cutoff 2 source', { exact: true }).selectOption('fixed');
  await form(page).getByLabel('Cutoff 2 value', { exact: true }).fill('0.6');
  await expect(compact(page)).toHaveText('RANGE([Score], 0.2, 1, 0.6, 2, 3)');
  await expect(guide(page).getByText('> 0.2 and ≤ 0.6', { exact: true })).toBeVisible();
  await expect(guide(page).getByText('Otherwise > 0.6', { exact: true })).toBeVisible();
  await form(page).getByRole('button', { name: 'Remove cutoff 2', exact: true }).click();
  await expect(visibleEditors(page)).toHaveCount(0);
  await expect(compact(page)).toHaveText('RANGE([Score], 0.2, 1, 3)');
});

test('keeps clipboard actions in an overflow menu and preserves Cancel and final Apply', async ({ page, context }) => {
  test.setTimeout(120000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await importTable(page);
  await openCalculated(page, 'Saved');
  await setStructuredFormula(page, '[Revenue] * 2');

  await expect(canvas(page).getByRole('button', { name: 'Copy formula', exact: true })).toHaveCount(0);
  await canvas(page).getByRole('button', { name: 'Formula actions', exact: true }).click();
  await canvas(page).getByRole('button', { name: 'Copy formula', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Formula copied.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('[Revenue] * 2');

  await tokenButton(page, '2', 'Right operand').click();
  await canvas(page).getByRole('button', { name: 'Copy selected part', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Selected part copied.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('2');

  await page.evaluate(() => navigator.clipboard.writeText('[Revenue] * 5'));
  await canvas(page).getByRole('button', { name: 'Paste formula', exact: true }).click();
  await expect(compact(page)).toHaveText('[Revenue] * 5');

  await tokenButton(page, '5', 'Right operand').click();
  await page.evaluate(() => navigator.clipboard.writeText('2'));
  await canvas(page).getByRole('button', { name: 'Paste into selected part', exact: true }).click();
  await expect(compact(page)).toHaveText('[Revenue] * 2');

  await form(page).getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid(page), 7, 0)).toHaveText('200');
  await expect(cell(grid(page), 7, 1)).toHaveText('400');
  await expect(cell(grid(page), 7, 2)).toHaveText('100');

  await grid(page).getByRole('button', { name: 'Actions Saved' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  await setStructuredFormula(page, '[Revenue] * 99');
  await form(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(cell(grid(page), 7, 0)).toHaveText('200');

  await grid(page).getByRole('button', { name: 'Actions Saved' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  await expect(compact(page)).toHaveText('[Revenue] * 2');
});


test('edits a standalone token and replaces its source without retyping the formula', async ({ page }) => {
  await importTable(page);
  await openCalculated(page, 'Standalone');
  await setStructuredFormula(page, '[Units]');
  await tokenButton(page, '[Units]', 'Formula').click();
  await expect(visibleEditors(page)).toHaveCount(1);
  await form(page).getByRole('button', { name: 'Source of Formula: Column', exact: true }).click();
  await form(page).getByRole('menu', { name: 'Value source for Formula', exact: true })
    .getByRole('menuitemradio', { name: 'Fixed value', exact: true }).click();
  await expect(compact(page)).toHaveText('[Units]');
  await form(page).getByLabel('Formula value', { exact: true }).fill('0');
  await expect(compact(page)).toHaveText('0');
  const value = form(page).getByLabel('Formula value', { exact: true });
  await value.fill('-');
  await expect(value).toHaveAttribute('aria-invalid', 'true');
  await form(page).getByLabel('Mode', { exact: true }).selectOption('conditional');
  await expect(compact(page)).toHaveText('[Flag] ? 0 : 0');
  await form(page).getByLabel('Mode', { exact: true }).selectOption('expression');
  await tokenButton(page, '0', 'Formula').click();
  await expect(value).toHaveValue('-');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();

  await value.fill('2');
  await form(page).getByRole('button', { name: 'Source of Formula: Fixed value', exact: true }).click();
  await form(page).getByRole('menu', { name: 'Value source for Formula', exact: true })
    .getByRole('menuitemradio', { name: 'Column', exact: true }).click();
  await form(page).getByLabel('Formula column', { exact: true }).selectOption({ label: 'Units' });
  await expect(rootTag(page)).toHaveText('4');
  await form(page).getByRole('button', { name: 'Apply operation', exact: true }).click();
  await chooseOperation(page, 'add');
  await expect(compact(page)).toHaveText('[Units] + …');
  await form(page).getByRole('button', { name: 'Fixed value', exact: true }).click();
  await form(page).getByLabel('Right operand value', { exact: true }).fill('0');
  await expect(compact(page)).toHaveText('[Units] + 0');
  await expect(tokenButton(page, '[Units]', 'Left operand')).toBeVisible();
  await expect(rootTag(page)).toHaveText('4');
});

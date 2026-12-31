import { expect, test, type Page } from '@playwright/test';
import { cell } from './grid-helpers';

const grid = (page: Page) => page.getByRole('treegrid', { name: 'Materialized table' });
const form = (page: Page) => page.getByRole('form', { name: 'Calculated column settings' });
const guide = (page: Page) => form(page).getByRole('group', { name: 'Formula guide', exact: true });
const canvas = (page: Page) => page.getByRole('region', { name: 'Formula canvas' });
const formulaText = (page: Page) => form(page).getByRole('textbox', { name: 'Formula', exact: true });
const rowPicker = (page: Page) => form(page).getByLabel('Preview row', { exact: true });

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
  await formulaText(page).fill('[Draw] * [Quota]');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('[Draw] * [Quota]');

  expect(await rowPicker(page).locator('option').allTextContents()).toEqual(['Row 1', 'Row 2', 'Row 3']);
  const rootTag = () => canvas(page).locator('.formula-canvas-display .formula-value-tag');
  const rootOperation = guide(page).locator(':scope > .formula-operation');
  const rootSlots = rootOperation.locator(':scope > .formula-slot');
  const leftTag = () => rootSlots.nth(0).locator(':scope > .formula-slot-header .formula-value-tag');
  const rightTag = () => rootSlots.nth(1).locator(':scope > .formula-slot-header .formula-value-tag');

  await expect(rootTag()).toHaveText(String(Number(draws[0]) * 100));
  await expect(leftTag()).toHaveText(draws[0]!);
  await expect(rightTag()).toHaveText('100');
  const pickerBox = await rowPicker(page).boundingBox();
  const tagBox = await rootTag().boundingBox();
  expect(pickerBox!.y + pickerBox!.height).toBeLessThanOrEqual(tagBox!.y);

  await rowPicker(page).selectOption({ label: 'Row 2' });
  await expect(rootTag()).toHaveText(String(Number(draws[1]) * 200));
  await expect(leftTag()).toHaveText(draws[1]!);
  await expect(rightTag()).toHaveText('200');
  await rowPicker(page).selectOption({ label: 'Row 3' });
  await expect(rootTag()).toHaveText('null');
  await expect(leftTag()).toHaveText(draws[2]!);
  await expect(rightTag()).toHaveText('null');

  // Apply, redraw the generator, and verify the reopened formula preview uses the new active draw.
  await settings.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Draw revision/ }).click();
  await page.getByRole('form', { name: 'Generate column settings' }).getByRole('button', { name: 'Generate new draw' }).click();
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Preview: Formula/ }).click();
  await expect(form(page)).toBeVisible();
  const currentDraw = await drawValues(page);
  expect(currentDraw).not.toEqual(draws);
  await expect(canvas(page).locator('.formula-canvas-display .formula-value-tag')).toHaveText(String(Number(currentDraw[0]) * 100));
  await rowPicker(page).selectOption({ label: 'Row 2' });
  await expect(canvas(page).locator('.formula-canvas-display .formula-value-tag')).toHaveText(String(Number(currentDraw[1]) * 200));
});

test('nested tags expose lazy skipped children and chevrons fold and open one level at a time', async ({ page }) => {
  test.setTimeout(120000);
  await importRoster(page);
  await authorDraw(page);
  const draws = await drawValues(page);
  await openCalculated(page, 'Branch');
  await formulaText(page).fill('[Approved] ? [Quota] : [Draw] * ([Quota] * 2)');
  await expect(canvas(page).getByLabel('Compact formula')).toBeVisible();

  const rootTag = () => canvas(page).locator('.formula-canvas-display .formula-value-tag');
  const conditionalSlots = guide(page).locator(':scope > .formula-conditional > .formula-slot');
  const slotTag = (index: number) => conditionalSlots.nth(index).locator(':scope > .formula-slot-header .formula-value-tag').first();
  // Row 1: approved, so the else subtree is skipped.
  await expect(rootTag()).toHaveText('100');
  await expect(slotTag(0)).toHaveText('true');
  await expect(slotTag(1)).toHaveText('100');
  await expect(slotTag(2)).toHaveText('Skipped');
  // Row 2: not approved, so the then subtree is skipped and the generated draw drives the else value.
  await rowPicker(page).selectOption({ label: 'Row 2' });
  const row2Expected = String(Number(draws[1]) * 200 * 2);
  await expect(rootTag()).toHaveText(row2Expected);
  await expect(slotTag(0)).toHaveText('false');
  await expect(slotTag(1)).toHaveText('Skipped');
  await expect(slotTag(2)).toHaveText(row2Expected);
  // Row 3: approved with a null quota.
  await rowPicker(page).selectOption({ label: 'Row 3' });
  await expect(rootTag()).toHaveText('null');
  await expect(slotTag(0)).toHaveText('true');
  await expect(slotTag(1)).toHaveText('null');
  await expect(slotTag(2)).toHaveText('Skipped');

  // Row 1 again; open the composite else with its chevron. Its immediate complex child stays compact.
  await rowPicker(page).selectOption({ label: 'Row 1' });
  const elseSlot = conditionalSlots.nth(2);
  await elseSlot.getByRole('button', { name: 'Collapse Else expression', exact: true }).click();
  await expect(elseSlot.getByRole('button', { name: 'Open Else expression', exact: true })).toBeVisible();
  await expect(elseSlot.locator(':scope > .formula-operation')).toHaveCount(0);
  await elseSlot.getByRole('button', { name: 'Open Else expression', exact: true }).click();
  const immediate = elseSlot.locator(':scope > .formula-operation > .formula-slot');
  await expect(immediate).toHaveCount(2);
  await expect(immediate.nth(0).locator(':scope > .formula-slot-header .formula-value-tag').first()).toHaveText(draws[0]!);
  // The right child is itself a group and stays compact (chevron points left) until opened.
  await expect(immediate.nth(1).getByRole('button', { name: 'Expand expression in Right', exact: true })).toBeVisible();
  await expect(immediate.nth(1).getByRole('button', { name: 'Open Right expression', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(immediate.nth(1).locator(':scope > .formula-operation')).toHaveCount(0);
  await immediate.nth(1).getByRole('button', { name: 'Open Right expression', exact: true }).click();
  const deep = immediate.nth(1).locator(':scope > .formula-operation > .formula-slot');
  await expect(deep.nth(0).locator(':scope > .formula-slot-header .formula-value-tag').first()).toHaveText('100');
  await expect(deep.nth(1).locator(':scope > .formula-slot-header .formula-value-tag').first()).toHaveText('2');
});

test('pasting into a selected part refreshes only its tag while unrelated folded groups remain compact', async ({ page, context }) => {
  test.setTimeout(120000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await importRoster(page);
  await authorDraw(page);
  await openCalculated(page, 'Pasted');
  await formulaText(page).fill('[Approved] ? [Quota] : [Draw] * ([Quota] * 2)');
  const conditionalSlots = guide(page).locator(':scope > .formula-conditional > .formula-slot');
  const thenSlot = conditionalSlots.nth(1);
  const elseSlot = conditionalSlots.nth(2);
  // Keep the else compact while editing the selected then part.
  await elseSlot.getByRole('button', { name: 'Collapse Else expression', exact: true }).click();
  await expect(elseSlot.getByRole('button', { name: 'Open Else expression', exact: true })).toBeVisible();
  await thenSlot.getByRole('button', { name: 'Apply Then', exact: true }).click();
  await expect(thenSlot.getByRole('button', { name: 'Expand expression in Then', exact: true })).toBeVisible();
  await page.evaluate(() => navigator.clipboard.writeText('[Quota] * 2'));
  await canvas(page).getByRole('button', { name: 'Paste into selected part', exact: true }).click();
  await expect(formulaText(page)).toHaveValue('[Approved] ? [Quota] * 2 : [Draw] * ([Quota] * 2)');
  await expect(elseSlot.getByRole('button', { name: 'Open Else expression', exact: true })).toBeVisible();
  await expect(elseSlot.locator(':scope > .formula-operation')).toHaveCount(0);
  await expect(thenSlot.getByRole('button', { name: 'Open Then expression', exact: true })).toBeVisible();
  await expect(thenSlot.locator('.formula-slot-compact-row .formula-value-tag')).toHaveText('200');
  await expect(canvas(page).locator('.formula-canvas-display .formula-value-tag')).toHaveText('200');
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
  await formulaText(page).fill('MONEY(5, "USD")');
  await expect(canvas(page).locator('.formula-canvas-display .formula-value-tag')).toHaveText('No rows');
  await expect(form(page).getByRole('region', { name: 'Calculation preview' })).toContainText('money (USD)');
});

test('the preview starts on the selected grid row and isolates warnings from a focused skipped branch', async ({ page }) => {
  await importRoster(page);
  await grid(page).getByRole('button', { name: 'Row 2', exact: true }).click();
  await openCalculated(page, 'Warnings');
  await expect(rowPicker(page).locator('option:checked')).toHaveText('Row 2');
  await formulaText(page).fill('[Approved] ? 1 / [Score] : 1 / ([Score] - [Score])');
  const root = canvas(page).locator('.formula-canvas-display');
  const elseSlot = guide(page).locator(':scope > .formula-conditional > .formula-slot').nth(2);
  await expect(root.locator('.formula-value-tag')).toHaveText('null');
  await expect(elseSlot.getByRole('img', { name: /Warnings: division by zero/ })).toBeVisible();
  await rowPicker(page).selectOption({ label: 'Row 1' });
  await expect(root.locator('.formula-value-tag')).toHaveText('2');
  await expect(elseSlot.locator(':scope > .formula-slot-header .formula-value-tag')).toHaveText('Skipped');
  await elseSlot.getByRole('button', { name: 'Edit as text', exact: true }).first().click();
  await expect(elseSlot.locator(':scope > .formula-slot-header .formula-value-tag')).toHaveText('null');
  await expect(elseSlot.getByRole('img', { name: /Warnings: division by zero/ })).toBeVisible();
  await expect(root.locator('.formula-value-tag')).toHaveText('2');
  await expect(root.getByRole('img', { name: /Warnings/ })).toHaveCount(0);

  const editor = elseSlot.getByRole('textbox', { name: 'Else text', exact: true });
  await editor.fill('1 /');
  await expect(elseSlot.locator(':scope > .formula-slot-header .formula-value-tag')).toHaveText('Awaiting input');
  await root.getByRole('button', { name: 'Collapse Formula expression' }).click();
  await expect(editor).toHaveValue('1 /');
  await elseSlot.getByRole('button', { name: 'Collapse Else expression' }).click();
  await expect(editor).toHaveValue('1 /');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
});

test('currency diagnostics identify the incompatible operand', async ({ page }) => {
  await importRoster(page);
  await openCalculated(page, 'Currency');
  await formulaText(page).fill('[Quota] + MONEY(1, "EUR")');
  const slots = guide(page).locator(':scope > .formula-operation > .formula-slot');
  await expect(slots.nth(1).getByRole('note')).toHaveText('Operands have incompatible units or currencies for add.');
  await expect(slots.nth(0).getByRole('note')).toHaveCount(0);
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
});

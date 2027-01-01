import { expect, test, type Page } from '@playwright/test';
import { cell } from './grid-helpers';
import {
  compactFormula, discardTextChanges, doneFormulaButton, editFormulaButton, formulaCanvas,
  setStructuredFormula, tokenButton, undoFormulaButton,
} from './formula-helpers';

const grid = (page: Page) => page.getByRole('treegrid', { name: 'Materialized table' });
const form = (page: Page) => page.getByRole('form', { name: 'Calculated column settings' });
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const actionsTrigger = (page: Page) => formulaCanvas(page).getByRole('button', { name: 'Formula actions', exact: true });
const diagnostics = (page: Page) => form(page).getByRole('alert', { name: 'Formula diagnostics', exact: true });

async function importTable(page: Page) {
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'text-undo.csv', mimeType: 'text/csv',
    buffer: Buffer.from([
      'Employee,Revenue,Cost,Units',
      'E0,100,20,4',
      'E1,200,40,8',
      'E2,50,10,5',
    ].join('\n')),
  });
  await page.getByLabel('Type for Revenue', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Cost', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Units', { exact: true }).selectOption('ratio');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
}

async function openCalculated(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  await form(page).getByLabel('Column name').fill(name);
  return form(page);
}

async function reopen(page: Page, name: string) {
  await grid(page).getByRole('button', { name: `Actions ${name}` }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  return form(page);
}

async function openActions(page: Page) {
  if (await actionsTrigger(page).getAttribute('aria-expanded') !== 'true') await actionsTrigger(page).click();
}

async function replaceText(page: Page, text: string) {
  const cm = page.locator('.cm-content');
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.insertText(text);
  await expect(cm).toHaveText(text);
}

test('uses one pencil and Done, validates on exit, and keeps local Undo/Redo separate from draft history', async ({ page }) => {
  test.setTimeout(120000);
  await importTable(page);
  let formEl = await openCalculated(page, 'TextHistory');
  await setStructuredFormula(page, '[Revenue] + [Cost]');
  await formEl.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid(page), 4, 0)).toHaveText('120');

  formEl = await reopen(page, 'TextHistory');
  const canvas = formulaCanvas(page);
  const cm = page.locator('.cm-content');
  await expect(editFormulaButton(page)).toBeVisible();
  for (const removed of ['Structured', 'Text', 'Apply text', 'Cancel text']) {
    await expect(canvas.getByRole('button', { name: removed, exact: true })).toHaveCount(0);
  }
  await expect(undoFormulaButton(page)).toBeDisabled();

  const undoPosition = await undoFormulaButton(page).boundingBox();
  // Mod+E enters the text session; new sessions start with empty local history.
  await page.keyboard.press(`${modifier}+e`);
  await expect(doneFormulaButton(page)).toBeVisible();
  await expect(doneFormulaButton(page)).toHaveText('Done');
  expect((await undoFormulaButton(page).boundingBox())?.x).toBe(undoPosition?.x);
  await expect(undoFormulaButton(page)).toBeDisabled();

  // Leaving without changes adds no draft history.
  await doneFormulaButton(page).press('Space');
  await expect(doneFormulaButton(page)).toHaveCount(0);
  await expect(undoFormulaButton(page)).toBeDisabled();

  // Local undo/redo stays on the text session and never crosses into guided history.
  await editFormulaButton(page).press('Enter');
  await expect(undoFormulaButton(page)).toBeDisabled();
  await replaceText(page, '[Revenue] * 2');
  await expect(undoFormulaButton(page)).toBeEnabled();
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('120');
  await undoFormulaButton(page).click();
  await expect(cm).toHaveText('[Revenue] + [Cost]');
  await expect(undoFormulaButton(page)).toBeDisabled();
  await openActions(page);
  await expect(canvas.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled();
  await canvas.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(cm).toHaveText('[Revenue] * 2');

  // The column-name field keeps native Undo while the formula has its own local history.
  const columnName = formEl.getByLabel('Column name');
  await columnName.press('End');
  await columnName.press('x');
  await expect(columnName).toHaveValue('TextHistoryx');
  await columnName.press(`${modifier}+z`);
  await expect(columnName).toHaveValue('TextHistory');
  await expect(cm).toHaveText('[Revenue] * 2');

  // Discard text changes appears only for edits, restores the entry state, and adds no entry.
  await expect(canvas.getByRole('button', { name: 'Discard text changes', exact: true })).toBeVisible();
  await canvas.getByRole('button', { name: 'Discard text changes', exact: true }).click();
  await expect(cm).not.toBeVisible();
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
  await expect(undoFormulaButton(page)).toBeDisabled();

  // A changed session accepted with Done adds exactly one guided history entry.
  await editFormulaButton(page).click();
  await replaceText(page, '[Revenue] * 3');
  await doneFormulaButton(page).click();
  await expect(compactFormula(page)).toHaveText('[Revenue] * 3');
  await expect(undoFormulaButton(page)).toBeEnabled();

  // A new text session still has empty local history even while guided history exists.
  await editFormulaButton(page).click();
  await expect(undoFormulaButton(page)).toBeDisabled();
  await page.keyboard.press(`${modifier}+z`);
  await expect(cm).toHaveText('[Revenue] * 3');
  await doneFormulaButton(page).click();
  await expect(undoFormulaButton(page)).toBeEnabled();
  await undoFormulaButton(page).click();
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
  await expect(undoFormulaButton(page)).toBeDisabled();
  await openActions(page);
  await canvas.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(compactFormula(page)).toHaveText('[Revenue] * 3');

  // Invalid Done keeps the text session editable and focuses the diagnostic.
  await editFormulaButton(page).click();
  await replaceText(page, '[Revenue] +');
  await expect(diagnostics(page)).toBeVisible();
  await doneFormulaButton(page).click();
  await expect(doneFormulaButton(page)).toBeVisible();
  await expect(diagnostics(page)).toBeFocused();
  await expect(cm).toBeVisible();
  await expect(cm).toHaveText('[Revenue] +');
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('300');

  // Mod+E validates the same way and also keeps the session open.
  await page.keyboard.press(`${modifier}+e`);
  await expect(doneFormulaButton(page)).toBeVisible();
  await expect(diagnostics(page)).toBeFocused();

  // Both advertised redo shortcuts work inside the text editor.
  await undoFormulaButton(page).click();
  await expect(cm).toHaveText('[Revenue] * 3');
  await expect(cm).toBeFocused();
  await page.keyboard.press(`${modifier}+y`);
  await expect(cm).toHaveText('[Revenue] +');
  await page.keyboard.press(`${modifier}+z`);
  await expect(cm).toHaveText('[Revenue] * 3');
  await page.keyboard.press(`${modifier}+Shift+z`);
  await expect(cm).toHaveText('[Revenue] +');

  // Discarding invalid text adds no guided history entry.
  await discardTextChanges(page);
  await expect(compactFormula(page)).toHaveText('[Revenue] * 3');
  await undoFormulaButton(page).click();
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
});

test('pastes a whole formula through the action menu into undoable local text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await importTable(page);
  await openCalculated(page, 'PasteText');
  await setStructuredFormula(page, '[Revenue] + [Cost]');
  await editFormulaButton(page).click();
  const cm = page.getByLabel('Formula text', { exact: true });
  await expect(cm).toBeFocused();
  await page.evaluate(() => navigator.clipboard.writeText('[Revenue] * 4'));
  await openActions(page);
  await formulaCanvas(page).getByRole('button', { name: 'Paste formula', exact: true }).click();
  await expect(cm).toHaveText('[Revenue] * 4');
  await expect(undoFormulaButton(page)).toBeEnabled();
  await undoFormulaButton(page).click();
  await expect(cm).toHaveText('[Revenue] + [Cost]');
  await expect(undoFormulaButton(page)).toBeDisabled();
  await expect(formulaCanvas(page).getByRole('button', { name: 'Discard text changes', exact: true })).toHaveCount(0);
  await doneFormulaButton(page).click();
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
});

test('restores the selected repeated reference after Done and blocks text with the unfinished-input handoff', async ({ page }) => {
  test.setTimeout(120000);
  await importTable(page);
  await openCalculated(page, 'Repeated');
  await setStructuredFormula(page, 'ABS([Revenue] + [Revenue])');
  const canvas = formulaCanvas(page);
  const repeated = canvas.locator('.formula-canvas-token').filter({ hasText: '[Revenue]' });
  await repeated.nth(1).click();
  await editFormulaButton(page).click();
  const cm = page.locator('.cm-content');
  await expect(cm).toHaveText('ABS([Revenue] + [Revenue])');
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('[Revenue]');
  await page.keyboard.type('[Cost]');
  await doneFormulaButton(page).click();
  await expect(compactFormula(page)).toHaveText('ABS(([Revenue] + [Cost]))');
  await expect(tokenButton(page, '[Cost]', 'Right operand')).toHaveAttribute('aria-pressed', 'true');
  await expect(tokenButton(page, '[Cost]', 'Right operand')).toBeFocused();

  await openCalculated(page, 'Incomplete');
  await editFormulaButton(page).click();
  await expect(canvas.locator('[role="alert"]').filter({ hasText: 'Complete the unfinished inputs before switching to Text' })).toBeVisible();
  await expect(page.locator('.cm-content')).toHaveCount(0);
  await expect(canvas.getByRole('button', { name: 'Go to unfinished input', exact: true })).toBeFocused();
  await canvas.getByRole('button', { name: 'Go to unfinished input', exact: true }).click();
  await expect(canvas.locator('.formula-slot-button')).toBeFocused();
});

test('activates the pencil and Done with touch input', async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: test.info().project.use.baseURL as string, hasTouch: true, viewport: { width: 2200, height: 1100 },
  });
  const page = await context.newPage();
  await importTable(page);
  await openCalculated(page, 'TouchText');
  await setStructuredFormula(page, '[Revenue] + [Cost]');
  const tap = async (locator: ReturnType<typeof editFormulaButton>) => {
    const box = (await locator.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  await tap(editFormulaButton(page));
  await expect(page.locator('.cm-content')).toBeVisible();
  await expect(doneFormulaButton(page)).toBeVisible();
  await replaceText(page, '[Revenue] * 2');
  await tap(doneFormulaButton(page));
  await expect(compactFormula(page)).toHaveText('[Revenue] * 2');
  await expect(formulaCanvas(page).locator('.formula-canvas-display .formula-value-tag')).toHaveText('200');
  await context.close();
});

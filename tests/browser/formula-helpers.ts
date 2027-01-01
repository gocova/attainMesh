import { expect, type Page } from '@playwright/test';

export const calculatedForm = (page: Page) => page.getByRole('form', { name: 'Calculated column settings' });
export const formulaCanvas = (page: Page) => page.getByRole('region', { name: 'Formula canvas' });
export const compactFormula = (page: Page) => formulaCanvas(page).getByLabel('Compact formula');
export const editFormulaButton = (page: Page) =>
  formulaCanvas(page).getByRole('button', { name: 'Edit formula text', exact: true });
export const doneFormulaButton = (page: Page) =>
  formulaCanvas(page).getByRole('button', { name: 'Done', exact: true });
export const undoFormulaButton = (page: Page) =>
  formulaCanvas(page).getByRole('button', { name: 'Undo', exact: true });
export const tokenButton = (page: Page, text: string, role: string) =>
  formulaCanvas(page).getByRole('button', { name: `${text} · ${role}`, exact: true });
export const lineTag = (page: Page, text: string, role: string) =>
  tokenButton(page, text, role).locator('..').locator('.formula-value-tag');
export const visibleEditors = (page: Page) => formulaCanvas(page).locator('.formula-inline-editor:not([hidden])');
export const rootTag = (page: Page) => formulaCanvas(page).locator('.formula-canvas-display .formula-value-tag:visible');

export async function useFormula(page: Page) {
  const canvas = formulaCanvas(page);
  const trigger = canvas.getByText('Use formula…', { exact: true });
  if (!(await trigger.isVisible())) {
    await canvas.locator('.formula-row[data-selected="true"] > .formula-row-line .formula-source-tag').click();
  }
  await trigger.click();
}

const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

async function closeFormulaMenu(page: Page) {
  const trigger = formulaCanvas(page).getByRole('button', { name: 'Formula actions', exact: true });
  if (await trigger.getAttribute('aria-expanded') === 'true') await trigger.click();
}

async function completeEmptyRootForText(page: Page) {
  const slotEditor = formulaCanvas(page).locator('.formula-slot-editor:visible');
  if (!(await slotEditor.count())) return;
  const column = slotEditor.getByRole('button', { name: 'Column', exact: true });
  if (await column.isEnabled()) {
    await column.click();
    const select = formulaCanvas(page).getByLabel('Formula column', { exact: true });
    const value = await select.locator('option:not([disabled])').first().getAttribute('value');
    if (value) await select.selectOption(value);
    return;
  }
  const fixed = slotEditor.getByRole('button', { name: 'Fixed value', exact: true });
  await fixed.click();
  await formulaCanvas(page).getByLabel('Formula value', { exact: true }).fill('1');
}

export async function openTextMode(page: Page) {
  await closeFormulaMenu(page);
  await completeEmptyRootForText(page);
  const button = editFormulaButton(page);
  if (await button.count()) await button.click();
  await expect(page.locator('.cm-content')).toBeVisible();
}

export async function openStructuredMode(page: Page) {
  await closeFormulaMenu(page);
  const button = doneFormulaButton(page);
  if (await button.count()) await button.click();
  await expect(button).toHaveCount(0);
}

export async function discardTextChanges(page: Page) {
  const trigger = formulaCanvas(page).getByRole('button', { name: 'Formula actions', exact: true });
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
  await formulaCanvas(page).getByRole('button', { name: 'Discard text changes', exact: true }).click();
  await expect(page.locator('.cm-content')).not.toBeVisible();
}

/** Replace the complete formula through the Text mode CodeMirror editor. */
export async function setFormulaText(page: Page, text: string) {
  await openTextMode(page);
  const content = page.locator('.cm-content');
  await content.click();
  await page.keyboard.press(`${modifier}+a`);
  if (text) await page.keyboard.type(text);
  else await page.keyboard.press('Backspace');
  await expect(content).toHaveText(text);
}

/** Replace the complete formula through Text mode, then return to the structured canvas. */
export async function setStructuredFormula(page: Page, text: string) {
  await setFormulaText(page, text);
  await openStructuredMode(page);
}

const operationLabels: Readonly<Record<string, { readonly label: string; readonly symbol: string }>> = {
  negate: { label: 'Negate', symbol: '-' },
  abs: { label: 'Absolute value', symbol: 'ABS' },
  square: { label: 'Square', symbol: 'SQUARE' },
  sqrt: { label: 'Square root', symbol: 'SQRT' },
  not: { label: 'Not', symbol: 'NOT' },
  add: { label: 'Add', symbol: '+' },
  subtract: { label: 'Subtract', symbol: '-' },
  multiply: { label: 'Multiply', symbol: '*' },
  divide: { label: 'Divide', symbol: '/' },
  min: { label: 'Minimum', symbol: 'MIN' },
  max: { label: 'Maximum', symbol: 'MAX' },
  convert: { label: 'Convert currency', symbol: 'CONVERT' },
  power: { label: 'Power', symbol: 'POW' },
  root: { label: 'Root', symbol: 'ROOT' },
  gt: { label: 'Greater than', symbol: '>' },
  lt: { label: 'Less than', symbol: '<' },
  gte: { label: 'Greater than or equal', symbol: '>=' },
  lte: { label: 'Less than or equal', symbol: '<=' },
  eq: { label: 'Equal', symbol: '==' },
  ne: { label: 'Not equal', symbol: '<>' },
  and: { label: 'And', symbol: 'AND' },
  or: { label: 'Or', symbol: 'OR' },
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Choose an operation from the searchable teaching menu of the selected operator row. */
export async function chooseOperation(page: Page, operation: string) {
  const entry = operationLabels[operation];
  if (!entry) throw new Error(`Unknown operation: ${operation}`);
  const form = calculatedForm(page);
  const search = form.getByLabel('Search operations', { exact: true });
  await expect(search).toBeVisible();
  await search.fill(entry.label);
  const option = form.getByRole('button', {
    name: new RegExp(`^${escapeRegExp(entry.symbol)} ${escapeRegExp(entry.label)}(?: |$)`),
  });
  await expect(option).toHaveCount(1);
  await option.click();
}

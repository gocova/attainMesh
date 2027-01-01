import { expect, test, type Page } from '@playwright/test';
import { cell } from './grid-helpers';
import {
  chooseOperation, compactFormula, editorModeButton, formulaCanvas, lineTag, openStructuredMode, openTextMode, rootTag,
  setStructuredFormula, tokenButton,
} from './formula-helpers';

const grid = (page: Page) => page.getByRole('treegrid', { name: 'Materialized table' });
const form = (page: Page) => page.getByRole('form', { name: 'Calculated column settings' });
const guide = (page: Page) => form(page).getByRole('group', { name: 'Formula guide', exact: true });
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

async function importTable(page: Page) {
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'plan.csv', mimeType: 'text/csv',
    buffer: Buffer.from([
      'Employee,Revenue,Cost,Fee,Units,Score,Rate,Flag',
      'E0,100,20,10,4,0.5,2,true',
      'E1,200,40,30,8,0.5,4,false',
      'E2,50,,25,5,0.5,5,true',
    ].join('\n')),
  });
  await page.getByLabel('Type for Revenue', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Cost', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Fee', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Units', { exact: true }).selectOption('ratio');
  await page.getByLabel('Type for Score', { exact: true }).selectOption('ratio');
  await page.getByLabel('Type for Rate', { exact: true }).selectOption('ratio');
  await page.getByLabel('Type for Flag', { exact: true }).selectOption('boolean');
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

async function buildRevenuePlusCost(page: Page) {
  const formEl = form(page);
  await formEl.getByRole('button', { name: 'Column', exact: true }).click();
  await formEl.getByLabel('Formula column', { exact: true }).selectOption({ label: 'Revenue' });
  await formEl.getByRole('button', { name: 'Apply operation', exact: true }).click();
  await chooseOperation(page, 'add');
  const slot = formEl.locator('.formula-slot-editor');
  await slot.getByRole('button', { name: 'Column', exact: true }).click();
  await slot.getByLabel('Right operand column', { exact: true }).selectOption({ label: 'Cost' });
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
}

test('authors and edits a nested formula from the keyboard with completion, literals, wrapping, undo/redo and clipboard', async ({ page, context }) => {
  test.setTimeout(120000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await importTable(page);
  await addVariable(page, 'share', 'percentage', '0.5');
  await openCalculated(page, 'Keyboard');
  await buildRevenuePlusCost(page);
  await formulaCanvas(page).locator('.formula-canvas-display').focus();
  await page.keyboard.press('Escape');

  // There is no always-visible Formula textarea: the compact canvas is the structured surface.
  await expect(form(page).getByRole('textbox', { name: 'Formula', exact: true })).toHaveCount(0);
  await expect(form(page).getByLabel('Formula text', { exact: true })).toHaveCount(0);
  await expect(canvasHint(page)).toContainText('Enter edits');

  // Arrow keys move between visible token/operator buttons.
  const left = tokenButton(page, '[Revenue]', 'Left operand');
  await left.focus();
  await expect(left).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(tokenButton(page, '+', 'Operation')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(tokenButton(page, '[Cost]', 'Right operand')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowLeft');
  await expect(left).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(form(page).getByLabel('Left operand column', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(formulaCanvas(page).locator('.formula-canvas-display')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(left).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(left).toBeFocused();

  // '[' opens compatible column completion and filters as the user types.
  await page.keyboard.press('[');
  const columnSuggestions = form(page).getByRole('listbox', { name: 'Column suggestions' });
  await expect(columnSuggestions).toBeVisible();
  await expect(columnSuggestions).toContainText('Revenue');
  await expect(columnSuggestions).toContainText('Fee');
  await expect(columnSuggestions).toContainText('Units');
  await expect(form(page).getByLabel('Filter columns', { exact: true })).toBeFocused();
  await page.keyboard.type('Fee');
  await expect(columnSuggestions.locator('[role="option"]')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(compactFormula(page)).toHaveText('[Fee] + [Cost]');
  await expect(form(page).getByRole('region', { name: 'Calculation preview' }).getByRole('listitem')).toHaveText(['30', '70', 'null']);

  // '{' opens compatible global completion on a numeric token.
  await setStructuredFormula(page, '[Units] * [Score]');
  await tokenButton(page, '[Units]', 'Left operand').focus();
  await page.keyboard.press('{');
  const globalSuggestions = form(page).getByRole('listbox', { name: 'Global suggestions' });
  await expect(globalSuggestions).toBeVisible();
  await expect(globalSuggestions).toContainText('share');
  await expect(form(page).getByLabel('Filter globals', { exact: true })).toBeFocused();
  await page.keyboard.type('sha');
  await page.keyboard.press('Enter');
  await expect(compactFormula(page)).toHaveText('{share} * [Score]');

  // A number typed while a numeric literal is focused replaces it.
  await setStructuredFormula(page, '[Units] * 4');
  await tokenButton(page, '4', 'Right operand').focus();
  await page.keyboard.type('25');
  await expect(compactFormula(page)).toHaveText('[Units] * 25');
  await expect(form(page).getByLabel('Right operand value', { exact: true })).toHaveValue('25');
  await expect(form(page).getByRole('region', { name: 'Calculation preview' }).getByRole('listitem')).toHaveText(['100', '200', '125']);

  // An operator keyword and an operator symbol wrap the focused operand.
  await setStructuredFormula(page, '[Units] * 5');
  await tokenButton(page, '[Units]', 'Left operand').focus();
  await page.keyboard.type('ABS');
  await expect(compactFormula(page)).toHaveText('(ABS([Units])) * 5');
  await page.keyboard.press(`${modifier}+z`);
  await expect(compactFormula(page)).toHaveText('[Units] * 5');
  await tokenButton(page, '[Units]', 'Left operand').focus();
  await page.keyboard.type('MAX');
  await expect(compactFormula(page)).toHaveText('(MAX([Units], …)) * 5');
  await page.keyboard.press(`${modifier}+z`);
  await expect(compactFormula(page)).toHaveText('[Units] * 5');
  await tokenButton(page, '[Units]', 'Left operand').focus();
  await page.keyboard.press('+');
  await expect(compactFormula(page)).toHaveText('([Units] + …) * 5');

  // Backspace on an unambiguous binary with one unfinished input keeps its completed operand.
  const innerOperator = guide(page).getByRole('button', { name: '+ · Operation', exact: true });
  await innerOperator.focus();
  await page.keyboard.press('Backspace');
  await expect(compactFormula(page)).toHaveText('[Units] * 5');

  // Draft-level undo and redo cover wrapping and unwrapping.
  await page.keyboard.press(`${modifier}+z`);
  await expect(compactFormula(page)).toHaveText('([Units] + …) * 5');
  await page.keyboard.press(`${modifier}+Shift+z`);
  await expect(compactFormula(page)).toHaveText('[Units] * 5');

  // Choosing an explicit retained child removes the other branch.
  await setStructuredFormula(page, '[Units] * 4');
  await tokenButton(page, '*', 'Operation').click();
  await form(page).getByRole('button', { name: /^Keep right operand: 4/ }).click();
  await expect(compactFormula(page)).toHaveText('4');
  await expect(form(page).getByRole('region', { name: 'Calculation preview' }).getByRole('listitem')).toHaveText(['4', '4', '4']);

  // Copying with a token focused copies that token; pasting replaces the focused token.
  await setStructuredFormula(page, '[Units] * [Score]');
  const source = tokenButton(page, '[Units]', 'Left operand');
  await source.focus();
  await page.evaluate(() => navigator.clipboard.writeText('sentinel'));
  await page.keyboard.press(`${modifier}+c`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('[Units]');
  const target = tokenButton(page, '[Score]', 'Right operand');
  await target.focus();
  await page.evaluate(() => navigator.clipboard.writeText('[Rate]'));
  await page.keyboard.press(`${modifier}+v`);
  await expect(compactFormula(page)).toHaveText('[Units] * [Rate]');
  await page.keyboard.press(`${modifier}+z`);
  await expect(compactFormula(page)).toHaveText('[Units] * [Score]');
  await page.keyboard.press(`${modifier}+Shift+z`);
  await expect(compactFormula(page)).toHaveText('[Units] * [Rate]');

  // A pasted extremum remains a selectable expression with a value and canonical copy text.
  await tokenButton(page, '[Rate]', 'Right operand').focus();
  await page.evaluate(() => navigator.clipboard.writeText('MAX([Rate], 3)'));
  await page.keyboard.press(`${modifier}+v`);
  await expect(compactFormula(page)).toHaveText('[Units] * (MAX([Rate], 3))');
  await expect(lineTag(page, '(MAX([Rate], 3))', 'Right operand')).toHaveText('3');
  await tokenButton(page, '(MAX([Rate], 3))', 'Right operand').focus();
  await page.evaluate(() => navigator.clipboard.writeText('sentinel'));
  await page.keyboard.press(`${modifier}+c`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('MAX([Rate], 3)');
  await page.keyboard.press(`${modifier}+z`);
  await expect(compactFormula(page)).toHaveText('[Units] * [Rate]');

  await form(page).getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid(page), 8, 0)).toHaveText('8');
  await expect(cell(grid(page), 8, 1)).toHaveText('32');
  await expect(cell(grid(page), 8, 2)).toHaveText('25');
});

const canvasHint = (page: Page) => formulaCanvas(page).getByRole('status').filter({ hasText: 'columns' });

test('loads CodeMirror text mode lazily, round-trips a local text session, and preserves grouping and completion', async ({ page, context }) => {
  test.setTimeout(120000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await importTable(page);
  await addVariable(page, 'share', 'percentage', '0.5');
  await openCalculated(page, 'Text mode');
  const canvas = formulaCanvas(page);
  const formEl = form(page);

  // Build a complete structured formula without loading CodeMirror.
  await buildRevenuePlusCost(page);

  // CodeMirror is not requested until Text mode is first activated with Mod+E.
  const before = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name));
  expect(before.some(name => /formula-text-mode/.test(name))).toBe(false);
  await expect(page.locator('.cm-editor')).toHaveCount(0);
  await page.keyboard.press(`${modifier}+e`);
  await expect(page.locator('.cm-editor')).toBeVisible();
  await expect(page.getByLabel('Formula text', { exact: true })).toBeFocused();
  await expect(editorModeButton(page, 'Text')).toHaveAttribute('aria-pressed', 'true');
  const after = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name));
  expect(after.some(name => /formula-text-mode-.*\.js$/.test(name))).toBe(true);
  await expect(page.locator('.cm-content .formula-token-column').first()).toHaveText('[Revenue]');
  await expect(page.locator('.cm-content .formula-token-operation').first()).toHaveText('+');

  // Mod+E toggles back and forth without losing the editor document.
  await page.keyboard.press(`${modifier}+e`);
  await expect(editorModeButton(page, 'Structured')).toHaveAttribute('aria-pressed', 'true');
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
  await page.keyboard.press(`${modifier}+e`);
  await expect(editorModeButton(page, 'Text')).toHaveAttribute('aria-pressed', 'true');

  const cm = page.locator('.cm-content');
  await expect(cm).toHaveText('[Revenue] + [Cost]');
  // Valid text edits stay local until Apply text commits the session once.
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('([Revenue] * 2) + [Cost]');
  await expect(page.locator('.cm-content .formula-token-group').first()).toHaveText('(');
  await expect(page.locator('.cm-content .formula-token-literal').first()).toHaveText('2');
  await expect(rootTag(page)).toHaveText('120');
  await formEl.getByRole('button', { name: 'Apply text', exact: true }).click();
  await expect(rootTag(page)).toHaveText('220');
  await openStructuredMode(page);
  await expect(compactFormula(page)).toHaveText('([Revenue] * 2) + [Cost]');
  await expect(lineTag(page, '([Revenue] * 2)', 'Left operand')).toHaveText('200');
  await expect(lineTag(page, '[Cost]', 'Right operand')).toHaveText('20');
  await expect(canvas.getByRole('button', { name: 'Open Left operand expression', exact: true })).toHaveAttribute('aria-expanded', 'false');

  // Invalid text stays editable in the local session, does not overwrite the last valid tree, and blocks Mod+E switching.
  await openTextMode(page);
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('[Revenue] +');
  const diagnostics = formEl.getByRole('alert', { name: 'Formula diagnostics' });
  await expect(diagnostics).toBeVisible();
  await expect(diagnostics).toContainText(/characters/);
  await expect(rootTag(page)).toHaveText('220');
  await formEl.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cm).toBeFocused();
  await expect(formEl.getByRole('alert').filter({ hasText: 'Fix the text formula before applying.' })).toBeVisible();
  await expect(page.locator('.cm-content .cm-lintRange-error').first()).toBeVisible();
  await page.keyboard.press(`${modifier}+e`);
  await expect(cm).toBeVisible();
  await expect(cm).toHaveText('[Revenue] +');
  await formEl.getByRole('button', { name: 'Cancel text', exact: true }).click();
  await expect(compactFormula(page)).toHaveText('([Revenue] * 2) + [Cost]');

  // Bind-valid but type-invalid text also stays out of the shared structured draft.
  await openTextMode(page);
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('[Revenue] + MONEY(1, "EUR")');
  await expect(diagnostics).toContainText(/incompatible units or currencies/);
  await expect(rootTag(page)).toHaveText('220');
  await formEl.getByRole('button', { name: 'Cancel text', exact: true }).click();
  await expect(compactFormula(page)).toHaveText('([Revenue] * 2) + [Cost]');

  // Correct text and paste a nested formula through the real editor; Apply text commits once.
  await openTextMode(page);
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.evaluate(() => navigator.clipboard.writeText('([Revenue] + [Cost]) / [Units]'));
  await page.keyboard.press(`${modifier}+v`);
  await expect(cm).toHaveText('([Revenue] + [Cost]) / [Units]');
  await page.keyboard.press(`${modifier}+z`);
  await expect(cm).toHaveText('[Revenue] * 2 + [Cost]');
  await page.keyboard.press(`${modifier}+Shift+z`);
  await expect(cm).toHaveText('([Revenue] + [Cost]) / [Units]');
  await expect(diagnostics).toHaveCount(0);
  await expect(formEl.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await formEl.getByRole('button', { name: 'Apply text', exact: true }).click();
  await expect(rootTag(page)).toHaveText('30');
  await openStructuredMode(page);
  await expect(compactFormula(page)).toHaveText('([Revenue] + [Cost]) / [Units]');
  await page.keyboard.press(`${modifier}+z`);
  await expect(compactFormula(page)).toHaveText('([Revenue] * 2) + [Cost]');
  await page.keyboard.press(`${modifier}+Shift+z`);
  await expect(compactFormula(page)).toHaveText('([Revenue] + [Cost]) / [Units]');

  // Completion inside Text mode offers columns and globals.
  await openTextMode(page);
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('[] + [Cost]');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('Rev');
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('Revenue');
  await page.keyboard.press('Enter');
  await expect(cm).toHaveText('[Revenue] + [Cost]');
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('{sha');
  await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('share');
  await page.keyboard.press('Enter');
  await expect(cm).toHaveText('{share}');
  await expect(page.locator('.cm-content .formula-token-global').first()).toHaveText('{share}');

  // Final Apply commits the valid text draft and saves it.
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('[Revenue] * [Rate]');
  await formEl.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid(page), 8, 0)).toHaveText('200');
  await expect(cell(grid(page), 8, 1)).toHaveText('800');
  await expect(cell(grid(page), 8, 2)).toHaveText('250');

  // Cancelling an edited Text session leaves the saved calculation untouched.
  await grid(page).getByRole('button', { name: 'Actions Text mode' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  await openTextMode(page);
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('[Revenue] * 99');
  await formEl.getByRole('button', { name: 'Cancel text', exact: true }).click();
  await formEl.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(cell(grid(page), 8, 0)).toHaveText('200');
  await grid(page).getByRole('button', { name: 'Actions Text mode' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  await expect(compactFormula(page)).toHaveText('[Revenue] * [Rate]');
});

test('toggles Text mode with Mod+E and stays Structured with an error when the lazy chunk fails to load', async ({ page }) => {
  test.setTimeout(120000);
  await importTable(page);
  await openCalculated(page, 'Fallback');
  await buildRevenuePlusCost(page);
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
  await expect(editorModeButton(page, 'Structured')).toHaveAttribute('aria-pressed', 'true');

  await page.route(/formula-text-mode-.*\.js$/, route => route.abort());
  await page.keyboard.press(`${modifier}+e`);
  await expect(form(page).getByRole('alert', { name: 'Text editor error' })).toContainText(/Unable to load the text editor/i);
  await expect(page.locator('.cm-editor')).toHaveCount(0);
  await expect(editorModeButton(page, 'Structured')).toHaveAttribute('aria-pressed', 'true');
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
  await tokenButton(page, '[Revenue]', 'Left operand').click();
  await form(page).getByLabel('Left operand column', { exact: true }).selectOption({ label: 'Fee' });
  await expect(compactFormula(page)).toHaveText('[Fee] + [Cost]');
});

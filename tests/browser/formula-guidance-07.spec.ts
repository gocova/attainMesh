import { useFormula } from './formula-helpers';
import { expect, test, type Page } from '@playwright/test';
import { cell } from './grid-helpers';
import {
  compactFormula, formulaCanvas, setFormulaText, setStructuredFormula, tokenButton,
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
    name: 'guidance.csv', mimeType: 'text/csv',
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
  await page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'guidance' }).click();
}

async function openCalculated(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  await form(page).getByLabel('Column name', { exact: true }).fill(name);
  return form(page);
}

test('shows type-aware focused guidance, a teaching operator chooser, and a located correction for incompatible references', async ({ page }) => {
  test.setTimeout(120000);
  await importTable(page);
  await addVariable(page, 'share', 'percentage', '0.5');
  await openCalculated(page, 'Guided');
  await setStructuredFormula(page, '[Revenue] + [Cost]');

  // Focused guidance explains the expected value and type; the row result stays at the right edge.
  await tokenButton(page, '[Revenue]', 'Left operand').focus();
  const guidance = formulaCanvas(page).locator('.formula-token-guidance');
  await expect(guidance).toContainText('Pick a ratio or money (USD) column, or enter a number.');
  await expect(guidance).toContainText('Current [Revenue] is money (USD).');
  await expect(guidance).not.toContainText('Preview:');
  await expect(formulaCanvas(page).getByLabel('Value of Left operand: 100 · money (USD)')).toBeVisible();
  const leftColumn = form(page).getByLabel('Left operand column', { exact: true });
  await expect(leftColumn.locator('option').first()).toHaveText('Revenue');
  await expect(leftColumn.locator('option[value=""]')).toHaveCount(0);

  // The operator chooser is searchable and teaches each operation with a name and example.
  await tokenButton(page, '+', 'Operation').click();
  const search = form(page).getByLabel('Search operations', { exact: true });
  await expect(search).toBeVisible();
  const multiply = form(page).getByRole('button', { name: /^\* Multiply/ });
  await expect(multiply).toContainText('Multiply');
  await expect(multiply).toContainText('[Revenue] * 2');
  await expect(multiply).toBeEnabled();
  const square = form(page).getByRole('button', { name: /SQUARE Square/ });
  await expect(square).toBeDisabled();
  await expect(square).toContainText('Square requires a ratio operand.');
  const minimum = form(page).getByRole('button', { name: /MIN Minimum/ });
  await expect(minimum).toBeEnabled();
  await expect(minimum).toContainText('MIN([Revenue], [Cost])');
  const maximum = form(page).getByRole('button', { name: /MAX Maximum/ });
  await expect(maximum).toBeEnabled();
  await expect(maximum).toContainText('MAX([Revenue], [Cost])');
  await search.fill('Subtract');
  await expect(form(page).locator('.formula-operation-option')).toHaveCount(1);
  await form(page).getByRole('button', { name: /^- Subtract/ }).click();
  await expect(compactFormula(page)).toHaveText('[Revenue] - [Cost]');
  await expect(form(page).getByRole('region', { name: 'Calculation preview' }).getByRole('listitem')).toHaveText(['80', '160', 'null']);
  await expect(tokenButton(page, '-', 'Operation')).toBeFocused();
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();

  // In a Boolean slot, incompatible operations are disabled with a plain-language reason.
  await setStructuredFormula(page, '[Revenue] > [Cost] ? [Revenue] : [Cost]');
  await formulaCanvas(page).getByRole('button', { name: 'Open Condition expression', exact: true }).click();
  await tokenButton(page, '>', 'Operation').click();
  await form(page).getByLabel('Search operations', { exact: true }).fill('Add');
  const add = form(page).getByRole('button', { name: /^\+ Add/ });
  await expect(add).toBeDisabled();
  await expect(add).toContainText('requires a Boolean result');
  await page.keyboard.press('Escape');

  // An incompatible existing reference stays visible with an explanatory, enriched diagnostic.
  await setStructuredFormula(page, '[Revenue] + MONEY(1, "USD")');
  await tokenButton(page, 'MONEY(1, "USD")', 'Right operand').click();
  await form(page).getByLabel('Right operand currency', { exact: true }).fill('EUR');
  await expect(tokenButton(page, '[Revenue]', 'Left operand')).toBeVisible();
  await expect(tokenButton(page, 'MONEY(1, "EUR")', 'Right operand')).toBeVisible();
  const error = formulaCanvas(page).locator('.formula-part-error');
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(error).toContainText('Operands have incompatible units or currencies for add.');
  await expect(error).toContainText('[Revenue] is money (USD)');
  await expect(error).toContainText('MONEY(1, "EUR") is money (EUR)');
  await expect(error).toContainText('Use operands with compatible units or currencies for this operation.');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();

  // Completion only offers values compatible with the focused slot.
  await tokenButton(page, '[Revenue]', 'Left operand').focus();
  await page.keyboard.press('[');
  const columns = form(page).getByRole('listbox', { name: 'Column suggestions' });
  await expect(columns).not.toContainText('Revenue');
  await page.keyboard.press('Escape');
  await tokenButton(page, 'MONEY(1, "EUR")', 'Right operand').focus();
  await page.keyboard.press('{');
  const globals = form(page).getByRole('listbox', { name: 'Global suggestions' });
  await expect(globals).toContainText('share');
  await page.keyboard.press('Escape');

  // The incompatible reference remains visible and can be corrected to a compatible currency.
  await tokenButton(page, 'MONEY(1, "EUR")', 'Right operand').click();
  await form(page).getByLabel('Right operand currency', { exact: true }).fill('USD');
  await expect(compactFormula(page)).toHaveText('[Revenue] + MONEY(1, "USD")');
  await expect(formulaCanvas(page).locator('.formula-part-error')).toHaveCount(0);
  await expect(form(page).getByRole('region', { name: 'Calculation preview' }).getByRole('listitem')).toHaveText(['101', '201', '51']);
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();

  // Compatible columns are offered and can be chosen without leaving the keyboard.
  await tokenButton(page, '[Revenue]', 'Left operand').focus();
  await page.keyboard.press('[');
  const compatibleColumns = form(page).getByRole('listbox', { name: 'Column suggestions' });
  await expect(compatibleColumns).toContainText('Revenue');
  await expect(compatibleColumns).toContainText('Cost');
  await expect(compatibleColumns).toContainText('Fee');
  await expect(compatibleColumns).toContainText('Units');
  await expect(compatibleColumns).toContainText('Score');
  await page.keyboard.type('Fee');
  await page.keyboard.press('Enter');
  await expect(compactFormula(page)).toHaveText('[Fee] + MONEY(1, "USD")');
  await expect(form(page).getByRole('region', { name: 'Calculation preview' }).getByRole('listitem')).toHaveText(['11', '31', '26']);

  // Numeric literals expose a type-aware placeholder as well as the in-place guidance.
  await setStructuredFormula(page, '[Units] * 4');
  await tokenButton(page, '4', 'Right operand').focus();
  await expect(formulaCanvas(page).locator('.formula-token-guidance'))
    .toContainText('Pick a ratio or money column, or enter a number.');
  await expect(form(page).getByLabel('Right operand value', { exact: true }))
    .toHaveAttribute('placeholder', 'Enter a number');
});

test('groups operation choices by purpose with accessible names, search pruning, disabled reasons, and keyboard selection', async ({ page }) => {
  test.setTimeout(120000);
  await importTable(page);
  await openCalculated(page, 'Grouped');
  await setStructuredFormula(page, '[Revenue] * [Units]');
  await tokenButton(page, '*', 'Operation').click();
  for (const name of [
    'Arithmetic operations', 'Numeric functions operations', 'Currency operations', 'Comparisons operations', 'Logic operations',
  ]) {
    await expect(form(page).getByRole('group', { name, exact: true })).toBeVisible();
  }
  const search = form(page).getByLabel('Search operations', { exact: true });
  await search.fill('Convert');
  await expect(form(page).locator('.formula-operation-option')).toHaveCount(1);
  await expect(form(page).getByRole('group', { name: 'Currency operations', exact: true })).toBeVisible();
  await expect(form(page).getByRole('group', { name: 'Arithmetic operations', exact: true })).toHaveCount(0);
  const convert = form(page).getByRole('button', { name: /^CONVERT Convert currency/ });
  await expect(convert).toBeEnabled();
  await expect(convert).toContainText('CONVERT([Revenue], 0.92, "EUR")');
  await search.focus();
  await page.keyboard.press('Enter');
  await expect(compactFormula(page)).toHaveText('CONVERT([Revenue], [Units], "EUR")');
  await expect(tokenButton(page, 'CONVERT', 'Operation')).toBeFocused();
  await expect(formulaCanvas(page).getByLabel('Conversion direction')).toHaveText('USD → EUR · Output: money (EUR)');
  const target = formulaCanvas(page).getByLabel('Target currency', { exact: true });
  await expect(target).toHaveValue('EUR');
  await target.fill('US');
  await expect(target).toHaveAttribute('aria-invalid', 'true');
  await expect(formulaCanvas(page).getByLabel('Conversion direction')).toBeEmpty();
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await target.fill('GBP');
  await expect(formulaCanvas(page).getByLabel('Conversion direction')).toHaveText('USD → GBP · Output: money (GBP)');

  await tokenButton(page, 'CONVERT', 'Operation').click();
  await form(page).getByLabel('Search operations', { exact: true }).fill('Square');
  const square = form(page).getByRole('button', { name: /SQUARE Square/ });
  await expect(square).toBeDisabled();
  await expect(square).toContainText('Square requires a ratio operand.');

  await expect(square).toContainText('Keep one input before choosing a one-input operation.');
  await setStructuredFormula(page, 'ABS([Units])');
  await tokenButton(page, 'ABS', 'Operation').click();
  await search.fill('Convert');
  await expect(convert).toBeDisabled();
  await expect(convert).toContainText('CONVERT amount must be money.');
  await expect(convert).toContainText('CONVERT([Revenue], 0.92, "EUR")');

  await setStructuredFormula(page, 'ABS([Revenue])');
  await tokenButton(page, 'ABS', 'Operation').click();
  await search.fill('Revenue');
  const firstOption = form(page).locator('.formula-operation-option:enabled').first();
  await expect(firstOption).toContainText('Negate');
  await search.press('ArrowDown');
  await expect(firstOption).toBeFocused();
  await search.press('Enter');
  await expect(compactFormula(page)).toHaveText('-[Revenue]');
  await expect(tokenButton(page, '-', 'Operation')).toBeFocused();

  await setStructuredFormula(page, 'CONVERT([Revenue], [Units], "EUR") + MONEY(1, "EUR")');
  await tokenButton(page, '(CONVERT([Revenue], [Units], "EUR"))', 'Left operand').focus();
  await page.keyboard.type('ABS');
  await expect(compactFormula(page)).toHaveText('(ABS((CONVERT([Revenue], [Units], "EUR")))) + MONEY(1, "EUR")');

  await setStructuredFormula(page, '[Revenue] * [Units]');
  await tokenButton(page, '[Units]', 'Right operand').click();
  await useFormula(page);
  const convertOption = form(page).getByRole('button', { name: /^CONVERT Convert currency/ });
  await expect(convertOption).toBeDisabled();
  await expect(convertOption).toContainText('CONVERT amount must be money.');

  await setFormulaText(page, 'CONVERT([Revenue], [], "EUR")');
  await page.keyboard.press('Home');
  for (let i = 0; i < 'CONVERT([Revenue], ['.length; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.type('e');
  const completions = page.locator('.cm-tooltip-autocomplete');
  await expect(completions).toContainText('Score');
  await expect(completions).toContainText('Rate');
  await expect(completions).not.toContainText('Revenue');
  await expect(completions).not.toContainText('Fee');
});

test('opens and closes the help affordance with the keyboard, lists shortcuts, and returns focus to the formula', async ({ page }) => {
  test.setTimeout(120000);
  await importTable(page);
  await openCalculated(page, 'Help');
  const helpButton = formulaCanvas(page).getByRole('button', { name: 'Formula help', exact: true });
  await expect(helpButton).toHaveText('?');
  await expect(helpButton).toHaveAttribute('aria-expanded', 'false');
  await helpButton.focus();
  await page.keyboard.press('Enter');
  const help = form(page).getByRole('dialog', { name: 'Formula help' });
  await expect(help).toBeVisible();
  await expect(helpButton).toHaveAttribute('aria-expanded', 'true');
  for (const text of [
    'move between visible tokens, operators, and cutoffs',
    'Tab', 'Shift+Tab', 'Enter', 'Escape', 'Backspace', 'Delete',
    '[', '{', '0', '9', 'AND', 'OR', 'NOT', 'ABS', 'SQUARE', 'SQRT', 'POW', 'ROOT',
    'Mod+E', 'Ctrl+E', 'undo', 'redo',
    'Operators and examples', 'Multiply', '[Revenue] * 2',
    'COLUMN_ID', 'GLOBAL_ID', 'Preview and current row',
  ]) {
    await expect(help).toContainText(text);
  }
  await expect(help.getByRole('group', { name: 'Currency examples', exact: true }))
    .toContainText('CONVERT([Revenue], 0.92, "EUR")');

  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);
  await expect(formulaCanvas(page).locator('.formula-canvas-display').first()).toBeFocused();
  await expect(formulaCanvas(page).locator('.formula-keyboard-hint')).toContainText('Selected');

  await helpButton.focus();
  await page.keyboard.press('Enter');
  await expect(help).toBeVisible();
  await form(page).getByRole('button', { name: 'Close formula help', exact: true }).click();
  await expect(help).toHaveCount(0);
  await expect(formulaCanvas(page).locator('.formula-canvas-display').first()).toBeFocused();
});

test('supports nested If / else keyboard editing, chevron focus, preview row changes, copy/paste and Apply', async ({ page, context }) => {
  test.setTimeout(120000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await importTable(page);
  await openCalculated(page, 'Nested keys');
  await setStructuredFormula(page, '[Flag] ? [Revenue] : ([Cost] + [Fee])');
  await expect(compactFormula(page)).toHaveText('[Flag] ? [Revenue] : ([Cost] + [Fee])');
  await expect(formulaCanvas(page).locator('.formula-canvas-display .formula-value-tag')).toHaveText('100');

  // Keyboard expansion moves focus to the originating composite token without opening its editor.
  const openElse = formulaCanvas(page).getByRole('button', { name: 'Open Else expression', exact: true });
  await openElse.focus();
  await page.keyboard.press('Enter');
  await expect(openElse).toHaveCount(0);
  const elseToken = tokenButton(page, '([Cost] + [Fee])', 'Else');
  await expect(elseToken).toBeFocused();
  await expect(tokenButton(page, '[Cost]', 'Left operand')).toBeVisible();
  await expect(tokenButton(page, '[Fee]', 'Right operand')).toBeVisible();

  // Arrow navigation reaches nested tokens.
  await page.keyboard.press('ArrowDown');
  await expect(tokenButton(page, '[Cost]', 'Left operand')).toBeFocused();

  // Copy the focused nested token and paste it into its sibling.
  await page.keyboard.press(`${modifier}+c`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('[Cost]');
  await tokenButton(page, '[Fee]', 'Right operand').focus();
  await page.evaluate(() => navigator.clipboard.writeText('[Cost]'));
  await page.keyboard.press(`${modifier}+v`);
  await expect(compactFormula(page)).toHaveText('[Flag] ? [Revenue] : ([Cost] + [Cost])');

  // Changing the preview row refreshes root and visible child tags.
  const picker = form(page).getByLabel('Preview row', { exact: true });
  await picker.selectOption({ label: 'Row 2' });
  await expect(picker.locator('option:checked')).toHaveText('Row 2');
  const rootValue = formulaCanvas(page).locator('.formula-canvas-display .formula-value-tag');
  await expect(rootValue).toHaveText('80');
  await expect(tokenButton(page, '[Cost]', 'Left operand').locator('..').locator('.formula-value-tag')).toHaveText('40');
  await expect(tokenButton(page, '[Cost]', 'Right operand').locator('..').locator('.formula-value-tag')).toHaveText('40');

  // Copying with no token focused copies the whole canonical formula.
  await formulaCanvas(page).focus();
  await page.evaluate(() => navigator.clipboard.writeText('sentinel'));
  await page.keyboard.press(`${modifier}+c`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('[Flag] ? [Revenue] : [Cost] + [Cost]');

  const apply = form(page).getByRole('button', { name: 'Apply', exact: true });
  await apply.focus();
  await page.keyboard.press('Enter');
  await expect(cell(grid(page), 8, 0)).toHaveText('100');
  await expect(cell(grid(page), 8, 1)).toHaveText('80');
  await expect(cell(grid(page), 8, 2)).toHaveText('50');
});

test('keeps long labels, deep nesting and value tags readable and reachable at the narrow Inspector width', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'narrow.csv', mimeType: 'text/csv',
    buffer: Buffer.from([
      'Employee,A very long revenue column name that keeps going,Cost,Units,Flag',
      'E0,100,20,4,true',
      'E1,200,40,8,false',
      'E2,50,30,5,true',
    ].join('\n')),
  });
  const longLabel = 'A very long revenue column name that keeps going';
  await page.getByLabel(`Type for ${longLabel}`, { exact: true }).selectOption('money');
  await page.getByLabel('Type for Cost', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Units', { exact: true }).selectOption('ratio');
  await page.getByLabel('Type for Flag', { exact: true }).selectOption('boolean');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
  await openCalculated(page, 'Narrow');
  await setStructuredFormula(page, `(((([${longLabel}] + [Cost]) + [Cost]) + [Cost]) + [Cost]) * [Units]`);
  await expect(compactFormula(page)).toContainText(longLabel);

  const layoutAudit = async () => page.evaluate(() => {
    const canvas = document.querySelector<HTMLElement>('[aria-label="Formula canvas"]');
    if (!canvas) return { error: 'canvas missing' };
    const canvasRect = canvas.getBoundingClientRect();
    const overflow = { scrollWidth: canvas.scrollWidth, clientWidth: canvas.clientWidth };
    const violations: string[] = [];
    for (const line of Array.from(canvas.querySelectorAll<HTMLElement>('.formula-row-line'))) {
      if (line.closest('[hidden]') || line.getClientRects().length === 0) continue;
      const token = line.querySelector<HTMLElement>('.formula-token-button');
      const rail = line.querySelector<HTMLElement>('.formula-value-wrap');
      if (!token) continue;
      const tokenBox = token.getBoundingClientRect();
      if (tokenBox.left < canvasRect.left - 1 || tokenBox.right > canvasRect.right + 1) violations.push(`token outside canvas: ${tokenBox.left}-${tokenBox.right}`);
      if (token.scrollWidth > token.clientWidth + 1) violations.push(`token clipped: ${token.scrollWidth}>${token.clientWidth}`);
      if (rail) {
        const railBox = rail.getBoundingClientRect();
        if (railBox.left < tokenBox.right - 0.5) violations.push(`rail overlaps token: ${tokenBox.right}>${railBox.left}`);
        if (railBox.right > canvasRect.right + 1) violations.push(`rail outside canvas: ${railBox.right}`);
        if (Math.abs(railBox.top - tokenBox.top) > 4) violations.push(`rail misaligned: ${railBox.top} vs ${tokenBox.top}`);
      }
    }
    for (const display of Array.from(canvas.querySelectorAll<HTMLElement>('.formula-canvas-display'))) {
      if (display.closest('[hidden]') || display.getClientRects().length === 0) continue;
      if (display.scrollWidth > display.clientWidth + 1) violations.push(`display clipped: ${display.scrollWidth}>${display.clientWidth}`);
    }
    return { overflow, violations };
  });

  const initial = await layoutAudit();
  expect(initial.overflow.scrollWidth).toBeLessThanOrEqual(initial.overflow.clientWidth + 1);
  expect(initial.violations).toEqual([]);

  // Expand the nested chain through depth four and repeat the layout audit.
  for (let depth = 0; depth < 4; depth++) {
    const open = formulaCanvas(page).getByRole('button', { name: 'Open Left operand expression', exact: true });
    await expect(open).toHaveCount(1);
    await open.click();
  }
  const deepest = tokenButton(page, `[${longLabel}]`, 'Left operand');
  await expect(deepest).toBeVisible();
  const deepAudit = await layoutAudit();
  expect(deepAudit.overflow.scrollWidth).toBeLessThanOrEqual(deepAudit.overflow.clientWidth + 1);
  expect(deepAudit.violations).toEqual([]);

  // Controls stay visible and reachable.
  for (const name of ['Formula actions', 'Formula help', 'Edit formula text', 'Undo']) {
    await expect(formulaCanvas(page).getByRole('button', { name, exact: true })).toBeVisible();
  }
  for (const name of ['Cancel', 'Apply']) {
    await expect(form(page).getByRole('button', { name, exact: true })).toBeVisible();
  }
  await deepest.click();
  const row = deepest.locator('../..');
  const source = row.getByRole('button', { name: 'Source of Left operand: Column' });
  await source.click();
  const inputPicker = row.getByRole('menu', { name: 'Value source for Left operand' });
  await expect(inputPicker.getByRole('menuitem', { name: 'Use formula…' })).toBeVisible();
  await expect(deepest.locator('..').locator('.formula-value-tag')).toHaveText('100');
  const pickerAudit = await layoutAudit();
  expect(pickerAudit.overflow.scrollWidth).toBeLessThanOrEqual(pickerAudit.overflow.clientWidth + 1);
  expect(pickerAudit.violations).toEqual([]);
});


test('describes both operands of an invalid text draft using the draft tree', async ({ page }) => {
  await importTable(page);
  await openCalculated(page, 'Text diagnostics');
  await setFormulaText(page, '[Revenue] + MONEY(1, "EUR")');
  const diagnostics = form(page).getByRole('alert', { name: 'Formula diagnostics' });
  await expect(diagnostics).toContainText('[Revenue] is money (USD) and MONEY(1, "EUR") is money (EUR)');
  await expect(diagnostics).toContainText('characters');
});

import { expect, test, type Page } from '@playwright/test';
import { cell } from './grid-helpers';
import { useFormula, compactFormula, editorModeButton, formulaCanvas, lineTag, setStructuredFormula, tokenButton } from './formula-helpers';

const grid = (page: Page) => page.getByRole('treegrid', { name: 'Materialized table' });
const form = (page: Page) => page.getByRole('form', { name: 'Calculated column settings' });
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

async function importTable(page: Page) {
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'unified.csv', mimeType: 'text/csv',
    buffer: Buffer.from([
      'Employee,Revenue,Cost,Fee,Units,Score,Flag',
      'E0,100,20,10,4,0.5,true',
      'E1,200,40,30,8,1,false',
      'E2,50,,25,5,1.5,true',
    ].join('\n')),
  });
  await page.getByLabel('Type for Revenue', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Cost', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Fee', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Units', { exact: true }).selectOption('ratio');
  await page.getByLabel('Type for Score', { exact: true }).selectOption('ratio');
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
  await page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'unified' }).click();
}

async function openCalculated(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  await form(page).getByLabel('Column name').fill(name);
  return form(page);
}

test('starts empty, offers value sources, edits each source and fixed type, and restores source-menu focus', async ({ page }) => {
  await importTable(page);
  await addVariable(page, 'share', 'percentage', '0.5');
  await openCalculated(page, 'Sources');

  const canvas = formulaCanvas(page);
  await expect(canvas.locator('.formula-slot-button')).toContainText('…');
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('Awaiting input');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await expect(canvas.locator('.formula-slot-editor')).toBeVisible();
  await expect(canvas.getByRole('button', { name: 'Use formula…', exact: true })).toBeVisible();
  await expect(canvas.getByRole('button', { name: 'Edit formula text', exact: true })).toBeVisible();
  await expect(canvas.getByRole('button', { name: 'Column', exact: true })).toBeVisible();
  await expect(canvas.getByRole('button', { name: 'Fixed value', exact: true })).toBeVisible();
  await expect(canvas.getByRole('button', { name: 'Global', exact: true })).toBeVisible();

  // The empty column prompt is not a selectable actual value.
  await canvas.getByRole('button', { name: 'Column', exact: true }).click();
  const columnPicker = canvas.getByLabel('Formula column', { exact: true });
  await expect(columnPicker.locator('option').first()).toHaveAttribute('disabled', '');
  await columnPicker.selectOption({ label: 'Revenue' });
  await expect(compactFormula(page)).toHaveText('[Revenue]');
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('100');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await expect(canvas.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();

  // Source tag follows the value in the structure and switches source.
  const sourceTag = canvas.getByRole('button', { name: 'Source of Formula: Column', exact: true });
  await expect(sourceTag).toHaveText('Column');
  await sourceTag.click();
  const menu = canvas.getByRole('menu', { name: 'Value source for Formula', exact: true });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitemradio', { name: 'Column', exact: true })).toHaveAttribute('aria-checked', 'true');
  await menu.getByRole('menuitemradio', { name: 'Fixed value', exact: true }).click();
  await expect(compactFormula(page)).toHaveText('[Revenue]');
  await expect(canvas.getByLabel('Formula value', { exact: true })).toBeFocused();
  await page.keyboard.type('12');
  await expect(compactFormula(page)).toHaveText('12');
  await expect(canvas.getByRole('button', { name: 'Source of Formula: Fixed value', exact: true })).toBeVisible();

  // Edit each fixed data type and money currency.
  const type = form(page).getByLabel('Formula type', { exact: true });
  await type.selectOption('money');
  await expect(compactFormula(page)).toHaveText('MONEY(12, "USD")');
  await form(page).getByLabel('Formula currency', { exact: true }).fill('EUR');
  await expect(compactFormula(page)).toHaveText('MONEY(12, "EUR")');
  await type.selectOption('boolean');
  await form(page).getByLabel('Formula value', { exact: true }).selectOption('true');
  await expect(compactFormula(page)).toHaveText('TRUE');
  await type.selectOption('text');
  await form(page).getByLabel('Formula value', { exact: true }).fill('hello');
  await expect(compactFormula(page)).toHaveText('"hello"');

  // Keyboard source menu and focus restoration.
  const fixedTag = canvas.getByRole('button', { name: 'Source of Formula: Fixed value', exact: true });
  await fixedTag.focus();
  await page.keyboard.press('Enter');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitemradio', { name: /^Column/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(fixedTag).toBeFocused();

  // Reopen the source picker from the operation chooser without leaving two editors open.
  await useFormula(page);
  const search = form(page).getByRole('searchbox', { name: 'Search operations' });
  await expect(search).toBeFocused();
  await fixedTag.click();
  await expect(search).toHaveCount(0);
  await expect(menu.getByRole('menuitemradio', { name: 'Column', exact: true })).toBeFocused();

  // Switch to a global source and back to a column.
  await menu.getByRole('menuitemradio', { name: 'Global', exact: true }).click();
  await expect(compactFormula(page)).toHaveText('"hello"');
  await canvas.getByLabel('Formula global', { exact: true }).selectOption({ label: 'share' });
  await expect(compactFormula(page)).toHaveText('{share}');
  await expect(canvas.getByRole('button', { name: 'Source of Formula: Global', exact: true })).toBeVisible();
  await canvas.getByRole('button', { name: 'Source of Formula: Global', exact: true }).click();
  await menu.getByRole('menuitemradio', { name: 'Column', exact: true }).click();
  await expect(compactFormula(page)).toHaveText('{share}');
  await canvas.getByLabel('Formula column', { exact: true }).selectOption({ label: 'Cost' });
  await expect(compactFormula(page)).toHaveText('[Cost]');
  await canvas.getByRole('button', { name: 'Source of Formula: Column', exact: true }).click();
  await menu.getByRole('menuitemradio', { name: 'Fixed value', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(compactFormula(page)).toHaveText('[Cost]');
  await expect(canvas.getByRole('button', { name: 'Source of Formula: Column', exact: true })).toBeFocused();

  // Existing incompatible reference remains visible with diagnostics.
  await setStructuredFormula(page, '[Revenue] + MONEY(1, "USD")');
  await tokenButton(page, 'MONEY(1, "USD")', 'Right operand').click();
  await form(page).getByLabel('Right operand currency', { exact: true }).fill('EUR');
  await tokenButton(page, '[Revenue]', 'Left operand').click();
  const leftColumn = form(page).getByLabel('Left operand column', { exact: true });
  await expect(leftColumn).toBeVisible();
  await expect(leftColumn.locator('option')).toContainText(['Revenue (incompatible)', 'Units', 'Score']);
  await expect(form(page).getByRole('alert', { name: 'Calculation error', exact: true })).toContainText('incompatible units or currencies');
  await expect(form(page).locator('.formula-part-error')).toContainText('[Revenue] is money (USD)');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
});

test('builds from an empty slot with Use formula…, keeps unfinished inputs focused, and supports explicit unwrap and undo', async ({ page }) => {
  await importTable(page);
  await openCalculated(page, 'Flow');
  const canvas = formulaCanvas(page);
  const guide = form(page).getByRole('group', { name: 'Formula guide', exact: true });

  // Text is blocked while structured slots are incomplete.
  await editorModeButton(page, 'Text').click();
  await expect(canvas.locator('[role="alert"]').filter({ hasText: 'Complete the unfinished inputs before switching to Text' })).toBeVisible();
  await expect(page.locator('.cm-content')).toHaveCount(0);
  await expect(canvas.getByRole('button', { name: 'Go to unfinished input', exact: true })).toBeFocused();
  await canvas.getByRole('button', { name: 'Go to unfinished input', exact: true }).click();
  await expect(canvas.locator('.formula-slot-button')).toBeFocused();

  // Build a calculation from the empty root.
  await canvas.getByRole('button', { name: 'Use formula…', exact: true }).click();
  const search = form(page).getByLabel('Search operations', { exact: true });
  await expect(search).toBeVisible();
  await search.fill('Add');
  await form(page).getByRole('button', { name: /^\+ Add/ }).click();
  await expect(compactFormula(page)).toHaveText('… + …');
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('Awaiting input');
  const leftSlot = guide.getByRole('group', { name: 'Left operand slot', exact: true });
  await expect(leftSlot.locator('.formula-slot-button')).toBeFocused();
  await expect(leftSlot.getByRole('group', { name: 'Value source for Left operand' })).toBeVisible();
  // Fill left and right inputs sequentially through the slot source editors.
  await leftSlot.getByRole('button', { name: 'Column', exact: true }).click();
  await leftSlot.getByLabel('Left operand column', { exact: true }).selectOption({ label: 'Revenue' });
  const rightSlot = guide.getByRole('group', { name: 'Right operand slot', exact: true });
  await rightSlot.locator('.formula-slot-button').click();
  await rightSlot.getByRole('button', { name: 'Column', exact: true }).click();
  await rightSlot.getByLabel('Right operand column', { exact: true }).selectOption({ label: 'Cost' });
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('120');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();

  // Wrap a leaf with unary ABS: selection moves to the new parent and preview updates.
  await tokenButton(page, '[Revenue]', 'Left operand').click();
  await useFormula(page);
  const chooserSearch = form(page).getByLabel('Search operations', { exact: true });
  await chooserSearch.fill('Absolute');
  const absOption = form(page).getByRole('button', { name: /^ABS Absolute value/ });
  await expect(absOption).toContainText('Before: [Revenue] → After: ABS([Revenue])');
  await absOption.click();
  await expect(compactFormula(page)).toHaveText('(ABS([Revenue])) + [Cost]');
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('120');
  await expect(tokenButton(page, '(ABS([Revenue]))', 'Left operand')).toHaveAttribute('aria-pressed', 'true');
  await expect(lineTag(page, '(ABS([Revenue]))', 'Left operand')).toHaveText('100');

  // Undo returns to the previous tree and useful selection; redo restores the wrap.
  await page.keyboard.press(`${modifier}+z`);
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
  await expect(tokenButton(page, '[Revenue]', 'Left operand')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press(`${modifier}+Shift+z`);
  await expect(compactFormula(page)).toHaveText('(ABS([Revenue])) + [Cost]');

  // Wrap the whole root with a binary operation; its unfinished input is focused and selected.
  await canvas.locator('.formula-canvas-display .formula-value-tag').click();
  await useFormula(page);
  await expect(form(page).getByLabel('Search operations', { exact: true })).toBeFocused();
  await form(page).getByLabel('Search operations', { exact: true }).fill('Multiply');
  const multiplyOption = form(page).getByRole('button', { name: /^\* Multiply/ });
  await expect(multiplyOption).toContainText('Additional input:');
  await multiplyOption.click();
  await expect(compactFormula(page)).toContainText(' * …');
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await expect(form(page).getByRole('button', { name: /Right operand.*unfinished input/ })).toBeFocused();
  const rootRight = guide.getByRole('group', { name: 'Right operand slot', exact: true }).last();
  await rootRight.getByRole('button', { name: 'Fixed value', exact: true }).click();
  await rootRight.getByLabel('Right operand value', { exact: true }).fill('2');
  await expect(compactFormula(page)).toHaveText('((ABS([Revenue])) + [Cost]) * 2');
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('240');

  // Explicit unwrap of a binary requires choosing the retained child.
  await tokenButton(page, '*', 'Operation').click();
  await expect(form(page).getByRole('button', { name: /^ABS Absolute value/ })).toBeDisabled();
  await expect(form(page).getByRole('button', { name: /^Keep left operand: \(\(ABS\(\[Revenue\]\)\) \+ \[Cost\]\)$/ })).toBeVisible();
  await form(page).getByRole('button', { name: /^Keep right operand: 2/ }).click();
  await expect(compactFormula(page)).toHaveText('2');
  await page.keyboard.press(`${modifier}+z`);
  await expect(compactFormula(page)).toHaveText('((ABS([Revenue])) + [Cost]) * 2');

  // Unary remove is explicit and separate from undo history.
  await tokenButton(page, '*', 'Operation').click();
  await form(page).getByRole('button', { name: /^Keep left operand/ }).click();
  await expect(compactFormula(page)).toHaveText('(ABS([Revenue])) + [Cost]');
  const folded = canvas.getByRole('button', { name: 'Open Left operand expression', exact: true });
  await expect(folded).toHaveCount(0);
  await tokenButton(page, 'ABS', 'Operation').click();
  await form(page).getByRole('button', { name: 'Remove operation', exact: true }).click();
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
  await page.keyboard.press(`${modifier}+z`);
  await expect(compactFormula(page)).toHaveText('(ABS([Revenue])) + [Cost]');

  // Extending a populated leaf retains it and has one undo step.
  await tokenButton(page, '[Cost]', 'Right operand').click();
  await useFormula(page);
  await form(page).getByLabel('Search operations', { exact: true }).fill('Add');
  await form(page).getByRole('button', { name: /^\+ Add/ }).click();
  await expect(compactFormula(page)).toHaveText('(ABS([Revenue])) + ([Cost] + …)');
  await expect(form(page).getByRole('button', { name: /Right operand.*unfinished input/ })).toBeFocused();
  await canvas.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(compactFormula(page)).toHaveText('(ABS([Revenue])) + [Cost]');
});

for (const direction of ['inside out', 'outside in'] as const) {
  test(`builds and saves the same ordered division from ${direction}`, async ({ page }) => {
    await importTable(page);
    const inspector = await openCalculated(page, 'Margin per unit');
    const guide = inspector.getByRole('group', { name: 'Formula guide', exact: true });
    const canvas = formulaCanvas(page);
    const currentSlot = () => guide.locator('.formula-slot-button[aria-pressed="true"]').locator('../..');
    async function column(label: string) {
      const slot = currentSlot();
      await slot.getByRole('button', { name: 'Column', exact: true }).click();
      await slot.getByRole('combobox', { name: / column$/ }).selectOption({ label });
    }
    async function operation(label: string) {
      await useFormula(page);
      const search = inspector.getByRole('searchbox', { name: 'Search operations' });
      await expect(search).toBeFocused();
      await search.fill(label);
      await search.press('Enter');
      await expect(guide.locator('.formula-slot-button[aria-pressed="true"]')).toBeFocused();
      await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('Awaiting input');
    }
    const info = currentSlot().getByRole('button', { name: 'Why is Global unavailable?' });
    await info.focus();
    await info.press('Enter');
    await expect(currentSlot().getByRole('status').filter({ hasText: 'No compatible globals' })).toBeVisible();
    await info.click();
    if (direction === 'inside out') {
      await column('Revenue');
      await operation('Subtract');
      await column('Cost');
      await canvas.locator('.formula-canvas-display .formula-value-tag').click();
      await operation('Divide');
    } else {
      await operation('Divide');
      await operation('Subtract');
      await column('Revenue');
      await guide.locator('[data-formula-path="left/right"] > .formula-row-line .formula-slot-button').click();
      await column('Cost');
      await guide.locator('[data-formula-path="right"] > .formula-row-line .formula-slot-button').click();
    }
    await column('Units');
    await expect(compactFormula(page)).toHaveText('([Revenue] - [Cost]) / [Units]');
    await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('20');
    await expect(inspector.getByRole('region', { name: 'Calculation preview' }).getByRole('listitem')).toHaveText(['20', '20', 'null']);
    if (direction === 'inside out') {
      await tokenButton(page, '/', 'Operation').click();
      const absolute = inspector.getByRole('button', { name: /^ABS Absolute value/ });
      await expect(absolute).toBeDisabled();
      await inspector.getByLabel('Input to keep for a one-input operation').selectOption('second');
      await expect(absolute).toContainText('After: ABS([Units])');
      await absolute.click();
      await expect(compactFormula(page)).toHaveText('ABS([Units])');
      await page.keyboard.press(`${modifier}+z`);
      await expect(compactFormula(page)).toHaveText('([Revenue] - [Cost]) / [Units]');
    }
    await inspector.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(grid(page).getByRole('columnheader', { name: /Margin per unit/ })).toBeVisible();
    await expect(cell(grid(page), 7, 0)).toHaveText('20');
    await expect(cell(grid(page), 7, 1)).toHaveText('20');
    await expect(cell(grid(page), 7, 2)).toHaveText('');
  });
}

test('keeps Text mode as a local transaction with Apply text, Cancel text, local undo, span handoff and final Apply', async ({ page }) => {
  test.setTimeout(120000);
  await importTable(page);
  await openCalculated(page, 'Session');
  const canvas = formulaCanvas(page);
  const formEl = form(page);

  await setStructuredFormula(page, '[Revenue] + [Cost]');
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');

  // A repeated label maps by position even when Text omits Structured grouping.
  await setStructuredFormula(page, 'ABS([Revenue] + [Revenue])');
  const sameReference = canvas.locator('.formula-canvas-token').filter({ hasText: '[Revenue]' });
  await sameReference.nth(1).click();
  await formEl.getByRole('button', { name: 'Edit formula text', exact: true }).click();
  const cm = page.locator('.cm-content');
  await expect(cm).toHaveText('ABS([Revenue] + [Revenue])');
  await page.keyboard.type('[Cost]');
  await expect(cm).toHaveText('ABS([Revenue] + [Cost])');
  await formEl.getByRole('button', { name: 'Cancel text', exact: true }).click();

  // Select a nested leaf, then enter Text mode; its span is selected in the editor.
  await setStructuredFormula(page, '[Revenue] + [Cost]');
  await tokenButton(page, '[Revenue]', 'Left operand').click();
  await formEl.getByRole('button', { name: 'Edit formula text', exact: true }).click();
  await expect(cm).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('[Revenue]');

  // Text edits remain local until Apply text.
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('[Revenue] * 2');
  await expect(cm).toHaveText('[Revenue] * 2');
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('120');
  await expect(formEl.getByRole('region', { name: 'Calculation preview' }).getByRole('listitem')).toHaveText(['120', '240', 'null']);

  await formEl.getByRole('button', { name: 'Apply text', exact: true }).click();
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('200');
  await expect(formEl.getByRole('region', { name: 'Calculation preview' }).getByRole('listitem')).toHaveText(['200', '400', '100']);

  // Text Apply ends the session; shared undo treats it as one change.
  await expect(editorModeButton(page, 'Structured')).toHaveAttribute('aria-pressed', 'true');
  await expect(compactFormula(page)).toHaveText('[Revenue] * 2');
  await page.keyboard.press(`${modifier}+z`);
  await expect(compactFormula(page)).toHaveText('[Revenue] + [Cost]');
  await page.keyboard.press(`${modifier}+Shift+z`);
  await expect(compactFormula(page)).toHaveText('[Revenue] * 2');

  // Local CodeMirror undo/redo works on the local draft; Cancel text restores the entry state.
  await formEl.getByRole('button', { name: 'Text', exact: true }).click();
  await page.keyboard.press(`${modifier}+z`);
  await expect(cm).toHaveText('[Revenue] * 2');
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('[Revenue] * 3');
  await expect(cm).toHaveText('[Revenue] * 3');
  await page.keyboard.press(`${modifier}+z`);
  await expect(cm).toHaveText('[Revenue] * 2');
  await page.keyboard.press(`${modifier}+Shift+z`);
  await expect(cm).toHaveText('[Revenue] * 3');
  await formEl.getByRole('button', { name: 'Cancel text', exact: true }).click();
  await expect(page.locator('.cm-content')).not.toBeVisible();
  await expect(compactFormula(page)).toHaveText('[Revenue] * 2');

  // Invalid local text stays editable and cannot overwrite the last valid tree; Mod+E validates like Apply.
  await formEl.getByRole('button', { name: 'Text', exact: true }).click();
  await expect(cm).toBeVisible();
  await expect(cm).toHaveText('[Revenue] * 2');
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('[Revenue] +');
  await expect(cm).toHaveText('[Revenue] +');
  await expect(formEl.getByRole('alert', { name: 'Formula diagnostics', exact: true })).toBeVisible();
  await page.keyboard.press(`${modifier}+e`);
  await expect(cm).toBeVisible();
  await expect(cm).toHaveText('[Revenue] +');
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('200');
  await formEl.getByRole('button', { name: 'Cancel text', exact: true }).click();
  await expect(compactFormula(page)).toHaveText('[Revenue] * 2');

  // Final inspector Apply commits valid text first, then saves the command.
  await formEl.getByRole('button', { name: 'Text', exact: true }).click();
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('[Revenue] * [Units]');
  await formEl.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid(page), 7, 0)).toHaveText('400');
  await expect(cell(grid(page), 7, 1)).toHaveText('1600');
  await expect(cell(grid(page), 7, 2)).toHaveText('250');
});

test('moves the column name validation next to and associated with the name field', async ({ page }) => {
  await importTable(page);
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  const formEl = form(page);
  await formEl.getByRole('button', { name: 'Column', exact: true }).click();
  await formEl.getByLabel('Formula column', { exact: true }).selectOption({ label: 'Revenue' });
  await formEl.getByRole('button', { name: 'Apply', exact: true }).click();
  const nameInput = formEl.getByLabel('Column name', { exact: true });
  await expect(nameInput).toBeFocused();
  await expect(nameInput).toHaveAttribute('aria-invalid', 'true');
  await expect(nameInput).toHaveAttribute('aria-describedby', 'column-name-error');
  await expect(formEl.locator('#column-name-error')).toHaveText('Enter a column name.');
});

test('canvas selection is path-aware, separates hover from selection, traverses by keyboard, and opens ancestors', async ({ page }) => {
  await importTable(page);
  await openCalculated(page, 'Canvas');
  await setStructuredFormula(page, '([Revenue] + [Cost]) / [Units]');
  const canvas = formulaCanvas(page);
  const layoutToken = (text: string) => canvas.locator('.formula-canvas-layout .formula-canvas-token').filter({ hasText: text });

  // Direct click selects a nested leaf and exposes its composite ancestor.
  await layoutToken('[Cost]').click();
  await expect(tokenButton(page, '[Cost]', 'Right operand')).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas.getByRole('button', { name: 'Collapse Left operand expression', exact: true })).toBeVisible();

  // Hover is a temporary preview and does not change selection or the tap target.
  await layoutToken('[Revenue]').hover();
  await expect(layoutToken('[Revenue]')).toHaveClass(/is-hover-preview/);
  await expect(layoutToken('[Cost]')).toHaveClass(/is-selected/);
  await expect(tokenButton(page, '[Cost]', 'Right operand')).toHaveAttribute('aria-pressed', 'true');
  await expect(tokenButton(page, '[Revenue]', 'Left operand')).not.toHaveAttribute('aria-pressed', 'true');
  await layoutToken('[Revenue]').click();
  await expect(layoutToken('[Revenue]')).toHaveClass(/is-selected/);
  await expect(layoutToken('[Cost]')).not.toHaveClass(/is-selected/);
  await expect(tokenButton(page, '[Revenue]', 'Left operand')).toHaveAttribute('aria-pressed', 'true');

  // Grouping delimiters select the grouped expression; a function name selects the whole call.
  await setStructuredFormula(page, 'ABS([Revenue] + [Cost])');
  await expect(compactFormula(page)).toHaveText('ABS(([Revenue] + [Cost]))');
  const openParens = canvas.locator('.formula-canvas-layout .formula-canvas-token').filter({ hasText: /^\($/ });
  await expect(openParens).toHaveCount(2);
  await openParens.nth(1).click();
  await expect(tokenButton(page, '([Revenue] + [Cost])', 'Operand')).toHaveAttribute('aria-pressed', 'true');
  await layoutToken('ABS').click();
  await expect(canvas.locator('.formula-root-actions')).toBeVisible();
  await expect(canvas.locator('.formula-canvas-token.is-selected')).toHaveText(['ABS', '(', '(', '[Revenue]', '+', '[Cost]', ')', ')']);

  // Visible expression boundaries traverse in order with arrows; Enter commits selection.
  await setStructuredFormula(page, '[Revenue] + [Cost]');
  const display = canvas.locator('.formula-canvas-display');
  await display.focus();
  await page.keyboard.press('ArrowRight');
  await expect(layoutToken('[Revenue]')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(layoutToken('+')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tokenButton(page, '+', 'Operation')).toHaveAttribute('aria-pressed', 'true');
  await expect(form(page).getByLabel('Search operations', { exact: true })).toBeVisible();

});

test('touch taps select the tapped scope directly without relying on hover', async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL, hasTouch: true, viewport: { width: 2200, height: 1100 },
  });
  const page = await context.newPage();
  await importTable(page);
  await openCalculated(page, 'Touch');
  await setStructuredFormula(page, '[Revenue] + [Cost]');
  const canvas = formulaCanvas(page);
  const tokens = canvas.locator('.formula-canvas-layout .formula-canvas-token');
  const cost = tokens.filter({ hasText: '[Cost]' });
  const box = (await cost.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(tokenButton(page, '[Cost]', 'Right operand')).toHaveAttribute('aria-pressed', 'true');
  const revenueBox = (await tokens.filter({ hasText: '[Revenue]' }).boundingBox())!;
  await page.touchscreen.tap(revenueBox.x + revenueBox.width / 2, revenueBox.y + revenueBox.height / 2);
  await expect(tokenButton(page, '[Revenue]', 'Left operand')).toHaveAttribute('aria-pressed', 'true');
  await expect(tokenButton(page, '[Cost]', 'Right operand')).not.toHaveAttribute('aria-pressed', 'true');
  await canvas.getByRole('button', { name: 'Source of Left operand: Column' }).tap();
  await canvas.getByRole('menuitem', { name: 'Why is Global unavailable?' }).tap();
  await expect(canvas.getByRole('status').filter({ hasText: 'No compatible globals' })).toBeVisible();
  await context.close();
});

test('preserves incomplete structured drafts across mode switches and blocks save and text transitions', async ({ page }) => {
  await importTable(page);
  await openCalculated(page, 'Draft');
  const canvas = formulaCanvas(page);
  const guide = form(page).getByRole('group', { name: 'Formula guide', exact: true });
  await canvas.getByRole('button', { name: 'Column', exact: true }).click();
  await canvas.getByLabel('Formula column', { exact: true }).selectOption({ label: 'Revenue' });
  await useFormula(page);
  await form(page).getByLabel('Search operations', { exact: true }).fill('Add');
  await form(page).getByRole('button', { name: /^\+ Add/ }).click();
  await expect(compactFormula(page)).toHaveText('[Revenue] + …');
  await expect(canvas.locator('.formula-canvas-display .formula-value-tag')).toHaveText('Awaiting input');
  await expect(lineTag(page, '[Revenue]', 'Left operand')).toHaveText('100');
  await expect(guide.getByRole('group', { name: 'Right operand slot', exact: true }).locator('.formula-slot-button')).toBeVisible();

  await form(page).getByLabel('Mode', { exact: true }).selectOption('conditional');
  await expect(compactFormula(page)).toHaveText('[Flag] ? [Revenue] : MONEY(0, "USD")');
  await form(page).getByLabel('Mode', { exact: true }).selectOption('expression');
  await expect(compactFormula(page)).toHaveText('[Revenue] + …');
  await expect(guide.getByRole('group', { name: 'Right operand slot', exact: true }).locator('.formula-slot-button')).toBeVisible();
  await expect(form(page).getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();

  await editorModeButton(page, 'Text').click();
  await expect(canvas.locator('[role="alert"]').filter({ hasText: 'Complete the unfinished inputs before switching to Text' })).toBeVisible();
  await expect(page.locator('.cm-editor')).toHaveCount(0);
  await expect(canvas.getByRole('button', { name: 'Go to unfinished input', exact: true })).toBeFocused();
  await canvas.getByRole('button', { name: 'Go to unfinished input', exact: true }).click();
  await expect(guide.getByRole('group', { name: 'Right operand slot', exact: true }).locator('.formula-slot-button')).toBeFocused();
});

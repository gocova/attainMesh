import { expect, test, type Locator, type Page } from '@playwright/test';
import { addColumnButton, cell, editCell } from './grid-helpers';
import {
  useFormula, chooseOperation, discardTextChanges, openTextMode, setFormulaText, setStructuredFormula,
} from './formula-helpers';

const csv = [
  'ID,quota,score,approved,override,bonus,under_perf,core,over_perf',
  '001,50,0.8,true,false,10,1,2,3',
  '002,100,0.9,true,true,20,4,5,6',
  '003,20,0.1,false,true,30,7,8,9',
  '004,,0.5,true,false,,10,20,30',
  '005,30,0.2,true,false,40,11,12,13',
  '006,40,0.85,false,false,50,14,15,16',
].join('\n');

async function addVariable(page: Page, name: string, type: 'number' | 'percentage' | 'boolean' | 'text', value: string) {
  const sheet = page.getByRole('region', { name: 'Project variables sheet' });
  await sheet.getByRole('button', { name: 'Add variable' }).click();
  const form = sheet.getByRole('form', { name: 'New variable' });
  await form.getByLabel('Variable name').fill(name);
  await form.getByLabel('Variable type').selectOption(type);
  await form.getByLabel('Variable value').fill(value);
  await form.getByRole('button', { name: 'Save row' }).click();
  await expect(form).toHaveCount(0);
}

async function setup(page: Page, variables = true) {
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open workspace' }).click();
  await page.getByRole('region', { name: 'Table editor' }).getByRole('button', { name: 'Import CSV' }).click();
  await page.getByLabel('Choose CSV').setInputFiles({ name: 'plans.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByLabel('Type for quota').selectOption('money');
  await page.getByLabel('Type for score').selectOption('ratio');
  await page.getByLabel('Type for approved').selectOption('boolean');
  await page.getByLabel('Type for override').selectOption('boolean');
  await page.getByLabel('Type for bonus').selectOption('money');
  await page.getByLabel('Type for under_perf').selectOption('ratio');
  await page.getByLabel('Type for core').selectOption('ratio');
  await page.getByLabel('Type for over_perf').selectOption('ratio');
  await page.getByRole('button', { name: 'Import table' }).click();
  if (variables) {
    await page.getByRole('button', { name: 'Expand project tree' }).click();
    await page.getByRole('button', { name: 'Project variables' }).click();
    await addVariable(page, 'global_ratio', 'percentage', '0.6');
    await addVariable(page, 'target', 'number', '0.7');
    await addVariable(page, 'core_limit', 'percentage', '0.85');
    await page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'plans' }).click();
  }
  return page.locator('revo-grid').first();
}

async function openCalculated(page: Page, name: string) {
  await addColumnButton(page).click();
  await page.getByRole('group', { name: 'Add column options' }).getByRole('button', { name: 'Calculated column' }).click();
  const form = page.getByRole('form', { name: 'Calculated column settings' });
  await form.getByLabel('Column name').fill(name);
  return form;
}

const preview = (form: Locator) => form.getByRole('region', { name: 'Calculation preview' });
const guide = (form: Locator) => form.getByRole('group', { name: 'Formula guide', exact: true });
const canvas = (page: Page) => page.getByRole('region', { name: 'Formula canvas' });
const token = (scope: Locator, text: string, role: string) =>
  scope.getByRole('button', { name: `${text} · ${role}`, exact: true });

test('builds the nested quota expression with the guide, edits a slot text, and reopens it', async ({ page }) => {
  const grid = await setup(page);
  const form = await openCalculated(page, 'Adjusted quota');
  const formula = canvas(page).getByLabel('Compact formula');
  const tree = guide(form);

  await setStructuredFormula(page, '[score] * [quota]');
  await expect(formula).toHaveText('[score] * [quota]');

  // Wrap the left operand from its focused editor, complete the input, and edit the composite text.
  await token(tree, '[score]', 'Left operand').click();
  await useFormula(page);
  await chooseOperation(page, 'divide');
  await expect(formula).toHaveText('([score] / …) * [quota]');
  const divideSlot = form.locator('.formula-slot-editor');
  await divideSlot.getByRole('button', { name: 'Fixed value', exact: true }).click();
  await divideSlot.getByLabel('Right operand value', { exact: true }).fill('3');
  await expect(formula).toHaveText('([score] / 3) * [quota]');
  await token(tree, '([score] / 3)', 'Left operand').click();
  const leftEditor = form.getByRole('textbox', { name: 'Left operand expression', exact: true });
  await expect(leftEditor).toBeVisible();
  await leftEditor.fill('{global_ratio} / 3');
  await expect(formula).toHaveText('({global_ratio} / 3) * [quota]');
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(['10', '20', /^(4|3\.999)/, 'null', /^(6|5\.999)/]);

  // Folding keeps the compact composite row; expanding reveals only its immediate children.
  const collapseLeft = tree.getByRole('button', { name: 'Collapse Left operand expression', exact: true });
  await expect(collapseLeft).toBeVisible();
  await collapseLeft.click();
  await expect(tree.getByRole('button', { name: 'Open Left operand expression', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(token(tree, '({global_ratio} / 3)', 'Left operand')).toContainText('{global_ratio} / 3');
  await expect(tree.getByRole('button', { name: '[quota] · Right operand', exact: true })).toBeVisible();
  await expect(tree.getByRole('button', { name: '{global_ratio} · Left operand', exact: true })).toHaveCount(0);
  await tree.getByRole('button', { name: 'Open Left operand expression', exact: true }).click();
  await expect(token(tree, '{global_ratio}', 'Left operand')).toBeVisible();
  await expect(tree.getByRole('button', { name: 'Collapse Left operand expression', exact: true })).toBeVisible();
  await tree.getByRole('button', { name: 'Collapse Left operand expression', exact: true }).click();
  await expect(tree.getByRole('button', { name: 'Open Left operand expression', exact: true })).toBeVisible();

  // An invalid focused text edit stays visible and blocks Apply without losing the last valid tree.
  await token(tree, '({global_ratio} / 3)', 'Left operand').click();
  const invalidPart = form.getByRole('textbox', { name: 'Left operand expression', exact: true });
  await invalidPart.fill('{global_ratio} /');
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await form.getByLabel('Mode').selectOption('conditional');
  await expect(formula).toHaveText(/approved.*\?/);
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await form.getByLabel('Mode').selectOption('expression');
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();

  // Reselecting the part restores the invalid local draft so it can be corrected.
  await token(tree, '({global_ratio} / 3)', 'Left operand').click();
  const recoveredPart = form.getByRole('textbox', { name: 'Left operand expression', exact: true });
  await expect(recoveredPart).toHaveValue('{global_ratio} /');
  await recoveredPart.fill('{global_ratio} / 4');
  await expect(formula).toHaveText('({global_ratio} / 4) * [quota]');
  await expect(preview(form).getByRole('listitem')).toHaveText(['7.5', '15', '3', 'null', '4.5']);
  await form.getByLabel('Mode').selectOption('conditional');
  await expect(formula).toHaveText(/approved.*\?/);
  await form.getByLabel('Mode').selectOption('expression');
  await expect(formula).toHaveText('({global_ratio} / 4) * [quota]');

  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Current path' }).getByRole('button').last()).toHaveAttribute('aria-current', 'step');
  await expect(cell(grid, 9, 0)).toHaveText('7.5');
  await expect(cell(grid, 9, 1)).toHaveText('15');
  await cell(grid, 9, 0).click(); await page.keyboard.press('F2');
  await expect(grid.locator('revogr-edit')).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: /Adjusted quota/ })).toBeVisible();

  await grid.getByRole('button', { name: 'Actions Adjusted quota' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  const reopened = page.getByRole('form', { name: 'Calculated column settings' });
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('({global_ratio} / 4) * [quota]');
  await expect(preview(reopened).getByRole('listitem')).toHaveText(['7.5', '15', '3', 'null', '4.5']);
  await expect(cell(grid, 9, 1)).toHaveText('15');

  // A nested composite can be replaced with a conditional and then a range switch from its focused editor.
  await token(guide(reopened), '({global_ratio} / 4)', 'Left operand').click();
  const partEditor = reopened.getByRole('textbox', { name: 'Left operand expression', exact: true });
  await expect(partEditor).toBeVisible();
  await partEditor.fill('[approved] ? {global_ratio} / 4 : 0');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('([approved] ? ({global_ratio} / 4) : 0) * [quota]');
  await expect(preview(reopened).getByRole('listitem')).toHaveText(['7.5', '15', '0', 'null', '4.5']);
  await partEditor.fill('RANGE([approved] ? {global_ratio} / 4 : 0, 0, 2, 1)');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('(RANGE(([approved] ? ({global_ratio} / 4) : 0), 0, 2, 1)) * [quota]');
  await expect(preview(reopened).getByRole('listitem')).toHaveText(['50', '100', '40', 'null', '30']);
  await reopened.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(cell(grid, 9, 2)).toHaveText('3');
});

test('creates conditional columns from a Boolean column and a compound Boolean formula with typing and autocomplete', async ({ page }) => {
  const grid = await setup(page);
  let form = await openCalculated(page, 'Payout');
  await setStructuredFormula(page, '[approved] ? [bonus] : MONEY(0, "USD")');
  await expect(form.getByLabel('Mode')).toHaveValue('conditional');
  await expect(form.getByRole('button', { name: '[approved] · Condition', exact: true })).toBeVisible();
  await token(guide(form), '[approved]', 'Condition').click();
  await expect(form.getByLabel('Condition column', { exact: true }).locator('option:checked')).toHaveText('approved');
  await setFormulaText(page, '[approved] ? [bonus] : 0');
  await expect(form.getByRole('alert', { name: 'Formula diagnostics' })).toContainText('Conditional results must share a type and currency.');
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(form.getByRole('alert', { name: 'Formula diagnostics' })).toBeFocused();
  await expect(preview(form).getByRole('listitem')).toHaveText(['10', '20', '0', 'null', '40']);
  await setStructuredFormula(page, '[approved] ? [bonus] : MONEY(0, "USD")');
  await token(guide(form), 'MONEY(0, "USD")', 'Else').click();
  await expect(form.getByLabel('Else currency', { exact: true })).toHaveValue('USD');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('[approved] ? [bonus] : MONEY(0, "USD")');
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(['10', '20', '0', 'null', '40']);
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid, 9, 0)).toHaveText('10');
  await expect(cell(grid, 9, 2)).toHaveText('0');

  form = await openCalculated(page, 'Compound payout');
  await setStructuredFormula(page, '[approved] AND ([score] >= {target} OR [override]) ? [bonus] : MONEY(0, "USD")');
  await expect(form.getByLabel('Mode')).toHaveValue('conditional');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText(
    '([approved] AND (([score] >= {target}) OR [override])) ? [bonus] : MONEY(0, "USD")');
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(['10', '20', '0', '0', '0']);
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid, 10, 1)).toHaveText('20');
  await expect(cell(grid, 10, 3)).toHaveText('0');
});

test('creates a range switch with fixed and global cutoffs, validates order, and refreshes globals', async ({ page }) => {
  const grid = await setup(page);
  const form = await openCalculated(page, 'Performance payout');
  await setStructuredFormula(page, '[quota]');
  await form.getByLabel('Mode').selectOption('range');
  await expect(token(guide(form), '[quota]', 'Compare')).toBeVisible();

  // The focused Compare editor switches the selector and converts the fixed cutoff to a ratio.
  await token(guide(form), '[quota]', 'Compare').click();
  await form.getByLabel('Compare column', { exact: true }).selectOption({ label: 'score' });
  await token(guide(form), '0', 'Cutoff 1').click();
  await form.getByLabel('Cutoff 1 value', { exact: true }).fill('20%');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('RANGE([score], 0.2, 0, 0)');
  await expect(guide(form).getByText('≤ 0.2', { exact: true })).toBeVisible();
  await form.getByRole('button', { name: 'Add cutoff' }).click();
  await expect(form.getByRole('group', { name: 'Range row 2' })).toBeVisible();

  // Use the full range expression to set column returns and a global cutoff.
  await setStructuredFormula(page, 'RANGE([score], 0.2, [under_perf], {core_limit}, [core], [over_perf])');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('RANGE([score], 0.2, [under_perf], {core_limit}, [core], [over_perf])');
  const row1 = form.getByRole('group', { name: 'Range row 1' });
  const row2 = form.getByRole('group', { name: 'Range row 2' });
  await expect(row1.getByText('≤ 0.2', { exact: true })).toBeVisible();
  await expect(row2.getByText('Current 85% · > 0.2 and ≤ 85%', { exact: true })).toBeVisible();
  await expect(guide(form).getByText('Otherwise > 85%', { exact: true })).toBeVisible();
  await token(guide(form), '0.2', 'Cutoff 1').click();
  await form.getByLabel('Cutoff 1 value', { exact: true }).fill('-');
  await expect(form.getByLabel('Cutoff 1 value', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await expect(preview(form).getByRole('listitem')).toHaveCount(0);
  await form.getByLabel('Cutoff 1 value', { exact: true }).fill('20%');
  const cutoffSource = row1.getByLabel('Cutoff 1 source');
  await cutoffSource.selectOption('global');
  const cutoffGlobal = row1.getByLabel('Cutoff 1 global');
  await expect(cutoffGlobal).toBeFocused();
  await expect(cutoffGlobal.locator('option').first()).toBeDisabled();
  await expect(canvas(page).getByLabel('Compact formula')).toContainText('RANGE([score], 0.2,');
  await cutoffGlobal.press('Escape');
  await expect(cutoffSource).toBeFocused();
  await expect(cutoffSource).toHaveValue('fixed');
  await expect(preview(form)).toContainText('ratio');
  await expect(preview(form).getByRole('listitem')).toHaveText(['2', '6', '7', '20', '11']);
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid, 9, 4)).toHaveText('11');
  await expect(cell(grid, 9, 5)).toHaveText('15');
  await expect(cell(grid, 9, 1)).toHaveText('6');

  await grid.getByRole('button', { name: 'Actions Performance payout' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  const editForm = page.getByRole('form', { name: 'Calculated column settings' });
  const editTree = guide(editForm);
  const editRow2 = editForm.getByRole('group', { name: 'Range row 2' });
  const cutoff = token(editTree, '{core_limit}', 'Cutoff 2');
  await cutoff.click();
  await openTextMode(page);
  await editForm.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(cutoff).toBeFocused();
  await expect(cutoff).toHaveAttribute('aria-pressed', 'true');
  const editSource = editRow2.getByLabel('Cutoff 2 source');
  const fixedValue = editRow2.getByLabel('Cutoff 2 value');
  await editSource.selectOption('fixed');
  await expect(fixedValue).toBeFocused();
  await expect(fixedValue).toHaveValue('');
  await expect(canvas(page).getByLabel('Compact formula')).toContainText('{core_limit}');
  await fixedValue.press('Escape');
  await expect(editSource).toBeFocused();
  await expect(editSource).toHaveValue('global');
  await expect(canvas(page).getByLabel('Compact formula')).toContainText('{core_limit}');
  await editSource.selectOption('fixed');
  await fixedValue.fill('0.1');
  await expect(editRow2.getByText('Range cutoffs must be strictly increasing.', { exact: true })).toBeVisible();
  await expect(editForm.getByRole('alert', { name: 'Calculation error' })).toContainText('strictly increasing');
  await expect(editForm.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await editForm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(cell(grid, 9, 5)).toHaveText('15');

  await grid.getByRole('button', { name: 'Actions Performance payout' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  const reopened = page.getByRole('form', { name: 'Calculated column settings' });
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('RANGE([score], 0.2, [under_perf], {core_limit}, [core], [over_perf])');
  await reopened.getByRole('button', { name: 'Cancel', exact: true }).click();

  await page.getByRole('button', { name: 'Project variables' }).click();
  const sheet = page.getByRole('region', { name: 'Project variables sheet' });
  const variableGrid = sheet.getByRole('treegrid');
  await editCell(variableGrid, 2, 2, '0.7');
  await expect(cell(variableGrid, 2, 2)).toHaveText('0.7');
  await page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'plans' }).click();
  await expect(cell(grid, 9, 5)).toHaveText('16');
  await expect(cell(grid, 9, 0)).toHaveText('3');
  await grid.getByRole('button', { name: 'Actions Performance payout' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  await expect(reopened.getByRole('group', { name: 'Range row 2' })).toContainText('Current 70%');
  await expect(preview(reopened).getByRole('listitem')).toHaveText(['3', '6', '7', '20', '11']);
});

test('authors fixed, global and column rate conversions in Structured and Text and applies them', async ({ page, context }) => {
  test.setTimeout(120000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const grid = await setup(page);
  await page.setViewportSize({ width: 3600, height: 1100 });
  let form = await openCalculated(page, 'Fixed rate');

  // Replace multiplication with CONVERT, then set the rate through the Structured controls.
  await setStructuredFormula(page, '[quota] * [score]');
  await token(guide(form), '*', 'Operation').click();
  await chooseOperation(page, 'convert');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('CONVERT([quota], [score], "EUR")');
  await expect(canvas(page).getByLabel('Conversion direction')).toHaveText('USD → EUR · Output: money (EUR)');
  await expect(preview(form)).toContainText('money (EUR)');
  await expect(preview(form).getByRole('listitem')).toHaveText(['40', '90', '2', 'null', '6']);
  await token(guide(form), '[score]', 'Rate').click();
  await form.getByRole('button', { name: 'Source of Rate: Column', exact: true }).click();
  await form.getByRole('menu', { name: 'Value source for Rate', exact: true })
    .getByRole('menuitemradio', { name: 'Fixed value', exact: true }).click();
  await form.getByLabel('Rate value', { exact: true }).fill('0.5');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('CONVERT([quota], 0.5, "EUR")');
  await expect(preview(form).getByRole('listitem')).toHaveText(['25', '50', '10', 'null', '15']);
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid, 9, 0)).toHaveText('25');
  await expect(cell(grid, 9, 1)).toHaveText('50');
  await expect(cell(grid, 9, 2)).toHaveText('10');
  await expect(cell(grid, 9, 3)).toHaveText('');
  await expect(cell(grid, 9, 4)).toHaveText('15');
  await expect(cell(grid, 9, 5)).toHaveText('20');

  // Insert a conversion and select the global rate in Structured, then apply in Text.
  form = await openCalculated(page, 'Global rate');
  await setStructuredFormula(page, '[quota]');
  await token(canvas(page), '[quota]', 'Formula').click();
  await useFormula(page);
  await chooseOperation(page, 'convert');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('CONVERT([quota], …, "EUR")');
  const rateSlot = form.locator('.formula-slot-editor');
  await rateSlot.getByRole('button', { name: 'Global', exact: true }).click();
  await rateSlot.getByLabel('Rate global', { exact: true }).selectOption({ label: 'global_ratio' });
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('CONVERT([quota], {global_ratio}, "EUR")');
  await expect(canvas(page).getByLabel('Conversion direction')).toHaveText('USD → EUR · Output: money (EUR)');
  await expect(preview(form).getByRole('listitem')).toHaveText(['30', '60', '12', 'null', '18']);
  await openTextMode(page);
  await expect(page.locator('.cm-content')).toHaveText('CONVERT([quota], {global_ratio}, "EUR")');
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid, 10, 0)).toHaveText('30');
  await expect(cell(grid, 10, 1)).toHaveText('60');
  await expect(cell(grid, 10, 2)).toHaveText('12');
  await expect(cell(grid, 10, 3)).toHaveText('');
  await expect(cell(grid, 10, 4)).toHaveText('18');
  await expect(cell(grid, 10, 5)).toHaveText('24');

  // Author a conversion with a ratio column rate in Structured.
  form = await openCalculated(page, 'Column rate');
  await setStructuredFormula(page, '[quota] * [score]');
  await token(guide(form), '*', 'Operation').click();
  await chooseOperation(page, 'convert');
  await expect(canvas(page).getByLabel('Compact formula')).toHaveText('CONVERT([quota], [score], "EUR")');
  await expect(preview(form)).toContainText('money (EUR)');
  await expect(preview(form).getByRole('listitem')).toHaveText(['40', '90', '2', 'null', '6']);
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid, 11, 0)).toHaveText('40');
  await expect(cell(grid, 11, 1)).toHaveText('90');
  await expect(cell(grid, 11, 2)).toHaveText('2');
  await expect(cell(grid, 11, 3)).toHaveText('');
  await expect(cell(grid, 11, 4)).toHaveText('6');
  await expect(cell(grid, 11, 5)).toHaveText('34');

  for (const [label, rate, first, last] of [
    ['Text fixed', '0.5', '25', '20'],
    ['Text global', '{global_ratio}', '30', '24'],
    ['Text column', '[score]', '40', '34'],
  ] as const) {
    form = await openCalculated(page, label);
    await setFormulaText(page, `CONVERT([quota], ${rate}, "EUR")`);
    await form.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(preview(form)).toContainText('money (EUR)');
    await form.getByRole('button', { name: 'Apply', exact: true }).click();
    const index = { 'Text fixed': 12, 'Text global': 13, 'Text column': 14 }[label];
    await expect(cell(grid, index, 0)).toHaveText(first);
    await expect(cell(grid, index, 3)).toHaveText('');
    await expect(cell(grid, index, 5)).toHaveText(last);
  }

  // Reopen the saved fixed-rate conversion in Text, copy/paste it, and check currency mixing.
  await grid.getByRole('button', { name: 'Actions Fixed rate' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  const reopened = page.getByRole('form', { name: 'Calculated column settings' });
  await openTextMode(page);
  const cm = page.locator('.cm-content');
  await expect(cm).toHaveText('CONVERT([quota], 0.5, "EUR")');
  await expect(preview(reopened)).toContainText('money (EUR)');
  await cm.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.press(`${modifier}+c`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('CONVERT([quota], 0.5, "EUR")');
  await page.keyboard.press('Backspace');
  await expect(page.locator('.cm-placeholder')).toBeVisible();
  await page.keyboard.press(`${modifier}+v`);
  await expect(cm).toHaveText('CONVERT([quota], 0.5, "EUR")');

  await setFormulaText(page, 'CONVERT([quota], 0.5, "EUR") + MONEY(1, "EUR")');
  await expect(reopened.getByRole('alert', { name: 'Formula diagnostics' })).toHaveCount(0);
  await reopened.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(preview(reopened)).toContainText('money (EUR)');
  await expect(preview(reopened).getByRole('listitem')).toHaveText(['26', '51', '11', 'null', '16']);
  await setFormulaText(page, '[quota] + CONVERT([quota], 0.5, "EUR")');
  await expect(reopened.getByRole('alert', { name: 'Formula diagnostics' })).toContainText('incompatible units or currencies');
  await reopened.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(reopened.getByRole('alert', { name: 'Formula diagnostics' })).toBeFocused();
  await expect(preview(reopened).getByRole('listitem')).toHaveText(['26', '51', '11', 'null', '16']);
  await discardTextChanges(page);
  await reopened.getByRole('button', { name: 'Cancel', exact: true }).click();
});

test('materialized columns do not expose Edit calculation', async ({ page }) => {
  const grid = await setup(page, false);
  const form = await openCalculated(page, 'Quota doubled');
  await setStructuredFormula(page, '[quota] * 2');
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(grid.getByRole('columnheader', { name: /Quota doubled/ })).toBeVisible();
  await grid.getByRole('button', { name: 'Actions Quota doubled' }).click();
  await expect(page.getByRole('button', { name: 'Edit calculation', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close menu' }).click();
  const columns = await page.locator('revo-grid').first().evaluate(element =>
    (element as HTMLElementTagNameMap['revo-grid']).columns.map(column => ({ name: column.name, prop: String(column.prop) })));
  const idColumn = columns.find(column => column.name === 'ID')!.prop;
  const quotaDoubled = columns.find(column => column.name === 'Quota doubled')!.prop;
  await page.getByRole('button', { name: 'Add select columns', exact: true }).click();
  const operator = page.getByRole('region', { name: 'Table operator settings' });
  await operator.getByLabel('Table parameters (JSON)').fill(JSON.stringify({ kind: 'select', columns: [idColumn, quotaDoubled] }));
  await operator.getByRole('button', { name: 'Apply table operator' }).click();
  await expect(grid.getByRole('columnheader', { name: /Quota doubled/ })).toBeVisible();
  await grid.getByRole('button', { name: 'Actions Quota doubled' }).click();
  await expect(page.getByRole('button', { name: 'Edit calculation', exact: true })).toHaveCount(0);
});

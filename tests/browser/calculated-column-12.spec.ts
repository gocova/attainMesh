import { expect, test, type Locator, type Page } from '@playwright/test';
import { addColumnButton, cell, editCell } from './grid-helpers';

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
  const formula = form.getByRole('textbox', { name: 'Formula', exact: true });
  const tree = guide(form);

  await token(tree, '+', 'Operation').click();
  await form.getByLabel('Operation', { exact: true }).selectOption('multiply');
  await token(tree, '[quota]', 'Left operand').click();
  await form.getByLabel('Left operand column', { exact: true }).selectOption({ label: 'score' });
  await token(tree, '[bonus]', 'Right operand').click();
  await form.getByLabel('Right operand column', { exact: true }).selectOption({ label: 'quota' });
  await expect(formula).toHaveValue('[score] * [quota]');

  // Wrap the left operand from its focused editor and type the nested expression.
  await token(tree, '[score]', 'Left operand').click();
  await form.getByLabel('Wrap Left operand in operation', { exact: true }).selectOption('divide');
  const leftEditor = form.getByRole('textbox', { name: 'Left operand expression', exact: true });
  await expect(leftEditor).toBeVisible();
  await leftEditor.fill('{global_ratio} / 3');
  await expect(formula).toHaveValue('{global_ratio} / 3 * [quota]');
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(['10', '20', /^(4|3\.999)/, 'null', /^(6|5\.999)/]);

  // Folding keeps the compact composite row; expanding reveals only its immediate children.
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
  await expect(formula).toHaveValue(/approved.*\?/);
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await form.getByLabel('Mode').selectOption('expression');
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();

  // Reselecting the part restores the invalid local draft so it can be corrected.
  await token(tree, '({global_ratio} / 3)', 'Left operand').click();
  const recoveredPart = form.getByRole('textbox', { name: 'Left operand expression', exact: true });
  await expect(recoveredPart).toHaveValue('{global_ratio} /');
  await recoveredPart.fill('{global_ratio} / 4');
  await expect(formula).toHaveValue('{global_ratio} / 4 * [quota]');
  await expect(preview(form).getByRole('listitem')).toHaveText(['7.5', '15', '3', 'null', '4.5']);
  await form.getByLabel('Mode').selectOption('conditional');
  await expect(formula).toHaveValue(/approved.*\?/);
  await form.getByLabel('Mode').selectOption('expression');
  await expect(formula).toHaveValue('{global_ratio} / 4 * [quota]');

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
  await expect(reopened.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('{global_ratio} / 4 * [quota]');
  await expect(preview(reopened).getByRole('listitem')).toHaveText(['7.5', '15', '3', 'null', '4.5']);
  await expect(cell(grid, 9, 1)).toHaveText('15');

  // A nested composite can be replaced with a conditional and then a range switch from its focused editor.
  await token(guide(reopened), '({global_ratio} / 4)', 'Left operand').click();
  const partEditor = reopened.getByRole('textbox', { name: 'Left operand expression', exact: true });
  await expect(partEditor).toBeVisible();
  await partEditor.fill('[approved] ? {global_ratio} / 4 : 0');
  await expect(reopened.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('([approved] ? {global_ratio} / 4 : 0) * [quota]');
  await expect(preview(reopened).getByRole('listitem')).toHaveText(['7.5', '15', '0', 'null', '4.5']);
  await partEditor.fill('RANGE([approved] ? {global_ratio} / 4 : 0, 0, 2, 1)');
  await expect(reopened.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('RANGE([approved] ? {global_ratio} / 4 : 0, 0, 2, 1) * [quota]');
  await expect(preview(reopened).getByRole('listitem')).toHaveText(['50', '100', '40', 'null', '30']);
  await reopened.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(cell(grid, 9, 2)).toHaveText('3');
});

test('creates conditional columns from a Boolean column and a compound Boolean formula with typing and autocomplete', async ({ page }) => {
  const grid = await setup(page);
  let form = await openCalculated(page, 'Payout');
  await form.getByLabel('Mode').selectOption('conditional');
  await expect(form.getByRole('button', { name: '[approved] · Condition', exact: true })).toBeVisible();
  await token(guide(form), '[approved]', 'Condition').click();
  await expect(form.getByLabel('Condition column', { exact: true }).locator('option:checked')).toHaveText('approved');
  await form.getByRole('textbox', { name: 'Formula', exact: true }).fill('[approved] ? [bonus] : 0');
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await expect(form.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('[approved] ? [bonus] : 0');
  await token(guide(form), '0', 'Else').click();
  await form.getByLabel('Else type', { exact: true }).selectOption('money');
  await expect(form.getByLabel('Else currency', { exact: true })).toHaveValue('USD');
  await expect(form.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('[approved] ? [bonus] : MONEY(0, "USD")');
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(['10', '20', '0', 'null', '40']);
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid, 9, 0)).toHaveText('10');
  await expect(cell(grid, 9, 2)).toHaveText('0');

  form = await openCalculated(page, 'Compound payout');
  await form.getByRole('textbox', { name: 'Formula', exact: true }).fill('[approved] AND (');
  await expect(form.getByRole('alert', { name: 'Calculation error' })).toBeVisible();
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await expect(preview(form)).not.toContainText('money (USD)');
  await form.getByRole('textbox', { name: 'Formula', exact: true }).fill('[sc');
  await expect(form.getByRole('listbox', { name: 'Column suggestions' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(form.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('[score]');
  const formula = form.getByRole('textbox', { name: 'Formula', exact: true });
  await formula.fill('[sc] + 1');
  await formula.press('Home');
  for (let index = 0; index < 3; index++) await formula.press('ArrowRight');
  await expect(form.getByRole('listbox', { name: 'Column suggestions' })).toBeVisible();
  await formula.press('Enter');
  await expect(formula).toHaveValue('[score] + 1');
  await form.getByRole('textbox', { name: 'Formula', exact: true }).fill('{tar');
  await expect(form.getByRole('listbox', { name: 'Global suggestions' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(form.getByRole('listbox')).toHaveCount(0);
  await form.getByRole('textbox', { name: 'Formula', exact: true }).fill('{tar');
  await page.keyboard.press('Enter');
  await expect(form.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('{target}');
  await form.getByRole('textbox', { name: 'Formula', exact: true }).fill('[approved] AND ([score] >= {target} OR [override]) ? [bonus] : MONEY(0, "USD")');
  await expect(form.getByLabel('Mode')).toHaveValue('conditional');
  await expect(form.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('[approved] AND ([score] >= {target} OR [override]) ? [bonus] : MONEY(0, "USD")');
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(['10', '20', '0', '0', '0']);
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid, 10, 1)).toHaveText('20');
  await expect(cell(grid, 10, 3)).toHaveText('0');
});

test('creates a range switch with fixed and global cutoffs, validates order, and refreshes globals', async ({ page }) => {
  const grid = await setup(page);
  const form = await openCalculated(page, 'Performance payout');
  await form.getByRole('textbox', { name: 'Formula', exact: true }).fill('[quota]');
  await form.getByLabel('Mode').selectOption('range');
  await expect(token(guide(form), '[quota]', 'Compare')).toBeVisible();

  // The focused Compare editor switches the selector and converts the fixed cutoff to a ratio.
  await token(guide(form), '[quota]', 'Compare').click();
  await form.getByLabel('Compare column', { exact: true }).selectOption({ label: 'score' });
  await token(guide(form), '0', 'Cutoff 1').click();
  await form.getByLabel('Cutoff 1 value', { exact: true }).fill('20%');
  await expect(form.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('RANGE([score], 0.2, 0, 0)');
  await expect(guide(form).getByText('≤ 0.2', { exact: true })).toBeVisible();
  await form.getByRole('button', { name: 'Add cutoff' }).click();
  await expect(form.getByRole('group', { name: 'Range row 2' })).toBeVisible();

  // Use the full range expression to set column returns and a global cutoff.
  await form.getByRole('textbox', { name: 'Formula', exact: true }).fill('RANGE([score], 0.2, [under_perf], {core_limit}, [core], [over_perf])');
  await expect(form.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('RANGE([score], 0.2, [under_perf], {core_limit}, [core], [over_perf])');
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
  await token(editTree, '{core_limit}', 'Cutoff 2').click();
  await editRow2.getByLabel('Cutoff 2 source').selectOption('fixed');
  await editRow2.getByLabel('Cutoff 2 value').fill('0.1');
  await expect(editRow2.getByText('Range cutoffs must be strictly increasing.', { exact: true })).toBeVisible();
  await expect(editForm.getByRole('alert', { name: 'Calculation error' })).toContainText('strictly increasing');
  await expect(editForm.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await editForm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(cell(grid, 9, 5)).toHaveText('15');

  await grid.getByRole('button', { name: 'Actions Performance payout' }).click();
  await page.getByRole('button', { name: 'Edit calculation', exact: true }).click();
  const reopened = page.getByRole('form', { name: 'Calculated column settings' });
  await expect(reopened.getByRole('textbox', { name: 'Formula', exact: true })).toHaveValue('RANGE([score], 0.2, [under_perf], {core_limit}, [core], [over_perf])');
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

test('materialized columns do not expose Edit calculation', async ({ page }) => {
  const grid = await setup(page, false);
  const form = await openCalculated(page, 'Quota doubled');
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

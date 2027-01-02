import { expect, test, type Locator, type Page } from '@playwright/test';
import { addColumnButton, cell, editCell, pasteCells } from './grid-helpers';
import { setStructuredFormula } from './formula-helpers';

async function setup(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/'); await page.getByRole('button', { name: 'Open workspace' }).click();
  await page.getByRole('region', { name: 'Table editor' }).getByRole('button', { name: 'Import CSV' }).click();
  await page.getByLabel('Choose CSV').setInputFiles({ name: 'groups.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,Team,Zone,Amount,Factor\n001,a|b,c,10,0.5\n002,a,b|c,20,0.5\n003,"",x,0,1\n004,,x,,1\n005,,x,,1\n006,a|b,c,0,1\n') });
  await page.getByLabel('Type for Amount').selectOption('money'); await page.getByLabel('Type for Factor').selectOption('ratio'); await page.getByRole('button', { name: 'Import table' }).click();
  return page.locator('revo-grid');
}
async function aggregate(form: Locator, index: number, name: string, operation: 'sum' | 'average' | 'min' | 'max', column: string) {
  await form.getByRole('button', { name: 'Add aggregation' }).click();
  await form.getByLabel(`Aggregation name ${index}`).fill(name);
  await form.getByLabel(`Aggregation function ${index}`).selectOption(operation);
  await form.getByLabel(`Aggregation input ${index}`).selectOption({ label: column });
}

test('group preview, export, read-only descendants and sibling revision', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const grid = await setup(page), path = page.getByRole('navigation', { name: 'Current path' });
  const openGroup = page.getByRole('button', { name: 'Add group by', exact: true });
  await openGroup.click();
  const form = page.getByRole('region', { name: 'Group by settings' });
  await expect(form.getByLabel('Group key name')).toHaveCount(0);
  await expect(form.getByRole('status', { name: 'Inspector grouping preview' })).toContainText('grouping');
  await form.getByLabel('Team', { exact: true }).check(); await form.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(path.getByRole('button')).toHaveCount(1);
  await openGroup.click();
  await form.getByLabel('Team', { exact: true }).check(); await form.getByLabel('Zone', { exact: true }).check();
  await form.getByLabel('Aggregation name 1').fill('Group key');
  await expect(form.getByRole('button', { name: 'Apply grouping' })).toBeEnabled();
  await form.getByLabel('Aggregation name 1').fill('Count');
  await aggregate(form, 2, 'Team', 'sum', 'Amount'); await expect(form.getByRole('status', { name: 'Inspector grouping preview' })).toContainText('unique');
  await expect(form.getByRole('button', { name: 'Apply grouping' })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Edit: group-by revision/ })).toHaveCount(0);
  await form.getByLabel('Aggregation name 2').fill('Total'); await aggregate(form, 3, 'Mean', 'sum', 'Factor');
  await form.getByLabel('Aggregation function 3').selectOption('average');
  await expect(form.getByLabel('Aggregation input 3').locator('option:checked')).toHaveText('Factor');
  await form.getByLabel('Aggregation input 3').selectOption({ label: 'Amount' });
  await expect(form.getByRole('status', { name: 'Inspector grouping preview' })).toContainText('4 group(s)');
  await expect(form.getByRole('status', { name: 'Inspector grouping preview' })).toContainText('["a|b", "c", 2, 10, 5]');
  await form.getByRole('button', { name: 'Apply grouping' }).click();
  await expect(path.getByRole('button', { name: 'Edit: group-by' })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByText('Read-only', { exact: true })).toBeVisible();
  await expect(grid.getByRole('button', { name: 'Sort Group key' })).toHaveCount(0);
  await expect(cell(grid, 0, 0)).toHaveText('a|b'); await expect(cell(grid, 2, 0)).toHaveText('2'); await expect(cell(grid, 3, 0)).toHaveText('10'); await expect(cell(grid, 4, 0)).toHaveText('5');
  await expect(cell(grid, 0, 2)).toHaveText(''); await expect(cell(grid, 0, 3)).toHaveText('');
  await grid.getByRole('button', { name: 'Sort Total' }).click(); await grid.getByRole('button', { name: 'Sort Total' }).click();
  await expect(cell(grid, 0, 0)).toHaveText('a');
  const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export CSV' }).click();
  const output = Buffer.concat(await (await (await download).createReadStream()).toArray()).toString();
  expect(output).toContain('"Team","Zone","Count","Total","Mean"');
  expect(output).toContain('"a|b","c",2,10,5\r\n');
  expect(output).toContain('"","x",1,0,0\r\n'); expect(output).toContain(',"x",2,,\r\n');
  expect(output.indexOf('"a|b","c",2,10,5')).toBeLessThan(output.indexOf('"a","b|c",1,20,20'));
  await grid.getByRole('button', { name: 'Sort Total' }).click();
  await cell(grid, 0, 0).click(); await page.keyboard.press('F2'); await expect(grid.locator('revogr-edit')).toHaveCount(0);
  await cell(grid, 0, 0).dblclick(); await expect(grid.locator('revogr-edit')).toHaveCount(0);
  await pasteCells(page, grid, 0, 0, 'changed'); await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('read-only');
  await expect(cell(grid, 0, 0)).toHaveText('a|b'); await expect(path.getByRole('button')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Add row', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete rows' })).toHaveCount(0);
  await grid.getByRole('button', { name: 'Actions Team' }).click(); await page.getByRole('button', { name: 'Move right' }).click();
  await pasteCells(page, grid, 1, 0, 'changed'); await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('read-only');
  await grid.getByRole('button', { name: 'Filter Team' }).click();
  const filter = page.getByRole('complementary', { name: 'Inspector' }).getByRole('region', { name: 'Filter settings' }); await filter.getByLabel('Value').fill('a'); await filter.getByRole('button', { name: 'Apply filter' }).click();
  await expect(cell(grid, 1, 0)).toHaveText('a'); await pasteCells(page, grid, 1, 0, 'changed'); await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('read-only');
  await path.getByRole('button', { name: 'Edit: group-by' }).click();
  const editForm = page.getByRole('group', { name: 'Group by configuration' });
  const editGroup = page.getByRole('button', { name: 'Edit selected grouping' });
  const nodes = page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Edit: group-by revision/ });
  await page.getByRole('button', { name: 'Preview world', exact: true }).click();
  const worldPreview = page.getByRole('region', { name: 'World table preview' });
  await expect(worldPreview.getByRole('status')).toContainText('World 1');
  await editGroup.click();
  await expect(worldPreview).toHaveCount(0);
  await expect(editForm.getByLabel('Aggregation input 3').locator('option:checked')).toHaveText('Amount');
  await editForm.getByRole('button', { name: 'Apply grouping' }).click();
  await expect(editGroup).toBeFocused(); await expect(nodes).toHaveCount(1);
  await editGroup.click();
  await editForm.getByLabel('Zone', { exact: true }).uncheck();
  const preview = editForm.getByRole('status', { name: 'Grouping preview' });
  await expect(preview).toContainText('4 group(s)');
  await expect(preview).not.toContainText('Group key');
  await editForm.getByRole('button', { name: 'Apply grouping' }).click();
  await expect(nodes).toHaveCount(2); await nodes.first().click(); await expect(cell(grid, 1, 0)).toHaveText('c');
});

test('integrated source, filter, calculation and grouping share revisions', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const grid = await setup(page), path = page.getByRole('navigation', { name: 'Current path' });
  await page.getByRole('button', { name: 'Add row', exact: true }).click(); await page.getByLabel('New row ID').fill('007'); await page.getByLabel('New row Team').fill('a|b'); await page.getByLabel('New row Zone').fill('c'); await page.getByLabel('New row Amount').fill('5'); await page.getByLabel('New row Factor').fill('1'); await page.getByRole('button', { name: 'Save row' }).click();
  await editCell(grid, 3, 0, '12');
  await grid.getByRole('button', { name: 'Sort ID' }).click(); await grid.getByRole('button', { name: 'Sort ID' }).click();
  await expect(cell(grid, 0, 0)).toHaveText('007');
  await grid.getByRole('button', { name: 'Actions Amount' }).click(); await page.getByRole('button', { name: 'Move left' }).click();
  await grid.getByRole('button', { name: 'Filter Amount' }).click();
  const filter = page.getByRole('complementary', { name: 'Inspector' }).getByRole('region', { name: 'Filter settings' }); await filter.getByLabel('Comparison').selectOption('not-null'); await filter.getByRole('button', { name: 'Apply filter' }).click();
  await addColumnButton(page).click(); await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  const calc = page.getByRole('form', { name: 'Calculated column settings' });
  await calc.getByLabel('Column name').fill('Weighted');
  await setStructuredFormula(page, '[Amount] * [Factor]');
  await expect(calc.getByLabel('Compact formula')).toHaveText('[Amount] * [Factor]');
  await calc.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Add group by', exact: true }).click();
  const form = page.getByRole('region', { name: 'Group by settings' }); await form.getByLabel('Team', { exact: true }).check(); await form.getByLabel('Zone', { exact: true }).check(); await aggregate(form, 2, 'Weighted sum', 'sum', 'Weighted'); await aggregate(form, 3, 'Amount mean', 'average', 'Amount');
  await expect(form.getByRole('status', { name: 'Inspector grouping preview' })).toContainText('["a|b", "c", 3, 11, 5.666666666666667] ["a", "b|c", 1, 10, 20] ["", "x", 1, 0, 0]');
  await form.getByRole('button', { name: 'Apply grouping' }).click();
  await expect(cell(grid, 0, 0)).toHaveText('a|b'); await expect(cell(grid, 2, 0)).toHaveText('3'); await expect(cell(grid, 3, 0)).toHaveText('11');
  await expect(path.getByRole('button')).toHaveCount(7);
  await expect(path.getByRole('button', { name: 'Edit: group-by' })).toHaveAttribute('aria-current', 'step');
  await expect(page.locator('#workspace-node-body')).toBeVisible(); await expect(page.locator('#workspace-table-body')).toBeVisible();
  await path.getByRole('button', { name: 'Source' }).click(); await expect(cell(grid, 3, 0)).toHaveText('10');
  const sourceDownload = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export CSV' }).click();
  const sourceCsv = Buffer.concat(await (await (await sourceDownload).createReadStream()).toArray()).toString();
  expect(sourceCsv).toBe(['"ID","Team","Zone","Amount","Factor"', '"001","a|b","c",10,0.5', '"002","a","b|c",20,0.5', '"003","","x",0,1', '"004",,"x",,1', '"005",,"x",,1', '"006","a|b","c",0,1', ''].join('\r\n'));
  await path.getByRole('button', { name: 'Edit: add-row' }).click(); await expect(cell(grid, 0, 6)).toHaveText('007');
  await path.getByRole('button', { name: 'Edit: range' }).click(); await expect(cell(grid, 3, 0)).toHaveText('12');
  await path.getByRole('button', { name: 'Edit: select' }).click(); await expect(cell(grid, 2, 0)).toHaveText('12');
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Edit: filter revision/ }).click();
  await expect(path.getByRole('button', { name: 'Edit: filter' })).toHaveAttribute('aria-current', 'step'); await expect(cell(grid, 2, 0)).toHaveText('12');
  await path.getByRole('button', { name: 'Edit: calculate-column' }).click(); await expect(cell(grid, 5, 0)).toHaveText('6');
  await path.getByRole('button', { name: 'Edit: group-by' }).click(); await expect(cell(grid, 3, 0)).toHaveText('11');
  const groupedDownload = page.waitForEvent('download'); await page.getByRole('button', { name: 'Export CSV' }).click();
  const groupedCsv = Buffer.concat(await (await (await groupedDownload).createReadStream()).toArray()).toString(); expect(groupedCsv).toContain('"a|b","c",3,11,5.666666666666667');
});

test('minimum and maximum preview, apply, export, reopen and edit through both Group by editors', async ({ page, context }) => {
  test.setTimeout(120000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open workspace' }).click();
  await page.getByRole('region', { name: 'Table editor' }).getByRole('button', { name: 'Import CSV' }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'extrema.csv', mimeType: 'text/csv',
    buffer: Buffer.from([
      'ID,Team,RatioMeasure,MoneyMeasure',
      '001,A,2,100',
      '002,A,4,',
      '003,A,,80',
      '004,B,10,-5',
      '005,B,10,-20',
      '006,C,,',
      '007,D,0,0',
    ].join('\n')),
  });
  await page.getByLabel('Type for RatioMeasure').selectOption('ratio');
  await page.getByLabel('Type for MoneyMeasure').selectOption('money');
  await page.getByRole('button', { name: 'Import table' }).click();
  const grid = page.locator('revo-grid');
  const path = page.getByRole('navigation', { name: 'Current path' });

  await page.getByRole('button', { name: 'Add group by', exact: true }).click();
  const form = page.getByRole('region', { name: 'Group by settings' });
  await form.getByLabel('Team', { exact: true }).check();
  await expect(form.getByLabel('Aggregation function 1').locator('option'))
    .toHaveText(['Row count', 'Sum', 'Average', 'Minimum', 'Maximum']);
  await form.getByLabel('Aggregation name 1').fill('Rows');
  await aggregate(form, 2, 'Ratio minimum', 'min', 'RatioMeasure');
  await aggregate(form, 3, 'Ratio maximum', 'max', 'RatioMeasure');
  await aggregate(form, 4, 'Money minimum', 'min', 'MoneyMeasure');
  await aggregate(form, 5, 'Money maximum', 'max', 'MoneyMeasure');
  const preview = form.getByRole('status', { name: 'Inspector grouping preview' });
  await expect(preview).toContainText('4 group(s)');
  await expect(preview).toContainText('["A", 3, 2, 4, 80, 100]');
  await expect(preview).toContainText('["B", 2, 10, 10, -20, -5]');
  await expect(preview).toContainText('["C", 1, null, null, null, null]');
  await expect(preview).toContainText('["D", 1, 0, 0, 0, 0]');
  await form.getByRole('button', { name: 'Apply grouping' }).click();
  await expect(path.getByRole('button', { name: 'Edit: group-by' })).toHaveAttribute('aria-current', 'step');

  const expectedColumns = ['Team', 'Rows', 'Ratio minimum', 'Ratio maximum', 'Money minimum', 'Money maximum'];
  for (const label of expectedColumns) {
    await expect(grid.getByRole('columnheader', { name: new RegExp(`Drag ${label} `) })).toBeVisible();
  }
  const expectedRows = [
    ['A', '3', '2', '4', '80', '100'],
    ['B', '2', '10', '10', '-20', '-5'],
    ['C', '1', '', '', '', ''],
    ['D', '1', '0', '0', '0', '0'],
  ];
  for (const [row, values] of expectedRows.entries()) {
    for (const [column, value] of values.entries()) await expect(cell(grid, column, row)).toHaveText(value);
  }
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const csv = Buffer.concat(await (await (await download).createReadStream()).toArray()).toString();
  const csvHeader = '"Team","Rows","Ratio minimum","Ratio maximum","Money minimum","Money maximum"';
  const csvRows = ['"A",3,2,4,80,100', '"B",2,10,10,-20,-5', '"C",1,,,,', '"D",1,0,0,0,0'];
  expect(csv).toBe([csvHeader, ...csvRows, ''].join('\r\n'));

  // Reopen through the Inspector and add an Average next to the extrema.
  const graph = page.getByRole('region', { name: 'Node editor' });
  await graph.getByRole('button', { name: /^Source revision 1 Table source #\d+ extrema$/, exact: true }).click();
  await expect(form).toHaveCount(0);
  await graph.getByRole('button', { name: /Edit: group-by revision/ }).click();
  await expect(form.getByLabel('Aggregation function 4')).toHaveValue('min');
  await expect(form.getByLabel('Aggregation function 5')).toHaveValue('max');
  await aggregate(form, 6, 'Ratio average', 'average', 'RatioMeasure');
  await expect(form.getByRole('status', { name: 'Inspector grouping preview' })).toContainText('["A", 3, 2, 4, 80, 100, 3]');
  await form.getByRole('button', { name: 'Apply grouping' }).click();
  await expect(cell(grid, 6, 0)).toHaveText('3');
  await expect(cell(grid, 6, 1)).toHaveText('10');
  await expect(cell(grid, 6, 2)).toHaveText('');
  await expect(cell(grid, 6, 3)).toHaveText('0');

  // Reopen through the inline table editor, switch that Average to Minimum, preview, and apply.
  await path.getByRole('button', { name: 'Edit: group-by' }).click();
  await page.getByRole('button', { name: 'Edit selected grouping' }).click();
  const inline = page.getByRole('group', { name: 'Group by configuration' });
  await expect(inline.getByLabel('Aggregation function 6')).toHaveValue('average');
  await expect(inline.getByLabel('Aggregation function 4')).toHaveValue('min');
  await expect(inline.getByLabel('Aggregation function 5')).toHaveValue('max');
  await inline.getByLabel('Aggregation name 6').fill('Ratio floor');
  await inline.getByLabel('Aggregation function 6').selectOption('min');
  await expect(inline.getByRole('status', { name: 'Grouping preview' })).toContainText('["A", 3, 2, 4, 80, 100, 2]');
  await expect(inline.getByRole('status', { name: 'Grouping preview' })).toContainText('["B", 2, 10, 10, -20, -5, 10]');
  await inline.getByRole('button', { name: 'Apply grouping' }).click();
  await expect(cell(grid, 6, 0)).toHaveText('2');
  await expect(cell(grid, 6, 1)).toHaveText('10');
  await expect(cell(grid, 6, 2)).toHaveText('');
  await expect(cell(grid, 6, 3)).toHaveText('0');
  await expect(grid.getByRole('columnheader', { name: /Ratio floor/ })).toBeVisible();
  const finalDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const finalCsv = Buffer.concat(await (await (await finalDownload).createReadStream()).toArray()).toString();
  expect(finalCsv).toBe([
    `${csvHeader},"Ratio floor"`,
    `${csvRows[0]},2`, `${csvRows[1]},10`, `${csvRows[2]},`, `${csvRows[3]},0`, '',
  ].join('\r\n'));
});

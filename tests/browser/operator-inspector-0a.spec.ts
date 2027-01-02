import { expect, test } from '@playwright/test';
import { cell, selectOptionContaining } from './grid-helpers';

test('group toolbar selects a draft and the inspector commits and revises its node', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
  const graph = page.getByRole('region', { name: 'Node editor' });
  await page.getByRole('toolbar', { name: 'Operators' }).getByRole('button', { name: 'Add group by' }).click();
  await expect(graph.getByRole('button', { name: /Group by Configure in Inspector/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(graph.getByRole('button', { name: /Source revision 1/ })).toHaveAttribute('aria-pressed', 'false');
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const group = inspector.getByRole('region', { name: 'Group by settings' });
  await expect(group).toBeVisible();
  await expect(group.getByRole('button', { name: 'Apply grouping' })).toBeDisabled();
  await group.getByLabel('Source ID').check();
  await expect(group.getByRole('status', { name: 'Inspector grouping preview' })).toContainText('2 group(s)');
  await group.getByRole('button', { name: 'Apply grouping' }).click();
  await expect(graph.getByRole('button', { name: /Edit: group-by/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(group.getByLabel('Source ID')).toBeChecked();
  await group.getByLabel('Aggregation name 1').fill('Discarded');
  await group.locator('header').getByRole('button', { name: 'Cancel' }).click();
  await expect(group.getByLabel('Aggregation name 1')).toHaveValue('Count');
  await group.getByLabel('Aggregation name 1').fill('');
  await group.getByLabel('Aggregation name 1').pressSequentially('People');
  await group.getByRole('button', { name: 'Apply grouping' }).click();
  await expect(graph.getByRole('button', { name: /Edit: group-by/ })).toHaveCount(2);
  await expect(group.getByLabel('Aggregation name 1')).toHaveValue('People');
});

test('operator toolbar covers the registry and configures an executable graph', async ({ page }) => {
  const { operatorCatalog } = await import('../../src/ui/operator-catalog.ts');
  const { unifiedOperators } = await import('../../src/core/unified.ts');
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View graph' }).click();
  const graph = page.getByRole('region', { name: 'Node editor' });
  const toolbar = page.getByRole('toolbar', { name: 'Operators' });
  const inspector = page.getByRole('region', { name: 'Operator settings' });
  expect(operatorCatalog.map(item => item.operation).sort()).toEqual([...unifiedOperators.keys()].sort());
  await expect(toolbar.getByRole('button', { name: /^Add / })).toHaveCount(unifiedOperators.size);
  await expect(toolbar.getByRole('group')).toHaveCount(6);
  await expect(toolbar.getByRole('group', { name: 'Rows and columns' }).getByRole('button', { name: 'Add filter' }).locator('use')).toHaveAttribute('href', /#table\.filter$/);
  await expect.poll(() => toolbar.getByRole('button', { name: 'Add filter' }).locator('use').evaluate(icon => (icon as SVGGraphicsElement).getBBox().width)).toBeGreaterThan(0);
  for (const operator of operatorCatalog.filter(item => item.operation !== 'table.group-by')) {
    await toolbar.getByRole('button', { name: 'Add ' + operator.label.toLowerCase(), exact: true }).click();
    await expect(graph.getByRole('button', { pressed: true })).toContainText(operator.label);
    const panel = page.getByRole('complementary', { name: 'Inspector' });
    const program = panel.getByRole('combobox', { name: 'Program', exact: true });
    if (operator.usesProgramEditor) await expect(program, operator.operation).toBeVisible();
    else await expect(program, operator.operation).toHaveCount(0);
    const jsonFields = panel.getByRole('textbox', { name: /parameters \(JSON\)$/i });
    if (operator.operation === 'table.filter') {
      await expect(page.getByRole('region', { name: 'Filter settings' })).toBeVisible();
      await expect(jsonFields).toHaveCount(0);
      continue;
    }
    if (operator.operation === 'table.generate-column') {
      await expect(page.getByRole('form', { name: 'Generate column settings' })).toBeVisible();
      await expect(jsonFields).toHaveCount(0);
      continue;
    }
    if (operator.operation === 'table.calculate-column') {
      await expect(page.getByRole('form', { name: 'Calculated column settings' })).toBeVisible();
      await expect(jsonFields).toHaveCount(0);
      continue;
    }
    const settings = operator.operation.startsWith('table.') &&
      !['table.source', 'table.lookup', 'table.view', 'table.column'].includes(operator.operation)
      ? page.getByRole('region', { name: 'Table operator settings' }) : inspector;
    await expect(settings.getByRole('heading', { name: operator.label, exact: true })).toBeVisible();
    if (operator.usesJsonParameters) {
      const revision = settings.getByRole('combobox', { name: 'Input revision', exact: true });
      if (await revision.count() && !await revision.inputValue()) await revision.selectOption({ index: 1 });
      await expect(jsonFields, operator.operation).toBeEditable();
    } else {
      await expect(jsonFields, operator.operation).toHaveCount(0);
    }
  }
  await toolbar.getByRole('button', { name: 'Add constant', exact: true }).click();
  await inspector.getByLabel('Node name').fill('Adjustment');
  await inspector.getByLabel('Parameters (JSON)').fill('{"constant":{"value":null,"unit":"ratio"}}');
  await inspector.getByRole('button', { name: 'Apply operator' }).click();
  await expect(inspector.getByRole('status')).toContainText('finite value');
  await expect(graph.getByRole('button', { name: /constant Adjustment/ })).toHaveCount(0);
  await inspector.getByLabel('Parameters (JSON)').fill('{"constant":{"value":2,"unit":"ratio"}}');
  await inspector.getByRole('button', { name: 'Apply operator' }).click();
  await expect(graph.getByRole('button', { name: /Adjustment/, pressed: true })).toBeVisible();

  await toolbar.getByRole('button', { name: 'Add allocate', exact: true }).click();
  await expect(inspector.getByRole('combobox', { name: 'Input 1', exact: true })).toHaveValue('');
  await inspector.getByRole('button', { name: 'Cancel', exact: true }).click();
  await toolbar.getByRole('button', { name: 'Add table view', exact: true }).click();
  await inspector.getByRole('button', { name: 'Apply operator' }).click();
  await expect(graph.getByRole('button', { name: /table.view Table view/, pressed: true })).toBeVisible();
  await toolbar.getByRole('button', { name: 'Add numeric source', exact: true }).click();
  const firstInput = inspector.getByRole('combobox', { name: 'Input 1', exact: true });
  await expect(firstInput.locator('option:checked')).toHaveText(/^#\d+ · Table view · Output$/);
  await selectOptionContaining(firstInput, 'Sample sources · Revision 1');
  await expect(firstInput.locator('option:checked')).toHaveText(/^#\d+ · Sample sources · Revision 1$/);
  await selectOptionContaining(firstInput, 'Table view · Output');
  await inspector.getByLabel('Parameters (JSON)').fill('{"column":"quota"}');
  await inspector.getByRole('button', { name: 'Apply operator' }).click();
  await expect(inspector.getByRole('status')).toContainText('Declare one money output port');
  await inspector.getByLabel('Output type').selectOption('money');
  await inspector.getByRole('button', { name: 'Apply operator' }).click();
  await expect(graph.getByRole('button', { name: /source Numeric source/, pressed: true })).toBeVisible();

  await toolbar.getByRole('button', { name: 'Add allocate from table', exact: true }).click();
  await expect(firstInput.locator('option:checked')).toHaveText(/^#\d+ · Numeric source · Output$/);
  await expect(inspector.getByRole('combobox', { name: 'Input 2', exact: true })).toHaveValue('');
  await inspector.getByRole('button', { name: 'Cancel', exact: true }).click();
  await graph.getByRole('button', { name: /source Numeric source/ }).click();
  await toolbar.getByRole('button', { name: 'Add multiply', exact: true }).click();
  await expect(firstInput).toHaveValue('');
  await expect(inspector.getByRole('combobox', { name: 'Input 2', exact: true })).toHaveValue('');
  await expect(inspector).toContainText('Choose a connection from Numeric source.');
  await inspector.getByLabel('Node name').fill('Adjusted quota');
  await selectOptionContaining(inspector.getByRole('combobox', { name: 'Input 1', exact: true }), 'Numeric source · Output');
  await selectOptionContaining(inspector.getByRole('combobox', { name: 'Input 2', exact: true }), 'Adjustment · Output');
  await inspector.getByLabel('Output type').selectOption('money');
  await inspector.getByRole('button', { name: 'Apply operator' }).click();
  await expect(graph.getByRole('button', { name: /Adjusted quota/, pressed: true })).toBeVisible();
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.getByLabel('World count').fill('2');
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  await page.getByRole('button', { name: 'View graph' }).click();
  await graph.getByRole('button', { name: /Adjusted quota/ }).click();
  await expect(page.getByRole('region', { name: 'World replay' })).toContainText('1000, 1500');
  await page.getByRole('button', { name: 'Replay world' }).click();
  await expect(page.getByRole('region', { name: 'World replay' })).toContainText('From world replay');
  await expect(page.getByRole('region', { name: 'World replay' })).toContainText('1000, 1500');
  await page.getByLabel('World index').fill('0');
  await toolbar.getByRole('button', { name: 'Add constant', exact: true }).click();
  const world = page.getByRole('region', { name: 'World replay' });
  await expect(world.getByLabel('World index')).toHaveValue('0');
  await expect(world).toContainText('Apply the operator');
  await expect(world).not.toContainText('Selected node');
  await graph.getByRole('button', { name: /Adjusted quota/ }).click();
  await expect(world.getByLabel('World index')).toHaveValue('0');
  await expect(world).toContainText('1000, 1500');
});

test('filter toolbar applies and revises the table lineage without changing the source', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
  const graph = page.getByRole('region', { name: 'Node editor' });
  const grid = page.locator('revo-grid');
  const settings = page.getByRole('complementary', { name: 'Inspector' }).getByRole('region', { name: 'Filter settings' });
  const comparison = settings.getByLabel('Comparison');
  const apply = settings.getByRole('button', { name: 'Apply filter' });
  const toolbar = page.getByRole('toolbar', { name: 'Operators' });
  expect((await toolbar.boundingBox())!.x).toBeLessThan((await graph.boundingBox())!.x);
  await page.getByRole('button', { name: 'Maximize table editor' }).click();
  await expect(graph.locator('#workspace-node-body')).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 250));
  await expect(toolbar).toBeInViewport();
  await toolbar.getByRole('button', { name: 'Add filter', exact: true }).click();
  const inputRevision = page.getByRole('combobox', { name: 'Input revision', exact: true });
  await expect(inputRevision.locator('option:checked')).toHaveText(/^#\d+ · Sample sources · Revision 1$/);
  await expect(page.getByRole('navigation', { name: 'Current path' }).locator('[aria-current="step"]')).toHaveText('Filter');
  await expect(apply).toBeDisabled();
  await expect(settings.getByRole('status')).toContainText('Choose a column');
  await expect(graph.getByRole('button', { name: /Edit: filter revision/ })).toHaveCount(0);
  await expect(cell(grid, 0, 0)).toHaveText('001');
  await settings.getByLabel('Column').selectOption('quota');
  await comparison.selectOption('gt');
  await settings.getByLabel('Value').fill('600');
  await apply.click();
  await page.getByRole('button', { name: 'Restore node editor' }).click();
  await expect(graph.getByRole('button', { name: /Edit: filter revision 2.*Input: revision 1/, pressed: true })).toBeVisible();
  await expect(cell(grid, 0, 0)).toHaveText('002');
  await comparison.selectOption('lt');
  await apply.click();
  await expect(graph.getByRole('button', { name: /Edit: filter revision 3.*Input: revision 1/, pressed: true })).toBeVisible();
  await expect(cell(grid, 0, 0)).toHaveText('001');
  await graph.getByRole('button', { name: /Edit: filter revision 2/ }).click();
  await expect(cell(grid, 0, 0)).toHaveText('002');
  await expect(comparison).toHaveValue('gt');
  await toolbar.getByRole('button', { name: 'Add filter', exact: true }).click();
  await expect(inputRevision.locator('option:checked')).toHaveText(/^#\d+ · Sample sources · Revision 2$/);
  await selectOptionContaining(inputRevision, 'Sample sources · Revision 1');
  await settings.getByLabel('Column').selectOption('quota');
  await comparison.selectOption('gte');
  await settings.getByLabel('Value').fill('500');
  await apply.click();
  await expect(graph.getByRole('button', { name: /Edit: filter revision 4.*Input: revision 1/, pressed: true })).toBeVisible();
  await expect(cell(grid, 0, 0)).toHaveText('001');
});

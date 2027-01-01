import { expect, test, type Locator, type Page } from '@playwright/test';

const inspector = (page: Page) => page.getByRole('complementary', { name: 'Inspector' });
const headerFor = (scope: Locator, title: string) =>
  scope.getByRole('heading', { name: title, exact: true }).locator('..');

async function importTable(page: Page) {
  await page.setViewportSize({ width: 1280, height: 620 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'headers.csv', mimeType: 'text/csv',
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

async function expectHeaderLayout(header: Locator, inspectorLocator: Locator) {
  const headerBox = (await header.boundingBox())!;
  const inspectorBox = (await inspectorLocator.boundingBox())!;
  expect(headerBox.x).toBeGreaterThanOrEqual(inspectorBox.x - 1);
  expect(headerBox.x + headerBox.width).toBeLessThanOrEqual(inspectorBox.x + inspectorBox.width + 1);
  const cancelBox = (await header.getByRole('button', { name: 'Cancel', exact: true }).boundingBox())!;
  const titleBox = (await header.getByRole('heading').boundingBox())!;
  const applyButton = header.locator('button[data-action="apply"]');
  const applyBox = (await applyButton.boundingBox())!;
  expect(cancelBox.x + cancelBox.width).toBeLessThanOrEqual(titleBox.x + 1);
  expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(applyBox.x + 1);
  expect(cancelBox.y + cancelBox.height).toBeLessThanOrEqual(headerBox.y + headerBox.height + 1);
  expect(applyBox.y + applyBox.height).toBeLessThanOrEqual(headerBox.y + headerBox.height + 1);
}

async function expectStickyHeader(header: Locator, inspectorLocator: Locator) {
  await inspectorLocator.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => inspectorLocator.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  const headerBox = (await header.boundingBox())!;
  const inspectorBox = (await inspectorLocator.boundingBox())!;
  expect(headerBox.y).toBeGreaterThanOrEqual(inspectorBox.y - 2);
  expect(headerBox.y).toBeLessThanOrEqual(inspectorBox.y + 24);
  expect(headerBox.y + headerBox.height).toBeLessThanOrEqual(inspectorBox.y + inspectorBox.height + 1);
  await inspectorLocator.evaluate(element => { element.scrollTop = 0; });
}

test('Calculated column and Generate column use the shared sticky Cancel | Title | Apply header at desktop and narrow widths', async ({ page }) => {
  test.setTimeout(120000);
  await importTable(page);
  const panel = inspector(page);

  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  const calculation = page.getByRole('form', { name: 'Calculated column settings' });
  const calculationHeader = headerFor(calculation, 'Calculated column');
  await expect(calculationHeader).toBeVisible();
  await expect(calculationHeader.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  await expect(calculationHeader.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await expect(calculationHeader.getByRole('heading').locator('svg use')).toHaveAttribute('href', /#table\.calculate-column$/);
  await expect(calculation.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(1);
  await expect(calculation.getByRole('button', { name: 'Apply', exact: true })).toHaveCount(1);
  await expectHeaderLayout(calculationHeader, panel);

  await calculation.getByRole('button', { name: 'Column', exact: true }).click();
  await calculation.getByLabel('Formula column', { exact: true }).selectOption({ label: 'Revenue' });
  await expect(calculationHeader.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await expectStickyHeader(calculationHeader, panel);

  await page.setViewportSize({ width: 800, height: 620 });
  await expectHeaderLayout(calculationHeader, panel);
  await calculationHeader.getByRole('button', { name: 'Cancel', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(calculationHeader.getByRole('button', { name: 'Apply', exact: true })).toBeFocused();
  await calculationHeader.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(calculation).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 620 });
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Generate column', exact: true }).click();
  const generated = page.getByRole('form', { name: 'Generate column settings' });
  const generatedHeader = headerFor(generated, 'Generate column');
  await expect(generatedHeader).toBeVisible();
  await expect(generatedHeader.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  await expect(generatedHeader.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await expectHeaderLayout(generatedHeader, panel);
  await expect(generated.getByRole('button', { name: 'Generate new draw' })).toHaveCount(0);

  // Failed validation stays in the shared-header form.
  await expectStickyHeader(generatedHeader, panel);
  await panel.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await generatedHeader.getByRole('button', { name: 'Apply', exact: true }).click();
  const name = generated.getByLabel('Output column name', { exact: true });
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription('Enter an output column name.');
  await expect(generated.getByRole('alert')).toBeInViewport();
  await expect(generatedHeader).toBeVisible();

  await page.setViewportSize({ width: 800, height: 620 });
  await expectHeaderLayout(generatedHeader, panel);
  await generatedHeader.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(generated).toHaveCount(0);
});

async function setupSample(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'Expand project tree' }).click();
}

async function addVariable(page: Page, name: string, type: string, value: string) {
  const sheet = page.getByRole('region', { name: 'Project variables sheet' });
  await sheet.getByRole('button', { name: 'Add variable' }).click();
  const editor = sheet.getByRole('form', { name: 'New variable' });
  await editor.getByLabel('Variable name').fill(name);
  await editor.getByLabel('Variable type').selectOption(type);
  await editor.getByLabel('Variable value').fill(value);
  await editor.getByRole('button', { name: 'Save row' }).click();
  await expect(editor).toHaveCount(0);
}

test('Generator settings headers identify and isolate asset, variable-binding and source-override drafts', async ({ page }) => {
  test.setTimeout(120000);
  await setupSample(page);
  await page.getByRole('button', { name: 'Project variables', exact: true }).click();
  await addVariable(page, 'Center assumption', 'number', '1');
  await addVariable(page, 'Center alternative', 'number', '2');
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.getByRole('button', { name: 'Edit starter generator' }).click();

  const panel = inspector(page);
  const assetHeader = headerFor(panel, 'Quick Gaussian starter');
  const bindingHeader = headerFor(panel, 'Project variable bindings');
  await expect(assetHeader).toBeVisible();
  await expect(bindingHeader).toBeVisible();
  await expect(assetHeader).toHaveCSS('position', 'sticky');
  await expect(bindingHeader).toHaveCSS('position', 'sticky');
  await expect(assetHeader.getByRole('button', { name: 'Save generator', exact: true })).toBeEnabled();
  await expect(bindingHeader.getByRole('button', { name: 'Apply variable bindings', exact: true })).toBeDisabled();

  // Editing both drafts: applying bindings saves only the binding draft.
  const assetName = panel.getByLabel('Generator name', { exact: true });
  await assetName.fill('Pending asset name');
  const center = panel.getByRole('combobox', { name: 'Center project variable', exact: true });
  await center.selectOption({ label: 'Center assumption' });
  await expect(bindingHeader.getByRole('button', { name: 'Apply variable bindings', exact: true })).toBeEnabled();
  await bindingHeader.getByRole('button', { name: 'Apply variable bindings', exact: true }).click();
  const bindingsDraft = panel.getByRole('region', { name: 'Project variable bindings', exact: true });
  await expect(bindingsDraft.getByText('Variable bindings saved.')).toBeVisible();
  await expect(assetName).toHaveValue('Pending asset name');
  await expect(assetHeader.getByRole('heading', { name: 'Quick Gaussian starter', exact: true })).toBeVisible();

  // Canceling the binding draft does not discard the asset draft, and canceling the asset draft keeps the saved binding.
  await center.selectOption({ label: 'Center alternative' });
  await expect(bindingHeader.getByRole('button', { name: 'Apply variable bindings', exact: true })).toBeEnabled();
  await bindingHeader.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(bindingHeader.getByRole('button', { name: 'Apply variable bindings', exact: true })).toBeDisabled();
  await expect(center.locator('option:checked')).toHaveText('Center assumption');
  await expect(assetName).toHaveValue('Pending asset name');
  await assetHeader.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(assetName).toHaveValue('Quick Gaussian starter');
  await expect(center.locator('option:checked')).toHaveText('Center assumption');

  // A source override has its own header and commit; its Cancel preserves another pending asset draft.
  await assetName.fill('Other pending asset');
  await panel.getByLabel('Preview source').selectOption('001');
  const sourceHeader = headerFor(panel, 'Source override · 001');
  await expect(sourceHeader).toBeVisible();
  await expect(sourceHeader).toHaveCSS('position', 'sticky');
  await expect(assetHeader).toHaveCount(0);
  await expect(bindingHeader).toBeVisible();
  const sourceDraft = panel.getByRole('region', { name: 'Source override · 001', exact: true });
  const centerOverride = sourceDraft.getByLabel('Center override');
  await centerOverride.fill('0.75');
  await center.selectOption({ label: 'Center alternative' });
  await bindingHeader.getByRole('button', { name: 'Apply variable bindings', exact: true }).click();
  await expect(centerOverride).toHaveValue('0.75');
  await expect(bindingsDraft.getByText('Variable bindings saved.')).toBeVisible();
  await panel.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(sourceHeader.getByRole('button', { name: 'Save source override', exact: true })).toBeInViewport();

  await center.selectOption({ label: 'Center assumption' });
  await sourceHeader.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(centerOverride).toHaveValue('');
  await expect(bindingHeader.getByRole('button', { name: 'Apply variable bindings', exact: true })).toBeEnabled();
  await expect(center.locator('option:checked')).toHaveText('Center assumption');
  await centerOverride.fill('0.75');
  await sourceHeader.getByRole('button', { name: 'Save source override', exact: true }).click();
  await expect(sourceDraft.getByText('Source override saved.')).toBeVisible();
  await expect(bindingHeader.getByRole('button', { name: 'Apply variable bindings', exact: true })).toBeEnabled();
  await panel.getByLabel('Preview source').selectOption('');
  await expect(assetHeader).toBeVisible();
  await expect(assetName).toHaveValue('Other pending asset');

  const longName = 'Quarterly attainment assumptions for the west region';
  await assetName.fill(`  ${longName}  `);
  await assetHeader.getByRole('button', { name: 'Save generator', exact: true }).click();
  const savedHeader = headerFor(panel, longName);
  await expect(assetName).toHaveValue(longName);
  await expect(bindingHeader.getByRole('button', { name: 'Apply variable bindings', exact: true })).toBeEnabled();
  await bindingHeader.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(center.locator('option:checked')).toHaveText('Center alternative');
  await expect(panel.getByRole('region', { name: longName, exact: true }).getByText('Generator saved.')).toBeVisible();

  // Narrow/stacked layout keeps the long title and both headers within the scrollable Inspector.
  await page.setViewportSize({ width: 800, height: 460 });
  await expectHeaderLayout(savedHeader, panel);
  await expectHeaderLayout(bindingHeader, panel);
  await panel.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect(savedHeader.getByRole('button', { name: 'Save generator', exact: true })).toBeInViewport();
});

test('already-migrated Filter, Group by, operator and table transform editors retain their headers and cancel paths', async ({ page }) => {
  test.setTimeout(120000);
  await setupSample(page);
  await page.getByRole('button', { name: 'View table' }).click();
  const panel = inspector(page);

  // Filter
  await page.getByRole('button', { name: 'Add filter', exact: true }).click();
  const filterHeader = headerFor(panel, 'Filter settings');
  await expect(filterHeader).toBeVisible();
  await expect(filterHeader).toHaveCSS('position', 'sticky');
  await expect(filterHeader.locator('button')).toHaveText(['Cancel', 'Apply']);
  await filterHeader.getByRole('button', { name: 'Cancel', exact: true }).click();

  // Group by
  await page.getByRole('button', { name: 'Add group by', exact: true }).click();
  const groupHeader = headerFor(panel, 'Group by');
  await expect(groupHeader).toBeVisible();
  await expect(groupHeader).toHaveCSS('position', 'sticky');
  await expect(groupHeader.getByRole('button', { name: 'Apply grouping', exact: true })).toBeVisible();
  await groupHeader.getByRole('button', { name: 'Cancel', exact: true }).click();

  // Program operator
  await page.getByRole('button', { name: 'Add multiply', exact: true }).click();
  const operatorHeader = headerFor(panel, 'Multiply');
  await expect(operatorHeader).toBeVisible();
  await expect(operatorHeader).toHaveCSS('position', 'sticky');
  await expect(operatorHeader.getByRole('button', { name: 'Apply operator', exact: true })).toBeDisabled();
  await operatorHeader.getByRole('button', { name: 'Cancel', exact: true }).click();

  // Table transform
  await page.getByRole('button', { name: 'Add sort rows' }).click();
  const sortHeader = headerFor(panel, 'Sort rows');
  await expect(sortHeader).toBeVisible();
  await expect(sortHeader).toHaveCSS('position', 'sticky');
  await expect(sortHeader.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  await expect(sortHeader.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await sortHeader.getByRole('button', { name: 'Cancel', exact: true }).click();
});

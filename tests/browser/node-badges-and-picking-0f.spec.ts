import { expect, test, type Page } from '@playwright/test';
import { cell, selectOptionContaining } from './grid-helpers';

const inspector = (page: Page) => page.getByRole('complementary', { name: 'Inspector' });
const nodeEditor = (page: Page) => page.getByRole('region', { name: 'Node editor' });
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Operators' });

async function openSampleWorkspace(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
}

test('committed program and table nodes share stable numbers in badges and input options', async ({ page }) => {
  await openSampleWorkspace(page);
  const graph = nodeEditor(page);
  const badges = graph.locator('.graph-node .node-badge');
  await expect(badges).toHaveCount(3);
  const initialBadges = await badges.allTextContents();
  expect(initialBadges.every(text => /^#\d+$/.test(text.trim()))).toBe(true);
  expect(new Set(initialBadges).size).toBe(3);
  const source = graph.locator('.lineage-node').first();
  const sourceBadge = await source.locator('.node-badge').textContent();
  await expect(source).toHaveAccessibleName(new RegExp(`${sourceBadge}`));
  // A metadata rename keeps the same number.
  await page.getByRole('button', { name: 'Rename node' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rename node' });
  await dialog.getByRole('textbox', { name: 'Node name' }).fill('Renamed source');
  await dialog.getByRole('button', { name: 'Save name' }).click();
  await expect(source).toContainText('Renamed source');
  await expect(source.locator('.node-badge')).toHaveText(sourceBadge!);
  await expect(source).toHaveAccessibleName(new RegExp(`${sourceBadge}`));

  // Pending drafts have no number; the committed node gets a new number.
  await toolbar(page).getByRole('button', { name: 'Add filter', exact: true }).click();
  await expect(graph.locator('.graph-node').filter({ hasText: 'Configure in Inspector' }).locator('.node-badge')).toHaveCount(0);
  const pendingInput = inspector(page).getByRole('combobox', { name: 'Input revision', exact: true });
  await expect(pendingInput).toBeVisible();
  const options = await pendingInput.locator('option').allTextContents();
  expect(options.some(text => text.trim() === 'Select a table revision')).toBe(true);
  expect(options[1]).toMatch(new RegExp(`^${sourceBadge} · Sample sources · Renamed source · Revision 1`));
  await pendingInput.selectOption({ label: options[1].trim() });
  const filter = inspector(page).getByRole('region', { name: 'Filter settings' });
  await filter.getByLabel('Column').selectOption('quota');
  await filter.getByLabel('Comparison').selectOption('gt');
  await filter.getByLabel('Value').fill('600');
  await filter.getByRole('button', { name: 'Apply filter' }).click();
  const allBadges = await graph.locator('.graph-node:not(:has-text("Configure in Inspector")) .node-badge').allTextContents();
  expect(new Set(allBadges).size).toBe(4);
  const filterBadge = await graph.locator('.lineage-node').nth(1).locator('.node-badge').textContent();
  expect(Number(filterBadge!.slice(1))).toBeGreaterThan(Math.max(...initialBadges.map(text => Number(text.slice(1)))));

  // Program input options include the shared node number and port detail.
  await toolbar(page).getByRole('button', { name: 'Add multiply', exact: true }).click();
  const program = inspector(page).getByRole('region', { name: 'Operator settings' });
  const input1 = program.getByRole('combobox', { name: 'Input 1', exact: true });
  const programOptions = await input1.locator('option').allTextContents();
  expect(programOptions.some(text => /^#\d+ · Quota source · Quota$/.test(text.trim()))).toBe(true);
  expect(programOptions.some(text => text.includes('Attainment generator'))).toBe(false);
  await program.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(graph.locator('.node-badge')).toHaveCount(4);
});

test('Pick from graph updates revision drafts, keeps the ordinary picker, and only Apply commits', async ({ page }) => {
  await openSampleWorkspace(page);
  const graph = nodeEditor(page);
  const grid = page.locator('revo-grid');
  const filterInspector = () => inspector(page).getByRole('region', { name: 'Filter settings' });
  const sourceBadge = await graph.locator('.lineage-node').first().locator('.node-badge').textContent();
  await toolbar(page).getByRole('button', { name: 'Add filter', exact: true }).click();
  await filterInspector().getByLabel('Column').selectOption('quota');
  await filterInspector().getByLabel('Comparison').selectOption('gt');
  await filterInspector().getByLabel('Value').fill('600');
  await filterInspector().getByRole('button', { name: 'Apply filter' }).click();
  await expect(cell(grid, 1, 0)).toHaveText('750');

  // The canvas can be hidden when picking starts.
  await page.getByRole('button', { name: 'Maximize table editor' }).click();
  await expect(graph.locator('#workspace-node-body')).toBeHidden();
  await toolbar(page).getByRole('button', { name: 'Add filter', exact: true }).click();
  await expect(filterInspector()).toBeVisible();
  const inputSelect = filterInspector().getByRole('combobox', { name: 'Input revision', exact: true });
  await filterInspector().getByLabel('Column').selectOption('quota');
  await filterInspector().getByLabel('Value').fill('001');
  const pickButton = filterInspector().getByRole('button', { name: 'Pick from graph', exact: true });
  await pickButton.focus();
  await page.keyboard.press('Enter');
  const bar = page.getByRole('region', { name: 'Pick input from graph' });
  await expect(bar).toBeVisible();
  await expect(graph.locator('#workspace-node-body')).toBeVisible();
  await expect(bar.getByRole('status')).toContainText('Input revision');
  await expect(graph.locator('.lineage-node[data-pick-compatible="true"]')).toHaveCount(2);
  // Escape cancels picking without discarding the Inspector draft and returns focus.
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect(inputSelect).toBeFocused();
  await expect(filterInspector().getByLabel('Value')).toHaveValue('001');

  // Pointer pick routes to the local draft; Apply commits the new parent revision.
  await pickButton.click();
  await expect(bar).toBeVisible();
  await graph.locator('.lineage-node').first().click();
  await expect(bar).toHaveCount(0);
  await expect(inputSelect).toBeFocused();
  await expect(inputSelect.locator('option:checked')).toHaveText(new RegExp(`^${sourceBadge} · Sample sources · .*Revision 1$`));
  const sourceRevision = await inputSelect.inputValue();
  const derivedRevision = await inputSelect.getByRole('option', { name: /Sample sources · Revision 2$/ }).getAttribute('value');
  expect(derivedRevision).toBeTruthy();
  await inputSelect.selectOption(derivedRevision!);
  await expect(inputSelect).toHaveValue(derivedRevision!);
  await inputSelect.selectOption(sourceRevision);
  await expect(inputSelect).toHaveValue(sourceRevision);
  await filterInspector().getByLabel('Column').selectOption('source-id');
  await filterInspector().getByLabel('Comparison').selectOption('eq');
  await filterInspector().getByLabel('Value').fill('001');
  await filterInspector().getByRole('button', { name: 'Apply filter' }).click();
  await expect(cell(grid, 0, 0)).toHaveText('001');

  // A source-only row operation excludes derived revision nodes from both controls.
  await toolbar(page).getByRole('button', { name: 'Add add row', exact: true }).click();
  const rowSelect = inspector(page).getByRole('combobox', { name: 'Input revision', exact: true });
  const rowOptions = await rowSelect.locator('option').allTextContents();
  expect(rowOptions.some(text => text.includes('Edit: filter'))).toBe(false);
  await inspector(page).getByRole('button', { name: 'Pick from graph', exact: true }).click();
  await expect(graph.locator('.lineage-node[data-pick-compatible="true"]')).toHaveCount(1);
  await expect(graph.locator('.lineage-node[data-pick-compatible="false"]').first()).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(rowSelect).toBeFocused();
});

async function importNotes(page: Page) {
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Import CSV' });
  await dialog.getByLabel('Choose CSV').setInputFiles({
    name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('Tag\nred\nblue\n'),
  });
  await dialog.getByRole('button', { name: 'Import table' }).click();
}

test('Filter keeps its revision selector and columns in sync when switching tables', async ({ page }) => {
  await openSampleWorkspace(page);
  await importNotes(page);
  await toolbar(page).getByRole('button', { name: 'Add filter', exact: true }).click();
  const filter = inspector(page).getByRole('region', { name: 'Filter settings' });
  const input = filter.getByRole('combobox', { name: 'Input revision', exact: true });
  const columns = filter.getByRole('combobox', { name: 'Column', exact: true }).locator('option');
  const notes = await input.getByRole('option', { name: /notes · Revision 1$/ }).getAttribute('value');
  const sample = await input.getByRole('option', { name: /Sample sources · Revision 1$/ }).getAttribute('value');
  expect(notes).toBeTruthy();
  expect(sample).toBeTruthy();
  await expect(input).toHaveValue(notes!);
  await filter.getByRole('button', { name: 'Pick from graph' }).click();
  await nodeEditor(page).getByRole('button', { name: /^Source revision 1.*Sample sources$/ }).click();
  await expect(input).toHaveValue(sample!);
  await expect(input).toBeFocused();
  await expect(columns).toHaveText(['Select a column', 'Source ID', 'Quota']);
  await input.selectOption(notes!);
  await expect(input).toHaveValue(notes!);
  await expect(columns).toHaveText(['Select a column', 'Tag']);
});

for (const [operator, fields] of [
  ['group by', ['Input revision']],
  ['calculated column', ['Input revision']],
  ['add row', ['Input revision']],
  ['remove row', ['Input revision']],
  ['select columns', ['Input revision']],
  ['generate column', ['Input A']],
  ['resize table', ['Input revision']],
  ['sort rows', ['Input A']],
  ['join tables', ['Table A', 'Table B']],
  ['concat', ['Input A', 'Input B']],
  ['table view', ['Input 1']],
] as const) {
  test(`${operator} inputs support manual selection after a graph pick`, async ({ page }) => {
    await openSampleWorkspace(page);
    await importNotes(page);
    await toolbar(page).getByRole('button', { name: `Add ${operator}`, exact: true }).click();
    const panel = inspector(page);
    const graph = nodeEditor(page);
    const sampleNode = graph.getByRole('button', { name: /^Source revision 1.*Sample sources$/ });
    for (const field of fields) {
      const input = panel.getByRole('combobox', { name: field, exact: true });
      const notesOption = input.getByRole('option', { name: /notes · Revision 1$/ });
      const sampleOption = input.getByRole('option', { name: /Sample sources · Revision 1$/ });
      const notes = await notesOption.getAttribute('value');
      const sample = await sampleOption.getAttribute('value');
      expect(notes).toBeTruthy();
      expect(sample).toBeTruthy();
      const pick = input.locator('xpath=../..').getByRole('button', { name: 'Pick from graph' });
      await pick.click();
      await sampleNode.click();
      await expect(input).toHaveValue(sample!);
      await expect(input).toBeFocused();
      await input.selectOption(notes!);
      await expect(input).toHaveValue(notes!);
      await expect(notesOption).toHaveJSProperty('selected', true);
    }
    if (operator === 'resize table') await expect(panel.getByRole('spinbutton', { name: 'Columns', exact: true })).toHaveValue('1');
    if (operator === 'sort rows') await expect(panel.getByRole('combobox', { name: 'Sort key 1' }).locator('option')).toHaveText(['Choose a column', 'Tag']);
    if (operator === 'join tables') {
      await expect(panel.getByRole('combobox', { name: 'Column A 1' }).locator('option')).toHaveText(['Choose a column', 'Tag']);
      await expect(panel.getByRole('combobox', { name: 'Column B 1' }).locator('option')).toHaveText(['Choose a column', 'Tag']);
    }
    if (operator === 'concat') await expect(panel.getByRole('combobox', { name: 'Tag from Input B' }).locator('option:checked')).toHaveText('Tag');
  });
}

test('program input picking routes each field, filters type and cycles, and commits on Apply', async ({ page }) => {
  await openSampleWorkspace(page);
  const graph = nodeEditor(page);
  const program = () => inspector(page).getByRole('region', { name: 'Operator settings' });
  const fieldFor = (label: string) => program().getByRole('combobox', { name: label, exact: true }).locator('xpath=../..');

  // Create two compatible ratio sources in the same program.
  for (const [name, value] of [['Adjustment', '2'], ['Factor', '3']]) {
    await toolbar(page).getByRole('button', { name: 'Add constant', exact: true }).click();
    await program().getByLabel('Node name').fill(name);
    await program().getByLabel('Parameters (JSON)').fill(`{"constant":{"value":${value},"unit":"ratio"}}`);
    await program().getByRole('button', { name: 'Apply operator' }).click();
    await expect(graph.getByRole('button', { name: new RegExp(name) })).toBeVisible();
  }

  await toolbar(page).getByRole('button', { name: 'Add multiply', exact: true }).click();
  const input1 = program().getByRole('combobox', { name: 'Input 1', exact: true });
  const input2 = program().getByRole('combobox', { name: 'Input 2', exact: true });
  // Pointer pick routes only Input 1 and leaves Input 2 empty.
  await fieldFor('Input 1').getByRole('button', { name: 'Pick from graph' }).click();
  const bar = page.getByRole('region', { name: 'Pick input from graph' });
  await expect(bar).toBeVisible();
  const adjustmentNode = graph.locator('.program-nodes .graph-node').filter({ hasText: 'Adjustment' });
  const factorNode = graph.locator('.program-nodes .graph-node').filter({ hasText: 'Factor' });
  const attainmentNode = graph.locator('.program-nodes .graph-node').filter({ hasText: 'Attainment generator' });
  const quotaNode = graph.locator('.program-nodes .graph-node').filter({ hasText: 'Quota source' });
  await expect(adjustmentNode).toHaveAttribute('data-pick-compatible', 'true');
  await expect(factorNode).toHaveAttribute('data-pick-compatible', 'true');
  await expect(quotaNode).toHaveAttribute('data-pick-compatible', 'true');
  // Nodes in another program remain incompatible, matching the ordinary picker.
  await expect(attainmentNode).toHaveAttribute('data-pick-compatible', 'false');
  await expect(attainmentNode).toBeDisabled();
  await expect(graph.locator('.lineage-node[data-pick-compatible="false"]').first()).toBeDisabled();
  await adjustmentNode.click();
  await expect(bar).toHaveCount(0);
  await expect(input1).toBeFocused();
  await expect(input1.locator('option:checked')).toHaveText(/#\d+ · Adjustment · Output/);
  await expect(input2).toHaveValue('');

  // Keyboard pick routes Input 2 to the other ratio node.
  await fieldFor('Input 2').getByRole('button', { name: 'Pick from graph' }).click();
  await expect(bar).toBeVisible();
  await factorNode.focus();
  await page.keyboard.press('Enter');
  await expect(bar).toHaveCount(0);
  await expect(input2).toBeFocused();
  await expect(input2.locator('option:checked')).toHaveText(/#\d+ · Factor · Output/);
  await expect(input1.locator('option:checked')).toHaveText(/#\d+ · Adjustment · Output/);
  await selectOptionContaining(input1, 'Factor · Output');
  await expect(input1.locator('option:checked')).toHaveText(/#\d+ · Factor · Output/);
  await selectOptionContaining(input2, 'Adjustment · Output');
  await expect(input2.locator('option:checked')).toHaveText(/#\d+ · Adjustment · Output/);
  await program().getByLabel('Node name').fill('Adjusted quota');
  await program().getByRole('button', { name: 'Apply operator' }).click();
  await expect(graph.getByRole('button', { name: /Adjusted quota/ })).toBeVisible();

  // Add a downstream node, then verify the cycle candidate is excluded from ordinary and graph picking.
  await toolbar(page).getByRole('button', { name: 'Add multiply', exact: true }).click();
  const downstream1 = program().getByRole('combobox', { name: 'Input 1', exact: true });
  const downstream2 = program().getByRole('combobox', { name: 'Input 2', exact: true });
  const optionValue = async (select: typeof downstream1, text: string) => {
    const value = await select.locator('option').filter({ hasText: text }).first().getAttribute('value');
    expect(value).toBeTruthy();
    return value!;
  };
  await downstream1.selectOption(await optionValue(downstream1, 'Adjusted quota'));
  await downstream2.selectOption(await optionValue(downstream2, 'Factor'));
  await program().getByLabel('Node name').fill('Downstream product');
  await program().getByRole('button', { name: 'Apply operator' }).click();
  await graph.getByRole('button', { name: /Adjusted quota/ }).click();
  const editable = program();
  const upstreamInput = editable.getByRole('combobox', { name: 'Input 1', exact: true });
  const upstreamOptions = await upstreamInput.locator('option').allTextContents();
  expect(upstreamOptions.some(text => text.includes('Downstream product'))).toBe(false);
  await fieldFor('Input 1').getByRole('button', { name: 'Pick from graph' }).click();
  await expect(page.getByRole('region', { name: 'Pick input from graph' })).toBeVisible();
  const downstreamNode = graph.locator('.program-nodes .graph-node').filter({ hasText: 'Downstream product' });
  const selfNode = graph.locator('.program-nodes .graph-node').filter({ hasText: 'Adjusted quota' });
  await expect(downstreamNode).toHaveAttribute('data-pick-compatible', 'false');
  await expect(downstreamNode).toBeDisabled();
  await expect(selfNode).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(upstreamInput).toBeFocused();
});

test('Inspector headers fold the title, close informational views, and keep narrow long titles usable', async ({ page }) => {
  await openSampleWorkspace(page);
  const panel = inspector(page);
  await page.getByRole('button', { name: 'Add resize table' }).click();
  const fields = panel.getByRole('region', { name: 'Table operator settings' });
  const editHeader = fields.locator('.transform-header');
  await expect(editHeader).toHaveCSS('position', 'sticky');
  await expect(editHeader.locator('h2')).toContainText('Inspector:');
  await expect(editHeader.getByRole('heading', { name: 'Resize Table', exact: true })).toBeVisible();
  await fields.getByLabel('Rows', { exact: true }).fill('1');
  await fields.getByRole('button', { name: 'Apply', exact: true }).click();

  // Informational saved settings view uses Close.
  const infoHeader = panel.locator('.transform-header');
  await expect(infoHeader.getByRole('heading', { name: 'Resize Table', exact: true })).toBeVisible();
  await expect(infoHeader.locator('h2')).toContainText('Inspector:');
  await expect(infoHeader.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
  await expect(infoHeader.getByRole('button', { name: 'Apply', exact: true })).toHaveCount(0);
  await expect(infoHeader).toHaveCSS('position', 'sticky');
  await infoHeader.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toHaveCount(0);

  // Long editable title at narrow width keeps both actions clickable and the accessible heading complete.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'Expand inspector' }).click();
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.getByRole('button', { name: 'Edit starter generator' }).click();
  const asset = panel.getByLabel('Generator name', { exact: true }).locator('xpath=ancestor::section[contains(@class,"generator-draft")]');
  const longName = 'Quarterly attainment assumptions for the western operating region with a long descriptive name';
  await asset.getByLabel('Generator name', { exact: true }).fill(longName);
  const saveHeader = asset.locator('.transform-header');
  await saveHeader.getByRole('button', { name: 'Save generator', exact: true }).click();
  const heading = panel.getByRole('heading', { name: longName, exact: true });
  await expect(heading).toBeVisible();
  await page.getByRole('separator', { name: 'Resize inspector' }).focus();
  await page.keyboard.press('Home');
  const headerBox = (await saveHeader.boundingBox())!;
  const cancelBox = (await saveHeader.getByRole('button', { name: 'Cancel', exact: true }).boundingBox())!;
  const applyBox = (await saveHeader.getByRole('button', { name: 'Save generator', exact: true }).boundingBox())!;
  expect(cancelBox.x + cancelBox.width).toBeLessThan(applyBox.x);
  expect(cancelBox.x).toBeGreaterThanOrEqual(headerBox.x - 1);
  expect(applyBox.x + applyBox.width).toBeLessThanOrEqual(headerBox.x + headerBox.width + 1);
  const title = saveHeader.locator('.inspector-heading-title');
  await expect(title).toHaveText(longName);
  expect(await title.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
  await expect(saveHeader.getByRole('button', { name: 'Save generator', exact: true })).toBeEnabled();
});

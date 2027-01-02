import { expect, test, type Page } from '@playwright/test';

const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Operators' });
const inspector = (page: Page) => page.getByRole('complementary', { name: 'Inspector' });
const graph = (page: Page) => page.getByRole('region', { name: 'Node editor' });

async function loadRail(page: Page, view: 'graph' | 'table' = 'graph') {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: view === 'table' ? 'View table' : 'View graph' }).click();
  await expect(toolbar(page)).toBeVisible();
}

function luminance(color: string): number {
  const channels = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(channel => channel / 255);
  const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(first: string, second: string): number {
  const levels = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (levels[0] + 0.05) / (levels[1] + 0.05);
}

test('rail cues distinguish Program and JSON editors while preserving names, contrast, and dimensions', async ({ page }) => {
  const { operatorCatalog } = await import('../../src/ui/operator-catalog.ts');
  await loadRail(page);
  const rail = toolbar(page);
  await expect(rail.getByRole('button', { name: /^Add / })).toHaveCount(operatorCatalog.length);

  for (const item of operatorCatalog) {
    const button = rail.getByRole('button', { name: `Add ${item.label.toLowerCase()}`, exact: true });
    await expect(button).toBeVisible();
    const description = [
      item.usesProgramEditor ? 'Opens the Program Inspector' : '',
      item.usesJsonParameters ? 'Uses JSON parameters' : '',
    ].filter(Boolean).join('. ');
    await expect(button).toHaveAttribute('title', description ? `${item.label} · ${description}` : item.label);
    if (description) await expect(button).toHaveAccessibleDescription(description);
    else await expect(button).not.toHaveAttribute('aria-description', /./);

    if (item.usesProgramEditor) await expect(button).toHaveClass(/operator-button-program/);
    else await expect(button).not.toHaveClass(/operator-button-program/);
    if (item.usesJsonParameters) {
      await expect(button).toHaveClass(/operator-button-json/);
      const colors = await button.evaluate(element => ({
        icon: getComputedStyle(element.querySelector('svg')!).color,
        background: getComputedStyle(element).backgroundColor,
      }));
      expect(contrast(colors.icon, colors.background)).toBeGreaterThanOrEqual(3);
    } else {
      await expect(button).not.toHaveClass(/operator-button-json/);
    }
  }

  const constant = rail.getByRole('button', { name: 'Add constant', exact: true });
  const add = rail.getByRole('button', { name: 'Add add', exact: true });
  const filter = rail.getByRole('button', { name: 'Add filter', exact: true });
  const selectColumns = rail.getByRole('button', { name: 'Add select columns', exact: true });
  const decoration = (button: typeof add) => button.evaluate(element => ({
    marker: getComputedStyle(element, '::before').borderInlineStartWidth,
    markerColor: getComputedStyle(element, '::before').borderInlineStartColor,
    background: getComputedStyle(element).backgroundColor,
  }));
  const [both, programOnly, neither, jsonOnly] = await Promise.all([constant, add, filter, selectColumns].map(decoration));
  expect(parseFloat(programOnly.marker)).toBeGreaterThan(0);
  expect(both.marker).toBe(programOnly.marker);
  expect(neither.marker).toBe('0px');
  expect(jsonOnly.marker).toBe('0px');
  expect(programOnly.background).toBe(neither.background);
  expect(both.background).toBe(jsonOnly.background);
  expect(luminance(both.background)).toBeLessThan(luminance(neither.background));
  expect(contrast(programOnly.markerColor, programOnly.background)).toBeGreaterThanOrEqual(3);
  expect(contrast(both.markerColor, both.background)).toBeGreaterThanOrEqual(3);

  for (const width of [1600, 520]) {
    await page.setViewportSize({ width, height: 1000 });
    const boxes = await Promise.all([constant, add, filter, selectColumns].map(button => button.boundingBox()));
    for (const box of boxes.slice(1)) {
      expect(Math.abs(box!.width - boxes[0]!.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(box!.height - boxes[0]!.height)).toBeLessThanOrEqual(1);
    }
  }
  await page.setViewportSize({ width: 1600, height: 1000 });

  const allocate = rail.getByRole('button', { name: 'Add allocate', exact: true });
  const allocateBase = await allocate.evaluate(element => getComputedStyle(element).backgroundColor);
  await allocate.hover();
  const hover = await allocate.evaluate(element => ({
    icon: getComputedStyle(element.querySelector('svg')!).color,
    background: getComputedStyle(element).backgroundColor,
  }));
  expect(luminance(hover.background)).toBeLessThan(luminance(allocateBase));
  expect(contrast(hover.icon, hover.background)).toBeGreaterThanOrEqual(3);

  await rail.getByRole('button', { name: 'Add numeric source', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(constant).toBeFocused();
  await expect(constant).toHaveCSS('outline-style', 'solid');
  const outline = await constant.evaluate(element => getComputedStyle(element).outlineColor);
  expect(contrast(outline, both.background)).toBeGreaterThanOrEqual(3);
});

test('program JSON stays editable, validates and applies from the rail while standard program operators keep typed controls', async ({ page }) => {
  test.setTimeout(120000);
  await loadRail(page);
  const rail = toolbar(page);
  const inspectorPanel = inspector(page);

  await rail.getByRole('button', { name: 'Add constant', exact: true }).click();
  await expect(inspectorPanel.getByLabel('Parameters (JSON)')).toBeVisible();
  await inspectorPanel.getByLabel('Node name').fill('Rail constant');
  await inspectorPanel.getByLabel('Parameters (JSON)').fill('{"constant":{"value":null,"unit":"ratio"}}');
  await inspectorPanel.getByRole('button', { name: 'Apply operator' }).click();
  await expect(inspectorPanel.getByRole('status')).toContainText('finite value');
  await inspectorPanel.getByLabel('Parameters (JSON)').fill('{"constant":{"value":4,"unit":"ratio"}}');
  await inspectorPanel.getByRole('button', { name: 'Apply operator' }).click();
  await expect(graph(page).getByRole('button', { name: /Rail constant/, pressed: true })).toBeVisible();
  await expect(inspectorPanel.getByLabel('Parameters (JSON)')).toHaveValue(/"value": 4/);

  // A selected program node leaves the table input unselected for the next JSON table command.
  const select = rail.getByRole('button', { name: 'Add select columns', exact: true });
  await expect(select).toHaveAccessibleDescription('Uses JSON parameters');
  await select.click();
  const tableSettings = inspectorPanel.getByRole('region', { name: 'Table operator settings' });
  await expect(tableSettings.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await expect(tableSettings.getByLabel('Table parameters (JSON)')).toHaveCount(0);
  await tableSettings.getByRole('combobox', { name: 'Input revision', exact: true }).selectOption({ index: 1 });
  await expect(tableSettings.getByLabel('Table parameters (JSON)')).toBeEditable();
  await expect(select).toHaveAccessibleDescription('Uses JSON parameters');
  await tableSettings.getByRole('button', { name: 'Cancel', exact: true }).click();

  const multiply = rail.getByRole('button', { name: 'Add multiply', exact: true });
  await expect(multiply).not.toHaveClass(/operator-button-json/);
  await multiply.click();
  const operatorSettings = inspectorPanel.getByRole('region', { name: 'Operator settings' });
  await expect(operatorSettings).toBeVisible();
  await expect(operatorSettings.getByLabel('Parameters (JSON)')).toHaveCount(0);
  await operatorSettings.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(operatorSettings).toHaveCount(0);

  const add = rail.getByRole('button', { name: 'Add add', exact: true });
  await expect(add).toHaveAccessibleDescription('Opens the Program Inspector');
  await add.click();
  await operatorSettings.getByRole('combobox', { name: 'Program', exact: true }).selectOption({ label: 'New program' });
  await expect(operatorSettings.getByRole('combobox', { name: 'Program kind', exact: true })).toBeEditable();
  await expect(operatorSettings.getByLabel('Parameters (JSON)')).toHaveCount(0);
  await operatorSettings.getByRole('button', { name: 'Cancel', exact: true }).click();
});

test('table JSON editors stay editable with Apply and Cancel while typed table examples keep standard rail treatment', async ({ page }) => {
  test.setTimeout(120000);
  await loadRail(page, 'table');
  const rail = toolbar(page);
  const inspectorPanel = inspector(page);

  // Table JSON: Cancel discards the pending command; reopening and Apply commits it.
  const graphButtonsBefore = await graph(page).getByRole('button').count();
  await rail.getByRole('button', { name: 'Add select columns', exact: true }).click();
  const tableSettings = page.getByRole('region', { name: 'Table operator settings' });
  await expect(tableSettings.getByLabel('Table parameters (JSON)')).toBeVisible();
  await expect(tableSettings.getByRole('heading', { name: 'Select columns', exact: true })).toBeVisible();
  await tableSettings.getByLabel('Table parameters (JSON)')
    .fill(JSON.stringify({ kind: 'select', columns: ['source-id'] }));
  await tableSettings.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(tableSettings).toHaveCount(0);
  await expect(graph(page).getByRole('button')).toHaveCount(graphButtonsBefore);

  await rail.getByRole('button', { name: 'Add select columns', exact: true }).click();
  await expect(tableSettings.getByLabel('Table parameters (JSON)')).toBeVisible();
  await tableSettings.getByLabel('Table parameters (JSON)')
    .fill(JSON.stringify({ kind: 'select', columns: ['source-id'] }));
  await tableSettings.getByRole('button', { name: 'Apply table operator' }).click();
  await expect(page.locator('revo-grid').getByRole('columnheader', { name: /Quota/ })).toHaveCount(0);
  await expect(page.locator('revo-grid').getByRole('columnheader', { name: /Source ID/ })).toBeVisible();

  // Representative typed table editors use standard rail buttons and have no JSON field.
  for (const [label, formName] of [
    ['Add filter', 'Filter settings'],
    ['Add calculated column', 'Calculated column settings'],
    ['Add generate column', 'Generate column settings'],
    ['Add join tables', null],
  ] as const) {
    const button = rail.getByRole('button', { name: label, exact: true });
    await expect(button).not.toHaveClass(/operator-button-json/);
    const base = await button.evaluate(element => getComputedStyle(element).backgroundColor);
    const standard = await rail.getByRole('button', { name: 'Add multiply', exact: true })
      .evaluate(element => getComputedStyle(element).backgroundColor);
    expect(base).toBe(standard);
    await button.click();
    if (formName === 'Filter settings') {
      await expect(inspectorPanel.getByRole('region', { name: formName })).toBeVisible();
    } else if (formName) {
      await expect(inspectorPanel.getByRole('form', { name: formName })).toBeVisible();
    } else {
      await expect(inspectorPanel.getByRole('heading', { name: 'Join Tables', exact: true })).toBeVisible();
    }
    await expect(inspectorPanel.getByLabel('Parameters (JSON)')).toHaveCount(0);
    await expect(inspectorPanel.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await inspectorPanel.getByRole('button', { name: 'Cancel', exact: true }).click();
  }
});

test('a standard rail entry that needs an input-selection handoff keeps the standard background', async ({ page }) => {
  test.setTimeout(120000);
  await loadRail(page, 'table');
  const rail = toolbar(page);
  const panel = inspector(page);

  await rail.getByRole('button', { name: 'Add group by', exact: true }).click();
  const grouping = panel.getByRole('region', { name: 'Group by settings' });
  await grouping.getByLabel('Source ID', { exact: true }).check();
  await grouping.getByRole('button', { name: 'Apply grouping' }).click();
  await expect(page.getByRole('navigation', { name: 'Current path' }).locator('[aria-current="step"]'))
    .toHaveText('Edit: group-by');

  const editCells = rail.getByRole('button', { name: 'Add edit cells', exact: true });
  await expect(editCells).toBeDisabled();
  await expect(editCells).toHaveCSS('opacity', '0.45');

  const addRow = rail.getByRole('button', { name: 'Add add row', exact: true });
  await expect(addRow).not.toHaveClass(/operator-button-json/);
  await addRow.click();
  const settings = page.getByRole('region', { name: 'Table operator settings' });
  await expect(settings.getByRole('heading', { name: 'Add row', exact: true })).toBeVisible();
  await expect(settings.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  const inputRevision = settings.getByRole('combobox', { name: 'Input revision', exact: true });
  await expect(inputRevision).toBeVisible();
  await inputRevision.selectOption({ index: 1 });
  await expect(settings.getByRole('heading', { name: 'Add row', exact: true })).toBeVisible();
  await expect(settings.getByLabel('Table parameters (JSON)')).toHaveCount(0);
  await expect(settings.getByRole('button', { name: 'Apply table operator', exact: true })).toBeEnabled();
  await settings.getByRole('button', { name: 'Cancel', exact: true }).click();
});

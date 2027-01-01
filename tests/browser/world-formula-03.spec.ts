import { expect, test, type Locator, type Page } from '@playwright/test';
import { cell, editCell } from './grid-helpers';
import { chooseOperation, compactFormula, openStructuredMode, openTextMode, setFormulaText, setStructuredFormula, tokenButton } from './formula-helpers';

const grid = (page: Page) => page.getByRole('treegrid', { name: 'Materialized table' });
const graph = (page: Page) => page.getByRole('region', { name: 'Node editor' });
const calcForm = (page: Page) => page.getByRole('form', { name: 'Calculated column settings' });
const genForm = (page: Page) => page.getByRole('form', { name: 'Generate column settings' });
const preview = (form: Locator) => form.getByRole('region', { name: 'Calculation preview' });

async function setup(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'plans.csv', mimeType: 'text/csv',
    buffer: Buffer.from([
      'Employee,Quota,Quota 2,Euro,Denom',
      'E0,100,50,10,2',
      'E1,200,25,20,4',
      'E2,,10,30,0',
    ].join('\n')),
  });
  await page.getByLabel('Type for Quota', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Quota 2', { exact: true }).selectOption('money');
  await page.getByLabel('Type for Euro', { exact: true }).selectOption('money');
  await page.getByLabel('Currency for Euro', { exact: true }).fill('EUR');
  await page.getByLabel('Type for Denom', { exact: true }).selectOption('ratio');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
}

async function authorDraw(page: Page) {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Generate column', exact: true }).click();
  await genForm(page).getByLabel('Output column name').fill('Draw');
  await genForm(page).getByLabel('Distribution', { exact: true }).selectOption('uniform');
  await genForm(page).getByLabel('Lower bound', { exact: true }).fill('0.25');
  await genForm(page).getByLabel('Upper bound', { exact: true }).fill('0.75');
  await genForm(page).getByRole('button', { name: 'Apply' }).click();
  await expect(genForm(page).getByRole('button', { name: 'Generate new draw' })).toBeVisible();
}

async function columnValues(page: Page, column: number, rows: number) {
  const values: (string | null)[] = [];
  for (let row = 0; row < rows; row++) {
    const text = (await cell(grid(page), column, row).textContent())?.trim() ?? '';
    values.push(text === '' ? null : text);
  }
  return values;
}

const expectedProduct = (draws: (string | null)[], quotas: (string | null)[]) =>
  draws.map((draw, index) => draw === null || quotas[index] === null ? 'null' : String(Number(draw) * Number(quotas[index])));

async function buildQuotaAdd(page: Page) {
  const form = calcForm(page);
  const rootSlot = form.locator('.formula-slot-editor');
  await rootSlot.getByRole('button', { name: 'Column', exact: true }).click();
  await rootSlot.getByLabel('Formula column', { exact: true }).selectOption({ label: 'Quota' });
  await form.getByRole('button', { name: 'Apply operation', exact: true }).click();
  await chooseOperation(page, 'add');
  const addSlot = form.locator('.formula-slot-editor');
  await addSlot.getByRole('button', { name: 'Column', exact: true }).click();
  await addSlot.getByLabel('Right operand column', { exact: true }).selectOption({ label: 'Quota 2' });
  await expect(compactFormula(page)).toHaveText('[Quota] + [Quota 2]');
}

test('generated draws are formula inputs in the picker, live preview and regular table', async ({ page }) => {
  await setup(page);
  await authorDraw(page);
  // Columns: Employee, Quota, Quota 2, Euro, Denom, Draw (5).
  const draws = await columnValues(page, 5, 3);
  expect(draws.every(value => value !== null && /^\d/.test(value))).toBe(true);
  const quotas = await columnValues(page, 1, 3);
  expect(quotas[2]).toBeNull();

  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  const form = calcForm(page);
  await form.getByLabel('Column name').fill('Scaled');

  // The guided picker offers the generated column when the sibling operand shape permits it.
  await setStructuredFormula(page, '[Denom] * [Quota]');
  await form.getByRole('button', { name: '[Denom] · Left operand', exact: true }).click();
  const leftColumn = form.getByLabel('Left operand column', { exact: true });
  await expect(leftColumn).toContainText('Draw');
  await leftColumn.selectOption({ label: 'Draw' });
  await expect(form.getByLabel('Compact formula')).toHaveText('[Draw] * [Quota]');
  await expect(preview(form).getByRole('listitem')).toHaveText(expectedProduct(draws, quotas));

  // The generated column is available in structured token completion.
  await form.getByRole('button', { name: '[Draw] · Left operand', exact: true }).focus();
  await page.keyboard.press('[');
  await expect(form.getByRole('listbox', { name: 'Column suggestions' })).toContainText('Draw');
  await page.keyboard.press('Escape');
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(expectedProduct(draws, quotas));

  // Both operand orders produce the same currency and preview values.
  await setStructuredFormula(page, '[Quota] * [Draw]');
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(expectedProduct(draws, quotas));

  // Incompatible currency is reported at the formula and blocks Apply without changing the draft.
  await setFormulaText(page, '[Quota] + [Euro]');
  await expect(form.getByRole('alert', { name: 'Formula diagnostics' })).toContainText('incompatible units or currencies');
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Formula text' })).toBeFocused();
  await expect(preview(form)).toHaveText(/money \(USD\)/);
  await expect(preview(form).getByRole('listitem')).toHaveText(expectedProduct(draws, quotas));
  await setFormulaText(page, '[Draw] > 0.5');
  await expect(form.getByRole('alert', { name: 'Formula diagnostics' })).toContainText('must produce a ratio or money result');
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Formula text' })).toBeFocused();

  await setStructuredFormula(page, '[Draw] * [Quota]');
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid(page), 6, 0)).toHaveText(String(Number(draws[0]) * 100));
  await expect(cell(grid(page), 6, 1)).toHaveText(String(Number(draws[1]) * 200));
  await expect(cell(grid(page), 6, 2)).toHaveText('');
  // Generated and calculated columns reject editing.
  await cell(grid(page), 5, 0).click();
  await page.keyboard.press('F2');
  await expect(page.getByRole('status', { name: 'Table updates' })).toHaveText('Generated columns are read-only.');
  await cell(grid(page), 6, 0).click();
  await page.keyboard.press('F2');
  await expect(page.getByRole('status', { name: 'Table updates' })).toHaveText('Calculated columns are read-only.');

  // Redraw the generator on its committed revision, then return to the formula revision.
  await graph(page).getByRole('button', { name: /Draw revision/ }).click();
  await genForm(page).getByRole('button', { name: 'Generate new draw' }).click();
  await expect.poll(async () => (await columnValues(page, 5, 3)).join(',')).not.toBe(draws.join(','));
  const redrawn = await columnValues(page, 5, 3);
  expect(redrawn).not.toEqual(draws);

  // The formula input picker can use the calculated revision while the grid still shows Draw.
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  await page.getByLabel('Input revision').selectOption({ label: 'plans · Revision 3' });
  await setStructuredFormula(page, '[Scaled] * 2');
  await expect(preview(calcForm(page)).getByRole('listitem')).toHaveText(expectedProduct(redrawn, quotas)
    .map(value => value === 'null' ? value : String(Number(value) * 2)));
  await calcForm(page).getByRole('button', { name: 'Cancel', exact: true }).click();

  await graph(page).getByRole('button', { name: /Scaled: Formula/ }).click();
  await expect(cell(grid(page), 5, 0)).toHaveText(redrawn[0]!);
  await expect(cell(grid(page), 6, 0)).toHaveText(String(Number(redrawn[0]) * 100));
  await expect(cell(grid(page), 6, 1)).toHaveText(String(Number(redrawn[1]) * 200));
  // The formula Inspector reopens against the refreshed active draw.
  await expect(calcForm(page)).toBeVisible();
  await expect(preview(calcForm(page)).getByRole('listitem')).toHaveText(expectedProduct(redrawn, quotas));

  // Live multi-world simulation and replay run from the authored graph, independent of the authoring draw.
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.getByLabel('World count').fill('4');
  await page.getByLabel('Batch size').fill('2');
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  await page.getByRole('button', { name: 'Inspect simulation world' }).click();
  const replay = page.getByRole('region', { name: 'World replay' });
  const replayOutput = replay.getByText(/^Selected node /);
  await expect(replay.getByText('From completed batch')).toBeVisible();
  const completed = await replayOutput.textContent();
  await replay.getByRole('button', { name: 'Replay world' }).click();
  await expect(replay.getByText('From world replay')).toBeVisible();
  await expect(replayOutput).toHaveText(completed!);

  await page.getByRole('button', { name: 'Expand project tree' }).click();
  await page.getByRole('group', { name: 'DATA TABLES' }).getByRole('button', { name: 'plans', exact: true }).click();
  await page.getByRole('button', { name: 'Collapse project tree' }).click();
  await editCell(grid(page), 1, 0, '150');
  await expect(cell(grid(page), 1, 0)).toHaveText('150');
  await expect(cell(grid(page), 6, 0)).toHaveText(String(Number(redrawn[0]) * 150));
});

test('chains generated Attainment money into Quota * Attainment in Structured and Text and replays worlds', async ({ page }) => {
  await page.setViewportSize({ width: 2200, height: 1100 });
  await setup(page);
  await authorDraw(page);
  // Columns: Employee, Quota, Quota 2, Euro, Denom, Draw (5).
  const draws = await columnValues(page, 5, 3);
  const quotas = await columnValues(page, 1, 3);
  expect(quotas[2]).toBeNull();
  const attainment = expectedProduct(draws, quotas);
  const amplified = attainment.map((value, index) =>
    value === 'null' || quotas[index] === null ? 'null' : String(Number(quotas[index]) * Number(value)));
  const gridValues = values => values.map(value => value === 'null' ? null : value);

  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  let form = calcForm(page);
  await form.getByLabel('Column name').fill('Attainment');
  await buildQuotaAdd(page);
  await tokenButton(page, '[Quota]', 'Left operand').click();
  const leftColumn = form.getByLabel('Left operand column', { exact: true });
  await expect(leftColumn).not.toContainText('Euro');
  await leftColumn.selectOption({ label: 'Draw' });
  await tokenButton(page, '+', 'Operation').click();
  await expect(form.getByRole('button', { name: /^MIN Minimum/ })).toBeDisabled();
  await chooseOperation(page, 'multiply');
  await tokenButton(page, '[Quota 2]', 'Right operand').click();
  const rightColumn = form.getByLabel('Right operand column', { exact: true });
  await expect(rightColumn).toContainText('Euro');
  await expect(rightColumn).toContainText('Denom');
  await rightColumn.selectOption({ label: 'Quota' });
  await expect(compactFormula(page)).toHaveText('[Draw] * [Quota]');
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(attainment);
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(async () => columnValues(page, 6, 3)).toEqual(gridValues(attainment));

  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  form = calcForm(page);
  await form.getByLabel('Column name').fill('Amplified');
  await buildQuotaAdd(page);
  await tokenButton(page, '+', 'Operation').click();
  await chooseOperation(page, 'multiply');
  await tokenButton(page, '[Quota 2]', 'Right operand').click();
  await rightColumn.selectOption({ label: 'Attainment' });
  await expect(compactFormula(page)).toHaveText('[Quota] * [Attainment]');
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(amplified);
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(async () => columnValues(page, 7, 3)).toEqual(gridValues(amplified));

  // Reopen the saved money-times-money formula in Text mode without a diagnostic.
  await graph(page).getByRole('button', { name: /Amplified: Formula/ }).click();
  form = calcForm(page);
  await openTextMode(page);
  await expect(page.locator('.cm-content')).toHaveText('[Quota] * [Attainment]');
  await expect(form.getByRole('alert', { name: 'Formula diagnostics' })).toHaveCount(0);
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(amplified);

  const suggestions = page.locator('.cm-tooltip-autocomplete');
  await setFormulaText(page, '[Draw] * [');
  await expect(suggestions).toContainText('Euro');
  await expect(suggestions).toContainText('Denom');
  await page.keyboard.press('Escape');
  await setFormulaText(page, '[Quota] * [');
  await expect(suggestions).toContainText('Denom');
  await expect(suggestions).not.toContainText('Euro');
  await page.keyboard.press('Escape');
  await setFormulaText(page, 'MIN([Quota], [');
  await expect(suggestions).toContainText('Attainment');
  await expect(suggestions).not.toContainText('Denom');
  await expect(suggestions).not.toContainText('Euro');
  await page.keyboard.press('Escape');

  // Nested extrema work in Text and render back in Structured without changing the saved draft.
  const nested = attainment.map((value, index) => value === 'null' || quotas[index] === null
    ? 'null'
    : String(Math.min(Math.max(Number(quotas[index]), Number(value)), [50, 25, 10][index])));
  await setFormulaText(page, 'MIN(MAX([Quota], [Attainment]), [Quota 2])');
  await expect(form.getByRole('alert', { name: 'Formula diagnostics' })).toHaveCount(0);
  await openStructuredMode(page);
  await expect(preview(form)).toContainText('money (USD)');
  await expect(preview(form).getByRole('listitem')).toHaveText(nested);
  await expect(compactFormula(page)).toHaveText('MIN((MAX([Quota], [Attainment])), [Quota 2])');
  await tokenButton(page, '[Quota 2]', 'Right operand').click();
  await expect(form.getByLabel('Right operand column', { exact: true }).locator('option')).toHaveText([
    'Quota', 'Quota 2', 'Attainment',
  ]);
  await openTextMode(page);
  await expect(page.locator('.cm-content')).toHaveText('MIN(MAX([Quota], [Attainment]), [Quota 2])');
  await form.getByRole('button', { name: 'Cancel', exact: true }).click();

  // Capture and replay the authored chain across distinct worlds.
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.getByLabel('World count').fill('3');
  await page.getByLabel('Batch size').fill('2');
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  await page.getByRole('button', { name: 'Inspect simulation world' }).click();
  const replay = page.getByRole('region', { name: 'World replay' });
  const replayOutput = replay.getByText(/^Selected node /);
  await expect(replay.getByText('From completed batch')).toBeVisible();
  const completedLast = await replayOutput.textContent();
  await expect(replay.getByLabel('World index')).toHaveValue('2');
  await replay.getByRole('button', { name: 'Replay world' }).click();
  await expect(replay.getByText('From world replay')).toBeVisible();
  await expect(replayOutput).toHaveText(completedLast!);
  await replay.getByLabel('World index').fill('0');
  await expect(replayOutput).not.toHaveText(completedLast!);
  await expect(replay.getByText('From world replay')).toBeVisible();
  await expect(replayOutput).toContainText('null');
});

test('converts money with a generated ratio rate and replays worlds', async ({ page }) => {
  await page.setViewportSize({ width: 2200, height: 1100 });
  await setup(page);
  await authorDraw(page);
  const draws = await columnValues(page, 5, 3);
  const quotas = await columnValues(page, 1, 3);
  const converted = expectedProduct(draws, quotas);
  const added = converted.map((value, index) => value === 'null' || quotas[index] === null
    ? 'null' : String(Number(value) + 10));
  const gridValues = values => values.map(value => value === 'null' ? null : value);

  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  let form = calcForm(page);
  await form.getByLabel('Column name').fill('Converted');
  await setStructuredFormula(page, 'CONVERT([Quota], [Draw], "EUR")');
  await expect(preview(form)).toContainText('money (EUR)');
  await expect(preview(form).getByRole('listitem')).toHaveText(converted);
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(async () => columnValues(page, 6, 3)).toEqual(gridValues(converted));

  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Calculated column', exact: true }).click();
  form = calcForm(page);
  await form.getByLabel('Column name').fill('Added EUR');
  await setStructuredFormula(page, 'CONVERT([Quota], [Draw], "EUR") + MONEY(10, "EUR")');
  await expect(preview(form)).toContainText('money (EUR)');
  await expect(preview(form).getByRole('listitem')).toHaveText(added);
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(async () => columnValues(page, 7, 3)).toEqual(gridValues(added));

  await graph(page).getByRole('button', { name: /Added EUR: Formula/ }).click();
  const reopened = calcForm(page);
  await openTextMode(page);
  await expect(page.locator('.cm-content')).toHaveText('CONVERT([Quota], [Draw], "EUR") + MONEY(10, "EUR")');
  await expect(preview(reopened)).toContainText('money (EUR)');
  await expect(preview(reopened).getByRole('listitem')).toHaveText(added);
  await reopened.getByRole('button', { name: 'Cancel', exact: true }).click();

  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.getByLabel('World count').fill('3');
  await page.getByLabel('Batch size').fill('2');
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  await page.getByRole('button', { name: 'Inspect simulation world' }).click();
  const replay = page.getByRole('region', { name: 'World replay' });
  const replayOutput = replay.getByText(/^Selected node /);
  await expect(replay.getByText('From completed batch')).toBeVisible();
  const completedLast = await replayOutput.textContent();
  await expect(replay.getByLabel('World index')).toHaveValue('2');
  await replay.getByRole('button', { name: 'Replay world' }).click();
  await expect(replay.getByText('From world replay')).toBeVisible();
  await expect(replayOutput).toHaveText(completedLast!);
  await replay.getByLabel('World index').fill('0');
  await expect(replayOutput).not.toHaveText(completedLast!);
  await expect(replay.getByText('From world replay')).toBeVisible();
  await expect(replayOutput).toContainText('null');
});

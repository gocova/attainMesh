import { expect, test, type Locator, type Page } from '@playwright/test';
import { cell, editCell } from './grid-helpers';
import { setFormulaText, setStructuredFormula } from './formula-helpers';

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
  await form.getByRole('button', { name: '+ · Operation', exact: true }).click();
  await form.getByLabel('Operation', { exact: true }).selectOption('multiply');
  await form.getByRole('button', { name: '[Quota] · Left operand', exact: true }).click();
  const leftColumn = form.getByLabel('Left operand column', { exact: true });
  await expect(leftColumn).toContainText('Draw');
  await leftColumn.selectOption({ label: 'Draw' });
  await form.getByRole('button', { name: '[Quota 2] · Right operand', exact: true }).click();
  await form.getByLabel('Right operand column', { exact: true }).selectOption({ label: 'Quota' });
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
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await expect(preview(form)).toHaveText(/money \(USD\)/);
  await expect(preview(form).getByRole('listitem')).toHaveText(expectedProduct(draws, quotas));
  await setFormulaText(page, '[Draw] > 0.5');
  await expect(form.getByRole('alert', { name: 'Formula diagnostics' })).toContainText('must produce a ratio or money result');
  await expect(form.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();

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

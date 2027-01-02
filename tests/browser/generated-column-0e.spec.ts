import { expect, test, type Page } from '@playwright/test';
import { cell, selectOptionContaining } from './grid-helpers';

async function importRoster(page: Page, rows: number) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'roster.csv', mimeType: 'text/csv',
    buffer: Buffer.from(['Employee,Expected,Clamp', ...Array.from({ length: rows }, (_, i) =>
      `E${i},${i % 2 ? '1.2' : '0.8'},${i % 2 ? 'false' : 'true'}`)].join('\n')),
  });
  await page.getByLabel('Type for Expected').selectOption('ratio');
  await page.getByLabel('Type for Clamp').selectOption('boolean');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
}

const settings = (page: Page) => page.getByRole('form', { name: 'Generate column settings' });
const graph = (page: Page) => page.getByRole('region', { name: 'Node editor' });
const home = (page: Page) => page.getByRole('link', { name: /attainMesh/ }).click();
async function fromTable(page: Page) {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Generate column', exact: true }).click();
}
async function run(page: Page, worlds: number, batch: number) {
  await home(page);
  await page.getByLabel('World count').fill(String(worlds));
  await page.getByLabel('Batch size').fill(String(batch));
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  await page.getByRole('button', { name: 'Inspect simulation world' }).click();
  return page.getByRole('region', { name: 'World replay' });
}

test('previews the generate column draft and explains row-dependent parameters', async ({ page }) => {
  await importRoster(page, 2);
  await fromTable(page);
  const form = settings(page);
  const preview = form.getByRole('region', { name: 'Distribution preview' });
  await expect(preview).toContainText('Empirical mean');
  await form.getByLabel('Distribution', { exact: true }).selectOption('fixed');
  await form.getByLabel('Value', { exact: true }).fill('3');
  await expect(preview).toContainText('Empirical mean 3');
  await form.getByLabel('Value source').selectOption('column');
  await expect(preview).toContainText('Choose a source');
  await form.getByLabel('Value input column').selectOption({ label: 'Expected' });
  await expect(preview).toContainText('values depend on the row');
  await form.getByLabel('Value source').selectOption('fixed');
  await expect(preview).toContainText('Empirical mean 3');
});

test('author, reopen, and replay Generate column from both workspace actions', async ({ page }) => {
  await importRoster(page, 2);
  await page.getByRole('button', { name: 'Expand project tree' }).click();
  await page.getByRole('button', { name: 'Project variables' }).click();
  await page.getByRole('button', { name: 'Add variable' }).click();
  const variable = page.getByRole('form', { name: 'New variable' });
  await variable.getByLabel('Variable name').fill('Volatility');
  await variable.getByLabel('Variable type').selectOption('percentage');
  await variable.getByLabel('Variable value').fill('0');
  await variable.getByRole('button', { name: 'Save row' }).click();
  await page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'roster' }).click();

  await fromTable(page);
  let form = settings(page);
  await expect(form.getByLabel('Input A').locator('option:checked')).toHaveText(/roster.*Revision 1/);
  const headers = page.getByRole('columnheader');
  await expect(headers.filter({ hasText: 'Expected' })).toBeVisible();
  const originalHeaders = await headers.allTextContents();
  await form.getByRole('button', { name: 'Apply' }).click();
  await expect(form.getByRole('alert')).toHaveText('Enter an output column name.');
  await expect(form.getByLabel('Output column name')).toBeFocused();
  await expect(headers).toHaveText(originalHeaders);
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(graph(page).locator('.lineage-node')).toHaveCount(1);
  await fromTable(page);
  await form.getByLabel('Output column name').fill('Simulated attainment');
  await form.getByLabel('Center source').selectOption('column');
  await form.getByLabel('Center input column').selectOption({ label: 'Expected' });
  await form.getByLabel('Standard deviation source').selectOption('variable');
  await form.getByLabel('Standard deviation project variable').selectOption({ label: 'Volatility' });
  await form.getByLabel('Clamp at zero source').selectOption('column');
  await form.getByLabel('Clamp at zero input column').selectOption({ label: 'Clamp' });
  await form.getByRole('button', { name: 'Apply' }).click();
  const first = graph(page).getByRole('button', { name: /Simulated attainment revision/ });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('columnheader', { name: /Simulated attainment/ })).toBeVisible();
  await cell(page.getByRole('treegrid', { name: 'Materialized table' }), 3, 0).click();
  await page.keyboard.press('F2');
  await expect(page.getByRole('status', { name: 'Table updates' })).toHaveText('Generated columns are read-only.');
  await first.click();
  await expect(form.getByLabel('Center input column').locator('option:checked')).toHaveText('Expected');

  await page.getByRole('button', { name: 'Add generate column', exact: true }).click();
  await expect(form.getByLabel('Input A').locator('option:checked')).toHaveText(/Simulated attainment.*Revision 2/);
  await form.getByLabel('Output column name').fill('Second draw');
  await form.getByLabel('Center source').selectOption('column');
  await form.getByLabel('Center input column').selectOption({ label: 'Simulated attainment' });
  await form.getByLabel('Standard deviation', { exact: true }).fill('0');
  await form.getByRole('button', { name: 'Apply' }).click();
  await expect(graph(page).getByRole('button', { name: /Second draw revision/ })).toHaveAttribute('aria-pressed', 'true');

  const replay = await run(page, 4, 2);
  const result = replay.getByText(/^Selected node /);
  await expect(result).toHaveText(/: 0\.8, 1\.2$/);
  await replay.getByLabel('World index').fill('1');
  await expect(replay.getByText('From world replay')).toBeVisible();
  await expect(result).toHaveText(/: 0\.8, 1\.2$/);
  await run(page, 4, 3);
  await replay.getByLabel('World index').fill('1');
  await expect(replay.getByText('From world replay')).toBeVisible();
  await expect(result).toHaveText(/: 0\.8, 1\.2$/);

  await page.getByRole('button', { name: 'View table', exact: true }).click();
  const columnId = await page.locator('revo-grid').evaluate(element =>
    (element as HTMLElementTagNameMap['revo-grid']).columns.find(column => column.name === 'Second draw')?.prop);
  expect(columnId).toBeTruthy();
  await page.getByRole('button', { name: 'Add project column', exact: true }).click();
  const operator = page.getByRole('region', { name: 'Operator settings' });
  await operator.getByLabel('Node name').fill('Projected draw');
  await operator.getByLabel('Parameters (JSON)').fill(JSON.stringify({ column: columnId }));
  await operator.getByRole('button', { name: 'Apply operator' }).click();
  await expect(graph(page).getByRole('button', { name: /Projected draw/, pressed: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add multiply', exact: true }).click();
  await operator.getByLabel('Node name').fill('Squared draw');
  for (const port of ['Input 1', 'Input 2']) {
    await selectOptionContaining(operator.getByRole('combobox', { name: port, exact: true }), 'Projected draw · Output');
  }
  await operator.getByRole('button', { name: 'Apply operator' }).click();
  await expect(graph(page).getByRole('button', { name: /Squared draw/, pressed: true })).toBeVisible();
  await run(page, 4, 2);
  await page.getByRole('button', { name: 'View graph' }).click();
  await graph(page).getByRole('button', { name: /Squared draw/ }).click();
  await replay.getByLabel('World index').fill('1');
  await expect(replay.getByText('From world replay')).toBeVisible();
  await expect(result).toHaveText(/: 0\.6400000000000001, 1\.44$/);

  await page.getByRole('button', { name: 'Project variables', exact: true }).click();
  const sheet = page.getByRole('region', { name: 'Project variables sheet' });
  await sheet.getByRole('button', { name: 'Row 1', exact: true }).click();
  await sheet.getByRole('button', { name: 'Delete rows', exact: true }).click();
  const warning = page.getByRole('dialog', { name: 'Affected node bindings' });
  await expect(warning).toContainText('Simulated attainment · sd');
  await warning.getByRole('button', { name: 'Apply settings change' }).click();
  await page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'roster' }).click();
  await first.click();
  await expect(form.getByRole('alert')).toContainText('Parameter sd needs a compatible project variable.');
  await expect(form.getByLabel('Standard deviation project variable')).toHaveValue('');
  await graph(page).getByRole('button', { name: /Second draw revision/ }).click();
  await home(page);
  await page.getByRole('button', { name: 'Inspect simulation world' }).click();
  await replay.getByLabel('World index').fill('0');
  await expect(replay.getByText('From world replay')).toBeVisible();
  await expect(result).toHaveText(/: 0\.8, 1\.2$/);
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Parameter sd needs a compatible project variable.', { exact: true })).toBeVisible();
  await expect(result).toHaveText(/: 0\.8, 1\.2$/);
});

test('generated-column browser benchmark and exact replay across batch sizes', async ({ page }) => {
  await importRoster(page, 40);
  await fromTable(page);
  const form = settings(page);
  await form.getByLabel('Output column name').fill('Simulated attainment');
  await form.getByRole('button', { name: 'Apply' }).click();
  await home(page);
  await page.getByLabel('World count').fill('10000');
  await page.getByLabel('Batch size').fill('256');
  await page.evaluate(() => {
    let previous = performance.now(), maxGap = 0;
    const start = previous;
    const id = setInterval(() => {
      const now = performance.now();
      maxGap = Math.max(maxGap, now - previous);
      previous = now;
    }, 10);
    Object.assign(window, { endBenchmark: () => { clearInterval(id); return { maxGap, wall: performance.now() - start }; } });
  });
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  const timing = await page.evaluate(() => (window as unknown as { endBenchmark: () => { maxGap: number; wall: number } }).endBenchmark());
  const metrics = page.getByText(/^10000 worlds ·/);
  // Forty summary values plus one fused value and validity slot.
  const peak = `peak column buffers ${40 * 8 + 9} bytes`;
  await expect(metrics).toContainText(peak);
  console.log(JSON.stringify({ metric: await metrics.textContent(), ...timing }));
  await page.getByRole('button', { name: 'Inspect simulation world' }).click();
  const replay = page.getByRole('region', { name: 'World replay' });
  const result = replay.getByText(/^Selected node /);
  await expect(replay.getByText('From completed batch')).toBeVisible();
  const expected = await result.textContent();
  const values = expected?.split(': ').at(-1)?.split(', ').map(Number) ?? [];
  expect(values).toHaveLength(40);
  expect(values.every(Number.isFinite)).toBe(true);
  expect(new Set(values).size).toBeGreaterThan(1);
  await replay.getByRole('button', { name: 'Replay world' }).click();
  await expect(replay.getByText('From world replay')).toBeVisible();
  await expect(result).toHaveText(expected!);
  await run(page, 10000, 97);
  await expect(metrics).toContainText(peak);
  await expect(result).toHaveText(expected!);
});

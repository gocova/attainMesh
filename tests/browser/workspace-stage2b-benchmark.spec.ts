import { expect, test, type CDPSession } from '@playwright/test';
import { cell, editCell } from './grid-helpers';

// Prompt 2b browser control: table import through Apply to rendered output, including history
// navigation and a sparse cell edit. Timings include Playwright interaction overhead; heap
// figures are the renderer's JS heap sampled over CDP's Performance metrics.
const rows = Number(process.env.WORKSPACE_BENCH_BROWSER_ROWS ?? 10000);

test('workspace actions measure import, command apply, history navigation, and a sparse edit', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
  const session: CDPSession = await page.context().newCDPSession(page);
  await session.send('Performance.enable');
  const heap = async () => {
    const { metrics } = await session.send('Performance.getMetrics');
    const used = metrics.find(item => item.name === 'JSHeapUsedSize')?.value;
    if (used === undefined || used <= 0) throw new Error('Renderer heap metric is unavailable.');
    return used;
  };
  const beforeImport = await heap();

  const importStart = performance.now();
  await page.getByRole('region', { name: 'Table editor' }).getByRole('button', { name: 'Import CSV' }).click();
  const csv = ['Employee,Amount', ...Array.from({ length: rows }, (_, index) => `ID${index},${index}`)].join('\n');
  await page.getByLabel('Choose CSV').setInputFiles({ name: 'roster.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByLabel('Type for Amount').selectOption('ratio');
  await page.getByRole('button', { name: 'Import table' }).click();
  const grid = page.locator('revo-grid');
  await expect(cell(grid, 1, 0)).toHaveText('0');
  const importMs = performance.now() - importStart;
  const afterImport = await heap();

  // A command Apply through the workspace boundary: sort the imported table descending.
  await page.getByRole('button', { name: 'Add sort rows' }).click();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await inspector.getByLabel('Sort key 1').selectOption({ label: 'Amount' });
  await inspector.getByRole('combobox', { name: 'Direction 1' }).selectOption('descending');
  const applyStart = performance.now();
  await inspector.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(cell(grid, 1, 0)).toHaveText(String(rows - 1));
  await expect(cell(grid, 1, 1)).toHaveText(String(rows - 2));
  const applyMs = performance.now() - applyStart;

  // History navigation: browse the source revision, then return to the committed head.
  const nodes = page.getByRole('region', { name: 'Node editor' });
  const sourceNode = nodes.getByRole('button', { name: /Source revision 1 Table source roster/ });
  const sortNode = nodes.getByRole('button', { name: /Edit: sort-rows revision/ });
  const browseStart = performance.now();
  await sourceNode.click();
  await expect(cell(grid, 1, 0)).toHaveText('0');
  const browseMs = performance.now() - browseStart;
  const returnStart = performance.now();
  await sortNode.click();
  await expect(cell(grid, 1, 0)).toHaveText(String(rows - 1));
  const returnMs = performance.now() - returnStart;
  await expect(page.getByRole('region', { name: 'Table editor' })).not.toContainText('Historical preview');

  // A sparse cell edit commits through the same publication policy.
  const batch = page.getByRole('group', { name: 'Edit cells batch' });
  await page.getByRole('group', { name: 'Table actions' }).getByRole('button', { name: 'Edit cells', exact: true }).click();
  await editCell(grid, 1, 0, '42');
  const editStart = performance.now();
  await batch.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(batch).toHaveCount(0);
  await expect(cell(grid, 1, 0)).toHaveText('42');
  const editMs = performance.now() - editStart;
  await expect(page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Edit cells revision/ })).toBeVisible();

  const afterEdit = await heap();
  await session.detach();
  console.log(JSON.stringify({
    case: 'browser-workspace-2b', rows,
    importToRenderedMs: importMs, sortApplyToRenderedMs: applyMs,
    browseToRenderedMs: browseMs, returnToHeadMs: returnMs, sparseEditToRenderedMs: editMs,
    rendererHeapAfterImportKiB: Math.round(afterImport / 1024), rendererHeapAfterEditKiB: Math.round(afterEdit / 1024),
    rendererHeapGrowthImportKiB: Math.round((afterImport - beforeImport) / 1024),
  }));
  // Parity: the edit landed on the committed head and the historical branch stayed available.
  await sourceNode.click();
  await expect(cell(grid, 1, 0)).toHaveText('0');
  const editNode = nodes.getByRole('button', { name: /Edit cells revision/ });
  await editNode.click();
  await expect(cell(grid, 1, 0)).toHaveText('42');
});

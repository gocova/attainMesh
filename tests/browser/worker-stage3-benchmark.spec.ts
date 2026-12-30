import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { cell } from './grid-helpers';

const previewRows = Number(process.env.WORKER_BENCH_BROWSER_ROWS ?? 10000);
const simulationRows = Number(process.env.WORKER_BENCH_BROWSER_RUN_ROWS ?? 601);

async function setupTable(page: Page, rows: number) {
  // Keep generated node and row addresses fixed across builds and repetitions.
  await page.addInitScript(() => {
    let sequence = 0;
    crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`;
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'roster.csv', mimeType: 'text/csv',
    buffer: Buffer.from(['Employee,Amount', ...Array.from({ length: rows }, (_, index) => `E${index},${index}`)].join('\n')),
  });
  await page.getByLabel('Type for Amount').selectOption('ratio');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
  await expect(cell(page.getByRole('treegrid', { name: 'Materialized table' }), 1, 0)).toHaveText('0');
}

async function generateColumn(page: Page, fallback: boolean) {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Generate column', exact: true }).click();
  const form = page.getByRole('form', { name: 'Generate column settings' });
  await form.getByLabel('Output column name').fill('Draw');
  if (fallback) await form.getByLabel('Distribution', { exact: true }).selectOption('beta');
  await form.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Draw revision/ })).toBeVisible();
}

async function createHeapSampler(page: Page) {
  const session: CDPSession = await page.context().newCDPSession(page);
  await session.send('Performance.enable');
  return {
    async sample() {
      await session.send('HeapProfiler.collectGarbage');
      const { metrics } = await session.send('Performance.getMetrics');
      const used = metrics.find(item => item.name === 'JSHeapUsedSize')?.value;
      if (used === undefined || used <= 0) throw new Error('Renderer heap metric is unavailable.');
      return used;
    },
    detach: () => session.detach(),
  };
}

async function runPreview(page: Page, fallback: boolean) {
  await setupTable(page, previewRows);
  const beforeGenerate = performance.now();
  await generateColumn(page, fallback);
  const setupMs = performance.now() - beforeGenerate;
  const heap = await createHeapSampler(page);
  const beforePreview = await heap.sample();
  const preview = page.getByRole('region', { name: 'World table preview' });
  const grid = preview.getByRole('treegrid');
  const world = preview.getByLabel('Preview world', { exact: true });

  const coldStart = performance.now();
  await page.getByRole('button', { name: 'Preview world', exact: true }).click();
  await expect(preview.getByRole('status')).toContainText(`Rows 1–100 of ${previewRows}`);
  await expect(cell(grid, 0, 0)).toHaveText('E0');
  await expect(cell(grid, 2, 0)).toHaveText(/\d/);
  const coldMs = performance.now() - coldStart;
  const afterCold = await heap.sample();
  const firstDraw = await cell(grid, 2, 0).textContent();

  const warmStart = performance.now();
  await world.fill('6');
  await expect(preview.getByRole('status')).toHaveText(`World 6 of 10000 · Rows 1–100 of ${previewRows}`);
  await expect(cell(grid, 2, 0)).toHaveText(/\d/);
  await expect(cell(grid, 2, 0)).not.toHaveText(firstDraw!);
  const warmMs = performance.now() - warmStart;
  const warmDraw = await cell(grid, 2, 0).textContent();
  const afterWarm = await heap.sample();

  await page.evaluate(async () => {
    const input = document.querySelector('input[aria-label="Preview world"]') as HTMLInputElement;
    for (let value = 2; value <= 9; value++) {
      input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  });
  await expect(preview.getByRole('status')).toHaveText(`World 9 of 10000 · Rows 1–100 of ${previewRows}`);
  const afterSupersession = await heap.sample();
  await preview.getByRole('button', { name: 'Return to table' }).click();
  await expect(preview).toHaveCount(0);
  const afterClose = await heap.sample();
  await heap.detach();
  console.log(JSON.stringify({
    case: fallback ? 'browser-preview-fallback' : 'browser-preview-page-local',
    rows: previewRows, setupMs: Math.round(setupMs),
    coldToRenderedMs: Math.round(coldMs), warmPickerToRenderedMs: Math.round(warmMs),
    coldFirstDraw: firstDraw, warmFirstDraw: warmDraw,
    rendererHeapBeforePreviewKiB: Math.round(beforePreview / 1024),
    rendererHeapAfterColdKiB: Math.round(afterCold / 1024),
    rendererHeapAfterWarmKiB: Math.round(afterWarm / 1024),
    rendererHeapAfterSupersessionKiB: Math.round(afterSupersession / 1024),
    rendererHeapAfterCloseKiB: Math.round(afterClose / 1024),
    rendererHeapGrowthKiB: Math.round((afterClose - beforePreview) / 1024),
  }));
}

test('browser preview page-local cold, warm, supersession, and close', async ({ page }) => {
  test.setTimeout(120000);
  await runPreview(page, false);
});

test('browser preview fallback cold and warm', async ({ page }) => {
  test.setTimeout(120000);
  await runPreview(page, true);
});

async function runSimulationCase(page: Page, label: string, batch: number) {
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.getByLabel('World count').fill('37');
  await page.getByLabel('Batch size').fill(String(batch));
  const runStart = performance.now();
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  await expect(page.getByText(/^37 worlds ·/)).toBeVisible();
  const runMs = performance.now() - runStart;
  const metric = await page.getByText(/^37 worlds ·/).textContent();
  await page.getByRole('button', { name: 'Inspect simulation world' }).click();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const replay = inspector.getByRole('region', { name: 'World replay' });
  await expect(replay).toBeVisible();
  await expect(replay.getByText('From completed batch')).toBeVisible();
  const replayStart = performance.now();
  await replay.getByLabel('World index').fill('12');
  await expect(replay.getByText('From world replay')).toBeVisible();
  const rendered = replay.getByText(new RegExp(`Selected node .* ${simulationRows} rows`));
  await expect(rendered).toBeVisible();
  const replayMs = performance.now() - replayStart;
  const summary = await rendered.textContent();
  const peakBytes = Number(metric?.match(/peak column buffers (\d+) bytes/)?.[1]);
  expect(peakBytes).toBeGreaterThan(0);
  console.log(JSON.stringify({
    case: `browser-simulation-${label}`, rows: simulationRows, worlds: 37, batchSize: batch,
    runToRenderedMs: Math.round(runMs), replayToRenderedMs: Math.round(replayMs), peakBytes, summary,
  }));
  return { peakBytes, summary };
}

test('browser simulation run completion and rendered replay for tiled and normal batches', async ({ page }) => {
  test.setTimeout(120000);
  await setupTable(page, simulationRows);
  await generateColumn(page, false);
  await page.getByRole('button', { name: 'Add sort rows', exact: true }).click();
  const inspector = page.getByRole('region', { name: 'Table operator settings' });
  await inspector.getByLabel('Sort key 1').selectOption({ label: 'Employee' });
  await inspector.getByLabel('Direction 1').selectOption('descending');
  await inspector.getByRole('button', { name: 'Apply' }).click();
  const tiled = await runSimulationCase(page, 'tiled', 36);
  const normal = await runSimulationCase(page, 'normal', 32);
  expect(tiled.summary).toEqual(normal.summary);
  expect(tiled.peakBytes).toBeLessThan(normal.peakBytes);
});

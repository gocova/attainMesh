import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium, expect } from '@playwright/test';

const runCommand = promisify(execFile);
const root = process.env.JOURNEY_ROOT ?? process.cwd();
const port = Number(process.env.JOURNEY_PORT ?? 4185);
const baseUrl = `http://127.0.0.1:${port}`;
const executablePath = process.env.CHROME_BIN;
if (!executablePath) throw new Error('Set CHROME_BIN to the Chromium executable path.');

const preview = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], {
  cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
});
let previewLog = '';
preview.stdout.on('data', chunk => { previewLog += chunk; });
preview.stderr.on('data', chunk => { previewLog += chunk; });

async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch {}
    await delay(100);
  }
  throw new Error(`Preview server did not start: ${previewLog}`);
}

async function sampleBrowserRss(session, signal) {
  const samples = [];
  while (!signal.aborted) {
    try {
      const { processInfo } = await session.send('SystemInfo.getProcessInfo');
      const pids = processInfo.map(process => process.id).join(',');
      if (pids) {
        const { stdout } = await runCommand('ps', ['-o', 'rss=', '-p', pids]);
        const rss = stdout.trim().split(/\s+/).reduce((total, kib) => total + Number(kib), 0);
        if (Number.isFinite(rss) && rss > 0) samples.push(rss);
      }
    } catch {}
    await delay(15);
  }
  return samples;
}
const cell = (grid, x, y) => grid.locator(`[data-rgcol="${x}"][data-rgrow="${y}"]`);
async function selectOptionContaining(select, text) {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const option = select.locator('option').filter({ hasText: new RegExp("^([#][0-9]+ · )?" + escaped + "$") });
  const value = await option.getAttribute('value');
  if (value === null) throw new Error(`No option containing ${JSON.stringify(text)}.`);
  await select.selectOption(value);
}
const previewCell = (preview, x, y) => preview.getByRole('gridcell').and(cell(preview, x, y));
async function assertRenderedRows(preview) {
  await expect(preview.getByRole('status')).toContainText('Rows 1–3 of 3');
  for (const [row, [id, quota, note]] of [['001', 600, 'alpha2'], ['001', 600, 'beta'], ['002', 750, 'gamma']].entries()) {
    await expect(previewCell(preview, 0, row)).toHaveText(id);
    await expect(previewCell(preview, 1, row)).toContainText(String(quota));
    await expect(previewCell(preview, 2, row)).toHaveText(note);
    await expect(previewCell(preview, 3, row)).toHaveText('7');
  }
}
async function editCell(page, grid, x, y, text) {
  const target = cell(grid, x, y);
  await target.dblclick();
  const editor = grid.locator('revogr-edit :is(input, textarea)');
  await editor.fill(text);
  await editor.press('Enter');
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await editor.count() === 0) return;
    await delay(10);
  }
  throw new Error('Cell editor did not close.');
}

await waitForServer();
const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext();
const page = await context.newPage();
const heapSession = await context.newCDPSession(page);
await heapSession.send('Performance.enable');
await heapSession.send('HeapProfiler.enable');
const browserSession = await browser.newBrowserCDPSession();
const rssAbort = new AbortController();
const rssPromise = sampleBrowserRss(browserSession, rssAbort.signal);

const heap = async () => {
  await heapSession.send('HeapProfiler.collectGarbage');
  const { metrics } = await heapSession.send('Performance.getMetrics');
  const used = metrics.find(item => item.name === 'JSHeapUsedSize')?.value;
  if (used === undefined || used <= 0) throw new Error('Renderer heap unavailable.');
  return used;
};

const phases = {};
const totalStart = performance.now();
const phase = async (name, fn) => {
  const start = performance.now();
  await fn();
  phases[`${name}Ms`] = performance.now() - start;
};

try {
  const heapStart = await heap();
  await phase('openProject', async () => {
    await page.goto(baseUrl);
    await page.getByRole('button', { name: 'Load synthetic sample' }).click();
    await page.getByRole('button', { name: 'View table' }).click();
  });

  await phase('importTable', async () => {
    await page.getByRole('region', { name: 'Table editor' }).getByRole('button', { name: 'Import CSV' }).click();
    await page.getByLabel('Choose CSV').setInputFiles({ name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,Note\n001,alpha\n001,beta\n002,gamma\n') });
    await page.getByRole('button', { name: 'Import table', exact: true }).click();
    await page.getByLabel('Active table').waitFor();
  });

  const grid = page.locator('revo-grid').first();
  await phase('workspaceEdit', async () => {
    await page.getByLabel('Active table').selectOption({ label: 'Sample sources' });
    await page.getByRole('group', { name: 'Table actions' }).getByRole('button', { name: 'Edit cells', exact: true }).click();
    await editCell(page, grid, 1, 0, '600');
    await page.getByRole('group', { name: 'Edit cells batch' }).getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByRole('group', { name: 'Edit cells batch' }).waitFor({ state: 'detached' });
    await page.locator(`revo-grid [data-rgcol="1"][data-rgrow="0"]`).filter({ hasText: '600' }).waitFor();
  });

  await phase('joinSetup', async () => {
    await page.getByRole('button', { name: 'Add join tables' }).click();
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    await selectOptionContaining(inspector.getByRole('combobox', { name: 'Table B', exact: true }), 'notes · Revision 1');
    await inspector.getByRole('combobox', { name: 'Column A 1', exact: true }).selectOption({ label: 'Source ID' });
    await inspector.getByRole('combobox', { name: 'Column B 1', exact: true }).selectOption({ label: 'ID' });
    await inspector.getByRole('checkbox', { name: 'Note', exact: true }).check();
    await inspector.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Join Tables revision/ }).waitFor();
  });

  await phase('joinRefresh', async () => {
    await page.getByLabel('Active table').selectOption({ label: 'notes' });
    await page.getByRole('group', { name: 'Table actions' }).getByRole('button', { name: 'Edit cells', exact: true }).click();
    await editCell(page, grid, 1, 0, 'alpha2');
    await page.getByRole('group', { name: 'Edit cells batch' }).getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByRole('group', { name: 'Edit cells batch' }).waitFor({ state: 'detached' });
    await page.getByLabel('Active table').selectOption({ label: 'Sample sources' });
    await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Join Tables revision/ }).click();
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    await inspector.getByRole('button', { name: 'Edit settings' }).click();
    await selectOptionContaining(inspector.getByRole('combobox', { name: 'Table B', exact: true }), 'notes · Revision 2');
    await inspector.getByRole('combobox', { name: 'Column B 1', exact: true }).selectOption({ label: 'ID' });
    await inspector.getByRole('checkbox', { name: 'Note', exact: true }).check();
    await inspector.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.locator(`revo-grid [data-rgcol="2"][data-rgrow="0"]`).filter({ hasText: 'alpha2' }).waitFor();
  });
  const heapAfterAuthoring = await heap();

  await phase('generateColumn', async () => {
    await page.getByRole('button', { name: 'Add column', exact: true }).click();
    await page.getByRole('button', { name: 'Generate column', exact: true }).click();
    const form = page.getByRole('form', { name: 'Generate column settings' });
    await form.getByLabel('Output column name').fill('Draw');
    await form.getByLabel('Distribution', { exact: true }).selectOption('fixed');
    await form.getByLabel('Value', { exact: true }).fill('7');
    await form.getByRole('button', { name: 'Apply' }).click();
    await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Draw revision/ }).waitFor();
  });

  await phase('simulation', async () => {
    await page.getByRole('link', { name: /attainMesh/ }).click();
    await page.getByLabel('World count').fill('3');
    await page.getByLabel('Batch size').fill('2');
    await page.getByRole('button', { name: 'Run simulation' }).click();
    await page.getByText('Simulation complete.').waitFor();
    await page.getByText(/^3 worlds ·/).waitFor();
  });
  const heapAfterSimulation = await heap();

  await phase('preview', async () => {
    await page.getByRole('button', { name: 'View table', exact: true }).click();
    await page.getByRole('button', { name: 'Preview world', exact: true }).click();
    const preview = page.getByRole('region', { name: 'World table preview' });
    await preview.getByText('Completed run', { exact: false }).waitFor();
    await preview.getByRole('status').filter({ hasText: 'Rows 1–3 of 3' }).waitFor();
    await preview.getByLabel('Preview world', { exact: true }).fill('3');
    await preview.getByRole('status').filter({ hasText: 'World 3 of 3' }).waitFor();
    await assertRenderedRows(preview);
  });
  const heapAfterPreview = await heap();

  await phase('capturedReplay', async () => {
    const preview = page.getByRole('region', { name: 'World table preview' });
    await preview.getByRole('button', { name: 'Return to table' }).click();
    await page.getByRole('group', { name: 'Table actions' }).getByRole('button', { name: 'Edit cells', exact: true }).click();
    await editCell(page, grid, 1, 0, '700');
    await page.getByRole('group', { name: 'Edit cells batch' }).getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByRole('group', { name: 'Edit cells batch' }).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Preview world', exact: true }).click();
    await preview.getByRole('status').filter({ hasText: 'Rows' }).waitFor();
    await expect(previewCell(preview, 1, 0)).toContainText('700');
    await preview.getByRole('button', { name: 'Replay captured table' }).click();
    await preview.filter({ hasText: 'Captured run' }).waitFor();
    await assertRenderedRows(preview);
  });
  const heapEnd = await heap();
  const totalMs = performance.now() - totalStart;
  rssAbort.abort();
  const rssSamples = await rssPromise;
  assert.ok(rssSamples.length, 'Browser RSS sampling returned no valid samples.');
  console.log(JSON.stringify({
    case: 'browser-architecture-journey-stage4',
    url: baseUrl,
    phases,
    totalMs: Math.round(totalMs),
    peakBrowserRssKiB: Math.max(...rssSamples),
    rssSamples: rssSamples.length,
    rendererHeapKiB: {
      start: Math.round(heapStart / 1024),
      afterAuthoring: Math.round(heapAfterAuthoring / 1024),
      afterSimulation: Math.round(heapAfterSimulation / 1024),
      afterPreview: Math.round(heapAfterPreview / 1024),
      end: Math.round(heapEnd / 1024),
    },
  }));
} finally {
  rssAbort.abort();
  await rssPromise.catch(() => {});
  await browserSession.detach().catch(() => {});
  await heapSession.detach().catch(() => {});
  await context.close().catch(() => {});
  await browser.close().catch(() => {});
  preview.kill('SIGTERM');
}

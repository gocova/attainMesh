import { expect, test, type Page } from '@playwright/test';
import { cell, editCell } from './grid-helpers';
import type { ReplayValue, TablePreviewPage, TablePreviewPageRequest, WorkerRequest } from '../../src/services/simulation-protocol';

type Probe = { pages: TablePreviewPage[]; requests: { worker: number; hasManifest: boolean }[]; held: (() => void)[]; holdPage?: number; batch: readonly ReplayValue[] };
async function observeWorker(page: Page) {
  await page.addInitScript(() => {
    const probe: Probe = { pages: [], requests: [], held: [], batch: [] };
    Object.assign(window, { tablePreviewProbe: probe });
    const BrowserWorker = window.Worker;
    let nextWorker = 0;
    window.Worker = class extends BrowserWorker {
      readonly id = ++nextWorker;
      postMessage(request: WorkerRequest | TablePreviewPageRequest) {
        if (request.kind === 'run') {
          const receive = this.onmessage;
          this.onmessage = event => {
            if (event.data.kind === 'complete') probe.batch = event.data.lastWorld;
            receive?.call(this, event);
          };
        }
        if (request.kind === 'table-preview') {
          probe.requests.push({ worker: this.id, hasManifest: !!request.manifest });
          const receive = this.onmessage;
          this.onmessage = event => {
            if (event.data.kind === 'table-preview') {
              probe.pages.push(event.data.value);
              if (request.context.world === 1 || request.context.page === probe.holdPage) {
                probe.held.push(() => receive?.call(this, event));
                return;
              }
            }
            receive?.call(this, event);
          };
        }
        super.postMessage(request);
      }
    };
  });
}
const preview = (page: Page) => page.getByRole('region', { name: 'World table preview' });
const grid = (page: Page) => preview(page).getByRole('treegrid');
const graph = (page: Page) => page.getByRole('region', { name: 'Node editor' });
const world = (page: Page) => preview(page).getByLabel('Preview world', { exact: true });
const home = (page: Page) => page.getByRole('link', { name: /attainMesh/ }).click();
const open = (page: Page) => page.getByRole('button', { name: 'Preview world', exact: true }).click();
const latest = (page: Page) => page.evaluate(() =>
  (window as unknown as { tablePreviewProbe: Probe }).tablePreviewProbe.pages.at(-1)!);

async function setup(page: Page, rows: number, note = (index: number) => index === 0 ? '' : index === 1 ? '""' : 'yes') {
  await observeWorker(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({ name: 'roster.csv', mimeType: 'text/csv',
    buffer: Buffer.from(['Employee,Note', ...Array.from({ length: rows }, (_, index) => `E${index},${note(index)}`)].join('\n')) });
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
}
async function generate(page: Page, variable?: string) {
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Generate column', exact: true }).click();
  const form = page.getByRole('form', { name: 'Generate column settings' });
  await form.getByLabel('Output column name').fill('Draw');
  if (variable) {
    await form.getByLabel('Center source').selectOption('variable');
    await form.getByLabel('Center project variable').selectOption({ label: variable });
    await form.getByLabel('Standard deviation', { exact: true }).fill('0');
  }
  await form.getByRole('button', { name: 'Apply' }).click();
  await expect(graph(page).getByRole('button', { name: /Draw revision/ })).toBeVisible();
}
async function run(page: Page, count: number, batch: number) {
  await home(page);
  await page.getByLabel('World count').fill(String(count));
  await page.getByLabel('Batch size').fill(String(batch));
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
}

test('sort rows authors a stable revision and replays generated values in committed order', async ({ page }) => {
  await setup(page, 3, index => ['02', '2', '02'][index]);
  await generate(page);
  const nodes = graph(page).locator('.lineage-node');
  await expect(nodes).toHaveCount(2);
  await open(page);
  await expect(preview(page).getByRole('status')).toContainText('Rows 1–3 of 3');
  const original = await latest(page);
  await preview(page).getByRole('button', { name: 'Return to table' }).click();
  await page.getByRole('button', { name: 'Add sort rows', exact: true }).click();
  const inspector = page.getByRole('region', { name: 'Table operator settings' });
  await expect(inspector.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await inspector.getByLabel('Sort key 1').selectOption({ label: 'Draw' });
  await expect(inspector.getByRole('alert')).toContainText('Sort key 1');
  await expect(inspector.getByRole('alert')).toContainText('varies across worlds');
  await inspector.getByRole('button', { name: 'Cancel' }).click();
  await expect(nodes).toHaveCount(2);
  await page.getByRole('button', { name: 'Add sort rows', exact: true }).click();
  await inspector.getByLabel('Sort key 1').selectOption({ label: 'Note' });
  await inspector.getByLabel('Direction 1').selectOption('descending');
  await inspector.getByRole('button', { name: 'Add sort key' }).click();
  await inspector.getByLabel('Sort key 2').selectOption({ label: 'Employee' });
  await inspector.getByRole('button', { name: 'Apply' }).click();
  await expect(nodes).toHaveCount(3);
  await inspector.getByRole('button', { name: 'Edit settings' }).click();
  await expect(inspector.getByLabel('Input A').locator('option:checked')).toHaveText(/Draw.*Revision 2/);
  await expect(inspector.getByLabel('Sort key 1').locator('option:checked')).toHaveText('Note');
  await expect(inspector.getByLabel('Direction 1')).toHaveValue('descending');
  await inspector.getByRole('button', { name: 'Cancel' }).click();
  await expect(nodes).toHaveCount(3);
  await open(page);
  await expect(preview(page).getByRole('status')).toContainText('Rows 1–3 of 3');
  const sorted = await latest(page);
  expect(sorted.table.rows.map(row => row.key)).toEqual([original.table.rows[1].key, original.table.rows[0].key, original.table.rows[2].key]);
  expect(sorted.table.rows).toEqual([original.table.rows[1], original.table.rows[0], original.table.rows[2]]);
  await run(page, 3, 2);
  await page.getByRole('button', { name: 'View table', exact: true }).click();
  await expect(preview(page)).toContainText('Completed run');
  await expect.poll(async () => (await latest(page)).table.rows).toEqual(sorted.table.rows);
  await preview(page).getByRole('button', { name: 'Return to table' }).click();
  await page.getByRole('button', { name: 'Sort Employee', exact: true }).click();
  await expect(cell(page.getByRole('treegrid', { name: 'Materialized table' }), 0, 0)).toHaveText('E0');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const csv = Buffer.concat(await (await (await download).createReadStream()).toArray()).toString();
  expect(csv.split('\r\n').slice(1, 4).map(row => row.split(',')[0])).toEqual(['"E1"', '"E0"', '"E2"']);
});

test('draft and completed pages preserve full-table rows, identity, and validity across batches', async ({ page }) => {
  await setup(page, 205);
  await generate(page);
  await open(page);
  await world(page).fill('3');
  await expect(preview(page).getByRole('status')).toHaveText(/World 3 .*Rows 1–100 of 205/);
  await expect(cell(grid(page), 0, 0)).toHaveText('E0');
  const first = await latest(page);
  expect(first.context.world).toBe(2);
  const note = first.table.columns.find(column => column.label === 'Note')!.id;
  expect(first.table.rows[0].cells[note]).toBeNull();
  expect(first.table.rows[1].cells[note]).toBe('');
  await preview(page).getByRole('button', { name: 'Next page' }).click();
  await expect(preview(page).getByRole('status')).toContainText('Rows 101–200 of 205');
  await expect(cell(grid(page), 0, 0)).toHaveText('E100');
  await expect(grid(page).getByRole('rowheader', { name: '101', exact: true })).toBeVisible();
  await preview(page).getByRole('button', { name: 'Next page' }).click();
  await expect(preview(page).getByRole('status')).toContainText('Rows 201–205 of 205');
  await expect(cell(grid(page), 0, 4)).toHaveText('E204');
  await expect(preview(page).getByRole('button', { name: 'Next page' })).toBeDisabled();
  const requests = await page.evaluate(() =>
    (window as unknown as { tablePreviewProbe: Probe }).tablePreviewProbe.requests);
  expect(requests).toEqual([
    { worker: requests[0].worker, hasManifest: true },
    { worker: requests[0].worker, hasManifest: false },
    { worker: requests[0].worker, hasManifest: false },
    { worker: requests[0].worker, hasManifest: false },
  ]);
  await preview(page).getByRole('button', { name: 'Return to table' }).click();
  await expect(page.getByRole('button', { name: 'Preview world', exact: true })).toBeFocused();
  await graph(page).getByRole('button', { name: /Source revision 1/ }).click();
  await graph(page).getByRole('button', { name: /Draw revision/ }).click();
  await open(page);
  await expect(preview(page)).toContainText('Draft preview');
  await expect(preview(page).getByRole('status')).toContainText('World 3');
  await cell(grid(page), 0, 0).click();
  await page.keyboard.press('F2');
  await expect(grid(page).getByRole('textbox', { name: 'Edit cell' })).toHaveCount(0);

  for (const batch of [2, 3]) {
    await run(page, 3, batch);
    // The summary is capped at 100 rows and shares one fused slot across worlds.
    await expect(page.getByText(/^3 worlds ·/)).toContainText(`peak column buffers ${100 * 8 + 9} bytes`);
    await page.getByRole('button', { name: 'View table', exact: true }).click();
    await expect(preview(page)).toContainText('Completed run');
    await expect(world(page)).toHaveValue('3');
    await expect(preview(page).getByRole('status')).toHaveText('World 3 of 3 · Rows 1–100 of 205');
    const completed = await latest(page);
    expect(completed.context).toEqual(first.context);
    expect(completed.table.rows).toEqual(first.table.rows);
    const batchOutput = await page.evaluate(node =>
      (window as unknown as { tablePreviewProbe: Probe }).tablePreviewProbe.batch.find(item => item.node === node), completed.context.target);
    expect(batchOutput?.rows).toBe(205);
    const draw = completed.table.columns.find(column => column.label === 'Draw')!.id;
    expect(batchOutput?.values).toEqual(first.table.rows.map(row => row.cells[draw]));
  }
  await graph(page).getByRole('button', { name: /Source revision 1/ }).click();
  await expect(preview(page)).toContainText('Completed run');
  await expect(grid(page).getByRole('columnheader', { name: 'Draw', exact: true })).toHaveCount(0);
  await expect(world(page)).toHaveValue('3');
  await graph(page).getByRole('button', { name: /Draw revision/ }).click();
  await expect(grid(page).getByRole('columnheader', { name: 'Draw', exact: true })).toBeVisible();
  const previousGrid = await grid(page).elementHandle();
  const beforeSwitch = await page.evaluate(() =>
    (window as unknown as { tablePreviewProbe: Probe }).tablePreviewProbe.requests.at(-1)!);

  await world(page).fill('2');
  await expect(preview(page).getByRole('status')).toHaveText('Loading world preview…');
  await expect(grid(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as { tablePreviewProbe: Probe }).tablePreviewProbe.held.length)).toBeGreaterThan(0);
  await graph(page).getByRole('button', { name: /Source revision 1/ }).click();
  await world(page).fill('1');
  await expect(preview(page).getByRole('status')).toContainText('World 1');
  await preview(page).getByRole('button', { name: 'Next page' }).click();
  await expect(preview(page).getByRole('status')).toContainText('Rows 101–200');
  const navigated = await page.evaluate(() => {
    const probe = (window as unknown as { tablePreviewProbe: Probe }).tablePreviewProbe;
    probe.held.forEach(deliver => deliver());
    return probe.requests.at(-1)!;
  });
  expect(navigated).toEqual({ worker: beforeSwitch.worker, hasManifest: false });
  await expect(preview(page).getByRole('status')).toContainText('World 1 of 3 · Rows 101–200');
  await expect(cell(grid(page), 0, 0)).toHaveText('E100');
  expect(await grid(page).evaluate((element, previous) => element === previous, previousGrid)).toBe(true);
});

test('a variable edit switches to the draft and the captured table still replays', async ({ page }) => {
  await setup(page, 2);
  await page.getByRole('button', { name: 'Expand project tree' }).click();
  const variables = page.getByRole('button', { name: 'Project variables', exact: true });
  await variables.click();
  await page.getByRole('button', { name: 'Add variable' }).click();
  const form = page.getByRole('form', { name: 'New variable' });
  await form.getByLabel('Variable name').fill('Mean');
  await form.getByLabel('Variable value').fill('1');
  await form.getByRole('button', { name: 'Save row' }).click();
  const roster = page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'roster' });
  await roster.click();
  await generate(page, 'Mean');
  await run(page, 4, 2);
  await page.getByRole('button', { name: 'View table', exact: true }).click();
  await open(page);
  await expect(cell(grid(page), 2, 0)).toHaveText('1');
  await variables.click();
  await editCell(page.getByRole('region', { name: 'Project variables sheet' }).getByRole('treegrid'), 2, 0, '2');
  await roster.click();
  await expect(preview(page)).toContainText('Draft preview');
  await expect(cell(grid(page), 2, 0)).toHaveText('2');
  await preview(page).getByRole('button', { name: 'Replay captured table' }).click();
  await expect(preview(page)).toContainText('Captured run');
  await expect(cell(grid(page), 2, 0)).toHaveText('1');

  await preview(page).getByRole('button', { name: 'Return to table' }).click();
  await editCell(page.getByRole('treegrid', { name: 'Materialized table' }), 1, 0, 'draft edit');
  await open(page);
  await expect(cell(grid(page), 1, 0)).toHaveText('draft edit');
  await preview(page).getByRole('button', { name: 'Replay captured table' }).click();
  await expect(preview(page)).toContainText(/Run’s original revision · roster · Draw · Revision 2/);
  await expect(cell(grid(page), 2, 0)).toHaveText('1');
  await expect(cell(grid(page), 1, 0)).toHaveText('');
});

test('sorted generated-table benchmark measures picker to rendered world', async ({ page }) => {
  await setup(page, 40);
  await generate(page);
  await page.getByRole('button', { name: 'Add sort rows', exact: true }).click();
  const inspector = page.getByRole('region', { name: 'Table operator settings' });
  await inspector.getByLabel('Sort key 1').selectOption({ label: 'Employee' });
  await inspector.getByLabel('Direction 1').selectOption('descending');
  await inspector.getByRole('button', { name: 'Apply' }).click();
  await run(page, 10000, 256);
  const metric = await page.getByText(/^10000 worlds ·/).textContent();
  expect(metric).toContain('92320 bytes');
  await page.getByRole('button', { name: 'View table', exact: true }).click();
  await open(page);
  await expect(preview(page).getByRole('status')).toContainText('Rows 1–40 of 40');
  const start = performance.now();
  await world(page).fill('37');
  await expect(preview(page).getByRole('status')).toHaveText('World 37 of 10000 · Rows 1–40 of 40');
  await expect(cell(grid(page), 2, 0)).toHaveText(/\d/);
  const pickerMs = performance.now() - start;
  const expected = (await latest(page)).table.rows;
  await run(page, 10000, 97);
  await page.getByRole('button', { name: 'View table', exact: true }).click();
  await expect(preview(page).getByRole('status')).toHaveText('World 37 of 10000 · Rows 1–40 of 40');
  expect((await latest(page)).table.rows).toEqual(expected);
  console.log(JSON.stringify({ metric, pickerToRenderedMs: Math.round(pickerMs) }));
});

test('a tiled run preserves sorted summaries and replay across batch sizes', async ({ page }) => {
  await setup(page, 601);
  await generate(page);
  await page.getByRole('button', { name: 'Add sort rows', exact: true }).click();
  const inspector = page.getByRole('region', { name: 'Table operator settings' });
  await inspector.getByLabel('Sort key 1').selectOption({ label: 'Employee' });
  await inspector.getByLabel('Direction 1').selectOption('descending');
  await inspector.getByRole('button', { name: 'Apply' }).click();
  await run(page, 37, 36);
  const metric = await page.getByText(/^37 worlds ·/).textContent();
  const peak = Number(/peak column buffers (\d+) bytes/.exec(metric ?? '')?.[1]);
  expect(peak).toBeGreaterThan(0);
  expect(peak).toBeLessThan(601 * 36 * 9);
  const summaries = () => page.evaluate(() =>
    (window as unknown as { tablePreviewProbe: Probe }).tablePreviewProbe.batch);
  const tiled = await summaries();
  await page.getByRole('button', { name: 'View table', exact: true }).click();
  await open(page);
  await world(page).fill('37');
  await expect(preview(page).getByRole('status')).toHaveText('World 37 of 37 · Rows 1–100 of 601');
  const expected = await latest(page);
  const draw = expected.table.columns.find(column => column.label === 'Draw')!.id;
  expect(tiled.find(item => item.node === expected.context.target)?.values).toEqual(expected.table.rows.map(row => row.cells[draw]));
  await run(page, 37, 32);
  expect(await summaries()).toEqual(tiled);
  await page.getByRole('button', { name: 'View table', exact: true }).click();
  await expect(preview(page).getByRole('status')).toHaveText('World 37 of 37 · Rows 1–100 of 601');
  expect(await latest(page)).toEqual(expected);
});

test('an empty draft preview reports no rows and recovers from an invalid world', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open workspace' }).click();
  await open(page);
  await expect(preview(page).getByRole('status')).toContainText('No rows');
  await world(page).fill('0');
  await expect(preview(page).getByRole('alert')).toContainText('Enter a world number');
  await expect(grid(page)).toHaveCount(0);
  await world(page).fill('1');
  await expect(preview(page).getByRole('status')).toContainText('No rows');
  const upper = Number(await world(page).getAttribute('max')) + 1;
  await world(page).fill(String(upper));
  await expect(preview(page).getByRole('alert')).toContainText('Enter a world number');
  await expect(world(page)).toHaveValue(String(upper));
  await expect(grid(page)).toHaveCount(0);
});

test('an oversized page leaves the other pages reachable', async ({ page }) => {
  await setup(page, 201, index => index === 100 ? 'é'.repeat(128 * 1024) : 'ok');
  await open(page);
  await expect(preview(page).getByRole('status')).toContainText('Rows 1–100 of 201');
  await preview(page).getByRole('button', { name: 'Next page' }).click();
  await expect(preview(page).getByRole('alert')).toContainText('payload limit');
  await expect(grid(page)).toHaveCount(0);
  await preview(page).getByRole('button', { name: 'Next page' }).click();
  await expect(preview(page).getByRole('status')).toContainText('Rows 201–201 of 201');
  await expect(cell(grid(page), 0, 0)).toHaveText('E200');
});

test('a delayed page reply cannot block or replace a newer page in the same worker', async ({ page }) => {
  await setup(page, 205);
  await open(page);
  await expect(preview(page).getByRole('status')).toContainText('Rows 1–100 of 205');
  await page.evaluate(() => { (window as unknown as { tablePreviewProbe: Probe }).tablePreviewProbe.holdPage = 1; });
  const next = preview(page).getByRole('button', { name: 'Next page' });
  await next.click();
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as { tablePreviewProbe: Probe }).tablePreviewProbe.held.length)).toBe(1);
  await next.click();
  await expect(preview(page).getByRole('status')).toContainText('Rows 201–205 of 205');
  await page.evaluate(() => (window as unknown as { tablePreviewProbe: Probe }).tablePreviewProbe.held[0]());
  await expect(cell(grid(page), 0, 0)).toHaveText('E200');
  const requests = await page.evaluate(() => (window as unknown as { tablePreviewProbe: Probe }).tablePreviewProbe.requests);
  expect(requests.map(request => request.hasManifest)).toEqual([true, false, false]);
  expect(new Set(requests.map(request => request.worker)).size).toBe(1);
});

test('reloading the same sample clears the captured table from the replaced project', async ({ page }) => {
  await page.goto('/');
  const load = page.getByRole('button', { name: 'Load synthetic sample', exact: true });
  await load.click();
  await run(page, 3, 2);
  await page.getByRole('button', { name: 'View table', exact: true }).click();
  await open(page);
  await expect(preview(page)).toContainText('Completed run');
  await home(page);
  await load.click();
  await page.getByRole('button', { name: 'View table', exact: true }).click();
  await expect(preview(page)).toHaveCount(0);
  await open(page);
  await expect(preview(page)).toContainText('Draft preview');
  await expect(preview(page).getByRole('button', { name: 'Replay captured table' })).toHaveCount(0);
});

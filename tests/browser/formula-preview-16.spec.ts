import { expect, test, type Page } from '@playwright/test';
import { addColumnButton, cell, editCell } from './grid-helpers';
import { createPhaseProbe, type PhaseProbe } from './worker-benchmark-probe';
import { setStructuredFormula } from './formula-helpers';

async function setup(page: Page, formula = '[Expected] * {Factor}', name = 'Score') {
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.addInitScript(() => {
    let id = 0;
    crypto.randomUUID = () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`;
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV', exact: true }).click();
  await page.getByLabel('Choose CSV').setInputFiles({
    name: 'roster.csv', mimeType: 'text/csv',
    buffer: Buffer.from(['Employee,Expected', ...Array.from({ length: 230 }, (_, index) =>
      `E${index},${(index % 3 + 1) * 2}`)].join('\n')),
  });
  await page.getByLabel('Type for Expected').selectOption('ratio');
  await page.getByRole('button', { name: 'Import table', exact: true }).click();
  await page.getByRole('button', { name: 'Expand project tree' }).click();
  await page.getByRole('button', { name: 'Project variables', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Project variables sheet' })).toBeVisible();
  await page.getByRole('button', { name: 'Add variable' }).click();
  const variable = page.getByRole('form', { name: 'New variable' });
  await variable.getByLabel('Variable name').fill('Factor');
  await variable.getByLabel('Variable type').selectOption('percentage');
  await variable.getByLabel('Variable value').fill('0.5');
  await variable.getByRole('button', { name: 'Save row' }).click();
  await page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'roster' }).click();
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Generate column', exact: true }).click();
  const generate = page.getByRole('form', { name: 'Generate column settings' });
  await generate.getByLabel('Output column name').fill('Draw');
  await generate.getByLabel('Distribution', { exact: true }).selectOption('uniform');
  await generate.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Draw revision/ })).toBeVisible();
  await addColumnButton(page).click();
  await page.getByRole('group', { name: 'Add column options' }).getByRole('button', { name: 'Calculated column' }).click();
  const calculated = page.getByRole('form', { name: 'Calculated column settings' });
  await calculated.getByLabel('Column name').fill(name);
  await setStructuredFormula(page, formula);
  await expect(calculated.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await calculated.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: new RegExp(`${name}: Formula`) })).toBeVisible();
}

const preview = (page: Page) => page.getByRole('region', { name: 'World table preview' });
const grid = (page: Page) => preview(page).getByRole('treegrid');
const home = (page: Page) => page.getByRole('link', { name: /attainMesh/ }).click();

test('formula-aware world preview renders, reuses pages, and replays after a global edit', async ({ browser, page }) => {
  const probe = await createPhaseProbe(browser, page);
  try {
    const open = () => page.getByRole('button', { name: 'Preview world', exact: true }).click();
    const status = preview(page).getByRole('status');
    const score = (row: number) => cell(grid(page), 3, row);
    const firstPage = 'World 1 of 4 · Rows 1–100 of 230';
    const phase: PhaseProbe['phase'] = process.env.WORKER_BENCH_PROBE === 'footprint'
      ? (_name, _event, _request, action) => action() : probe.phase;
    await probe.phase('formula-journey', 'click', null, async () => {
      await setup(page);
      await home(page);
      await page.getByLabel('World count').fill('4');
      await page.getByLabel('Batch size').fill('2');
      await page.getByRole('button', { name: 'Run simulation' }).click();
      await expect(page.getByText('Simulation complete.')).toBeVisible();
      await page.getByRole('button', { name: 'View table', exact: true }).click();

      await phase('formula-completed-preview', 'click', 'table-preview', async () => {
        await open();
        await expect(preview(page)).toContainText('Completed run');
        await expect(status).toHaveText(firstPage);
        await expect(score(0)).toHaveText('1');
        await expect(score(1)).toHaveText('2');
      });
      const headers = await preview(page).locator('revo-grid').evaluate(element =>
        (element as HTMLElementTagNameMap['revo-grid']).columns.map(column => String(column.name)));
      expect(headers).toEqual([expect.stringContaining('Employee'), expect.stringContaining('Expected'),
        expect.stringContaining('Draw'), expect.stringContaining('Score')]);

      const worldInput = preview(page).getByLabel('Preview world', { exact: true });
      const drawCells = () => Promise.all([0, 1, 2].map(row => cell(grid(page), 2, row).textContent()));
      const firstDraws = await drawCells();
      await phase('formula-warm-world', 'input', 'table-preview', async () => {
        await worldInput.fill('3');
        await expect(status).toHaveText('World 3 of 4 · Rows 1–100 of 230');
        await expect.poll(drawCells).not.toEqual(firstDraws);
        await expect(score(0)).toHaveText('1');
      }, firstDraws[0] ?? undefined);
      await worldInput.fill('1');
      await expect(status).toHaveText(firstPage);
      await expect.poll(drawCells).toEqual(firstDraws);

      const next = preview(page).getByRole('button', { name: 'Next page' });
      await phase('formula-warm-page', 'click', 'table-preview', async () => {
        await next.click();
        await expect(status).toHaveText('World 1 of 4 · Rows 101–200 of 230');
        await expect(cell(grid(page), 0, 0)).toHaveText('E100');
        await expect(score(0)).toHaveText('2');
      }, firstDraws[0] ?? undefined);
      await next.click();
      await expect(status).toHaveText('World 1 of 4 · Rows 201–230 of 230');
      await expect(cell(grid(page), 0, 0)).toHaveText('E200');
      await expect(score(0)).toHaveText('3');
      await expect(score(1)).toHaveText('1');

      // Verify that the refreshed draft and captured replay use their own global value.
      await page.getByRole('button', { name: 'Project variables', exact: true }).click();
      const sheet = page.getByRole('region', { name: 'Project variables sheet' });
      await editCell(sheet.getByRole('treegrid'), 2, 0, '1');
      await phase('formula-draft-refresh', 'click', 'table-preview', async () => {
        await page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'roster' }).click();
        await expect(preview(page)).toContainText('Draft preview');
        await expect(status).toHaveText(firstPage);
        await expect(score(0)).toHaveText('2');
      });
      await phase('formula-captured-replay', 'click', 'table-preview', async () => {
        await preview(page).getByRole('button', { name: 'Replay captured table' }).click();
        await expect(preview(page)).toContainText('Captured run');
        await expect(status).toHaveText(firstPage);
        await expect(score(0)).toHaveText('1');
        await expect.poll(drawCells).toEqual(firstDraws);
      });
    });
    await preview(page).getByRole('button', { name: 'Return to table' }).click();
    await expect(preview(page)).toHaveCount(0);
    await open();
    await expect(status).toHaveText(firstPage);
    await expect(score(0)).toHaveText('2');
  } finally {
    probe.close();
  }
});

test('captured global rate replay keeps the original CONVERT rate after the draft global changes', async ({ page }) => {
  const open = () => page.getByRole('button', { name: 'Preview world', exact: true }).click();
  const preview = page.getByRole('region', { name: 'World table preview' });
  const previewGrid = preview.getByRole('treegrid');
  const status = preview.getByRole('status');
  await setup(page, 'CONVERT([Expected] * MONEY(100, "USD"), {Factor}, "EUR")', 'Converted');
  await home(page);
  await page.getByLabel('World count').fill('4');
  await page.getByLabel('Batch size').fill('2');
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  await page.getByRole('button', { name: 'View table', exact: true }).click();
  await open();
  await expect(preview).toContainText('Completed run');
  await expect(status).toHaveText('World 1 of 4 · Rows 1–100 of 230');
  await expect(cell(previewGrid, 3, 0)).toHaveText('100');
  await expect(cell(previewGrid, 3, 1)).toHaveText('200');
  await expect(cell(previewGrid, 3, 2)).toHaveText('300');

  // The draft uses the new global rate while the captured run keeps the original rate.
  await page.getByRole('button', { name: 'Project variables', exact: true }).click();
  const sheet = page.getByRole('region', { name: 'Project variables sheet' });
  await editCell(sheet.getByRole('treegrid'), 2, 0, '1');
  await page.getByRole('group', { name: 'Data tables' }).getByRole('button', { name: 'roster' }).click();
  await expect(preview).toContainText('Draft preview');
  await expect(status).toHaveText('World 1 of 4 · Rows 1–100 of 230');
  await expect(cell(previewGrid, 3, 0)).toHaveText('200');
  await expect(cell(previewGrid, 3, 1)).toHaveText('400');
  await preview.getByRole('button', { name: 'Replay captured table' }).click();
  await expect(preview).toContainText('Captured run');
  await expect(cell(previewGrid, 3, 0)).toHaveText('100');
  await expect(cell(previewGrid, 3, 1)).toHaveText('200');
  await expect(cell(previewGrid, 3, 2)).toHaveText('300');
});

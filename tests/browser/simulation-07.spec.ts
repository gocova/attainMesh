import { expect, test } from '@playwright/test';
import { cell, editCell } from './grid-helpers.ts';

test('worker completes, replays a world, cancels and invalidates on edit', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  await expect(page.getByText(/10000 worlds ·/)).toBeVisible();
  await page.getByRole('button', { name: 'View graph' }).click();
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Attainment generator/ }).click();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const world = inspector.getByLabel('World index');
  await expect(world).toHaveValue('9999');
  await world.fill('10000');
  await expect(inspector.getByText('Enter a world index from 0 to 9999.')).toBeVisible();
  await world.fill('123');
  await expect(inspector.getByText(/Selected node sample-attainment:/)).toBeVisible();
  const value = await inspector.getByText(/Selected node sample-attainment:/).textContent();
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Quota source/ }).click();
  await expect(world).toHaveValue('123');
  await expect(inspector.getByText(/Selected node sample-source:/)).toContainText('500, 750');
  await page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /Attainment generator/ }).click();
  await expect(inspector.getByText(/Selected node sample-attainment:/)).toHaveText(value!);
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.getByLabel('World count').fill('100000');
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByLabel('World count')).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel simulation' }).click();
  await expect(page.getByText('Simulation cancelled.')).toBeVisible();
  await expect(page.getByText(/100000 worlds ·/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await page.getByRole('button', { name: 'Edit starter generator' }).click();
  await inspector.getByLabel('Center', { exact: true }).fill('1.1');
  await inspector.getByRole('button', { name: 'Save generator', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Run simulation' })).toBeEnabled();
  await expect(inspector.getByRole('region', { name: 'World replay' })).toHaveCount(0);
});

test('a rejected cell batch keeps the run active and a committed batch discards its late completion', async ({ page }) => {
  await page.addInitScript(() => {
    const BrowserWorker = window.Worker;
    window.Worker = class extends BrowserWorker {
      isRun = false;

      postMessage(message: unknown) {
        if ((message as { kind?: string })?.kind !== 'run') { super.postMessage(message); return; }
        this.isRun = true;
        const receive = this.onmessage;
        this.onmessage = event => {
          if (event.data.kind !== 'complete') { receive?.call(this, event); return; }
          Object.assign(window, { releaseStaleCompletion: () => receive?.call(this, event) });
        };
        super.postMessage(message);
      }

      terminate() {
        if (this.isRun) Object.assign(window, { runTerminated: true });
        super.terminate();
      }
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await page.waitForFunction(() => 'releaseStaleCompletion' in window);
  await page.getByRole('button', { name: 'View table' }).click();
  const grid = page.locator('revo-grid');
  const batch = page.getByRole('group', { name: 'Edit cells batch' });
  await page.getByRole('group', { name: 'Table actions' }).getByRole('button', { name: 'Edit cells', exact: true }).click();
  await editCell(grid, 1, 0, 'bad');
  await batch.getByRole('button', { name: 'Apply' }).click();
  await expect(cell(grid, 1, 0)).toHaveAttribute('aria-invalid', 'true');
  expect(await page.evaluate(() => 'runTerminated' in window)).toBe(false);
  await editCell(grid, 1, 0, '125');
  await batch.getByRole('button', { name: 'Apply' }).click();
  await expect(cell(grid, 1, 0)).toHaveText('125');
  expect(await page.evaluate(() => 'runTerminated' in window)).toBe(true);
  await page.evaluate(() => (window as unknown as { releaseStaleCompletion: () => void }).releaseStaleCompletion());
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await expect(page.getByRole('button', { name: 'Run simulation' })).toBeEnabled();
  await expect(page.getByText('Simulation complete.')).toHaveCount(0);
});

test('40 sources over 10000 worlds and replay across batch sizes', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
  for (let index = 3; index <= 40; index++) {
    await page.getByRole('button', { name: 'Add row', exact: true }).click();
    await page.getByLabel('New row Source ID').fill(String(index).padStart(3, '0'));
    await page.getByLabel('New row Quota').fill('100');
    await page.getByRole('button', { name: 'Save row' }).click();
  }
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.evaluate(() => {
    const state = { ticks: 0, maxDelay: 0, previous: performance.now() };
    const timer = setInterval(() => {
      const now = performance.now();
      state.maxDelay = Math.max(state.maxDelay, now - state.previous);
      state.previous = now;
      state.ticks++;
    }, 10);
    Object.assign(window, { finishSimulationTiming: () => { clearInterval(timer); return state; } });
  });
  const start = Date.now();
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  const duration = Date.now() - start;
  const metrics = page.getByText(/10000 worlds ·/);
  // Two 40-row summaries, a 40-row invariant input, and one fused draw slot.
  const peak = `peak column buffers ${2 * 40 * 8 + 40 * 9 + 9} bytes`;
  await expect(metrics).toContainText(peak);
  const metric = await metrics.textContent();
  const timing = await page.evaluate(() => (window as unknown as { finishSimulationTiming: () => unknown }).finishSimulationTiming());
  await page.getByRole('button', { name: 'Inspect simulation world' }).click();
  await page.getByRole('button', { name: 'View graph' }).click();
  const nodeEditor = page.getByRole('region', { name: 'Node editor' });
  await nodeEditor.getByRole('button', { name: /Attainment generator/ }).click();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(inspector.getByLabel('World index')).toHaveValue('9999');
  const output = inspector.getByText(/Selected node sample-attainment:/);
  await expect(output).toBeVisible();
  await expect(inspector.getByText('From completed batch')).toBeVisible();
  const values = await output.textContent();
  expect(values!.split(',')).toHaveLength(40);
  await inspector.getByRole('button', { name: 'Replay world' }).click();
  await expect(inspector.getByText('From world replay')).toBeVisible();
  await expect(output).toHaveText(values!);
  await nodeEditor.getByRole('button', { name: /Quota source/ }).click();
  const quota = inspector.getByText(/Selected node sample-source:/);
  await expect(quota).toContainText('500, 750, 100');
  const quotaValues = await quota.textContent();
  await inspector.getByRole('button', { name: 'Replay world' }).click();
  await expect(inspector.getByText('From world replay')).toBeVisible();
  await expect(quota).toHaveText(quotaValues!);
  await page.getByRole('link', { name: /attainMesh/ }).click();
  await page.getByLabel('Batch size').fill('71');
  await page.getByRole('button', { name: 'Run simulation' }).click();
  await expect(page.getByText('Simulation complete.')).toBeVisible();
  await expect(metrics).toContainText(peak);
  await page.getByRole('button', { name: 'View graph' }).click();
  await nodeEditor.getByRole('button', { name: /Attainment generator/ }).click();
  await expect(inspector.getByText('From completed batch')).toBeVisible();
  await expect(output).toHaveText(values!);
  await inspector.getByRole('button', { name: 'Replay world' }).click();
  await expect(inspector.getByText('From world replay')).toBeVisible();
  await expect(output).toHaveText(values!);
  console.log(JSON.stringify({ durationMs: duration, metric, timing }));
});

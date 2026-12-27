import { expect, test, type Page } from '@playwright/test';

async function paste(page: Page, text: string) {
  await page.evaluate(value => navigator.clipboard.writeText(value), text);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+V' : 'Control+V');
}

test('real clipboard paste commits once and invalid ranges change nothing', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  const grid = page.locator('revo-grid');
  const snapshot = page.getByTestId('graph-state');
  const state = async () => JSON.parse((await snapshot.textContent())!);
  const initial = await state();

  await grid.getByText('500', { exact: true }).click();
  await paste(page, '125\tApproved\n250\t"Needs\treview"');
  await expect(page.getByRole('status')).toHaveText('Range committed.');
  await expect(grid.getByText('125', { exact: true })).toBeVisible();
  await expect(grid.getByText('250', { exact: true })).toBeVisible();
  await expect(grid.getByText('Approved', { exact: true })).toBeVisible();

  const committed = await state();
  expect(committed.revision).toBe(initial.revision + 1);
  expect(committed.graph.nodes).toHaveLength(initial.graph.nodes.length + 1);
  expect(committed.graph.revisions).toHaveLength(initial.graph.revisions.length + 1);
  expect(committed.graph.nodes.at(-1)).toMatchObject({
    operation: 'range', input: initial.graph.revisions.at(-1).id,
    output: committed.graph.revisions.at(-1).id,
  });
  expect(committed.graph.revisions[0]).toEqual(initial.graph.revisions[0]);
  expect(committed.graph.revisions.at(-1).table.rows.slice(0, 2).map(row => row.cells)).toEqual([
    { 'source-id': '001', quota: 125, notes: 'Approved' },
    { 'source-id': '002', quota: 250, notes: 'Needs\treview' },
  ]);

  await grid.getByText('125', { exact: true }).click();
  await paste(page, '777\tOverwrite\nnot-money\tAlso overwrite');
  await expect(page.getByRole('status')).toContainText('Expected a finite money');
  expect(await state()).toEqual(committed);
  await expect(grid.getByText('Overwrite', { exact: true })).toHaveCount(0);

  await paste(page, '777\tOverwrite\tOutside');
  await expect(page.getByRole('status')).toContainText('extends beyond the table');
  expect(await state()).toEqual(committed);
  await expect(grid.getByText('125', { exact: true })).toBeVisible();
  await expect(grid.getByText('250', { exact: true })).toBeVisible();
});

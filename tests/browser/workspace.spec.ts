import { expect, test } from '@playwright/test';

test('stacked workspace keeps path, revisions and pane controls in sync', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/'); await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByLabel('Import CSV').setInputFiles({ name: 'roster.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,Quota\n001,100\n002,200\n') });
  await page.getByLabel('Type for Quota').selectOption('money'); await page.getByRole('button', { name: 'Import mapped table' }).click();
  const path = page.getByRole('navigation', { name: 'Current path' });
  const canvas = page.locator('#workspace-node-body'), grid = page.locator('#workspace-table-body');
  async function expectStackedLayout() {
    await expect(path).toBeVisible(); await expect(canvas).toBeVisible(); await expect(grid).toBeVisible();
    const a = (await path.boundingBox())!, b = (await canvas.boundingBox())!, c = (await grid.boundingBox())!;
    expect(a.y + a.height).toBeLessThan(b.y);
    expect(b.y + b.height).toBeLessThan(c.y);
    expect(c.height).toBeGreaterThan(b.height);
  }
  await expectStackedLayout();
  await expect(page.getByLabel('ID row 1')).toHaveValue('001'); await expect(page.getByLabel('Quota row 2')).toHaveValue('200');
  const editor = page.getByRole('region', { name: 'Node editor' });
  await page.getByLabel('Quota row 1').evaluate(el => { const d = new DataTransfer(); d.setData('text/plain', '10\n20'); el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: d })); });
  const range = editor.getByRole('button', { name: /Edit: range revision 2 Input: revision 1/ });
  await expect(range).toHaveAttribute('aria-pressed', 'true');
  await expect(path.getByRole('button')).toHaveCount(2);
  await expect(path.getByRole('button', { name: 'Edit: range' })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByLabel('Quota row 1')).toHaveValue('10');
  await expect(page.getByLabel('Quota row 2')).toHaveValue('20');
  await page.getByLabel('New column name').fill('Note'); await page.getByRole('button', { name: 'Add column' }).click();
  await expect(path.getByRole('button')).toHaveCount(3); await expect(editor.locator('svg path')).toHaveCount(2);
  await expect(path.getByRole('button', { name: 'Edit: add-column' })).toHaveAttribute('aria-current', 'step');
  await expect(editor.getByRole('button', { name: /Edit: add-column revision 3 Input: revision 2/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Rename Note')).toBeVisible();
  await page.getByLabel('Quota row 1').fill('bad'); await page.getByLabel('Quota row 1').blur();
  await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('finite');
  await page.getByRole('button', { name: 'Sort by key' }).click(); await expect(path.getByRole('button')).toHaveCount(3); await expect(editor.locator('svg path')).toHaveCount(2);
  await editor.getByRole('button', { name: /^Source revision/ }).click(); await expect(page.getByLabel('Quota row 1')).toHaveValue('100');
  await expect(path.getByRole('button')).toHaveCount(3); await expect(path.getByRole('button', { name: 'Source' })).toHaveAttribute('aria-current', 'step');
  await path.getByRole('button', { name: 'Edit: range' }).click(); await expect(page.getByLabel('Quota row 1')).toHaveValue('10');
  await expect(editor.getByRole('button', { name: /Edit: range/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Graph', exact: true }).click(); await expect(page.getByLabel('Quota row 1')).toHaveValue('10');
  await editor.getByRole('button', { name: /^Source revision/ }).click(); await page.getByLabel('Quota row 1').fill('33'); await page.getByLabel('Quota row 1').blur();
  await expect(editor.getByRole('button', { name: /Edit: range/ })).toHaveCount(2); await expect(path.getByRole('button')).toHaveCount(2);
  await expect(page.getByLabel('Quota row 1')).toHaveValue('33');
  await expect(editor.getByRole('button', { name: /Edit: range revision 4 Input: revision 1/ })).toHaveAttribute('aria-pressed', 'true');
  await editor.getByRole('button', { name: /Edit: add-column/ }).click(); await expect(page.getByLabel('Quota row 1')).toHaveValue('10'); await expect(page.getByLabel('Rename Note')).toBeVisible();
  async function expectPanes(nodeOpen: boolean, tableOpen: boolean) {
    await expect(path).toBeVisible();
    await expect(editor.getByRole('heading', { name: 'Node editor' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Table editor' }).getByRole('heading', { name: 'Table editor' })).toBeVisible();
    if (nodeOpen) await expect(canvas).toBeVisible(); else await expect(canvas).toBeHidden();
    if (tableOpen) await expect(grid).toBeVisible(); else await expect(grid).toBeHidden();
  }
  await page.getByRole('button', { name: 'Maximize node editor' }).click(); await expectPanes(true, false);
  await page.getByRole('button', { name: 'Restore node editor' }).click(); await expectPanes(true, true);
  await page.getByRole('button', { name: 'Maximize node editor' }).click(); await expectPanes(true, false);
  await editor.getByRole('button', { name: /^Source revision/ }).click(); await expectPanes(true, true);
  await page.getByRole('button', { name: 'Minimize node editor' }).click(); await expectPanes(false, true);
  await page.getByRole('button', { name: 'Minimize table editor' }).click(); await expectPanes(true, false);
  await page.getByRole('button', { name: 'Restore table editor' }).click(); await expectPanes(true, true);
  await page.getByRole('button', { name: 'Maximize table editor' }).click(); await expectPanes(false, true);
  await page.getByRole('button', { name: 'Restore table editor' }).click(); await expectPanes(true, true);
  await expectStackedLayout();
  await expect(path.getByRole('button', { name: 'Source' })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByLabel('Quota row 1')).toHaveValue('100');
});

test('preserves CSV mappings across pane changes and restores each table selection', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'Graph', exact: true }).click();
  const nodeEditor = page.getByRole('region', { name: 'Node editor' });
  const tableEditor = page.getByRole('region', { name: 'Table editor' });
  const path = page.getByRole('navigation', { name: 'Current path' });
  await nodeEditor.getByRole('button', { name: /Quota source/ }).click();
  await expect(path.getByText('Quota source')).toHaveAttribute('aria-current', 'step');
  await expect(tableEditor.getByText(/No materialized table output/)).toBeVisible();
  await expect(tableEditor.getByLabel('Quota row 1')).toHaveCount(0);
  await tableEditor.getByLabel('Import CSV').setInputFiles({
    name: 'reversed.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,Quota\n002,200\n001,100\n'),
  });
  await tableEditor.getByLabel('Type for Quota').selectOption('money');
  await nodeEditor.getByRole('button', { name: 'Maximize node editor' }).click();
  await expect(tableEditor.getByRole('heading', { name: 'Table editor' })).toBeVisible();
  await expect(nodeEditor.getByRole('heading', { name: 'Node editor' })).toBeVisible();
  await expect(path).toBeVisible();
  await expect(tableEditor.getByLabel('Type for Quota')).toBeHidden();
  await tableEditor.getByRole('button', { name: 'Restore table editor' }).click();
  await expect(tableEditor.getByLabel('Type for Quota')).toHaveValue('money');
  await tableEditor.getByRole('button', { name: 'Import mapped table' }).click();
  await expect(tableEditor.getByRole('region', { name: 'reversed' })).toBeVisible();
  await expect(tableEditor.getByLabel('ID row 1')).toHaveValue('002');
  await expect(path.getByRole('button', { name: 'Source' })).toHaveAttribute('aria-current', 'step');

  await tableEditor.getByRole('button', { name: 'Sort by key' }).click();
  await expect(tableEditor.getByLabel('ID row 1')).toHaveValue('001');
  await expect(tableEditor.getByLabel('Quota row 1')).toHaveValue('100');
  await expect(path.getByRole('button')).toHaveCount(1);
  const firstQuota = tableEditor.getByLabel('Quota row 1');
  await firstQuota.evaluate(element => {
    const data = new DataTransfer();
    data.setData('text/plain', '10\n20');
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await expect(tableEditor.getByRole('status', { name: 'Table updates' })).toContainText('Turn off sorting');
  await expect(firstQuota).toHaveValue('100');
  await expect(path.getByRole('button')).toHaveCount(1);
  await firstQuota.fill('101'); await firstQuota.blur();
  await tableEditor.getByRole('button', { name: 'Sort by key' }).click();
  await expect(tableEditor.getByLabel('Quota row 1')).toHaveValue('200');
  await expect(tableEditor.getByLabel('Quota row 2')).toHaveValue('101');
  await path.getByRole('button', { name: 'Source' }).click();

  await nodeEditor.getByRole('button', { name: 'Maximize node editor' }).click();
  await path.getByLabel('Active table').selectOption({ label: 'Sample sources' });
  await expect(tableEditor.getByLabel('Quota row 1')).toHaveValue('500');
  await path.getByLabel('Active table').selectOption({ label: 'reversed' });
  await expect(tableEditor.getByLabel('Quota row 2')).toHaveValue('100');
  await expect(path.getByRole('button', { name: 'Source' })).toHaveAttribute('aria-current', 'step');
  await expect(path.getByRole('button', { name: 'Edit: range' })).toBeVisible();
});

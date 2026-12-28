import { expect, test } from '@playwright/test';
import { cell } from './grid-helpers';

test('empty-state CSV import selects and exports exactly one source locally', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => requests.push(request.url()));
  await page.goto('/');
  await page.getByRole('button', { name: 'Open table workspace' }).click();
  const emptyImport = page.locator('#workspace-table-body').getByRole('button', { name: 'Import CSV' });
  await emptyImport.click();
  const dialog = page.getByRole('dialog', { name: 'Import CSV' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Choose CSV').setInputFiles({ name: 'roster.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,Quota,Note\n001,100,""\n002,200,\n') });
  await dialog.getByLabel('Type for Quota').selectOption('money');
  await dialog.getByRole('button', { name: 'Import table' }).click();
  await expect(dialog).toBeHidden();
  const grid = page.locator('revo-grid');
  await expect(cell(grid, 0, 0)).toHaveText('001');
  await expect(cell(grid, 1, 1)).toHaveText('200');
  await expect(page.getByLabel('Active table')).toBeFocused();
  await expect(page.getByLabel('Active table').getByRole('option')).toHaveText(['roster']);
  const source = page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /^Source revision/ });
  await expect(source).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Import CSV' }).click();
  await dialog.getByLabel('Choose CSV').setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('ID\na\na\n') });
  await dialog.getByRole('button', { name: 'Import table' }).click();
  await expect(dialog).toContainText('Duplicate keys');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(cell(grid, 0, 0)).toHaveText('001');
  await page.getByRole('button', { name: 'Expand project tree' }).click();
  const tree = page.getByRole('complementary', { name: 'Project tree' });
  await expect(tree.getByRole('group', { name: 'Data tables' }).getByRole('button')).toHaveText(['roster']);
  await expect(tree.getByRole('button', { name: 'roster' })).toHaveAttribute('aria-current', 'true');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const csv = Buffer.concat(await (await (await downloading).createReadStream()).toArray()).toString();
  expect(csv).toBe('"ID","Quota","Note"\r\n"001",100,""\r\n"002",200,\r\n');
  expect(requests.every(url => new URL(url).origin === new URL(page.url()).origin)).toBe(true);
});

test('import dialog traps focus and ignores replaced or cancelled file reads', async ({ page }) => {
  await page.addInitScript(() => {
    const original = File.prototype.text;
    File.prototype.text = function () {
      if (this.name.startsWith('slow')) return new Promise<string>(resolve => {
        (window as unknown as { releaseCsv: () => Promise<void> }).releaseCsv = async () => {
          resolve(await original.call(this));
        };
      });
      return original.call(this);
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open table workspace' }).click();
  const trigger = page.getByRole('region', { name: 'Table editor' }).locator('header').getByRole('button', { name: 'Import CSV' });
  await trigger.focus();
  await expect(page.getByRole('tooltip', { name: 'Import CSV' })).toBeVisible();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Import CSV' });
  const file = dialog.getByLabel('Choose CSV');
  await expect(file).toBeFocused();
  const maximize = page.getByRole('button', { name: 'Maximize node editor', includeHidden: true });
  expect(await maximize.evaluate(button => {
    button.focus();
    return document.activeElement === button;
  })).toBe(false);
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab'); await expect(file).toBeFocused();
  await file.setInputFiles({ name: 'slow-old.csv', mimeType: 'text/csv', buffer: Buffer.from('Old\nstale\n') });
  await page.waitForFunction(() => typeof (window as unknown as { releaseCsv?: () => void }).releaseCsv === 'function');
  await file.setInputFiles({ name: 'new.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,Value\n001,ok\n') });
  await expect(dialog.getByLabel('Key ID')).toBeVisible();
  await page.evaluate(() => (window as unknown as { releaseCsv: () => Promise<void> }).releaseCsv());
  await expect(dialog.getByLabel('Key ID')).toBeVisible();
  await expect(dialog.getByLabel('Key Old')).toHaveCount(0);
  await file.setInputFiles({ name: 'slow-cancel.csv', mimeType: 'text/csv', buffer: Buffer.from('Old\nstale\n') });
  await expect(dialog.getByRole('status')).toHaveText('Reading CSV…');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.evaluate(() => (window as unknown as { releaseCsv: () => Promise<void> }).releaseCsv());
  await expect(dialog.getByLabel('Key Old')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Import table' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(page.locator('revo-grid')).toHaveCount(0);
  await page.getByRole('button', { name: 'Maximize node editor' }).click();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('#workspace-table-body')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('expanded results stay below both editors and have bounded scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/'); await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'Show fixture result' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
  const dock = page.getByRole('region', { name: 'Results and diagnostics' });
  await expect(dock.getByRole('button', { name: 'Expand' })).toHaveAttribute('aria-expanded', 'false');
  await expect(dock).toContainText('Result available');
  await dock.getByRole('button', { name: 'Expand' }).click();
  const path = (await page.getByRole('navigation', { name: 'Current path' }).boundingBox())!;
  const canvas = (await page.locator('#workspace-node-body').boundingBox())!;
  const sheet = (await page.locator('#workspace-table-body').boundingBox())!;
  const bounds = (await dock.boundingBox())!;
  expect(path.y + path.height).toBeLessThan(canvas.y);
  expect(canvas.y + canvas.height).toBeLessThan(sheet.y);
  expect(sheet.y + sheet.height).toBeLessThan(bounds.y);
  const content = page.locator('#results-content');
  await content.evaluate(element => { const extra = document.createElement('div'); extra.style.height = '500px'; extra.textContent = 'Long diagnostic'; element.append(extra); });
  const scroll = await content.evaluate(element => { element.scrollTop = element.scrollHeight; return { top: element.scrollTop, height: element.clientHeight, full: element.scrollHeight }; });
  expect(scroll.height).toBeLessThanOrEqual(180); expect(scroll.full).toBeGreaterThan(scroll.height); expect(scroll.top).toBeGreaterThan(0);
  await dock.getByRole('button', { name: 'Collapse' }).click();
  await expect(page.locator('#workspace-node-body')).toBeVisible(); await expect(page.locator('#workspace-table-body')).toBeVisible();
});

import { expect, test } from '@playwright/test';
import { cell } from './grid-helpers';
import { revealResultsPanel } from './results-helpers';
import { compactFormula, openTextMode, setStructuredFormula } from './formula-helpers';

test('home CSV import selects and exports exactly one source locally', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => requests.push(request.url()));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Import project…' })).toBeDisabled();
  const homeImport = page.getByRole('button', { name: 'Import CSV' });
  await homeImport.click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(homeImport).toBeFocused();
  await homeImport.click();
  const dialog = page.getByRole('dialog', { name: 'Import CSV' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Choose CSV').setInputFiles({ name: 'roster.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,Quota,Note\n001,100,""\n001,200,\n,300,x\n') });
  await dialog.getByLabel('Type for Quota').selectOption('money');
  const name = dialog.getByRole('textbox', { name: 'Table name' });
  await expect(name).toHaveValue('roster');
  await name.fill('   ');
  await expect(dialog.getByRole('button', { name: 'Import table' })).toBeDisabled();
  await name.fill('  Quarterly roster  ');
  await dialog.getByRole('button', { name: 'Import table' }).click();
  await expect(dialog).toBeHidden();
  const grid = page.locator('revo-grid');
  await expect(cell(grid, 0, 0)).toHaveText('001');
  await expect(cell(grid, 1, 1)).toHaveText('200');
  await expect(page.getByLabel('Active table')).toBeFocused();
  await expect(page.getByLabel('Active table').getByRole('option')).toHaveText(['Quarterly roster']);
  const source = page.getByRole('region', { name: 'Node editor' }).getByRole('button', { name: /^Source revision/ });
  await expect(source).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Expand project tree' }).click();
  const tree = page.getByRole('complementary', { name: 'Project tree' });
  await expect(tree.getByRole('group', { name: 'Data tables' }).getByRole('button')).toHaveText(['Quarterly roster']);
  await expect(tree.getByRole('button', { name: 'Quarterly roster' })).toHaveAttribute('aria-current', 'true');
  await page.getByRole('button', { name: 'Add filter', exact: true }).click();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(inspector.getByRole('combobox', { name: 'Input revision' }).locator('option:checked')).toHaveText(/^#\d+ · Quarterly roster · Revision 1$/);
  await inspector.getByRole('button', { name: 'Cancel', exact: true }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('Quarterly roster.csv');
  const csv = Buffer.concat(await (await download.createReadStream()).toArray()).toString();
  expect(csv).toBe('"ID","Quota","Note"\r\n"001",100,""\r\n"001",200,\r\n,300,"x"\r\n');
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
  await page.getByRole('button', { name: 'Open workspace' }).click();
  const trigger = page.getByRole('region', { name: 'Table editor' }).locator('header').getByRole('button', { name: 'Import CSV' });
  await trigger.focus();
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
  await expect(dialog.getByLabel('Type for ID')).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Table name' })).toHaveValue('new');
  await page.evaluate(() => (window as unknown as { releaseCsv: () => Promise<void> }).releaseCsv());
  await expect(dialog.getByLabel('Type for ID')).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Table name' })).toHaveValue('new');
  await expect(dialog.getByLabel('Type for Old')).toHaveCount(0);
  await file.setInputFiles({ name: 'slow-cancel.csv', mimeType: 'text/csv', buffer: Buffer.from('Old\nstale\n') });
  await expect(dialog.getByRole('status')).toHaveText('Reading CSV…');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.evaluate(() => (window as unknown as { releaseCsv: () => Promise<void> }).releaseCsv());
  await expect(dialog.getByLabel('Type for Old')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Import table' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(page.getByLabel('Active table').getByRole('option')).toHaveText(['Table 1']);
  await page.getByRole('button', { name: 'Maximize node editor' }).click();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('#workspace-table-body')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('expanded results stay below both editors and have bounded scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await revealResultsPanel(page);
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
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

test('desktop Inspector divider resizes layout, keeps width, and preserves formula drafts', async ({ page }) => {
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Import CSV' }).click();
  const dialog = page.getByRole('dialog', { name: 'Import CSV' });
  await dialog.getByLabel('Choose CSV').setInputFiles({
    name: 'roster.csv', mimeType: 'text/csv',
    buffer: Buffer.from('ID,Quota,Note\n001,100,alpha\n002,200,beta\n003,300,gamma\n'),
  });
  await dialog.getByLabel('Type for Quota').selectOption('money');
  await dialog.getByRole('button', { name: 'Import table' }).click();
  await page.getByRole('button', { name: 'Add calculated column', exact: true }).click();

  const form = page.getByRole('form', { name: 'Calculated column settings' });
  const divider = page.getByRole('separator', { name: 'Resize inspector' });
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  const main = page.getByRole('main');
  const gridHelp = main.locator('summary').filter({ hasText: 'Grid help' });
  const currentStep = page.getByRole('navigation', { name: 'Current path' }).locator('[aria-current="step"]');
  await expect(form).toBeVisible();
  await expect(divider).toBeVisible();
  await expect(divider).toHaveAttribute('aria-controls', 'inspector');
  await expect(divider).toHaveAttribute('aria-orientation', 'vertical');
  await expect(divider).toHaveAttribute('aria-valuemin', '280');
  await expect(divider).toHaveAttribute('aria-valuemax', '720');
  await expect(divider).toHaveAttribute('aria-valuenow', '360');
  await expect(divider).toHaveCSS('cursor', 'col-resize');
  await expect(inspector).toHaveCSS('resize', 'none');

  // A Structured draft survives pointer resizing and keeps the focused input.
  await form.getByLabel('Column name').fill('Weighted');
  await setStructuredFormula(page, '[Quota] * 2');
  await expect(compactFormula(page)).toHaveText('[Quota] * 2');
  const nameInput = form.getByLabel('Column name');
  await nameInput.focus();
  const initialStep = await currentStep.innerText();
  expect(initialStep).toBeTruthy();
  const initialInspector = (await inspector.boundingBox())!;
  const initialMain = (await main.boundingBox())!;
  const handle = (await divider.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 - 120, handle.y + handle.height / 2);
  await page.mouse.up();
  await expect(divider).toHaveAttribute('aria-valuenow', '480');
  expect(Math.round((await inspector.boundingBox())!.width - initialInspector.width)).toBe(120);
  expect(Math.round(initialMain.width - (await main.boundingBox())!.width)).toBe(120);
  await expect(nameInput).toBeFocused();
  await expect(nameInput).toHaveValue('Weighted');
  await expect(compactFormula(page)).toHaveText('[Quota] * 2');
  await expect(currentStep).toHaveText(initialStep);

  const secondHandle = (await divider.boundingBox())!;
  await page.mouse.move(secondHandle.x + secondHandle.width / 2, secondHandle.y + secondHandle.height / 2);
  await page.mouse.down();
  await page.mouse.move(secondHandle.x + secondHandle.width / 2 + 60, secondHandle.y + secondHandle.height / 2);
  await page.mouse.up();
  await expect(divider).toHaveAttribute('aria-valuenow', '420');
  await expect(inspector).toHaveCSS('width', '420px');
  expect(Math.round((await main.boundingBox())!.width - initialMain.width)).toBe(-60);

  // Keyboard resizing moves the divider consistently and clamps at both bounds.
  await page.mouse.move(10, 10);
  await gridHelp.press('Tab');
  await expect(divider).toBeFocused();
  await expect(divider).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('ArrowLeft');
  await expect(divider).toHaveAttribute('aria-valuenow', '436');
  await page.keyboard.press('ArrowRight');
  await expect(divider).toHaveAttribute('aria-valuenow', '420');
  await page.keyboard.press('Home');
  await expect(divider).toHaveAttribute('aria-valuenow', '280');
  await page.keyboard.press('ArrowRight');
  await expect(divider).toHaveAttribute('aria-valuenow', '280');
  await page.keyboard.press('End');
  await expect(divider).toHaveAttribute('aria-valuenow', '720');
  await page.keyboard.press('ArrowLeft');
  await expect(divider).toHaveAttribute('aria-valuenow', '720');
  await page.keyboard.press('ArrowRight');
  await expect(divider).toHaveAttribute('aria-valuenow', '704');
  await expect(inspector).toHaveCSS('width', '704px');

  // Text mode edits survive resizing, and the resized draft still applies.
  await openTextMode(page);
  const editor = page.locator('.cm-content');
  await editor.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.type('[Quota] * 3');
  await expect(editor).toHaveText('[Quota] * 3');
  await divider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(divider).toHaveAttribute('aria-valuenow', '688');
  await expect(editor).toHaveText('[Quota] * 3');
  await expect(currentStep).toHaveText(initialStep);
  await form.getByRole('button', { name: 'Apply', exact: true }).click();
  const grid = page.locator('revo-grid').first();
  await expect(cell(grid, 3, 0)).toHaveText('300');

  // Switching Inspector content and collapsing/reopening keep the chosen width.
  await page.getByRole('button', { name: 'Add filter', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Filter settings' })).toBeVisible();
  await expect(divider).toHaveAttribute('aria-valuenow', '688');
  expect(Math.round((await inspector.boundingBox())!.width)).toBe(688);
  await page.getByRole('button', { name: 'Collapse inspector' }).click();
  await expect(divider).toHaveCount(0);
  await expect(inspector).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand inspector' }).click();
  await expect(divider).toHaveAttribute('aria-valuenow', '688');
  await expect(inspector).toHaveCSS('width', '688px');

  // A desktop viewport and open project tree constrain the maximum to the space actually available.
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(divider).toHaveAttribute('aria-valuemax', '585');
  await page.getByRole('button', { name: 'Expand project tree' }).click();
  await expect(divider).toHaveAttribute('aria-valuemax', '350');
  await expect(inspector).toHaveCSS('width', '350px');
  await expect(main).toHaveCSS('width', '520px');
  await divider.press('ArrowLeft');
  await expect(divider).toHaveAttribute('aria-valuenow', '350');
  await page.getByRole('button', { name: 'Collapse project tree' }).click();
  await expect(divider).toHaveAttribute('aria-valuenow', '585');

  // Narrow stacked layout hides the desktop handle and uses full width.
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(divider).toBeHidden();
  await expect(inspector).toHaveCSS('width', '800px');
  await gridHelp.press('Tab');
  await expect(inspector.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(divider).toBeVisible();
  await expect(divider).toHaveAttribute('aria-valuenow', '688');

  // The node/table height divider remains independent of Inspector width.
  const editorDivider = page.getByRole('separator', { name: 'Resize editors' });
  const node = page.getByRole('region', { name: 'Node editor' });
  const table = page.getByRole('region', { name: 'Table editor' });
  const initialNode = (await node.boundingBox())!;
  const initialTable = (await table.boundingBox())!;
  const editorHandle = (await editorDivider.boundingBox())!;
  await page.mouse.move(editorHandle.x + editorHandle.width / 2, editorHandle.y + editorHandle.height / 2);
  await page.mouse.down();
  await page.mouse.move(editorHandle.x + editorHandle.width / 2, editorHandle.y + editorHandle.height / 2 + 80);
  await page.mouse.up();
  expect((await node.boundingBox())!.height).toBeGreaterThan(initialNode.height + 60);
  expect((await table.boundingBox())!.height).toBeLessThan(initialTable.height - 60);
  await expect(divider).toHaveAttribute('aria-valuenow', '688');
});

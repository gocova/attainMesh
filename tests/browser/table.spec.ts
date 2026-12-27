import { expect, test, type Locator } from '@playwright/test';

async function paste(cell: Locator, text: string) {
  await cell.focus();
  await cell.evaluate((element, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  }, text);
}

test('import, edit, validate and round-trip a mapped roster', async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.protocol === 'http:' || url.protocol === 'https:') origins.add(url.origin);
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const file = page.getByLabel('Import CSV');
  await file.setInputFiles({
    name: 'roster.csv', mimeType: 'text/csv', buffer: Buffer.from('Quota,ID,Note\n0,001,alpha\n7,002,beta\n'),
  });
  await expect(page.getByText('CSV preview and mapping')).toBeVisible();
  await page.getByLabel('Key ID').check();
  await page.getByLabel('Type for Quota').selectOption('money');
  await page.getByLabel('Currency for Quota').fill('EUR');
  await page.getByRole('button', { name: 'Import mapped table' }).click();
  const table = page.getByRole('region', { name: 'roster', exact: true });
  await expect(table.getByLabel('ID row 1')).toHaveValue('001');
  await expect(table.getByLabel('Quota row 1')).toHaveValue('0');

  await page.getByRole('button', { name: 'Quick', exact: true }).click();
  await expect(page.getByText(/Table: roster · key ID · Quota \(money, EUR\)/)).toBeVisible();
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await expect(page.getByText(/Table: roster · key ID/)).toBeVisible();

  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await paste(table.getByLabel('Quota row 1'), '10\t001\t"line one\nline two"\n20\t002\t""');
  await expect(table.getByLabel('Quota row 1')).toBeFocused();
  await expect(table.getByLabel('Quota row 1')).toHaveValue('10');
  await expect(table.getByLabel('Quota row 2')).toHaveValue('20');
  await expect(table.getByLabel('Note row 1')).toHaveValue('line one\nline two');

  await paste(table.getByLabel('Quota row 1'), '30\nbad');
  await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('Expected a finite money');
  await expect(table.getByLabel('Quota row 1')).toHaveValue('10');
  await expect(table.getByLabel('Quota row 2')).toHaveValue('20');

  await table.getByLabel('ID row 2').fill('001');
  await table.getByLabel('ID row 2').blur();
  await expect(page.getByRole('status', { name: 'Table updates' })).toContainText('Duplicate keys');
  await expect(table.getByLabel('ID row 2')).toHaveValue('002');

  await table.getByLabel('Quota row 1').fill('+005');
  await table.getByLabel('Quota row 1').press('Tab');
  await expect(table.getByLabel('Quota row 1')).toHaveValue('5');
  await expect(table.getByLabel('ID row 1')).toBeFocused();

  await table.getByLabel('New row key').fill('003');
  await table.getByRole('button', { name: 'Add row' }).click();
  await expect(table.getByLabel('ID row 3')).toHaveValue('003');
  await table.getByLabel('New column name').fill('Extra');
  await table.getByRole('button', { name: 'Add column' }).click();
  await table.getByLabel('Rename Extra').fill('Flag');
  await table.getByLabel('Rename Extra').press('Tab');
  await expect(table.getByLabel('Change type Flag')).toBeFocused();
  await table.getByLabel('Change type Flag').selectOption('boolean');
  await table.getByLabel('Flag row 1').fill('true');
  await table.getByRole('button', { name: 'Remove row 3' }).click();
  await expect(table.getByLabel('ID row 3')).toHaveCount(0);
  await expect(table.getByLabel('Flag row 1')).toHaveValue('true');

  const downloading = page.waitForEvent('download');
  await table.getByRole('button', { name: 'Export CSV' }).click();
  const download = await downloading;
  const data = Buffer.concat(await (await download.createReadStream()).toArray());
  expect(data.toString()).toBe('"Quota","ID","Note","Flag"\r\n5,"001","line one\nline two",true\r\n20,"002","",\r\n');

  await table.getByRole('button', { name: 'Remove column Flag' }).click();
  await expect(table.getByLabel('Flag row 1')).toHaveCount(0);
  await file.setInputFiles({ name: 'roundtrip.csv', mimeType: 'text/csv', buffer: data });
  await page.getByLabel('Key ID').check();
  await page.getByLabel('Type for Quota').selectOption('money');
  await page.getByLabel('Currency for Quota').fill('EUR');
  await page.getByLabel('Type for Flag').selectOption('boolean');
  await page.getByRole('button', { name: 'Import mapped table' }).click();
  const roundtrip = page.getByRole('region', { name: 'roundtrip' });
  await expect(roundtrip.getByLabel('ID row 1')).toHaveValue('001');
  await expect(roundtrip.getByLabel('Quota row 1')).toHaveValue('5');
  await expect(roundtrip.getByLabel('Quota row 2')).toHaveValue('20');
  await expect(roundtrip.getByLabel('Note row 1')).toHaveValue('line one\nline two');
  await expect(roundtrip.getByLabel('Note row 2')).toHaveValue('');
  await expect(roundtrip.getByLabel('Flag row 1')).toHaveValue('true');
  await expect(roundtrip.getByLabel('Change type Quota')).toHaveValue('money');
  await expect(roundtrip.getByLabel('Change type Flag')).toHaveValue('boolean');
  await expect(roundtrip.getByText('EUR')).toBeVisible();
  expect([...origins]).toEqual([new URL(baseURL!).origin]);
});

test('rejects duplicate keys and invalid mapped conversions before import', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const file = page.getByLabel('Import CSV');
  await file.setInputFiles({ name: 'duplicate.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,Quota\n001,1\n001,2\n') });
  await page.getByLabel('Type for Quota').selectOption('money');
  await page.getByRole('button', { name: 'Import mapped table' }).click();
  await expect(page.getByText(/Duplicate keys/)).toBeVisible();
  await file.setInputFiles({ name: 'invalid.csv', mimeType: 'text/csv', buffer: Buffer.from('ID,Quota\n001,invalid\n') });
  await page.getByLabel('Type for Quota').selectOption('money');
  await page.getByRole('button', { name: 'Import mapped table' }).click();
  await expect(page.getByText(/Expected a finite money/)).toBeVisible();
  await expect(page.getByLabel('ID row 1')).toHaveCount(0);
});

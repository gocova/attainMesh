import { expect, type Locator, type Page } from '@playwright/test';
export const cell = (grid: Locator, x: number, y: number) => grid.getByRole('gridcell').and(grid.locator(`[data-rgcol="${x}"][data-rgrow="${y}"]`));
export async function editCell(grid: Locator, x: number, y: number, text: string) {
  await cell(grid, x, y).dblclick(); const editor = grid.locator('revogr-edit :is(input, textarea)'); await editor.fill(text); await editor.press('Enter');
  await expect(editor).toHaveCount(0);
}
export async function pasteCells(page: Page, grid: Locator, x: number, y: number, text: string) {
  await cell(grid, x, y).click(); await page.evaluate(value => navigator.clipboard.writeText(value), text);
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+V`);
}
export const addColumnButton = (page: Page) => page.getByRole('group', { name: 'Table actions' }).getByRole('button', { name: 'Add column', exact: true });
export async function addBlankColumn(page: Page, name: string, type = 'text', currency?: string) {
  await addColumnButton(page).click();
  await page.getByRole('button', { name: 'Blank column' }).click();
  const form = page.getByRole('group', { name: 'Blank column' });
  await form.getByLabel('New column name').fill(name);
  await form.getByLabel('New column type').selectOption(type);
  if (currency) await form.getByLabel('New column currency').fill(currency);
  await form.getByRole('button', { name: 'Add column', exact: true }).click();
}
export async function selectOptionContaining(select: Locator, text: string) {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const option = select.locator('option').filter({ hasText: new RegExp("^([#][0-9]+ · )?" + escaped + "$") });
  const value = await option.getAttribute('value');
  if (value === null) throw new Error(`No option containing ${JSON.stringify(text)}.`);
  await select.selectOption(value);
}

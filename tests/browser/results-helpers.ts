import type { Page } from '@playwright/test';

export async function revealResultsPanel(page: Page) {
  // The workspace temporarily hides this panel. Restore its visibility only in tests that exercise it.
  await page.addStyleTag({ content: '.results.card { display: block; }' });
}

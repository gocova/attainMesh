import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { expect, test, type CDPSession } from '@playwright/test';
import { cell, selectOptionContaining } from './grid-helpers';

const runCommand = promisify(execFile);

async function sampleBrowserRss(session: CDPSession, signal: AbortSignal) {
  const samples = [];
  while (!signal.aborted) {
    const { processInfo } = await session.send('SystemInfo.getProcessInfo');
    const pids = processInfo.map(process => process.id).join(',');
    const { stdout } = await runCommand('ps', ['-o', 'rss=', '-p', pids]);
    samples.push(stdout.trim().split(/\s+/).reduce((total, kib) => total + Number(kib), 0));
    await delay(15);
  }
  return samples;
}

test('join inspector preview and dependent refresh timing with generated payload', async ({ page, browser }) => {
  test.setTimeout(90000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Load synthetic sample' }).click();
  await page.getByRole('button', { name: 'View table' }).click();
  await page.getByRole('region', { name: 'Table editor' }).getByRole('button', { name: 'Import CSV' }).click();
  await page.getByLabel('Choose CSV').setInputFiles({name:'notes.csv',mimeType:'text/csv',buffer:Buffer.from('ID,Note\n001,alpha\n001,beta\n')});
  await page.getByRole('button', { name: 'Import table' }).click();
  await page.getByRole('button', { name: 'Add column', exact: true }).click();
  await page.getByRole('button', { name: 'Generate column', exact: true }).click();
  const generator = page.getByRole('form', { name: 'Generate column settings' });
  await generator.getByLabel('Output column name').fill('Draw');
  await generator.getByLabel('Distribution', { exact: true }).selectOption('fixed');
  await generator.getByLabel('Value', { exact: true }).fill('3');
  await generator.getByRole('button', { name: 'Apply' }).click();
  await page.getByLabel('Active table').selectOption({label:'Sample sources'});
  await page.getByRole('button', {name:'Add join tables'}).click();
  const inspector=page.getByRole('complementary',{name:'Inspector'});
  await selectOptionContaining(inspector.getByRole('combobox',{name:'Table B',exact:true}), 'notes · Draw · Revision 2');
  await inspector.getByRole('combobox',{name:'Column A 1',exact:true}).selectOption({label:'Source ID'});
  await inspector.getByRole('combobox',{name:'Column B 1',exact:true}).selectOption({label:'ID'});
  await inspector.getByRole('checkbox',{name:'Note',exact:true}).check();
  await inspector.getByRole('checkbox',{name:'Draw',exact:true}).check();
  await inspector.getByRole('button',{name:'Apply',exact:true}).click();
  for (const key of ['Source ID', 'Quota']) {
    await page.getByRole('button',{name:'Add sort rows',exact:true}).click();
    await inspector.getByLabel('Sort key 1').selectOption({label:key});
    await inspector.getByRole('button',{name:'Apply',exact:true}).click();
  }
  const nodes=page.getByRole('region',{name:'Node editor'});
  const join=nodes.getByRole('button',{name:/Join Tables revision/});
  const dependent=nodes.getByRole('button',{name:/Edit: sort-rows revision/}).last();
  const samples=[];
  const session = process.env.JOIN_BENCH_RSS === '1' ? await browser.newBrowserCDPSession() : undefined;
  const sampling = new AbortController();
  const pendingRss = session && sampleBrowserRss(session, sampling.signal).then(values => ({ values }), error => ({ error }));
  try {
    for (let i = 0; i < 6; i++) {
      await join.click();
      await inspector.getByRole('button', { name: 'Edit settings' }).click();
      const checkbox = inspector.getByRole('checkbox', { name: 'Note', exact: true });
      const start = performance.now();
      if (i % 2 === 0) await checkbox.uncheck();
      else await checkbox.check();
      await expect(inspector.getByRole('region', { name: 'Join preview' }).getByRole('status')).toContainText('3 output rows');
      await inspector.getByRole('button', { name: 'Apply', exact: true }).click();
      await dependent.click();
      const grid = page.locator('revo-grid');
      await expect(grid.getByRole('columnheader', { name: 'Draw' })).toBeVisible();
      if (i % 2 === 1) await expect(cell(grid, 2, 1)).toHaveText('beta');
      else await expect(grid.getByRole('columnheader', { name: 'Note', exact: true })).toHaveCount(0);
      samples.push(performance.now() - start);
    }
  } finally {
    sampling.abort();
    const result = await pendingRss;
    await session?.detach();
    if (result && 'error' in result) throw result.error;
    if (result) {
      expect(result.values.length).toBeGreaterThan(1);
      console.log(JSON.stringify({ case: 'browser-join-rss', peakRssKiB: Math.max(...result.values), samples: result.values.length }));
    }
  }
  const warm=samples.slice(1).sort((a,b)=>a-b);
  await page.getByRole('button', { name: 'Preview world', exact: true }).click();
  const world = page.getByRole('region', { name: 'World table preview' });
  await expect(world.getByRole('status')).toContainText('Rows 1–3 of 3');
  const replayGrid = world.locator('revo-grid');
  await expect(replayGrid.getByRole('columnheader', { name: 'Draw', exact: true })).toBeVisible();
  await expect(cell(replayGrid, 3, 0)).toHaveText('3');
  await expect(cell(replayGrid, 3, 1)).toHaveText('3');
  await expect(cell(replayGrid, 3, 2)).toHaveText('');
  if (!session) console.log(JSON.stringify({ case: 'browser-join-preview-apply', coldMs: samples[0], medianMs: warm[2], minMs: warm[0], maxMs: warm[4], samples }));
});

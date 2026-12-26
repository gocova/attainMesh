import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: false });
const results = { browser: browser.version(), headed: true, viewport: [1280, 800], runs: [] };
try {
  const quick = await browser.newPage();
  results.coldEntryRequests = [];
  quick.on('request', request => results.coldEntryRequests.push(new URL(request.url()).pathname));
  await quick.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await quick.close();
  for (const size of ['normal', 'stress']) {
    for (const graph of ['solid', 'draw']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      const errors = [];
      const requests = new Set();
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => requests.add(new URL(request.url()).pathname));
      await page.goto(`http://127.0.0.1:4173/?graph=${graph}&size=${size}`, { waitUntil: 'networkidle' });
      const node = page.getByText('Source 0 · ratio', { exact: true });
      await node.waitFor();
      const rowCount = await page.locator('tbody tr').count();
      assert.equal(rowCount, size === 'stress' ? 1000 : 0);
      const cdp = await page.context().newCDPSession(page);
      const collect = async () => {
        await cdp.send('HeapProfiler.collectGarbage');
        return (await cdp.send('Runtime.getHeapUsage')).usedSize;
      };
      const samples = [];
      for (let run = 0; run < 6; run++) {
        const box = await node.boundingBox();
        assert.ok(box);
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        const direction = run % 2 === 0 ? 1 : -1;
        await page.mouse.move(x, y);
        await page.mouse.down();
        const frames = page.evaluate(() => new Promise(resolve => {
          const intervals = [];
          let last;
          function frame(now) {
            if (last !== undefined) intervals.push(now - last);
            last = now;
            if (intervals.length === 29) resolve(intervals);
            else requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        }));
        await page.mouse.move(x + 60 * direction, y + 30 * direction, { steps: 30 });
        await page.mouse.up();
        const after = await node.boundingBox();
        assert.ok(after && Math.abs(after.x - box.x) > 10, `${graph} ${size} drag did not move`);
        const intervals = await frames;
        if (run) samples.push({ intervals, retainedHeapBytes: await collect() });
      }
      const count = await page.locator(graph === 'solid' ? '.solid-flow__node' : '.drawflow-node').count();
      assert.equal(count, size === 'stress' ? 100 : 40);
      assert.deepEqual(errors, []);
      results.runs.push({ graph, size, count, rowCount, requests: [...requests], samples });
      await page.close();
    }
  }
} finally {
  await browser.close();
  writeFileSync('representative-with-table.json', JSON.stringify(results, null, 2) + '\n');
}
for (const run of results.runs) {
  const frames = run.samples.flatMap(s => s.intervals).sort((a, b) => a - b);
  const percent = p => frames[Math.ceil(frames.length * p) - 1].toFixed(2);
  console.log(run.graph, run.size, frames.length, [percent(.5), percent(.95), percent(.99), percent(1)], run.samples.map(s => s.retainedHeapBytes));
}

import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN });
const results = { browser: browser.version(), platform: process.platform, arch: process.arch, runs: [] };
for (const size of ['normal', 'stress']) {
  for (const graph of ['solid', 'draw']) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:4173/?graph=${graph}&size=${size}`, { waitUntil: 'networkidle' });
    const node = page.getByText('Source 0 · ratio', { exact: true });
    await node.waitFor();
    const count = await page.locator(graph === 'solid' ? '.solid-flow__node' : '.drawflow-node').count();
    const samples = [];
    for (let run = 0; run < 6; run++) {
      const box = await node.boundingBox();
      if (!box) throw new Error(`Missing node box: ${graph}/${size}`);
      await page.evaluate(() => { const run = { frames: [], active: true }; window.__sample = run; let last; function frame(now) { if (!run.active) return; if (last !== undefined) run.frames.push(now - last); last = now; requestAnimationFrame(frame); } requestAnimationFrame(frame); });
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      const direction = run % 2 === 0 ? 1 : -1;
      await page.mouse.move(box.x + box.width / 2 + 60 * direction, box.y + box.height / 2 + 30 * direction, { steps: 30 });
      await page.mouse.up();
      const after = await node.boundingBox();
      const measurement = await page.evaluate(() => { window.__sample.active = false; return { frames: window.__sample.frames, heap: performance.memory?.usedJSHeapSize ?? null }; });
      measurement.moved = !!after && Math.hypot(after.x - box.x, after.y - box.y) > 5;
      if (run) samples.push(measurement);
    }
    results.runs.push({ graph, size, nodeCount: count, errors, samples });
    await page.close();
  }
}
await browser.close();
writeFileSync('measurement-v3.json', JSON.stringify(results, null, 2) + '\n');
for (const r of results.runs) { const values = r.samples.flatMap(s => s.frames).sort((a,b) => a-b); const p = q => values[Math.floor((values.length - 1) * q)]; console.log(JSON.stringify({ graph: r.graph, size: r.size, nodeCount: r.nodeCount, errors: r.errors, moved: r.samples.map(s => s.moved), frames: values.length, p50: p(.5), p95: p(.95), p99: p(.99), max: values.at(-1), heaps: r.samples.map(s => s.heap) })); }

import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const dist = 'dist';
const manifest = JSON.parse(readFileSync(join(dist, '.vite/manifest.json'), 'utf8'));
const cold = new Set();
function visit(key) {
  const chunk = manifest[key];
  if (cold.has(chunk.file)) return;
  cold.add(chunk.file);
  for (const file of chunk.css ?? []) cold.add(file);
  for (const file of chunk.assets ?? []) cold.add(file);
  for (const imported of chunk.imports ?? []) visit(imported);
}
for (const [key, chunk] of Object.entries(manifest)) if (chunk.isEntry) visit(key);

const files = ['index.html', ...readdirSync(join(dist, 'assets'), { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => join(entry.parentPath, entry.name).slice(dist.length + 1))];
const rows = files.sort().map(file => {
  const data = readFileSync(join(dist, file));
  return { file, rawBytes: data.length, gzipBytes: gzipSync(data, { level: 9 }).length, cold: file === 'index.html' || cold.has(file) };
});
console.table(rows);
const js = rows.filter(row => row.file.endsWith('.js'));
const total = rows => rows.reduce((sum, row) => sum + row.gzipBytes, 0);
console.log(`Cold JS gzip: ${total(js.filter(row => row.cold))} bytes. All distinct JS gzip: ${total(js)} bytes.`);

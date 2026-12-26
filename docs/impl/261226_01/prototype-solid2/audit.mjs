import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const rows = [];
for (const [path, info] of Object.entries(lock.packages)) {
  if (!path.startsWith('node_modules/')) continue;
  const name = path.slice(path.lastIndexOf('node_modules/') + 13);
  let manifest;
  try { manifest = JSON.parse(readFileSync(`${path}/package.json`, 'utf8')); } catch { continue; }
  rows.push({ name, version: info.version, license: manifest.license ?? null, dev: !!info.dev, optional: !!info.optional });
}
rows.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync('licenses.json', JSON.stringify(rows, null, 2) + '\n');
console.log(JSON.stringify({ installed: rows.length, runtime: rows.filter(x => !x.dev).length, missingLicense: rows.filter(x => !x.license) }, null, 2));

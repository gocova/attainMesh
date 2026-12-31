import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(process.env.PREVIEW_BENCH_ROOT ?? fileURLToPath(new URL('..', import.meta.url)));
const caseName = process.env.PREVIEW_BENCH_CASE ?? 'P-primary';
const oracleIn = process.env.PREVIEW_BENCH_ORACLE_IN;
const oracleOut = process.env.PREVIEW_BENCH_ORACLE_OUT;
const requests = Number(process.env.PREVIEW_BENCH_REQUESTS ?? 8);
const worldCount = Number(process.env.PREVIEW_BENCH_WORLDS ?? 1000);
const gcMeasure = process.env.PREVIEW_BENCH_GC === '1';
const rowCount = Number(process.env.PREVIEW_BENCH_ROWS || 10000);

const load = path => import(pathToFileURL(resolve(root, path)).href);
const { seedTableGraph, commitTableCommand, getTableRevision, planProjectExecution, tableExecutionSources } = await load('src/model/table-graph.ts');
const { makeTablePreviewManifest } = await load('src/services/simulation-manifest.ts');
const { createSimulationHandler } = await load('src/services/simulation-handler.ts');
const { executePreviewTarget, prepareTablePreview } = await load('src/services/table-preview-execution.ts');
const { simulationLimits } = await load('src/services/simulation-protocol.ts');

const column = id => ({ kind: 'column', column: id });
const fixed = value => ({ kind: 'fixed', type: 'ratio', value });
const global = id => ({ kind: 'global', variable: id });
const binary = (operation, left, right) => ({ kind: 'binary', operation, left, right });
const calc = (id, expression) => ({
  kind: 'calculate-column', id, label: id, formula: { version: 1, expression },
});

let serial = 0;
const nextId = () => `preview-bench-${++serial}`;
const rows = Array.from({ length: rowCount }, (_, index) => ({
  key: `row-${index}`,
  cells: {
    key: `K${index}`,
    base: (index * 7) % 23 + 1,
    denom: index === 205 ? 0 : index % 5 + 1,
    flag: index % 3 === 0,
  },
}));
const table = {
  id: 'fixture', label: 'Fixture', keyColumn: 'key',
  columns: [
    { id: 'key', label: 'Key', type: 'text' },
    { id: 'base', label: 'Base', type: 'ratio' },
    { id: 'denom', label: 'Denominator', type: 'ratio' },
    { id: 'flag', label: 'Flag', type: 'boolean' },
  ],
  rows,
};
let draft = seedTableGraph({
  revision: 0, diagnostics: [],
  project: {
    id: 'preview-bench', label: 'Preview benchmark',
    tables: [table], programs: [], scenarios: [], policies: [], generators: [],
    variables: [{ id: 'share', name: 'share', type: 'percentage', value: 0.5 }],
  },
}, nextId);
const apply = command => {
  draft = commitTableCommand(draft, table.id, getTableRevision(draft, table.id).id, command, nextId);
};
if (caseName === 'P-formula-before') {
  apply(calc('rate', binary('add', column('base'), column('denom'))));
  apply({
    kind: 'generate-column', id: 'draw', label: 'Draw',
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } },
    bindings: [{ kind: 'column', path: [], field: 'center', column: 'rate' }],
  });
} else if (caseName === 'P-sort-filter') {
  apply({
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'uniform', parameters: { lower: 0.25, upper: 0.75 } },
  });
  apply(calc('tier', {
    kind: 'conditional',
    condition: binary('gte', column('base'), fixed(10)),
    then: fixed(2),
    else: { kind: 'conditional', condition: binary('lt', column('denom'), fixed(2)), then: fixed(1), else: fixed(0) },
  }));
  apply({ kind: 'sort-rows', keys: [{ column: 'tier', direction: 'descending' }, { column: 'base', direction: 'ascending' }] });
  apply({ kind: 'filter', column: 'tier', operator: 'gte', value: 1 });
  apply(calc('score', binary('add', binary('multiply', column('base'), global('share')), column('tier'))));
} else {
  apply({
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } },
  });
  apply(calc('score', binary('add', binary('multiply', column('base'), global('share')), column('denom'))));
}
const revision = getTableRevision(draft, table.id);
const manifest = makeTablePreviewManifest(draft, table.id, revision.id, worldCount, { makeJobId: () => `preview-bench-${caseName}` });

function context(world, page) {
  return { table: table.id, revision: revision.id, target: revision.nodeId, world, page };
}
function requestPage(handler, contextValue, requestId, withManifest = false) {
  const start = performance.now();
  const reply = Array.from(handler.handle(withManifest
    ? { kind: 'table-preview', manifest, context: contextValue, requestId }
    : { kind: 'table-preview', context: contextValue, requestId })).at(-1);
  const elapsedMs = performance.now() - start;
  assert.equal(reply.kind, 'table-preview', reply.message);
  return { page: reply.value, elapsedMs };
}

let memoryBefore;
let memoryAfter;
if (gcMeasure) {
  assert.equal(typeof globalThis.gc, 'function', 'run with node --expose-gc');
  globalThis.gc(); globalThis.gc();
  memoryBefore = process.memoryUsage();
}
const handler = createSimulationHandler();
const cold = requestPage(handler, context(0, 0), 1, true);
if (gcMeasure) {
  globalThis.gc(); globalThis.gc();
  memoryAfter = process.memoryUsage();
}
const warmReplies = [];
const sampleContexts = [];
const pageCount = Math.ceil(rowCount / 100);
for (let index = 0; index < requests; index++) {
  const world = index % 4 === 3 ? 0 : index + 1;
  const page = [0, 1, 2, 1, 0, 3, 0, 2][index % 8] % pageCount;
  sampleContexts.push({ world, page });
  warmReplies.push(requestPage(handler, context(world, page), index + 2));
}
const warmSamples = warmReplies.map(reply => reply.elapsedMs);
const validPages = cold.page.table.rows.length > 0;
if (!validPages) throw new Error('Preview page is empty.');

// Direct engine phases and charged draw backing for the requested page versus full-table execution.
const directCompiled = planProjectExecution(manifest.snapshot, {
  seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: ['world:0'] },
}, revision.nodeId);
const directSources = tableExecutionSources(directCompiled);
const planCompileStart = performance.now();
const prepared = prepareTablePreview(directCompiled.plan, directSources, revision.nodeId, simulationLimits);
const prepareMs = performance.now() - planCompileStart;
let pageEngineMs = null;
let pageDrawBytes = null;
let fullMs;
let fullDrawBytes;
if (prepared) {
  const pageStart = performance.now();
  const page = prepared.page('world:1', 100, 200);
  pageEngineMs = performance.now() - pageStart;
  const draw = page.worldColumns?.get('draw');
  pageDrawBytes = draw ? draw.values.byteLength + draw.validity.byteLength : 0;
  const fullStart = performance.now();
  const full = executePreviewTarget(directCompiled.plan, directSources, revision.nodeId, simulationLimits);
  fullMs = performance.now() - fullStart;
  const fullDraw = full.worldColumns?.get('draw');
  fullDrawBytes = fullDraw ? fullDraw.values.byteLength + fullDraw.validity.byteLength : 0;
} else {
  const fullStart = performance.now();
  const full = executePreviewTarget(directCompiled.plan, directSources, revision.nodeId, simulationLimits);
  fullMs = performance.now() - fullStart;
  const fullDraw = full.worldColumns?.get('draw');
  fullDrawBytes = fullDraw ? fullDraw.values.byteLength + fullDraw.validity.byteLength : 0;
}

// Oracle: page payloads that must match across baseline and candidate.
const oraclePages = [cold.page, ...warmReplies.map(reply => reply.page)];
const oracle = JSON.parse(JSON.stringify({ pages: oraclePages }));
if (oracleIn) {
  const { readFile } = await import('node:fs/promises');
  const expected = JSON.parse(await readFile(oracleIn, 'utf8'));
  assert.deepEqual(oracle, expected, 'candidate oracle must match frozen stage baseline');
} else if (oracleOut) {
  const { writeFile } = await import('node:fs/promises');
  await writeFile(oracleOut, JSON.stringify(oracle));
}
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Number(((sorted[Math.floor((sorted.length - 1) / 2)] + sorted[middle]) / 2).toFixed(4));
};
console.log(JSON.stringify({
  case: caseName, root, node: process.version, rows: rowCount, worlds: worldCount,
  coldMs: Number(cold.elapsedMs.toFixed(4)),
  warmMs: { median: median(warmSamples), min: Number(Math.min(...warmSamples).toFixed(4)), max: Number(Math.max(...warmSamples).toFixed(4)), samples: warmSamples.map(v => Number(v.toFixed(4))) },
  samples: sampleContexts,
  engine: {
    prepared: !!prepared, prepareMs: Number(prepareMs.toFixed(4)),
    pageMs: pageEngineMs === null ? null : Number(pageEngineMs.toFixed(4)),
    pageDrawBytes, fullMs: Number(fullMs.toFixed(4)), fullDrawBytes,
  },
  retained: memoryAfter && memoryBefore ? {
    heapDeltaBytes: memoryAfter.heapUsed - memoryBefore.heapUsed,
    arrayBufferDeltaBytes: memoryAfter.arrayBuffers - memoryBefore.arrayBuffers,
  } : null,
  oracleMatched: !!oracleIn,
}));

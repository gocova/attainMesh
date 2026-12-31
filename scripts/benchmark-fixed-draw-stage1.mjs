import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(process.env.FIXED_BENCH_ROOT ?? fileURLToPath(new URL('..', import.meta.url)));
const caseName = process.env.FIXED_BENCH_CASE ?? 'F-static-2000';
const oracleIn = process.env.FIXED_BENCH_ORACLE_IN;
const oracleOut = process.env.FIXED_BENCH_ORACLE_OUT;
const runs = Number(process.env.FIXED_BENCH_RUNS ?? 1);
assert.ok(['F-static-2000', 'F-static-10000', 'F-rowbound-2000', 'F-rowbound-10000', 'S-tiled-10000', 'S-normal-10000'].includes(caseName));
assert.ok(Number.isSafeInteger(runs) && runs > 0, 'FIXED_BENCH_RUNS must be a positive integer');

const load = path => import(pathToFileURL(resolve(root, path)).href);
const { parseCsv } = await load('src/model/table.ts');
const { seedTableGraph, commitTableCommand, getTableRevision, planProjectExecution, tableExecutionSources } = await load('src/model/table-graph.ts');
const { makeManifest, makeTablePreviewManifest } = await load('src/services/simulation-manifest.ts');
const { createSimulationHandler } = await load('src/services/simulation-handler.ts');
const { executeUnified } = await load('src/core/unified.ts');
const { columnOffset } = await load('src/core/columnar.ts');

const rows = caseName.includes('2000') ? 2000 : 10000;
const rowBound = caseName.startsWith('F-rowbound');
const stochastic = caseName.startsWith('S-');
const batchSize = caseName === 'S-normal-10000' ? 32 : 128;
const worldCount = 1537;

function csvFixture(count) {
  const lines = ['Key,Base,Offset'];
  for (let index = 0; index < count; index++) {
    const base = ((index * 37) % 193 - 96) / 16;
    const offset = index % 11 === 0 ? '' : String(((index * 17) % 53) / 10);
    lines.push(`R${String(index).padStart(5, '0')},${base},${offset}`);
  }
  const parsed = parseCsv(lines.join('\n'));
  return {
    id: 'fixture-source', label: 'Fixture source', keyColumn: 'key',
    columns: [
      { id: 'key', label: 'Key', type: 'text' },
      { id: 'base', label: 'Base', type: 'ratio' },
      { id: 'offset', label: 'Offset', type: 'ratio' },
    ],
    rows: parsed.rows.map(row => ({
      key: row[0].text,
      cells: {
        key: row[0].text,
        base: row[1].text === '' ? null : Number(row[1].text),
        offset: row[2].text === '' ? null : Number(row[2].text),
      },
    })),
  };
}

function program(tableId) {
  const port = (id, direction, type) => ({ id, label: id, direction, type });
  const node = (id, label, operation, ports, params, tableInput) => ({
    id, label, operation, references: [], ports,
    execution: { params: params ?? {}, ...(tableInput ? { tableInput } : {}) },
  });
  return {
    id: 'fixed-bench-program', kind: 'commercial',
    nodes: [
      node('project-draw', 'Project draw', 'table.column',
        [port('table', 'input', 'table'), port('out', 'output', 'ratio')], { column: 'draw' }, { port: 'table', table: tableId }),
      node('two', 'Two', 'constant', [port('out', 'output', 'ratio')], { constant: { value: 2, unit: 'ratio' } }),
      node('consumer', 'Consumer', 'multiply',
        [port('a', 'input', 'ratio'), port('b', 'input', 'ratio'), port('out', 'output', 'ratio')]),
    ],
    edges: [
      { id: 'project-consumer', from: { node: 'project-draw', port: 'out' }, to: { node: 'consumer', port: 'a' } },
      { id: 'two-consumer', from: { node: 'two', port: 'out' }, to: { node: 'consumer', port: 'b' } },
    ],
  };
}

let serial = 0;
const nextId = () => `fixed-bench-${++serial}`;
const source = csvFixture(rows);
let draft = seedTableGraph({
  revision: 0, diagnostics: [],
  project: {
    id: 'fixed-bench', label: 'Fixed draw benchmark', scenarios: [], policies: [], variables: [],
    generators: [], tables: [source], programs: [program(source.id)],
  },
}, nextId);
const tableId = source.id;
const apply = command => {
  draft = commitTableCommand(draft, tableId, getTableRevision(draft, tableId).id, command, nextId);
};
const formula = (id, label, expression) => ({
  kind: 'calculate-column', id, label, formula: { version: 1, expression },
});
apply(formula('pre', 'Pre', {
  kind: 'binary', operation: 'add',
  left: { kind: 'column', column: 'base' }, right: { kind: 'column', column: 'offset' },
}));
apply({
  kind: 'generate-column', id: 'draw', label: 'Draw',
  distribution: stochastic
    ? { kind: 'uniform', parameters: { lower: 0.25, upper: 1.75 } }
    : rowBound
      ? { kind: 'fixed', parameters: { value: 0 } }
      : { kind: 'fixed', parameters: { value: 3.25 } },
  bindings: rowBound ? [{ kind: 'column', path: [], field: 'value', column: 'base' }] : [],
});
apply(formula('post', 'Post', {
  kind: 'binary', operation: 'subtract',
  left: { kind: 'column', column: 'pre' }, right: { kind: 'column', column: 'base' },
}));
const revision = getTableRevision(draft, tableId);
const manifest = {
  ...makeManifest(draft, tableId, revision.id, worldCount, batchSize, { makeJobId: () => `fixed-bench-${caseName}` }),
  defaultNode: 'consumer',
};

function runHandler() {
  const handler = createSimulationHandler();
  const start = performance.now();
  const replies = Array.from(handler.handle({ kind: 'run', manifest }));
  const elapsedMs = performance.now() - start;
  const complete = replies.at(-1);
  assert.equal(complete.kind, 'complete', complete.message);
  const summary = Object.fromEntries(complete.lastWorld.map(item => [item.node, item]));
  return { elapsedMs, complete, summary };
}

function replayManifest(captured, target, world) {
  const replies = Array.from(createSimulationHandler().handle({ kind: 'replay', manifest: captured, world, target }));
  const reply = replies.at(-1);
  assert.equal(reply.kind, 'replay', reply.message);
  return reply.value;
}

function previewPage(world = 0, page = 0) {
  const previewManifest = makeTablePreviewManifest(draft, tableId, revision.id, worldCount, { makeJobId: () => `fixed-bench-preview-${caseName}` });
  const handler = createSimulationHandler();
  const replies = Array.from(handler.handle({
    kind: 'table-preview', manifest: previewManifest,
    context: { table: tableId, revision: revision.id, target: revision.nodeId, world, page }, requestId: 1,
  }));
  const reply = replies.at(-1);
  assert.equal(reply.kind, 'table-preview', reply.message);
  return reply.value;
}

function isolatedExecution(target) {
  const keys = Array.from({ length: worldCount }, (_, index) => `world:${index}`);
  const compiled = planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys },
  }, target);
  const sources = tableExecutionSources(compiled);
  const times = [];
  let storage;
  for (let trial = 0; trial < runs; trial++) {
    const start = performance.now();
    const result = executeUnified(compiled.plan, sources, { tableRows: 10000, columnBytes: 1024 * 1024 * 1024 });
    times.push(performance.now() - start);
    const failure = result.diagnostics.find(item => item.severity === 'error');
    assert.equal(failure, undefined, failure?.message);
    const projected = result.outputs.get('project-draw').column;
    const output = result.outputs.get(target).column;
    assert.deepEqual(output.schema.world?.keys, keys);
    assert.deepEqual(output.schema.entity?.keys, source.rows.map(row => row.key));
    const backing = new Set([projected.values.buffer, projected.validity.buffer, output.values.buffer, output.validity.buffer]);
    storage = {
      drawBytes: projected.values.buffer.byteLength + projected.validity.buffer.byteLength,
      drawAndOutputBytes: [...backing].reduce((total, buffer) => total + buffer.byteLength, 0),
      layout: output.layout ?? 'dense',
    };
    // Check every cell in the smaller fixed fixture outside the timed interval.
    if (trial === runs - 1 && rows === 2000 && !stochastic) {
      for (let world = 0; world < keys.length; world++) {
        for (let row = 0; row < rows; row++) {
          const fixed = rowBound ? source.rows[row].cells.base : 3.25;
          const expected = target === 'consumer' ? fixed * 2 : fixed;
          const offset = columnOffset(output, world, row);
          if (output.validity[offset] !== 1 || !Object.is(output.values[offset], expected)) {
            assert.fail(`${target} has an unexpected value or validity at world ${world}, row ${row}`);
          }
        }
      }
    }
  }
  return {
    elapsedMs: Number(times[0].toFixed(4)),
    warmRunMedianMs: times.length > 1 ? median(times.slice(1)) : null,
    ...storage,
  };
}

const measured = [];
let cold;
for (let trial = 0; trial < runs; trial++) {
  const run = runHandler();
  if (trial === 0) cold = run;
  else measured.push(run.elapsedMs);
}
const run = cold;
const boundaries = [0, 31, 32, 127, 128, 1535, 1536];
const replay = Object.fromEntries(boundaries.map(world => [world, {
  consumer: replayManifest(manifest, 'consumer', world),
  projection: replayManifest(manifest, 'project-draw', world),
}]));
assert.deepEqual(run.summary.consumer, replay[worldCount - 1].consumer);
const cloned = structuredClone(manifest);
assert.deepEqual(replay[128].consumer, replayManifest(cloned, 'consumer', 128));
assert.deepEqual(replay[128].projection, replayManifest(cloned, 'project-draw', 128));
const page = previewPage(0, 0);
const oracle = JSON.parse(JSON.stringify({
  lastWorld: run.complete.lastWorld,
  replay,
  pageRows: page.totalRows,
  pageHead: page.table.rows.slice(0, 3),
  pageTail: page.table.rows.slice(-3),
}));
if (oracleIn) {
  const expected = JSON.parse(await (await import('node:fs/promises')).readFile(oracleIn, 'utf8'));
  assert.deepEqual(oracle, expected, 'candidate oracle must match frozen baseline');
} else if (oracleOut) {
  const { writeFile } = await import('node:fs/promises');
  await writeFile(oracleOut, JSON.stringify(oracle));
}
const isolated = process.env.FIXED_BENCH_ISOLATE === '1' ? isolatedExecution('project-draw') : undefined;
const dense = process.env.FIXED_BENCH_DENSE === '1' ? isolatedExecution('consumer') : undefined;
console.log(JSON.stringify({
  case: caseName, root, node: process.version, rows, worlds: worldCount, batchSize,
  rowBound, stochastic,
  elapsedMs: Number(run.elapsedMs.toFixed(4)),
  warmRunMediansMs: measured.length ? median(measured) : null,
  workerElapsedMs: run.complete.elapsed,
  peakBytes: run.complete.peakBytes,
  summaries: Object.fromEntries(Object.entries(run.summary).map(([id, value]) => [id, { rows: value.rows, sample: value.values?.slice(0, 5) }])),
  isolated, dense,
  preview: { rows: page.totalRows, pageRows: page.table.rows.length, sample: page.table.rows.slice(0, 2).map(row => row.cells) },
  replayWorlds: boundaries,
  oracleMatched: !!oracleIn,
}));

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return Number(sorted[Math.floor(sorted.length / 2)].toFixed(4));
}

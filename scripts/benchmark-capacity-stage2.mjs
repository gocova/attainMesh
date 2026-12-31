import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(process.env.CAPACITY_BENCH_ROOT ?? fileURLToPath(new URL('..', import.meta.url)));
const caseName = process.env.CAPACITY_BENCH_CASE ?? 'S-tiled-10000';
assert.ok(['S-tiled-10000', 'S-normal-10000', 'S-untiled-10000', 'S-tiled-2000'].includes(caseName),
  `Unknown benchmark case: ${caseName}`);
const oracleIn = process.env.CAPACITY_BENCH_ORACLE_IN;
const oracleOut = process.env.CAPACITY_BENCH_ORACLE_OUT;
const runs = Number(process.env.CAPACITY_BENCH_RUNS ?? 1);
assert.ok(Number.isSafeInteger(runs) && runs > 0, 'CAPACITY_BENCH_RUNS must be a positive integer');
const batchClear = process.env.CAPACITY_BENCH_BATCH_CLEAR === '1';
const traceAllocations = process.env.CAPACITY_BENCH_TRACE === '1';
const untiled = caseName.includes('untiled');
const rows = caseName.includes('2000') ? 2000 : 10000;
const batchSize = caseName.includes('-normal') ? 32 : 128;
const worldCount = 1537;

const load = path => import(pathToFileURL(resolve(root, path)).href);
const { parseCsv } = await load('src/model/table.ts');
const { seedTableGraph, commitTableCommand, getTableRevision, planProjectExecution, tableExecutionSources } = await load('src/model/table-graph.ts');
const { makeManifest } = await load('src/services/simulation-manifest.ts');
const { createSimulationHandler } = await load('src/services/simulation-handler.ts');
const { prepareTiledSimulation, summarizeOutput } = await load('src/services/tiled-simulation.ts');
const { createUnifiedBatchExecutor } = await load('src/core/unified.ts');
const { simulationLimits } = await load('src/services/simulation-protocol.ts');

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
const nextId = () => `capacity-bench-${++serial}`;
const source = csvFixture(rows);
let draft = seedTableGraph({
  revision: 0, diagnostics: [],
  project: {
    id: 'capacity-bench', label: 'Capacity benchmark', scenarios: [], policies: [], variables: [],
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
  distribution: { kind: 'uniform', parameters: { lower: 0.25, upper: 1.75 } },
  bindings: [],
});
apply(formula('post', 'Post', {
  kind: 'binary', operation: 'subtract',
  left: { kind: 'column', column: 'pre' }, right: { kind: 'column', column: 'base' },
}));
const revision = getTableRevision(draft, tableId);
const manifest = {
  ...makeManifest(draft, tableId, revision.id, worldCount, batchSize, { makeJobId: () => `capacity-bench-${caseName}` }),
  defaultNode: 'consumer',
};

// Observe actual backing identity on either revision without editing its production sources.
let trace;
if (traceAllocations) {
  const { BatchBuffers } = await load('src/core/batch-buffers.ts');
  const { allocate, rowIndices, discard, reserve, clearIdle } = BatchBuffers.prototype;
  function record(kind, view, shape) {
    const isNew = !trace.backings.has(view.buffer);
    if (isNew) {
      trace.backings.add(view.buffer);
      trace.backingAllocations++;
      trace.backingBytes += view.buffer.byteLength;
    }
    if (!trace.views.has(view)) {
      trace.views.add(view);
      trace.typedArrayViews++;
    }
    const key = `${kind}:${view.length}>${view.buffer.byteLength / view.BYTES_PER_ELEMENT}:${shape}:${isNew ? 'miss' : 'reuse'}`;
    trace.shapes[key] = (trace.shapes[key] ?? 0) + 1;
  }
  BatchBuffers.prototype.allocate = function (schema, layout, stride) {
    const pair = allocate.call(this, schema, layout, stride);
    const shape = `${schema.entity?.keys.length ?? 1} rows:${schema.world?.keys.length ?? 'invariant'} worlds`;
    record('values', pair.values, shape);
    record('validity', pair.validity, shape);
    return pair;
  };
  BatchBuffers.prototype.rowIndices = function (length) {
    const indices = rowIndices.call(this, length);
    record('indices', indices, 'row mapping');
    return indices;
  };
  if (discard) {
    // The exact-length baseline discards pairs on budget pressure, width changes, or its two-pair idle limit.
    let reason = 'idle-limit';
    BatchBuffers.prototype.reserve = function (bytes) {
      reason = 'pressure';
      try { return reserve.call(this, bytes); }
      finally { reason = 'idle-limit'; }
    };
    BatchBuffers.prototype.clearIdle = function () {
      const previous = reason;
      if (reason !== 'pressure') reason = 'batch-width';
      try { return clearIdle.call(this); }
      finally { reason = previous; }
    };
    BatchBuffers.prototype.discard = function (pair) {
      trace.discards[reason] = (trace.discards[reason] ?? 0) + 2;
      return discard.call(this, pair);
    };
  }
}

function runMeasured() {
  if (traceAllocations) trace = {
    backings: new WeakSet(), views: new WeakSet(), backingAllocations: 0, backingBytes: 0, typedArrayViews: 0,
    shapes: {}, discards: {},
  };
  const start = performance.now();
  const keys = Array.from({ length: Math.min(manifest.count, manifest.batchSize) },
    (_, index) => `world:${index}`);
  const compiled = planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys },
  });
  const sources = tableExecutionSources(compiled);
  const ordered = compiled.plan.nodes.map(node => node.id);
  const summaryOrder = (ordered.includes(manifest.defaultNode)
    ? [manifest.defaultNode, ...ordered.filter(id => id !== manifest.defaultNode)]
    : ordered).slice(0, simulationLimits.cachedNodes);
  const wanted = new Set(summaryOrder);
  const tiled = untiled ? undefined : prepareTiledSimulation(compiled.plan, sources, keys, wanted);
  assert.equal(!!tiled, caseName.startsWith('S-tiled-'), 'workload must use its declared path');
  const executor = tiled ? undefined : createUnifiedBatchExecutor(compiled.plan, sources, simulationLimits);
  const lastWorld = tiled?.summaries ?? new Map();
  let peakBytes = 0;
  for (let offset = 0; offset < manifest.count; offset += manifest.batchSize) {
    const count = Math.min(manifest.batchSize, manifest.count - offset);
    if (offset) {
      if (batchClear && count !== keys.length) (tiled ?? executor)?.clearIdle();
      keys.length = count;
      for (let index = 0; index < count; index++) keys[index] = `world:${offset + index}`;
    }
    const finalBatch = offset + count === manifest.count;
    if (tiled) {
      peakBytes = tiled.execute(finalBatch ? count - 1 : undefined);
    } else {
      const result = executor.execute(offset === 0 || finalBatch ? (node, output, invariant) => {
        if (wanted.has(node) && (finalBatch || invariant)) lastWorld.set(node, summarizeOutput(node, output, count - 1));
      } : undefined);
      const failure = result.diagnostics.find(item => item.severity === 'error');
      if (failure) throw new Error(failure.message);
      peakBytes = result.peakBytes;
    }
  }
  const elapsedMs = performance.now() - start;
  const stats = (tiled ?? executor).stats?.() ?? null;
  const allocationTrace = trace && {
    backingAllocations: trace.backingAllocations, backingBytes: trace.backingBytes,
    typedArrayViews: trace.typedArrayViews, shapes: trace.shapes, discardReasons: trace.discards,
  };
  if (trace && stats) {
    assert.equal(stats.backingBytes, trace.backingBytes);
    assert.equal(stats.backingAllocations, trace.backingAllocations);
    assert.equal(stats.typedArrayViews, trace.typedArrayViews);
  }
  return {
    elapsedMs,
    peakBytes,
    stats, allocationTrace,
    lastWorld: summaryOrder.map(id => lastWorld.get(id)),
  };
}

function replayWorld(target, world) {
  const replies = Array.from(createSimulationHandler().handle({ kind: 'replay', manifest, world, target }));
  const reply = replies.at(-1);
  assert.equal(reply.kind, 'replay', reply.message);
  return reply.value;
}

function runHandler() {
  const handler = createSimulationHandler();
  let reply;
  for (const message of handler.handle({ kind: 'run', manifest })) reply = message;
  assert.equal(reply?.kind, 'complete', reply?.message);
  return { elapsedMs: reply.elapsed, peakBytes: reply.peakBytes, lastWorld: reply.lastWorld };
}

// The untiled control and diagnostic trace need an explicit executor loop. Time the actual handler otherwise.
const executorLoop = untiled || traceAllocations;
const measured = [];
let cold;
for (let trial = 0; trial < runs; trial++) {
  const result = executorLoop ? runMeasured() : runHandler();
  if (trial === 0) cold = result;
  else measured.push(result.elapsedMs);
}
const boundaries = [0, 31, 32, 127, 128, 1535, 1536];
const replay = Object.fromEntries(boundaries.map(world => [world, {
  consumer: replayWorld('consumer', world),
  projection: replayWorld('project-draw', world),
}]));
assert.deepEqual(cold.lastWorld.find(item => item.node === 'consumer'), replay[worldCount - 1].consumer);
const oracle = JSON.parse(JSON.stringify({
  lastWorld: cold.lastWorld,
  replay,
}, (_, value) => Object.is(value, -0) ? '-0' : value));
if (oracleIn) {
  const { readFile } = await import('node:fs/promises');
  const expected = JSON.parse(await readFile(oracleIn, 'utf8'));
  assert.deepEqual(oracle, expected, 'candidate oracle must match frozen baseline');
} else if (oracleOut) {
  const { writeFile } = await import('node:fs/promises');
  await writeFile(oracleOut, JSON.stringify(oracle));
}
const med = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return Number(value.toFixed(4));
};
console.log(JSON.stringify({
  case: caseName, root, node: process.version, rows, worlds: worldCount, batchSize,
  scope: executorLoop ? 'executor loop' : 'worker handler in Node',
  untiled, batchClear, elapsedMs: Number(cold.elapsedMs.toFixed(4)),
  warmRunMedianMs: measured.length ? med(measured) : null,
  peakBytes: cold.peakBytes,
  stats: cold.stats,
  allocationTrace: cold.allocationTrace,
  lastWorld: cold.lastWorld.map(item => ({ node: item.node, kind: item.kind, rows: item.rows, sample: item.values?.slice(0, 3) })),
  replayWorlds: boundaries,
  oracleMatched: !!oracleIn,
}));

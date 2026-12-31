import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { access, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as arenaModule from './allocator-experiments/planned-arena.ts';
import { createPlannedWorker as createAllocatorExperiment } from './allocator-experiments/planned-worker.ts';

const root = resolve(process.env.ARENA_BENCH_ROOT ?? fileURLToPath(new URL('..', import.meta.url)));
const caseName = process.env.ARENA_BENCH_CASE ?? 'A-primary';
const variant = process.env.ARENA_BENCH_VARIANT ?? 'handler';
const oracleIn = process.env.ARENA_BENCH_ORACLE_IN;
const oracleOut = process.env.ARENA_BENCH_ORACLE_OUT;
const traceOut = process.env.ARENA_BENCH_TRACE_OUT;
const rows = Number(process.env.ARENA_BENCH_ROWS ?? 64);
const worldCount = Number(process.env.ARENA_BENCH_WORLDS ?? 1537);
const batchSize = Number(process.env.ARENA_BENCH_BATCH ?? 768);
const runs = Number(process.env.ARENA_BENCH_RUNS ?? 7);
assert.ok(['A-primary', 'A-dense', 'A-dynamic', 'A-mixed', 'A-budget', 'A-trace'].includes(caseName),
  `Unknown benchmark case: ${caseName}`);
assert.ok(Number.isSafeInteger(runs) && runs > 0);

const load = path => import(pathToFileURL(resolve(root, path)).href);
const { createSimulationHandler } = await load('src/services/simulation-handler.ts');
const { makeManifest } = await load('src/services/simulation-manifest.ts');
const { seedTableGraph, commitTableCommand, getTableRevision, planProjectExecution, tableExecutionSources } = await load('src/model/table-graph.ts');
const { executeUnified, schemaForTable } = await load('src/core/unified.ts');
const { readColumnValue } = await load('src/core/columnar.ts');
const { simulationLimits } = await load('src/services/simulation-protocol.ts');
const plannedPath = 'src/core/planned-worker.ts';
const hasPlanner = await access(resolve(root, plannedPath)).then(() => true, error => {
  if (error.code === 'ENOENT') return false;
  throw error;
});
const plannedModule = hasPlanner ? await load(plannedPath) : undefined;

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const summarize = values => ({
  median: Number(median(values).toFixed(4)),
  min: Number(Math.min(...values).toFixed(4)),
  max: Number(Math.max(...values).toFixed(4)),
  samples: values.map(value => Number(value.toFixed(4))),
});
function report(value) {
  console.log(JSON.stringify({
    command: 'scripts/benchmark-planned-arena-stage4.mjs', node: process.version,
    root, case: caseName, variant, rows, worlds: worldCount, batchSize, ...value,
  }));
}

function fixtureTable(rowCount) {
  return {
    id: 'source', label: 'Source', keyColumn: 'id',
    columns: [
      { id: 'id', label: 'ID', type: 'text' },
      { id: 'base', label: 'Base', type: 'ratio' },
      { id: 'factor', label: 'Factor', type: 'ratio' },
      { id: 'denom', label: 'Denominator', type: 'ratio' },
    ],
    rows: Array.from({ length: rowCount }, (_, index) => ({
      key: `row-${index}`,
      cells: {
        id: `R${index}`,
        base: index === 2 ? null : (index * 7) % 23 + 1,
        factor: index % 5 === 0 ? null : (index % 7) / 10,
        denom: index % 4 === 0 ? 0 : index % 3 + 1,
      },
    })),
  };
}

function fixtureAProject({ dynamic = false } = {}) {
  let serial = 0;
  const nextId = () => `fixture-a-bench-${++serial}`;
  const table = fixtureTable(rows);
  let draft = seedTableGraph({
    revision: 0, diagnostics: [],
    project: {
      id: 'fixture-a-bench', label: 'Fixture A benchmark', tables: [table], programs: [],
      scenarios: [], policies: [], variables: [], generators: [],
    },
  }, nextId);
  const tableId = table.id;
  const apply = command => {
    draft = commitTableCommand(draft, tableId, getTableRevision(draft, tableId).id, command, nextId);
  };
  apply({ kind: 'generate-column', id: 'fixed', label: 'Fixed', bindings: [], distribution: { kind: 'fixed', parameters: { value: 2 } } });
  apply({ kind: 'generate-column', id: 'stoch', label: 'Stoch', bindings: [], distribution: { kind: 'uniform', parameters: { lower: 0.25, upper: 0.75 } } });
  if (dynamic) apply({ kind: 'filter', column: 'base', operator: 'gte', value: 0 });

  const port = (id, direction, type) => ({ id, label: id, direction, type });
  const program = { id: 'model', kind: 'commercial', nodes: [], edges: [] };
  const op = (id, operation, inputs, params, tableInput) => {
    program.nodes.push({
      id, label: id, operation, references: [], execution: { params, ...(tableInput ? { tableInput } : {}) },
      ports: [
        ...(tableInput ? [port('table', 'input', 'table')] : inputs.map((_, index) => port(`in${index}`, 'input', 'ratio'))),
        port('out', 'output', 'ratio'),
      ],
    });
    inputs.forEach((from, index) => program.edges.push({
      id: `${id}-${index}`, from: { node: from, port: 'out' }, to: { node: id, port: `in${index}` },
    }));
    return id;
  };
  const bind = { table: tableId, port: 'table' };
  const base = op('base', 'table.column', [], { column: 'base' }, bind);
  const factor = op('factor', 'table.column', [], { column: 'factor' }, bind);
  const fixed = op('fixed', 'table.column', [], { column: 'fixed' }, bind);
  const stoch = op('stoch', 'table.column', [], { column: 'stoch' }, bind);
  const denom = op('denom', 'table.column', [], { column: 'denom' }, bind);
  const pre = op('pre', 'add', [base, factor], {});
  const shared = op('shared', 'multiply', [fixed, pre], {});
  const fan = op('fan', 'add', [shared, stoch], {});
  const ratio = op('ratio', 'divide', [fan, denom], {});
  const summary = op('summary', 'add', [ratio, pre], {});
  draft = { ...draft, project: { ...draft.project, programs: [program] } };
  const revision = getTableRevision(draft, tableId);
  const manifest = {
    ...makeManifest(draft, tableId, revision.id, worldCount, batchSize, { makeJobId: () => `fixture-a-${caseName}` }),
    defaultNode: summary,
  };
  return { draft, tableId, revision, manifest, summary, targets: { base, factor, fixed, stoch, pre, shared, fan, ratio, summary } };
}

function runHandler(manifest, handler = createSimulationHandler()) {
  const start = performance.now();
  const replies = Array.from(handler.handle({ kind: 'run', manifest }));
  const wallMs = performance.now() - start;
  const complete = replies.at(-1);
  assert.equal(complete.kind, 'complete', JSON.stringify(complete));
  return { complete, wallMs };
}

function replayBoundaries(manifest, target) {
  const boundaries = new Set([
    0, 31, 32, 127, 128, 511, 512,
    manifest.batchSize - 1, manifest.batchSize, 2 * manifest.batchSize - 1, 2 * manifest.batchSize,
    worldCount - 1,
  ].filter(world => world >= 0 && world < worldCount));
  const replays = {};
  for (const world of boundaries) {
    const reply = Array.from(createSimulationHandler().handle({
      kind: 'replay', manifest, world, target,
    })).at(-1);
    assert.equal(reply.kind, 'replay', JSON.stringify(reply));
    replays[world] = reply.value;
  }
  return replays;
}

let oracleExpected;
if (oracleIn) oracleExpected = JSON.parse(await readFile(oracleIn, 'utf8'));
// JSON would otherwise serialize both zero signs identically.
const encodeOracle = value => JSON.stringify(value, (_, item) => Object.is(item, -0) ? '-0' : item);
function checkOracle(actual, label) {
  if (oracleExpected) assert.deepEqual(JSON.parse(encodeOracle(actual)), oracleExpected, `${label} oracle must match the frozen baseline`);
}

function compileFixture(manifest) {
  const keys = Array.from({ length: Math.min(manifest.count, manifest.batchSize) }, (_, index) => `world:${index}`);
  const compiled = planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys },
  });
  if (compiled.plan.diagnostics.some(item => item.severity === 'error')) {
    throw new Error(compiled.plan.diagnostics.map(item => item.message).join(' '));
  }
  return { compiled, initialKeys: keys };
}

function executeWorker(worker, manifest, keys) {
  let peak = 0;
  for (let offset = 0; offset < manifest.count; offset += manifest.batchSize) {
    const count = Math.min(manifest.batchSize, manifest.count - offset);
    keys.length = count;
    for (let index = 0; index < count; index++) keys[index] = `world:${offset + index}`;
    const finalBatch = offset + count === manifest.count;
    peak = worker.execute(finalBatch ? count - 1 : undefined);
  }
  return peak;
}

function checkDenseOutputs(outputs, manifest) {
  const keys = Array.from({ length: manifest.batchSize }, (_, index) => `world:${index}`);
  const compiled = planProjectExecution(manifest.snapshot, { seed: manifest.seed, worlds: { id: 'simulation-worlds', keys } });
  const sources = tableExecutionSources(compiled);
  for (let offset = 0; offset < manifest.count; offset += manifest.batchSize) {
    keys.length = Math.min(manifest.batchSize, manifest.count - offset);
    for (let world = 0; world < keys.length; world++) keys[world] = `world:${offset + world}`;
    const result = executeUnified(compiled.plan, sources, simulationLimits);
    assert.deepEqual(result.diagnostics, []);
    for (const [id, output] of outputs) {
      const column = result.outputs.get(id).column;
      for (let world = 0; world < keys.length; world++) {
        for (let row = 0; row < rows; row++) {
          const index = (offset + world) * rows + row;
          const expected = readColumnValue(column, world, row);
          assert.equal(output.validity[index], expected === null ? 0 : 1);
          if (expected !== null) assert.ok(Object.is(output.values[index], expected), `${id}, ${keys[world]}, row ${row}`);
        }
      }
    }
  }
}

if (caseName === 'A-trace') {
  // Capture the accepted pool's allocation trace with a benchmark-only prototype probe.
  const { BatchBuffers } = await load('src/core/batch-buffers.ts');
  const original = {
    allocate: BatchBuffers.prototype.allocate,
    rowIndices: BatchBuffers.prototype.rowIndices,
    retain: BatchBuffers.prototype.retain,
    release: BatchBuffers.prototype.release,
  };
  const events = [];
  const buffersById = new Map();
  const viewToRequest = new Map();
  let requestId = 0;
  const recordBuffer = view => {
    if (buffersById.has(view.buffer)) return buffersById.get(view.buffer);
    const entry = { id: buffersById.size + 1, bytes: view.buffer.byteLength };
    buffersById.set(view.buffer, entry);
    return entry;
  };
  BatchBuffers.prototype.allocate = function (schema, layout, stride) {
    const requestedRows = schema.entity?.keys.length ?? 1;
    const requestedWorlds = schema.world?.keys.length ?? 1;
    const result = original.allocate.call(this, schema, layout, stride);
    const request = {
      id: ++requestId, kind: layout ?? 'dense', elements: result.values.length,
      valuesBytes: result.values.length * 8, validityBytes: result.validity.length,
      rows: requestedRows, worlds: requestedWorlds,
      alignment: { values: 8, validity: 1 },
      backing: [recordBuffer(result.values), recordBuffer(result.validity)],
    };
    viewToRequest.set(result.values, request);
    viewToRequest.set(result.validity, request);
    events.push({ type: 'allocate', ...request });
    return result;
  };
  BatchBuffers.prototype.rowIndices = function (length) {
    const result = original.rowIndices.call(this, length);
    const request = {
      id: ++requestId, kind: 'indices', elements: result.length, valuesBytes: result.length * 4,
      validityBytes: 0, rows: length, worlds: 1, alignment: { values: 4 },
      backing: [recordBuffer(result)],
    };
    viewToRequest.set(result, request);
    events.push({ type: 'allocate', ...request });
    return result;
  };
  BatchBuffers.prototype.retain = function (columns, pending) {
    const list = [...columns];
    const ids = [];
    for (const column of list) {
      for (const view of [column.values, column.validity, ...(column.rows ? [column.rows.indices] : [])]) {
        const request = viewToRequest.get(view);
        if (request) ids.push(request.id);
      }
    }
    const result = original.retain.call(this, list, pending);
    events.push({ type: 'retain', requests: [...new Set(ids)] });
    return result;
  };
  BatchBuffers.prototype.release = function (columns) {
    const list = [...columns];
    const ids = [];
    for (const column of list) {
      for (const view of [column.values, column.validity, ...(column.rows ? [column.rows.indices] : [])]) {
        const request = viewToRequest.get(view);
        if (request) ids.push(request.id);
      }
    }
    const result = original.release.call(this, list);
    events.push({ type: 'release', requests: [...new Set(ids)] });
    return result;
  };
  const fixture = fixtureAProject({ dynamic: false });
  const run = runHandler(fixture.manifest);
  const requestHistogram = {};
  for (const event of events) {
    if (event.type !== 'allocate') continue;
    const key = `${event.kind}:${event.elements}`;
    requestHistogram[key] = (requestHistogram[key] ?? 0) + 1;
  }
  const trace = {
    events: events.length,
    allocates: events.filter(event => event.type === 'allocate').length,
    retains: events.filter(event => event.type === 'retain').length,
    releases: events.filter(event => event.type === 'release').length,
    backingBuffers: buffersById.size,
    backingBytes: [...buffersById.values()].reduce((sum, item) => sum + item.bytes, 0),
    requestHistogram,
    allocationEvents: events,
    complete: { peakBytes: run.complete.peakBytes, lastWorld: run.complete.lastWorld },
  };
  if (traceOut) await writeFile(traceOut, JSON.stringify(trace));
  report({
    trace: {
      events: trace.events, allocates: trace.allocates, retains: trace.retains, releases: trace.releases,
      backingBuffers: trace.backingBuffers, backingBytes: trace.backingBytes,
      requestHistogram: trace.requestHistogram,
    },
    peakBytes: run.complete.peakBytes,
  });
  process.exit(0);
}

if (caseName === 'A-mixed') {
  const schema = length => ({
    type: 'number', storage: 'float64', unit: 'ratio', nullable: false,
    entity: { id: 'entity', keys: Array.from({ length }, (_, index) => `r${index}`) },
    world: { id: 'worlds', keys: ['w0'] },
  });
  const specs = [
    { id: 'invariant:values', kind: 'values', capacity: 64, first: 0, last: 10, alignment: 8 },
    { id: 'invariant:validity', kind: 'validity', capacity: 64, first: 0, last: 10, alignment: 1 },
    { id: 'early:values', kind: 'values', capacity: rows, first: 0, last: 2, alignment: 8 },
    { id: 'middle:values', kind: 'values', capacity: rows, first: 4, last: 6, alignment: 8 },
    { id: 'late:values', kind: 'values', capacity: rows, first: 8, last: 10, alignment: 8 },
  ];
  const measure = (ArenaClass, label) => {
    const samples = [];
    let finalStats;
    for (let trial = 0; trial < runs; trial++) {
      const start = performance.now();
      const arena = new ArenaClass(256 * 1024, specs);
      const early = arena.acquireSlot('early:values', rows);
      early.fill(1);
      arena.releaseSlot('early:values');
      const middle = arena.acquireSlot('middle:values', rows);
      middle.fill(2);
      arena.releaseSlot('middle:values');
      // Runtime-sized requests represent dynamic layout requests that cannot be planned.
      const allocations = [];
      for (const length of [32, 64, 96, 128]) {
        const buffers = arena.allocate(schema(length));
        buffers.values.fill(length);
        buffers.validity.fill(1);
        const column = { schema: schema(length), values: buffers.values, validity: buffers.validity, ownership: 'produced' };
        arena.retain([column]);
        allocations.push(column);
      }
      for (const column of allocations) arena.release([column]);
      const late = arena.acquireSlot('late:values', rows);
      late.fill(3);
      arena.releaseSlot('late:values');
      const elapsed = performance.now() - start;
      samples.push(elapsed);
      finalStats = arena.stats();
    }
    report({
      variant: label,
      elapsed: summarize(samples),
      stats: {
        arenaBytes: finalStats.arenaBytes,
        peakBytes: finalStats.peakBytes,
        backingAllocations: finalStats.backingAllocations,
        backingBytes: finalStats.backingBytes,
        slabAllocations: finalStats.slabAllocations,
        slabsRetained: finalStats.slabsRetained,
        plannedFallbackRequests: finalStats.plannedFallbackRequests,
        plannedFallbackBytes: finalStats.plannedFallbackBytes,
        idleBytes: finalStats.idleBytes,
        cumulativeRequestedBytes: finalStats.cumulativeRequestedBytes,
        cumulativeRoundingWasteBytes: finalStats.cumulativeRoundingWasteBytes,
        alignmentWasteBytes: finalStats.alignmentWasteBytes,
        utilizations: finalStats.utilizations,
      },
    });
  };
  const { PlannedArena, HybridPlannedArena } = arenaModule;
  measure(variant === 'hybrid' ? HybridPlannedArena : PlannedArena, variant === 'hybrid' ? 'hybrid' : 'arena');
  process.exit(0);
}

if (caseName === 'A-budget') {
  const { PlannedArena, HybridPlannedArena, RuntimeSlabAllocator } = arenaModule;
  const schema = length => ({
    type: 'number', storage: 'float64', unit: 'ratio', nullable: false,
    entity: { id: 'entity', keys: Array.from({ length }, (_, index) => `r${index}`) },
  });
  const slab = new RuntimeSlabAllocator(5760);
  const first = slab.allocate(schema(10));
  const firstColumn = { schema: schema(10), values: first.values, validity: first.validity, ownership: 'produced' };
  slab.retain([firstColumn]);
  slab.release([firstColumn]);
  const second = slab.allocate(schema(5));
  const pressure = slab.stats();
  let rejected;
  try {
    new PlannedArena(100, [{ id: 'over', kind: 'values', capacity: 20, first: 0, last: 0 }]);
  } catch (cause) {
    rejected = cause instanceof Error ? cause.message : String(cause);
  }
  const hybrid = new HybridPlannedArena(20_000, [
    { id: 'planned:values', kind: 'values', capacity: 8, first: 0, last: 2, alignment: 8 },
  ]);
  const planned = hybrid.acquireSlot('planned:values', 8);
  planned.fill(5);
  const runtime = hybrid.allocate(schema(8));
  runtime.values.fill(6);
  runtime.validity.fill(1);
  const runtimeColumn = { schema: schema(8), values: runtime.values, validity: runtime.validity, ownership: 'produced' };
  hybrid.retain([runtimeColumn]);
  const hybridStats = hybrid.stats();
  report({
    slabPressure: {
      reservedBytes: pressure.reservedBytes,
      peakBytes: pressure.peakBytes,
      discardReasons: pressure.discardReasons,
      secondValues: second.values.length,
    },
    plannedRejection: rejected,
    hybrid: {
      plannedFallbackRequests: hybridStats.plannedFallbackRequests,
      plannedFallbackBytes: hybridStats.plannedFallbackBytes,
      arenaBytes: hybridStats.arenaBytes,
      slabAllocations: hybridStats.slabAllocations,
      peakBytes: hybridStats.peakBytes,
    },
  });
  process.exit(0);
}

const dynamic = caseName === 'A-dynamic';
const fixture = fixtureAProject({ dynamic });
const manifest = fixture.manifest;
const compileFor = () => compileFixture(manifest);

if (variant === 'handler') {
  const handler = createSimulationHandler();
  const cold = runHandler(manifest, handler);
  const warm = [];
  for (let index = 0; index < runs; index++) {
    const measured = runHandler(manifest, handler);
    assert.deepEqual(measured.complete.lastWorld, cold.complete.lastWorld);
    warm.push(measured.wallMs);
  }
  const replays = replayBoundaries(manifest, fixture.summary);
  assert.deepEqual(cold.complete.lastWorld.find(item => item.node === fixture.summary), replays[worldCount - 1]);
  const oracle = { lastWorld: cold.complete.lastWorld, replays };
  if (oracleIn) checkOracle(oracle, 'handler');
  if (oracleOut) await writeFile(oracleOut, encodeOracle(oracle));
  let eligibility = 'unavailable-in-baseline';
  if (plannedModule) {
    const { compiled, initialKeys } = compileFor();
    eligibility = !!plannedModule.createPlannedWorker(compiled.plan, tableExecutionSources(compiled), simulationLimits, initialKeys,
      new Set(compiled.plan.nodes.map(node => node.id)));
  }
  report({
    reply: { peakBytes: cold.complete.peakBytes, elapsedMs: cold.complete.elapsed, summaries: cold.complete.lastWorld.length },
    coldWallMs: Number(cold.wallMs.toFixed(4)),
    warmWall: summarize(warm),
    replayMatched: true,
    oracleMatched: !!oracleIn,
    eligibility,
  });
  process.exit(0);
}

assert.equal(root, resolve(fileURLToPath(new URL('..', import.meta.url))), 'Allocator experiments use the current source tree.');
const mode = variant;
assert.ok(['pool', 'slabs', 'arena', 'hybrid', 'fusion'].includes(mode), `Unknown planned variant: ${mode}`);
const { compiled, initialKeys } = compileFor();
const sources = tableExecutionSources(compiled);
const workerWanted = new Set(compiled.plan.nodes.map(node => node.id));
const denseOutputs = caseName === 'A-dense' ? new Set(['fan', 'summary']) : undefined;
const denseWorldKeys = caseName === 'A-dense' ? Array.from({ length: worldCount }, (_, index) => `world:${index}`) : undefined;
const planSamples = [];
const executeSamples = [];
let finalStats;
let finalPeak;
let finalSummaries;
const firstKeys = initialKeys.slice();
const coldStart = performance.now();
const coldWorker = createAllocatorExperiment(compiled.plan, sources, simulationLimits, firstKeys, {
  wanted: workerWanted, mode, ...(denseOutputs ? { denseOutputs, denseWorldKeys } : {}),
});
const coldPlanMs = performance.now() - coldStart;
if (!coldWorker) {
  report({ eligible: false, reason: 'planned worker declined this graph or budget' });
  process.exit(0);
}
const coldExecuteStart = performance.now();
finalPeak = executeWorker(coldWorker, manifest, firstKeys);
const coldExecuteMs = performance.now() - coldExecuteStart;
if (denseOutputs) {
  assert.deepEqual(new Set(coldWorker.denseOutputs.keys()), denseOutputs);
  checkDenseOutputs(coldWorker.denseOutputs, manifest);
}
finalStats = coldWorker.stats();
finalSummaries = coldWorker.summaries;
const coldHandler = runHandler(manifest);
const coldOracle = { lastWorld: coldHandler.complete.lastWorld, replays: replayBoundaries(manifest, fixture.summary) };
if (oracleIn) checkOracle(coldOracle, `${mode} handler`);
for (const item of coldHandler.complete.lastWorld) {
  assert.deepEqual(finalSummaries.get(item.node), item, `${mode} summary ${item.node}`);
}
for (let trial = 0; trial < runs; trial++) {
  const keys = initialKeys.slice();
  const start = performance.now();
  const worker = createAllocatorExperiment(compiled.plan, sources, simulationLimits, keys, {
    wanted: workerWanted, mode, ...(denseOutputs ? { denseOutputs, denseWorldKeys } : {}),
  });
  const plannedAt = performance.now();
  executeWorker(worker, manifest, keys);
  const end = performance.now();
  planSamples.push(plannedAt - start);
  executeSamples.push(end - plannedAt);
  finalStats = worker.stats();
}
const stats = finalStats;
report({
  eligible: true,
  coldPlanMs: Number(coldPlanMs.toFixed(4)),
  coldExecuteMs: Number(coldExecuteMs.toFixed(4)),
  warmPlan: summarize(planSamples),
  warmExecute: summarize(executeSamples),
  peakBytes: coldWorker.stats().arena.peakBytes,
  arenaPeakBytes: stats.arena.peakBytes,
  summaryBytes: stats.summaryBytes,
  denseOutputBytes: stats.denseOutputBytes,
  fallback: stats.fallback,
  stats: {
    backingAllocations: stats.arena.backingAllocations,
    backingBytes: stats.arena.backingBytes,
    cumulativeRequestedBytes: stats.arena.cumulativeRequestedBytes,
    cumulativeRoundingWasteBytes: stats.arena.cumulativeRoundingWasteBytes,
    alignmentWasteBytes: stats.arena.alignmentWasteBytes,
    requestedBytes: stats.arena.requestedBytes,
    capacityBytes: stats.arena.capacityBytes,
    idleBytes: stats.arena.idleBytes,
    peakLiveBytes: stats.arena.peakLiveBytes,
    peakBytes: stats.arena.peakBytes,
    plannedSlots: stats.arena.plannedSlots,
    plannedLeases: stats.arena.plannedLeases,
    plannedReuses: stats.arena.plannedReuses,
    plannedFallbackRequests: stats.arena.plannedFallbackRequests,
    plannedFallbackBytes: stats.arena.plannedFallbackBytes,
    arenaBytes: stats.arena.arenaBytes,
    slabAllocations: stats.arena.slabAllocations,
    slabsRetained: stats.arena.slabsRetained,
    copyOutBytes: stats.arena.copyOutBytes,
    utilizations: stats.arena.utilizations,
  },
  testedSummaryNodes: [...finalSummaries.keys()],
  handler: {
    peakBytes: coldHandler.complete.peakBytes,
    elapsedMs: coldHandler.complete.elapsed,
    matchingSummaries: coldHandler.complete.lastWorld.every(item => encodeOracle(finalSummaries.get(item.node)) === encodeOracle(item)),
  },
  oracleMatched: !!oracleIn,
  denseMatched: !!denseOutputs,
  finalPeak,
});

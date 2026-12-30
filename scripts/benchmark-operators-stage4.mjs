import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const baselineDir = process.env.OPERATOR_BENCH_BASELINE;
const trials = Number(process.env.OPERATOR_BENCH_TRIALS ?? 9);
const planningTrials = Number(process.env.OPERATOR_BENCH_PLAN_TRIALS ?? 101);
const loweringIterations = Number(process.env.OPERATOR_BENCH_LOWER_ITERATIONS ?? 10000);
const variant = process.env.OPERATOR_BENCH_VARIANT;
assert.ok(variant === undefined || variant === 'candidate' || variant === 'baseline');
assert.ok(variant !== 'baseline' || baselineDir, 'Set OPERATOR_BENCH_BASELINE for the baseline variant.');
assert.ok(Number.isSafeInteger(trials) && trials > 0);
assert.ok(Number.isSafeInteger(planningTrials) && planningTrials > 0);
assert.ok(Number.isSafeInteger(loweringIterations) && loweringIterations > 0);

async function loadApi(root) {
  const [compiler, unified] = await Promise.all([
    import(new URL('compiler/table-compiler.ts', root)),
    import(new URL('core/unified.ts', root)),
  ]);
  return { ...compiler, ...unified };
}

const candidateRoot = new URL('../src/', import.meta.url);
const baselineRoot = baselineDir ? pathToFileURL(resolve(baselineDir) + '/') : undefined;
const candidateApi = variant !== 'baseline' ? await loadApi(candidateRoot) : undefined;
const baselineApi = variant !== 'candidate' && baselineRoot ? await loadApi(baselineRoot) : undefined;

const rows = Number(process.env.OPERATOR_BENCH_ROWS ?? 2000);
assert.ok(Number.isSafeInteger(rows) && rows >= 100);
const table = {
  id: 'bench-table', label: 'Bench table', keyColumn: 'id',
  columns: [
    { id: 'id', label: 'ID', type: 'text' },
    { id: 'qty', label: 'Qty', type: 'ratio' },
    { id: 'note', label: 'Note', type: 'text' },
  ],
  rows: Array.from({ length: rows }, (_, index) => ({
    key: `row-${index}`, cells: { id: `K${index}`, qty: (index * 37) % 101, note: index % 2 ? 'odd' : 'even' },
  })),
};

function graph(api) {
  return [
    { id: 'source', operator: 'table.source', inputs: [], params: { source: 'table', tableSchema: api.schemaForTable(table) } },
    { id: 'range', operator: 'table.range', inputs: ['source'], params: { command: { kind: 'range', row: 0, column: 1, values: [['10'], ['20']] } } },
    { id: 'double', operator: 'table.calculate-column', inputs: ['range'], params: { command: { kind: 'calculate-column', id: 'double', label: 'Double', left: 'qty', right: 'qty', operation: 'add' } } },
    { id: 'filter', operator: 'table.filter', inputs: ['double'], params: { command: { kind: 'filter', column: 'qty', operator: 'gte', value: 0 } } },
    { id: 'sort', operator: 'table.sort-rows', inputs: ['filter'], params: { command: { kind: 'sort-rows', keys: [{ column: 'qty', direction: 'ascending' }] } } },
    { id: 'project', operator: 'table.column', inputs: ['sort'], params: { column: 'double' } },
    { id: 'two', operator: 'constant', inputs: [], params: { constant: { value: 2, unit: 'ratio' } } },
    { id: 'out', operator: 'multiply', inputs: ['project', 'two'] },
  ];
}
const sources = () => new Map([['table', { kind: 'table', table }]]);

const commands = [
  { id: 'range', inputs: ['in'], command: { kind: 'range', row: 0, column: 1, values: [['1']] } },
  { id: 'filter', inputs: ['in'], command: { kind: 'filter', column: 'qty', operator: 'gte', value: 0 } },
  { id: 'sort', inputs: ['in'], command: { kind: 'sort-rows', keys: [{ column: 'qty', direction: 'ascending' }] } },
  { id: 'calculate', inputs: ['in'], command: { kind: 'calculate-column', id: 'double', label: 'Double', left: 'qty', right: 'qty', operation: 'add' } },
  { id: 'generate', inputs: ['in'], command: { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [], distribution: { kind: 'fixed', parameters: { value: 1 } } } },
  { id: 'join', inputs: ['in', 'other'], command: { kind: 'join', rules: [{ left: 'id', right: 'id' }], columns: [] } },
  { id: 'concat', inputs: ['in', 'other'], command: { kind: 'concat', mode: 'append', mappings: [], includeUnmatched: true, columns: [] } },
];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
function runLowering(api) {
  const lowered = new Array(commands.length);
  const start = performance.now();
  for (let repeat = 0; repeat < loweringIterations; repeat++) {
    for (const [index, { id, inputs, command }] of commands.entries()) {
      lowered[index] = api.lowerTableCommand(id, command.kind, inputs, command);
    }
  }
  const elapsedMs = performance.now() - start;
  for (const [index, { id, inputs, command }] of commands.entries()) {
    assert.deepEqual(lowered[index], { id, inputs, operator: `table.${command.kind}`, params: { command } });
  }
  return { elapsedMs, loweredNodes: loweringIterations * commands.length };
}
function runPlanning(api) {
  const nodes = graph(api);
  const start = performance.now();
  let plan;
  for (let repeat = 0; repeat < planningTrials; repeat++) plan = api.planUnified(nodes);
  const elapsedMs = performance.now() - start;
  assert.deepEqual(plan.diagnostics.filter(item => item.severity === 'error'), []);
  assert.equal(plan.nodes.length, nodes.length);
  return { elapsedMs, planningRuns: planningTrials, planNodes: plan.nodes.length, schemaKeys: plan.schemas.size };
}
function executeTimed(api, plan) {
  const start = performance.now();
  const result = api.executeUnified(plan, sources());
  const elapsedMs = performance.now() - start;
  assert.deepEqual(result.diagnostics.filter(item => item.severity === 'error'), []);
  const output = result.outputs.get('out').column;
  assert.equal(output.values.byteLength, rows * 8);
  assert.equal(output.validity.byteLength, rows);
  assert.equal(output.values.length, rows);
  return { elapsedMs, output };
}
function executeParity(api, plan) {
  const { output } = executeTimed(api, plan);
  const values = Array.from(output.values);
  const validity = Array.from(output.validity);
  assert.equal(validity.length, rows);
  assert.ok(validity.every(value => value === 1));
  return { values, validity };
}
function measure(api) {
  // Warm each phase before sampling this variant in its own process.
  runLowering(api);
  runPlanning(api);
  const kernelPlan = api.planUnified(graph(api));
  const parityOutput = executeParity(api, kernelPlan);
  const lowering = [], planning = [], kernel = [];
  let loweringMeta, planningMeta;
  for (let trial = 0; trial < trials; trial++) {
    const lower = runLowering(api);
    lowering.push(lower.elapsedMs); loweringMeta = lower;
    const plan = runPlanning(api);
    planning.push(plan.elapsedMs); planningMeta = plan;
    const exec = executeTimed(api, kernelPlan);
    assert.deepEqual(Array.from(exec.output.values), parityOutput.values);
    assert.deepEqual(Array.from(exec.output.validity), parityOutput.validity);
    kernel.push(exec.elapsedMs);
  }
  return {
    lowering: { medianMs: median(lowering), minMs: Math.min(...lowering), maxMs: Math.max(...lowering), ...loweringMeta },
    planning: { medianMs: median(planning), minMs: Math.min(...planning), maxMs: Math.max(...planning), ...planningMeta },
    kernel: { medianMs: median(kernel), minMs: Math.min(...kernel), maxMs: Math.max(...kernel), runs: trials },
    rawKernel: parityOutput,
  };
}
function compact(report) {
  const { rawKernel, ...rest } = report;
  return { ...rest, kernel: { ...report.kernel } };
}

if (variant !== undefined) {
  const measured = measure(variant === 'baseline' ? baselineApi : candidateApi);
  const { rawKernel, ...summary } = measured;
  console.log(JSON.stringify({
    command: 'scripts/benchmark-operators-stage4.mjs',
    variant,
    node: process.version,
    rows,
    trials,
    planningTrials,
    loweringIterations,
    processMaxRssKiB: Math.round(process.resourceUsage().maxRSS),
    ...summary,
    outputBuffers: { valuesBytes: rows * 8, validityBytes: rows },
  }));
} else {
  const baselineFirst = process.env.OPERATOR_BENCH_REVERSE === '1';
  let baseline, candidate;
  if (baselineApi && baselineFirst) baseline = measure(baselineApi);
  candidate = measure(candidateApi);
  if (baselineApi && !baselineFirst) baseline = measure(baselineApi);
  if (baselineApi) {
    const c = candidate.rawKernel, b = baseline.rawKernel;
    assert.deepEqual(c.values, b.values);
    assert.deepEqual(c.validity, b.validity);
    assert.equal(c.values.length, b.values.length);
    assert.equal(c.validity.length, b.validity.length);
  }
  const result = {
    command: 'scripts/benchmark-operators-stage4.mjs',
    node: process.version,
    rows,
    trials,
    planningTrials,
    loweringIterations,
    processMaxRssKiB: Math.round(process.resourceUsage().maxRSS),
    candidate: compact(candidate),
    baseline: baseline ? compact(baseline) : null,
    ratios: baseline ? {
      lowering: Number((baseline.lowering.medianMs / candidate.lowering.medianMs).toFixed(3)),
      planning: Number((baseline.planning.medianMs / candidate.planning.medianMs).toFixed(3)),
      kernel: Number((baseline.kernel.medianMs / candidate.kernel.medianMs).toFixed(3)),
    } : null,
    parity: baseline ? { outputValuesEqual: true, outputValidityEqual: true, outputBuffers: { valuesBytes: rows * 8, validityBytes: rows } } : null,
  };
  console.log(JSON.stringify(result));
}

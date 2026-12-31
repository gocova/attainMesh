import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createUnifiedBatchExecutor } from '../src/core/unified.ts';
import { readColumnValue } from '../src/core/columnar.ts';
import { commitTableCommand, getTableRevision, planProjectExecution, seedTableGraph, tableExecutionSources } from '../src/model/table-graph.ts';
import { makeManifest } from '../src/services/simulation-manifest.ts';
import { simulationLimits } from '../src/services/simulation-protocol.ts';

const rows = Number(process.env.WORLD_FORMULA_ROWS ?? 10000);
const worlds = Number(process.env.WORLD_FORMULA_WORLDS ?? 8);
const trials = Number(process.env.WORLD_FORMULA_TRIALS ?? 5);
assert.ok(Number.isSafeInteger(rows) && rows > 0 && rows <= 10000);
assert.ok(Number.isSafeInteger(worlds) && worlds > 0 && worlds <= 1024);
assert.ok(Number.isSafeInteger(trials) && trials > 0);

let serial = 0;
const next = () => `world-formula-bench-${++serial}`;
const table = {
  id: 'roster', label: 'Roster', keyColumn: 'id',
  columns: [
    { id: 'id', label: 'ID', type: 'text' },
    { id: 'quota', label: 'Quota', type: 'money', currency: 'USD' },
    { id: 'denom', label: 'Denominator', type: 'ratio' },
  ],
  rows: Array.from({ length: rows }, (_, index) => ({
    key: `row-${index}`, cells: { id: `R${index}`, quota: index + 1, denom: index % 1000 === 0 ? 0 : 2 },
  })),
};
let draft = seedTableGraph({
  revision: 0, diagnostics: [],
  project: { id: 'world-formula-bench', label: 'World formula benchmark', tables: [table], programs: [], scenarios: [], policies: [], variables: [] },
}, next);
const apply = command => {
  draft = commitTableCommand(draft, table.id, getTableRevision(draft, table.id).id, command, next);
  return getTableRevision(draft, table.id);
};
apply({
  kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
  distribution: { kind: 'uniform', parameters: { lower: 0.25, upper: 0.75 } },
});
const column = id => ({ kind: 'column', column: id });
const binary = (operation, left, right) => ({ kind: 'binary', operation, left, right });
apply({
  kind: 'calculate-column', id: 'value', label: 'Value',
  formula: { version: 1, expression: binary('multiply', column('quota'), column('draw')) },
});
const revision = apply({
  kind: 'calculate-column', id: 'perUnit', label: 'Value per unit',
  formula: { version: 1, expression: binary('divide', column('value'), column('denom')) },
});
assert.equal(revision.table.columns.find(item => item.id === 'value').currency, 'USD');
assert.equal(revision.table.columns.find(item => item.id === 'value').worldVarying, true);
assert.equal(revision.table.columns.find(item => item.id === 'perUnit').currency, 'USD');
assert.equal(revision.table.columns.find(item => item.id === 'perUnit').worldVarying, true);

const manifest = makeManifest(draft, table.id, revision.id, worlds, worlds);
const keys = Array.from({ length: worlds }, (_, index) => `world:${index}`);
const samples = [];
let peakBytes = 0;
let observed = false;
for (let trial = 0; trial <= trials; trial++) {
  const compiled = planProjectExecution(manifest.snapshot, { seed: manifest.seed, worlds: { id: 'simulation-worlds', keys } });
  const sources = tableExecutionSources(compiled);
  const executor = createUnifiedBatchExecutor(compiled.plan, sources, simulationLimits);
  const start = performance.now();
  // Check the output while the untimed warmup still owns its borrowed buffers.
  const result = executor.execute(trial > 0 ? undefined : (node, output) => {
    if (node !== revision.nodeId || output.kind !== 'table') return;
    observed = true;
    const drawColumn = output.worldColumns.get('draw');
    const valueColumn = output.worldColumns.get('value');
    const perUnitColumn = output.worldColumns.get('perUnit');
    for (let world = 0; world < worlds; world++) {
      for (let row = 0; row < rows; row++) {
        const draw = readColumnValue(drawColumn, world, row);
        assert.ok(draw >= 0.25 && draw <= 0.75);
        const expected = (row + 1) * draw;
        assert.equal(readColumnValue(valueColumn, world, row), expected);
        assert.equal(readColumnValue(perUnitColumn, world, row), row % 1000 === 0 ? null : expected / 2);
      }
    }
  });
  const elapsed = performance.now() - start;
  assert.equal(result.diagnostics.some(item => item.severity === 'error'), false);
  if (trial > 0) {
    samples.push(elapsed);
    peakBytes = Math.max(peakBytes, result.peakBytes);
  }
}
assert.equal(observed, true);
samples.sort((a, b) => a - b);
console.log(JSON.stringify({
  command: 'scripts/benchmark-world-formula-stage2.mjs', node: process.version,
  rows, worlds, trials, warmup: 1,
  executeMedianMs: samples[Math.floor(samples.length / 2)],
  executeMinMs: samples[0], executeMaxMs: samples.at(-1),
  peakBytes, worldColumns: ['draw', 'value', 'perUnit'],
  verifiedRowWorldPairs: rows * worlds,
}));

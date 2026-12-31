import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { compileFormula, createFormulaWarningCollector, evaluateFormula, formulaRowReader } from '../src/core/formula.ts';

const rows = Number(process.env.FORMULA_BENCH_ROWS ?? 200_000);
const trials = Number(process.env.FORMULA_BENCH_TRIALS ?? 5);
const workload = process.env.FORMULA_BENCH_WORKLOAD ?? 'mixed';
assert.ok(Number.isSafeInteger(rows) && rows > 0);
assert.ok(Number.isSafeInteger(trials) && trials > 0);
assert.ok(['mixed', 'warning-heavy'].includes(workload));

const context = {
  columns: [
    { id: 'score', label: 'score', type: 'ratio' },
    { id: 'approved', label: 'approved', type: 'boolean' },
    { id: 'override', label: 'override', type: 'boolean' },
    { id: 'bonus', label: 'bonus', type: 'money', currency: 'USD' },
    { id: 'denom', label: 'denom', type: 'ratio' },
  ],
  variables: [{ id: 'target', name: 'target', type: 'number', value: 5 }],
};
const text = '[approved] AND ([score] >= {target} OR [override]) ? [bonus] / [denom] : MONEY(0, "USD")';
const compile = () => {
  const result = compileFormula(text, context, { outputColumn: 'result' });
  assert.equal(result.ok, true);
  return result.prepared;
};

const cells = { approved: true, score: 5, override: false, bonus: 1, denom: 0 };
function setMixedRow(row) {
  cells.approved = row % 5 !== 0;
  cells.score = row % 11;
  cells.override = row % 7 === 0;
  cells.bonus = row % 13 + 1;
  cells.denom = row % 17 === 0 ? 0 : 2;
}
const prepared = compile();
const read = formulaRowReader(cells);
const batch = warnings => {
  const options = { warnings };
  let total = 0;
  let nulls = 0;
  for (let row = 0; row < rows; row++) {
    if (workload === 'mixed') setMixedRow(row);
    const value = evaluateFormula(prepared, read, options);
    if (value === null) nulls++;
    else total += value;
  }
  return { total, nulls };
};

let expectedTotal = 0;
let expectedNulls = 0;
for (let row = 0; row < rows; row++) {
  if (workload === 'mixed') setMixedRow(row);
  const eligible = cells.approved && (cells.score >= 5 || cells.override);
  const expected = !eligible ? 0 : cells.denom === 0 ? null : cells.bonus / cells.denom;
  assert.equal(evaluateFormula(prepared, read), expected);
  if (expected === null) expectedNulls++;
  else expectedTotal += expected;
}
const expectedWarnings = expectedNulls ? [{ code: 'division-by-zero', count: expectedNulls, columnId: 'result' }] : [];
const verify = (result, warnings) => {
  assert.deepEqual(result, { total: expectedTotal, nulls: expectedNulls });
  assert.deepEqual(warnings.warnings(), expectedWarnings);
};

const compileSamples = [];
const samples = [];
const heapSamples = [];
{
  const warnings = createFormulaWarningCollector(prepared.outputColumn);
  verify(batch(warnings), warnings);
}
for (let trial = 0; trial < trials; trial++) {
  const compileStart = performance.now();
  compile();
  compileSamples.push(performance.now() - compileStart);

  const warnings = createFormulaWarningCollector(prepared.outputColumn);
  globalThis.gc?.();
  const heapBefore = globalThis.gc ? process.memoryUsage().heapUsed : undefined;
  const start = performance.now();
  const result = batch(warnings);
  samples.push(performance.now() - start);
  if (heapBefore !== undefined) {
    globalThis.gc();
    heapSamples.push(process.memoryUsage().heapUsed - heapBefore);
  }
  verify(result, warnings);
}
const summarize = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return { median, min: sorted[0], max: sorted.at(-1) };
};
console.log(JSON.stringify({
  case: 'formula-stage1-row-evaluation',
  node: process.version,
  workload,
  rows,
  trials,
  compileMs: summarize(compileSamples),
  evaluationMs: summarize(samples),
  rowsPerSecond: Math.round(rows / (summarize(samples).median / 1000)),
  processPeakRssKiB: process.resourceUsage().maxRSS,
  retainedBatchHeapBytes: heapSamples.length ? summarize(heapSamples) : null,
  warnings: expectedWarnings,
  parity: { total: expectedTotal, nulls: expectedNulls },
}));

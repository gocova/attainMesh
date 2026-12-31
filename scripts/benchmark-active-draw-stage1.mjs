import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createActiveDrawService } from '../src/application/active-draw.ts';
import { commitTableCommand, getTableRevision, seedTableGraph } from '../src/model/table-graph.ts';

const rows = Number(process.env.ACTIVE_DRAW_ROWS ?? 10000);
const trials = Number(process.env.ACTIVE_DRAW_TRIALS ?? 5);
assert.ok(Number.isSafeInteger(rows) && rows > 0);
assert.ok(Number.isSafeInteger(trials) && trials > 0);

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return Number(((sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2).toFixed(4));
};
const summarize = values => ({
  medianMs: median(values), minMs: Number(Math.min(...values).toFixed(4)),
  maxMs: Number(Math.max(...values).toFixed(4)), samplesMs: values.map(value => Number(value.toFixed(4))),
});

let serial = 0;
const next = () => `active-draw-bench-${++serial}`;
const table = {
  id: 'roster', label: 'Roster', keyColumn: 'id',
  columns: [
    { id: 'id', label: 'ID', type: 'text' },
    { id: 'expectation', label: 'Expected', type: 'ratio' },
  ],
  rows: Array.from({ length: rows }, (_, index) => ({
    key: `row-${index}`, cells: { id: `R${index}`, expectation: index % 2 ? 1.2 : 0.8 },
  })),
};
let draft = seedTableGraph({
  revision: 0, diagnostics: [],
  project: {
    id: 'active-draw-bench', label: 'Active draw benchmark', tables: [table],
    programs: [], scenarios: [], policies: [], variables: [],
  },
}, next);
const apply = (command, nodeId) => {
  draft = commitTableCommand(draft, table.id, getTableRevision(draft, table.id).id, command, next, { nodeId });
  return getTableRevision(draft, table.id);
};
const uniform = { kind: 'uniform', parameters: { lower: 0.25, upper: 0.75 } };
apply({
  kind: 'generate-column', id: 'drawA', label: 'Draw A', bindings: [], distribution: uniform,
}, 'genA');
apply({
  kind: 'generate-column', id: 'drawB', label: 'Draw B', bindings: [], distribution: uniform,
}, 'genB');
const revision = apply({
  kind: 'generate-column', id: 'derived', label: 'Derived',
  bindings: [{ kind: 'column', path: [], field: 'value', column: 'drawA' }],
  distribution: { kind: 'fixed', parameters: { value: 0 } },
}, 'genD');

const warm = createActiveDrawService();
await warm.request(draft, revision);
await warm.redraw(draft, revision, 'genA');
const initial = [];
const redraw = [];
for (let trial = 0; trial < trials; trial++) {
  const service = createActiveDrawService();
  let start = performance.now();
  await service.request(draft, revision);
  initial.push(performance.now() - start);
  const before = service.snapshot();
  assert.equal(before.status, 'ready', before.error);
  assert.equal(before.table.rows.length, rows);
  start = performance.now();
  await service.redraw(draft, revision, 'genA');
  redraw.push(performance.now() - start);
  const after = service.snapshot();
  assert.equal(after.status, 'ready', after.error);
  assert.equal(after.table.rows.length, rows);
  assert.ok(after.table.rows.some((row, index) => row.cells.drawA !== before.table.rows[index].cells.drawA));
  after.table.rows.forEach((row, index) => {
    assert.equal(row.cells.drawB, before.table.rows[index].cells.drawB);
    assert.equal(row.cells.derived, row.cells.drawA);
  });
}
console.log(JSON.stringify({
  command: 'scripts/benchmark-active-draw-stage1.mjs', node: process.version, rows, trials,
  initial: summarize(initial), scopedRedraw: summarize(redraw),
}));

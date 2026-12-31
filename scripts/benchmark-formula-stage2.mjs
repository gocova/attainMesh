import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { applyTableCommand, calculationWarnings } from '../src/model/table.ts';
import { commitTableCommand, getTableRevision, seedTableGraph } from '../src/model/table-graph.ts';
import { createWorkspace } from '../src/application/workspace.ts';
import { createSampleDraft } from '../src/services/fixture.ts';

const rowsCount = Number(process.env.FORMULA_STAGE2_ROWS ?? 10000);
const trials = Number(process.env.FORMULA_STAGE2_TRIALS ?? 9);
const selected = process.env.FORMULA_STAGE2_CASE ?? 'all';
assert.ok(Number.isSafeInteger(rowsCount) && rowsCount >= 1024);
assert.ok(Number.isSafeInteger(trials) && trials > 0);

let serial = 0;
const makeId = () => `bench-${++serial}`;
const column = id => ({ kind: 'column', column: id });
const fixed = value => ({ kind: 'fixed', type: 'ratio', value });
const global = id => ({ kind: 'global', variable: id });
const calculation = (id, expression) => ({
  kind: 'calculate-column', id, label: id, formula: { version: 1, expression },
});
const table = {
  id: 'synthetic-roster', label: 'Benchmark table', keyColumn: 'source-id',
  columns: [
    { id: 'source-id', label: 'Source ID', type: 'text' },
    { id: 'score', label: 'Score', type: 'ratio' },
  ],
  rows: Array.from({ length: rowsCount }, (_, index) => ({
    key: `row-${index}`, cells: { 'source-id': String(index), score: (index % 100) / 100 },
  })),
};
const variables = [{ id: 'limit', name: 'limit', type: 'number', value: 0.85 }];
const band = calculation('band', {
  kind: 'range', selector: column('score'),
  branches: [{ cutoff: fixed(0.2), result: fixed(1) }, { cutoff: global('limit'), result: fixed(2) }],
  otherwise: fixed(3),
});
const add = (draft, command) => commitTableCommand(draft, table.id, getTableRevision(draft, table.id).id, command, makeId);
const base = createSampleDraft();
const seed = source => seedTableGraph({
  ...base, project: { ...base.project, tables: [source], variables, programs: [] },
}, makeId);
const initial = seed(table);
const bandDraft = add(initial, band);
const bandRevision = getTableRevision(bandDraft, table.id);
const bandOf = (score, limit) => score <= 0.2 ? 1 : score <= limit ? 2 : 3;
const checkBand = (output, limit, editedRows = new Set()) => {
  assert.equal(output.rows.length, rowsCount);
  for (let index = 0; index < rowsCount; index++) {
    const row = output.rows[index];
    const expectedScore = editedRows.has(index) ? 0.99 : table.rows[index].cells.score;
    assert.equal(row.key, table.rows[index].key);
    assert.equal(row.cells.score, expectedScore);
    assert.equal(row.cells.band, bandOf(expectedScore, limit));
  }
  assert.deepEqual(calculationWarnings(output), []);
};
const editRows = new Set(Array.from({ length: 10 }, (_, index) => index * 101));
const inputs = {
  append() {
    let input = bandRevision.table;
    let last = 'band';
    for (let index = 0; index < 6; index++) {
      const id = `prior-${index}`;
      input = applyTableCommand(input, calculation(id, { kind: 'binary', operation: 'add', left: column(last), right: fixed(1) }));
      last = id;
    }
    const draft = seed(input);
    const command = calculation('final', { kind: 'binary', operation: 'add', left: column(last), right: fixed(1) });
    return {
      run: () => getTableRevision(add(draft, command), table.id).table,
      check(output) {
        checkBand(output, 0.85);
        assert.ok(output.rows.every(row => row.cells.final === row.cells.band + 7));
      },
    };
  },
  sparse() {
    const edits = [...editRows].map(index => ({ rowId: `row-${index}`, columnId: 'score', value: '0.99' }));
    return {
      run: () => getTableRevision(add(bandDraft, { kind: 'edit-cells', edits }), table.id).table,
      check(output) {
        checkBand(output, 0.85, editRows);
        assert.equal(output.rows[1], bandRevision.table.rows[1]);
      },
    };
  },
  value: () => settingsChange('limit', '0.4', 0.4),
  rename: () => settingsChange('renamed_limit', '0.85', 0.85),
};

function settingsChange(name, raw, expectedLimit) {
  return {
    setup() {
      const workspace = createWorkspace({
        makeId, runs: { invalidate() {} }, limits: { tableRows: rowsCount, columnBytes: 64 * 1024 * 1024 },
      });
      workspace.replaceProject(bandDraft);
      return workspace;
    },
    run(workspace) {
      const candidate = workspace.prepareVariables([{ id: 'limit', name, type: 'number', raw }], []);
      assert.equal(workspace.commitVariables(candidate).kind, 'committed');
      return getTableRevision(workspace.snapshot().draft, table.id).table;
    },
    check(output) {
      checkBand(output, expectedLimit);
      assert.equal(output.columns.at(-1).formulaVariables[0].name, name);
      if (name === 'renamed_limit') assert.equal(output.rows, bandRevision.table.rows);
    },
  };
}

assert.ok(selected === 'all' || Object.hasOwn(inputs, selected));
for (const [name, build] of Object.entries(inputs)) {
  if (selected !== 'all' && name !== selected) continue;
  const workload = build();
  const measure = () => {
    const setup = workload.setup?.();
    const start = performance.now();
    const output = workload.run(setup);
    const elapsed = performance.now() - start;
    workload.check(output);
    return elapsed;
  };
  for (let warmup = 0; warmup < 3; warmup++) measure();
  const samples = Array.from({ length: trials }, measure).sort((a, b) => a - b);
  console.log(JSON.stringify({
    case: name, node: process.version, rows: rowsCount, trials, warmup: 3,
    medianMs: samples[Math.floor(samples.length / 2)], minMs: samples[0], maxMs: samples.at(-1),
    processPeakRssKiB: process.resourceUsage().maxRSS,
  }));
}

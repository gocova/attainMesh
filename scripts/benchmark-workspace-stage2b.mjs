import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { seedTableGraph, getTableRevision, commitTableCommand } from '../src/model/table-graph.ts';
import { openCellBatch, stageCellEdits, applyCellBatch } from '../src/application/cell-batch.ts';
import { createSampleDraft } from '../src/services/fixture.ts';

// Optional at the stage-start baseline, where the publication policy lived in the app shell.
const workspaceUrl = new URL('../src/application/workspace.ts', import.meta.url);
const { createWorkspace } = existsSync(workspaceUrl) ? await import(workspaceUrl.href) : {};

const rows = Number(process.env.WORKSPACE_BENCH_ROWS ?? 100000);
const editCounts = [1, 1000];
const selected = process.env.WORKSPACE_BENCH_CASE;
assert.ok(Number.isSafeInteger(rows) && rows >= 1000, 'Choose a table size of at least 1,000 rows.');
const noRuns = { invalidate() {} };

let serial = 0;
const id = () => `bench-${++serial}`;
const fixtureTable = () => ({
  id: 'sparse', label: 'Sparse', keyColumn: 'key',
  columns: [{ id: 'key', label: 'Key', type: 'text' }, { id: 'value', label: 'Value', type: 'ratio' }],
  rows: Array.from({ length: rows }, (_, i) => ({ key: `row-${i}`, cells: { key: `key-${i}`, value: i } })),
});
let editSerial = 0;
const ordinaryEdits = (count) => Array.from({ length: count }, (_, i) => ({ rowId: `row-${i}`, columnId: 'value', value: String(1000 + ++editSerial * 7 + i) }));
const keyEdits = (count) => Array.from({ length: count }, (_, i) => ({ rowId: `row-${i}`, columnId: 'key', value: `key-${++editSerial}-${i}` }));
function checkRows(output, edits, kind) {
  for (let index = 0; index < edits.length; index++) {
    const { rowId, columnId, value } = edits[index];
    const row = output.table.rows[index];
    assert.equal(row.key, rowId);
    assert.equal(row.cells[columnId], kind === 'key' ? value : Number(value));
  }
}

function fixture() {
  const setupStart = performance.now();
  const draft = seedTableGraph({ revision: 0, diagnostics: [], project: { id: 'p', label: 'P', tables: [fixtureTable()], programs: [], scenarios: [], policies: [] } }, id);
  return { draft, setupMs: performance.now() - setupStart, head: () => getTableRevision(draft, 'sparse') };
}

function report(name, extra, setupMs, coldMs, samples, parity) {
  samples.sort((a, b) => a - b);
  console.log(JSON.stringify({
    case: name, rows, setupMs, coldMs, medianMs: samples[Math.floor(samples.length / 2)],
    minMs: samples[0], maxMs: samples.at(-1), peakRssBytes: process.resourceUsage().maxRSS * 1024,
    samples: samples.map(value => Number(value.toFixed(4))), ...extra,
  }));
  if (parity) for (const [label, ok] of parity) assert.ok(ok, label);
}

const trials = Number(process.env.WORKSPACE_BENCH_TRIALS ?? 7);
const warmup = 5;
assert.ok(Number.isSafeInteger(trials) && trials > 0, 'Choose at least one timed trial.');

function commitCases(kind, editsFor) {
  for (const count of editCounts) {
    if (selected !== undefined && selected !== `model-commit-${kind}-${count}` && selected !== `shell-commit-${kind}-${count}` &&
        selected !== `workspace-commit-${kind}-${count}` && selected !== `batch-apply-${kind}-${count}`) continue;
    if (selected === undefined || selected === `model-commit-${kind}-${count}`) {
      const { draft: base, setupMs } = fixture();
      let draft = base, coldMs = 0;
      const samples = [];
      for (let trial = 0; trial <= warmup + trials; trial++) {
        const edits = editsFor(count);
        const start = performance.now();
        draft = commitTableCommand(draft, 'sparse', getTableRevision(draft, 'sparse').id, { kind: 'edit-cells', edits }, id);
        const elapsed = performance.now() - start;
        checkRows(getTableRevision(draft, 'sparse'), edits, kind);
        if (trial === 0) coldMs = elapsed;
        if (trial > warmup) samples.push(elapsed);
      }
      report(`model-commit-${kind}-${count}`, { edits: count }, setupMs, coldMs, samples);
    }
    if (selected === undefined || selected === `batch-apply-${kind}-${count}` || selected === `shell-commit-${kind}-${count}`) {
      const { draft: base, setupMs } = fixture();
      let draft = base;
      const applySamples = [], shellSamples = [];
      let coldApply = 0, coldShell = 0;
      for (let trial = 0; trial <= warmup + trials; trial++) {
        const edits = editsFor(count);
        const staged = stageCellEdits(openCellBatch(draft, 'sparse', getTableRevision(draft, 'sparse').id), edits);
        const start = performance.now();
        const outcome = applyCellBatch(draft, staged, { makeId: id, runs: noRuns });
        const elapsed = performance.now() - start;
        assert.equal(outcome.kind, 'committed');
        draft = outcome.draft;
        const seededStart = performance.now();
        draft = seedTableGraph(draft, id);
        const shellElapsed = performance.now() - seededStart;
        checkRows(getTableRevision(draft, 'sparse'), edits, kind);
        if (trial === 0) { coldApply = elapsed; coldShell = shellElapsed; }
        if (trial > warmup) { applySamples.push(elapsed); shellSamples.push(shellElapsed); }
      }
      report(`batch-apply-${kind}-${count}`, { edits: count }, setupMs, coldApply, applySamples);
      // The stage-start shell equivalent: the idempotent re-seed the app shell ran after each apply.
      report(`shell-commit-${kind}-${count}`, { edits: count }, setupMs, coldShell, shellSamples);
    }
    if (createWorkspace !== undefined && (selected === undefined || selected === `workspace-commit-${kind}-${count}`)) {
      const { draft: base, setupMs } = fixture();
      const invalidations = [];
      const workspace = createWorkspace({ makeId: id, runs: { invalidate: () => invalidations.push(1) }, limits: { tableRows: 10000, columnBytes: 64 * 1024 * 1024 } });
      workspace.replaceProject(base);
      invalidations.length = 0;
      const samples = [];
      let coldMs = 0;
      for (let trial = 0; trial <= warmup + trials; trial++) {
        const edits = editsFor(count);
        const staged = stageCellEdits(openCellBatch(workspace.snapshot().draft, 'sparse', getTableRevision(workspace.snapshot().draft, 'sparse').id), edits);
        const start = performance.now();
        const outcome = workspace.applyCellBatch(staged);
        const elapsed = performance.now() - start;
        assert.equal(outcome.kind, 'committed');
        checkRows(outcome.output, edits, kind);
        assert.equal(workspace.snapshot().selection.revisions.sparse, getTableRevision(workspace.snapshot().draft, 'sparse').id);
        assert.equal(invalidations.length, trial + 1);
        if (trial === 0) coldMs = elapsed;
        if (trial > warmup) samples.push(elapsed);
      }
      report(`workspace-commit-${kind}-${count}`, { edits: count }, setupMs, coldMs, samples);
    }
  }
}

commitCases('ordinary', ordinaryEdits);
commitCases('key', keyEdits);

if (selected === undefined || selected === 'seed') {
  const { draft, setupMs } = fixture();
  const committed = commitTableCommand(draft, 'sparse', getTableRevision(draft, 'sparse').id, { kind: 'edit-cells', edits: ordinaryEdits(1000) }, id);
  const coldStart = performance.now();
  let seeded = seedTableGraph(committed, id);
  const coldMs = performance.now() - coldStart;
  const samples = [];
  for (let i = 0; i < trials; i++) {
    const start = performance.now();
    seeded = seedTableGraph(seeded, id);
    samples.push(performance.now() - start);
  }
  report('seed', { note: 'idempotent seed per commit' }, setupMs, coldMs, samples, [['seeded once', seeded === committed || seeded.project.tableGraph.keyVisibilityVersion === 1]]);
}

if (selected === undefined || selected === 'materialization') {
  const { draft: base, setupMs } = fixture();
  let draft = base;
  const edits = ordinaryEdits(1000);
  draft = commitTableCommand(draft, 'sparse', getTableRevision(draft, 'sparse').id, { kind: 'edit-cells', edits }, id);
  const output = getTableRevision(draft, 'sparse');
  const read = () => {
    let sum = 0;
    const values = output.columns[1].values;
    for (let i = 0; i < 1000; i++) sum += Number(output.table.rows[i].cells.value) + Number(values[i]);
    return sum;
  };
  const coldStart = performance.now();
  const total = read();
  const coldMs = performance.now() - coldStart;
  const samples = [];
  for (let i = 0; i < trials; i++) {
    const start = performance.now();
    const value = read();
    samples.push(performance.now() - start);
    assert.equal(value, total);
  }
  checkRows(output, edits, 'ordinary');
  assert.equal(total, 2 * edits.reduce((sum, edit) => sum + Number(edit.value), 0));
  report('materialization', { note: '1,000 reads from changed rows and the column view' }, setupMs, coldMs, samples);
}

// Deep, branched history: selection-only browsing through the workspace boundary.
if (selected === undefined || selected === 'selection') {
  if (createWorkspace === undefined) {
    console.log(JSON.stringify({ case: 'selection', unavailable: 'the stage-start baseline kept selection policy in the app shell' }));
  } else {
    const invalidations = [];
    const workspace = createWorkspace({ makeId: id, runs: { invalidate: () => invalidations.push(1) }, limits: { tableRows: 10000, columnBytes: 64 * 1024 * 1024 } });
    workspace.replaceProject(createSampleDraft());
    invalidations.length = 0;
    const setupStart = performance.now();
    const tableId = workspace.snapshot().draft.project.tables[0].id;
    const root = getTableRevision(workspace.snapshot().draft, tableId);
    const branchTips = [];
    for (let branch = 0; branch < 3; branch++) {
      let parent = root.id;
      for (let step = 0; step < 5; step++) {
        const outcome = workspace.applyTableCommand(tableId, { kind: 'range', row: 0, column: 1, values: [[String(600 + branch * 100 + step)]] }, { inputRevision: parent });
        assert.equal(outcome.kind, 'committed');
        parent = outcome.revision.id;
      }
      branchTips.push(parent);
    }
    let head = root.id;
    for (let step = 0; step < 40; step++) {
      const outcome = workspace.applyTableCommand(tableId, { kind: 'range', row: 0, column: 1, values: [[String(900 + step)]] }, { inputRevision: head });
      assert.equal(outcome.kind, 'committed');
      head = outcome.revision.id;
    }
    const setupMs = performance.now() - setupStart;
    invalidations.length = 0; // only browsing is measured from here
    const route = [root.id, branchTips[0], branchTips[1], head, branchTips[2], root.id, head];
    const parity = [];
    const coldStart = performance.now();
    workspace.selectRevision(tableId, route[0]);
    const coldMs = performance.now() - coldStart;
    const samples = [];
    for (let trial = 0; trial < trials; trial++) {
      for (const revision of route) {
        const start = performance.now();
        const outcome = workspace.selectRevision(tableId, revision);
        samples.push(performance.now() - start);
        assert.equal(outcome.kind, 'selected');
        assert.equal(workspace.snapshot().selection.revisions[tableId], revision);
      }
    }
    parity.push(['browsing never publishes', invalidations.length === 0]);
    const revisions = workspace.snapshot().draft.project.tableGraph.revisions;
    parity.push(['independent branch roots', revisions.filter(revision => revision.parent === root.id).length === 4]);
    parity.push(['history depth', workspace.snapshot().draft.project.tableGraph.revisions.length === 1 + 40 + 15]);
    parity.push(['head kept', workspace.snapshot().draft.project.tableGraph.heads[tableId] === head]);
    report('selection', { rows: root.rowSet.keys.length, history: 56, branches: 4, browses: route.length }, setupMs, coldMs, samples, parity);
  }
}

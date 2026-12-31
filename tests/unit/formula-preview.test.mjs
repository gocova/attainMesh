import assert from 'node:assert/strict';
import test from 'node:test';
import { columnOffset, readColumnValue } from '../../src/core/columnar.ts';
import { commitTableCommand, getTableRevision, planProjectExecution, refreshTableGraphForVariables, seedTableGraph, tableExecutionSources } from '../../src/model/table-graph.ts';
import { calculationWarnings } from '../../src/model/table.ts';
import { createSampleDraft } from '../../src/services/fixture.ts';
import { makeTablePreviewManifest } from '../../src/services/simulation-manifest.ts';
import { createSimulationHandler } from '../../src/services/simulation-handler.ts';
import { simulationLimits, tablePreviewLimits } from '../../src/services/simulation-protocol.ts';
import { executePreviewTarget, prepareTablePreview } from '../../src/services/table-preview-execution.ts';

let serial = 0;
const nextId = () => `formula-preview-${++serial}`;
const column = id => ({ kind: 'column', column: id });
const fixed = value => ({ kind: 'fixed', type: 'ratio', value });
const global = id => ({ kind: 'global', variable: id });
const binary = (operation, left, right) => ({ kind: 'binary', operation, left, right });
const calc = (id, expression, label = id) => ({
  kind: 'calculate-column', id, label, formula: { version: 1, expression },
});

function makeDraft(rows, columns, variables = []) {
  const sample = createSampleDraft();
  const table = { id: 'fixture', label: 'Fixture', keyColumn: 'key', columns, rows };
  let draft = seedTableGraph({
    ...sample,
    project: { ...sample.project, tables: [table], variables, programs: [], generators: [] },
  }, nextId);
  const apply = command => {
    draft = commitTableCommand(draft, table.id, getTableRevision(draft, table.id).id, command, nextId);
  };
  return { tableId: table.id, apply, current: () => draft };
}

function rowsFixture(length = 230) {
  return Array.from({ length }, (_, index) => ({
    key: `row-${index}`,
    cells: {
      key: `K${index}`,
      base: (index * 7) % 23 + 1,
      denom: index === 205 ? 0 : index % 5 + 1,
      flag: index % 3 === 0,
    },
  }));
}
const columns = [
  { id: 'key', label: 'Key', type: 'text' },
  { id: 'base', label: 'Base', type: 'ratio' },
  { id: 'denom', label: 'Denominator', type: 'ratio' },
  { id: 'flag', label: 'Flag', type: 'boolean' },
];

function compiledPreview(manifest, revision, world) {
  return planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: [`world:${world}`] },
  }, revision.nodeId);
}
function fullFor(manifest, revision, world) {
  const compiled = compiledPreview(manifest, revision, world);
  return executePreviewTarget(compiled.plan, tableExecutionSources(compiled), revision.nodeId, simulationLimits);
}
function cellsFor(tableOutput, rowIndex, columnId) {
  const buffer = tableOutput.worldColumns?.get(columnId);
  if (buffer) {
    const offset = columnOffset(buffer, 0, rowIndex);
    return buffer.validity[offset] ? buffer.values[offset] : null;
  }
  return tableOutput.table.rows[rowIndex].cells[columnId] ?? null;
}
function assertPageMatchesFull(pageOutput, full, start, end = start + 100) {
  const expectedRows = full.table.rows.slice(start, end);
  assert.deepEqual(pageOutput.table.columns, full.table.columns);
  assert.deepEqual(pageOutput.table.rows.map(row => row.key), expectedRows.map(row => row.key));
  for (let row = 0; row < pageOutput.table.rows.length; row++) {
    for (const column of pageOutput.table.columns) {
      assert.deepEqual(
        cellsFor(pageOutput, row, column.id),
        cellsFor(full, start + row, column.id),
        `${column.id} row ${start + row}`,
      );
    }
  }
  assert.deepEqual([...(pageOutput.worldColumns?.keys() ?? [])], [...(full.worldColumns?.keys() ?? [])]);
  for (const [id, pageColumn] of pageOutput.worldColumns ?? []) {
    const fullColumn = full.worldColumns.get(id);
    assert.ok(fullColumn, `full generated column ${id}`);
    assert.equal(pageColumn.values.length, pageColumn.layout === 'constant' && expectedRows.length ? 1 : expectedRows.length);
    for (let row = 0; row < pageOutput.table.rows.length; row++) {
      const pageOffset = columnOffset(pageColumn, 0, row);
      const fullOffset = columnOffset(fullColumn, 0, start + row);
      assert.equal(pageColumn.validity[pageOffset], fullColumn.validity[fullOffset]);
      assert.equal(pageColumn.values[pageOffset], fullColumn.values[fullOffset]);
    }
  }
}

test('formula after generation uses page-local preview with exact values, order, warnings and pages', () => {
  const variables = [{ id: 'share', name: 'share', type: 'percentage', value: 0.5 }];
  const draft = makeDraft(rowsFixture(), columns, variables);
  draft.apply({
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } },
  });
  draft.apply(calc('score', binary('divide', binary('multiply', column('base'), global('share')), column('denom')), 'Score'));
  const revision = getTableRevision(draft.current(), draft.tableId);
  const manifest = makeTablePreviewManifest(draft.current(), draft.tableId, revision.id, 5, { makeJobId: () => 'formula-page' });
  const compiled = compiledPreview(manifest, revision, 0);
  const prepared = prepareTablePreview(compiled.plan, tableExecutionSources(compiled), revision.nodeId, simulationLimits);
  assert.ok(prepared, 'formula after generation is eligible for page-local preview');
  assert.equal(prepared.totalRows, 230);
  for (const world of [0, 4]) {
    const full = fullFor(manifest, revision, world);
    assert.equal(full.table.columns.at(-1).id, 'score');
    assert.deepEqual(calculationWarnings(full.table).map(item => [item.code, item.message]), [
      ['division-by-zero', 'Score: 1 row(s) have a zero denominator; the result is null.'],
    ]);
    for (const start of [0, 100, 200]) {
      const page = prepared.page(`world:${world}`, start, start + tablePreviewLimits.rows);
      assertPageMatchesFull(page, full, start);
      assert.deepEqual(calculationWarnings(page.table), calculationWarnings(full.table));
    }
  }
  const handler = createSimulationHandler();
  let requestId = 0;
  const request = (world, page, withManifest = false) => {
    const context = { table: draft.tableId, revision: revision.id, target: revision.nodeId, world, page };
    const replies = Array.from(handler.handle(withManifest
      ? { kind: 'table-preview', manifest, context, requestId: ++requestId }
      : { kind: 'table-preview', context, requestId: ++requestId }));
    assert.equal(replies.length, 1);
    assert.equal(replies[0].kind, 'table-preview', replies[0].message);
    return replies[0].value;
  };
  const page0 = request(0, 0, true);
  assert.equal(page0.totalRows, 230);
  assert.equal(page0.table.rows.length, 100);
  const full0 = fullFor(manifest, revision, 0);
  assert.equal(page0.table.rows[0].cells.score, 0.5);
  assert.equal(page0.table.rows[0].cells.draw, cellsFor(full0, 0, 'draw'));
  const page2world4 = request(4, 2);
  assert.equal(page2world4.context.page, 2);
  assert.equal(page2world4.table.rows.length, 30);
  assert.deepEqual(page2world4.table.rows.map(row => row.key), fullFor(manifest, revision, 4).table.rows.slice(200).map(row => row.key));
  assert.equal(page2world4.table.rows.find(row => row.key === 'row-205').cells.score, null);

  draft.apply({ kind: 'filter', column: 'score', operator: 'not-null' });
  const filtered = getTableRevision(draft.current(), draft.tableId);
  const filteredManifest = makeTablePreviewManifest(draft.current(), draft.tableId, filtered.id, 5);
  const filteredPlan = compiledPreview(filteredManifest, filtered, 0);
  const filteredPreview = prepareTablePreview(filteredPlan.plan, tableExecutionSources(filteredPlan), filtered.nodeId, simulationLimits);
  assert.equal(filteredPreview.totalRows, 229);
  const filteredPage = filteredPreview.page('world:4', 200, 300);
  const filteredFull = fullFor(filteredManifest, filtered, 4);
  assertPageMatchesFull(filteredPage, filteredFull, 200);
  assert.deepEqual(calculationWarnings(filteredPage.table), calculationWarnings(filteredFull.table));
  assert.deepEqual(calculationWarnings(filteredPage.table), []);
});

test('formula-dependent sort/filter, later generator binding and formula-before-generation match full replay', () => {
  const draft2 = makeDraft(rowsFixture(230), columns, []);
  draft2.apply({
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'uniform', parameters: { lower: 0.25, upper: 0.75 } },
  });
  draft2.apply(calc('tier', {
    kind: 'conditional',
    condition: binary('gte', column('base'), fixed(10)),
    then: fixed(2),
    else: { kind: 'conditional', condition: binary('lt', column('denom'), fixed(2)), then: fixed(1), else: fixed(0) },
  }, 'Tier'));
  draft2.apply({ kind: 'sort-rows', keys: [{ column: 'tier', direction: 'descending' }, { column: 'base', direction: 'ascending' }] });
  draft2.apply({ kind: 'filter', column: 'tier', operator: 'gte', value: 1 });
  draft2.apply({
    kind: 'generate-column', id: 'derived', label: 'Derived',
    distribution: { kind: 'fixed', parameters: { value: 0 } },
    bindings: [{ kind: 'column', path: [], field: 'value', column: 'tier' }],
  });
  const revision = getTableRevision(draft2.current(), draft2.tableId);
  const manifest = makeTablePreviewManifest(draft2.current(), draft2.tableId, revision.id, 3, { makeJobId: () => 'formula-transform' });
  const compiled = compiledPreview(manifest, revision, 0);
  const prepared = prepareTablePreview(compiled.plan, tableExecutionSources(compiled), revision.nodeId, simulationLimits);
  assert.ok(prepared);
  const full = fullFor(manifest, revision, 1);
  assert.ok(full.table.rows.length > 100 && full.table.rows.length < 230);
  assert.equal(prepared.totalRows, full.table.rows.length);
  for (const start of [0, 100, 150]) {
    const page = prepared.page('world:1', start, start + 100);
    assertPageMatchesFull(page, full, start);
    for (let row = 0; row < page.table.rows.length; row++) {
      assert.equal(readColumnValue(page.worldColumns.get('derived'), 0, row), page.table.rows[row].cells.tier);
    }
  }

  // Formula before generation feeding a generator binding remains world-invariant and page-local.
  const pre = makeDraft(rowsFixture(230), columns, []);
  pre.apply(calc('rate', binary('add', column('base'), column('denom')), 'Rate'));
  pre.apply({
    kind: 'generate-column', id: 'draw', label: 'Draw',
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } },
    bindings: [{ kind: 'column', path: [], field: 'center', column: 'rate' }],
  });
  const preRevision = getTableRevision(pre.current(), pre.tableId);
  const preManifest = makeTablePreviewManifest(pre.current(), pre.tableId, preRevision.id, 2, { makeJobId: () => 'formula-before' });
  const preCompiled = compiledPreview(preManifest, preRevision, 0);
  const prePrepared = prepareTablePreview(preCompiled.plan, tableExecutionSources(preCompiled), preRevision.nodeId, simulationLimits);
  assert.ok(prePrepared);
  const preFull = fullFor(preManifest, preRevision, 1);
  const prePage = prePrepared.page('world:1', 100, 170);
  assertPageMatchesFull(prePage, preFull, 100, 170);
});

test('zero-row pages and checked fallback preserve off-page errors and formula laziness', () => {
  const empty = makeDraft([], columns, []);
  empty.apply({
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } },
  });
  empty.apply(calc('score', binary('add', column('base'), fixed(1)), 'Score'));
  const emptyRevision = getTableRevision(empty.current(), empty.tableId);
  const emptyManifest = makeTablePreviewManifest(empty.current(), empty.tableId, emptyRevision.id, 2, { makeJobId: () => 'empty-formula' });
  const emptyCompiled = compiledPreview(emptyManifest, emptyRevision, 0);
  const emptyPrepared = prepareTablePreview(emptyCompiled.plan, tableExecutionSources(emptyCompiled), emptyRevision.nodeId, simulationLimits);
  assert.ok(emptyPrepared);
  assert.equal(emptyPrepared.totalRows, 0);
  const emptyPage = emptyPrepared.page('world:0', 0, 100);
  assert.deepEqual(emptyPage.table.rows, []);
  assert.deepEqual(emptyPage.table.columns.map(column => column.id), ['key', 'base', 'denom', 'flag', 'draw', 'score']);
  const emptyReply = Array.from(createSimulationHandler().handle({
    kind: 'table-preview', manifest: emptyManifest, requestId: 1,
    context: { table: empty.tableId, revision: emptyRevision.id, target: emptyRevision.nodeId, world: 1, page: 0 },
  })).at(-1);
  assert.equal(emptyReply.kind, 'table-preview');
  assert.equal(emptyReply.value.totalRows, 0);
  assert.deepEqual(emptyReply.value.table.rows, []);

  // Legacy formulas can use the page path until an off-page overflow requires checked replay.
  const rows = rowsFixture(230);
  for (const row of rows) row.cells.scale = 2;
  const legacyDraft = makeDraft(rows, [
    columns[0], columns[1], columns[2], { id: 'scale', label: 'Scale', type: 'ratio' },
  ], []);
  legacyDraft.apply({
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } },
  });
  legacyDraft.apply({ kind: 'calculate-column', id: 'legacy', label: 'Legacy',
    left: 'base', operation: 'multiply', right: 'scale' });
  const legacyRevision = getTableRevision(legacyDraft.current(), legacyDraft.tableId);
  const legacyManifest = makeTablePreviewManifest(legacyDraft.current(), legacyDraft.tableId, legacyRevision.id, 2, { makeJobId: () => 'legacy-overflow' });
  const legacyPlan = compiledPreview(legacyManifest, legacyRevision, 0);
  const legacyPreview = prepareTablePreview(legacyPlan.plan, tableExecutionSources(legacyPlan), legacyRevision.nodeId, simulationLimits);
  assert.ok(legacyPreview);
  const legacyPage = legacyPreview.page('world:0', 200, 300);
  assert.equal(legacyPage.table.rows[5].cells.legacy, rows[205].cells.base * 2);
  assertPageMatchesFull(legacyPage, fullFor(legacyManifest, legacyRevision, 0), 200);
  const overflowManifest = structuredClone(legacyManifest);
  overflowManifest.snapshot.sources[0][1].rows[205].cells.scale = 1e308;
  overflowManifest.snapshot.sources[0][1].rows[205].cells.base = 1e308;
  const overflowPlan = compiledPreview(overflowManifest, legacyRevision, 0);
  assert.equal(prepareTablePreview(overflowPlan.plan, tableExecutionSources(overflowPlan), legacyRevision.nodeId, simulationLimits), undefined);
  const legacyReply = Array.from(createSimulationHandler().handle({
    kind: 'table-preview', manifest: overflowManifest, requestId: 1,
    context: { table: legacyDraft.tableId, revision: legacyRevision.id, target: legacyRevision.nodeId, world: 0, page: 0 },
  })).at(-1);
  assert.equal(legacyReply.kind, 'error');
  assert.match(legacyReply.message, /Calculation produced a non-finite result/);
  assert.throws(() => fullFor(overflowManifest, legacyRevision, 0), { message: legacyReply.message });

  // Missing captured formula settings also stay a checked error.
  const draftWithGlobal = makeDraft(rowsFixture(2), columns, [{ id: 'share', name: 'share', type: 'percentage', value: 0.5 }]);
  draftWithGlobal.apply({
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } },
  });
  draftWithGlobal.apply(calc('score', binary('multiply', column('base'), global('share')), 'Score'));
  const globalRevision = getTableRevision(draftWithGlobal.current(), draftWithGlobal.tableId);
  const globalManifest = makeTablePreviewManifest(draftWithGlobal.current(), draftWithGlobal.tableId, globalRevision.id, 2, { makeJobId: () => 'missing-global' });
  globalManifest.snapshot.variables = [];
  const globalCompiled = compiledPreview(globalManifest, globalRevision, 0);
  assert.equal(prepareTablePreview(globalCompiled.plan, tableExecutionSources(globalCompiled), globalRevision.nodeId, simulationLimits), undefined);
  const missingReply = Array.from(createSimulationHandler().handle({
    kind: 'table-preview', manifest: globalManifest, requestId: 1,
    context: { table: draftWithGlobal.tableId, revision: globalRevision.id, target: globalRevision.nodeId, world: 0, page: 0 },
  })).at(-1);
  assert.equal(missingReply.kind, 'error');
  assert.match(missingReply.message, /Missing formula global binding/);

  const boundRows = rowsFixture();
  boundRows[205].cells.denom = 1;
  const bound = makeDraft(boundRows, columns);
  bound.apply({
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'uniform', parameters: { lower: 0, upper: 1 } },
  });
  bound.apply(calc('score', {
    kind: 'conditional', condition: column('flag'),
    then: fixed(2), else: binary('divide', column('base'), column('denom')),
  }));
  bound.apply({
    kind: 'generate-column', id: 'derived', label: 'Derived',
    distribution: { kind: 'fixed', parameters: { value: 0 } },
    bindings: [{ kind: 'column', path: [], field: 'value', column: 'score' }],
  });
  const boundRevision = getTableRevision(bound.current(), bound.tableId);
  const boundManifest = makeTablePreviewManifest(bound.current(), bound.tableId, boundRevision.id, 2);
  boundManifest.snapshot.sources[0][1].rows[204].cells.denom = 0; // The branch is skipped.
  const lazy = compiledPreview(boundManifest, boundRevision, 0);
  const lazyPreview = prepareTablePreview(lazy.plan, tableExecutionSources(lazy), boundRevision.nodeId, simulationLimits);
  assert.ok(lazyPreview);
  assert.deepEqual(calculationWarnings(lazyPreview.page('world:0', 0, 100).table), []);
  boundManifest.snapshot.sources[0][1].rows[205].cells.denom = 0; // The branch runs outside the page.
  const invalid = compiledPreview(boundManifest, boundRevision, 0);
  assert.equal(prepareTablePreview(invalid.plan, tableExecutionSources(invalid), boundRevision.nodeId, simulationLimits), undefined);
  const invalidReply = Array.from(createSimulationHandler().handle({
    kind: 'table-preview', manifest: boundManifest, requestId: 1,
    context: { table: bound.tableId, revision: boundRevision.id, target: boundRevision.nodeId, world: 0, page: 0 },
  })).at(-1);
  assert.match(invalidReply.message, /row row-205.*Parameter value/);
  assert.throws(() => fullFor(boundManifest, boundRevision, 0), { message: invalidReply.message });
});

test('captured formula preview survives global edit and formula revision while manifest replacement refreshes', () => {
  const variables = [{ id: 'share', name: 'share', type: 'percentage', value: 0.5 }];
  const draft = makeDraft(rowsFixture(205), columns, variables);
  draft.apply({
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } },
  });
  draft.apply(calc('score', binary('multiply', column('base'), global('share')), 'Score'));
  const revision = getTableRevision(draft.current(), draft.tableId);
  const manifest = makeTablePreviewManifest(draft.current(), draft.tableId, revision.id, 2, { makeJobId: () => 'captured-formula' });
  const cloned = structuredClone(manifest);
  const context = { table: draft.tableId, revision: revision.id, target: revision.nodeId, world: 0, page: 0 };
  const handler = createSimulationHandler();
  const first = Array.from(handler.handle({ kind: 'table-preview', manifest, context, requestId: 1 })).at(-1);
  const second = Array.from(handler.handle({ kind: 'table-preview', context: { ...context, world: 1, page: 1 }, requestId: 2 })).at(-1);
  assert.equal(first.kind, 'table-preview');
  assert.equal(second.kind, 'table-preview');
  assert.deepEqual(first.value.table.rows.slice(0, 4).map(row => row.cells.score), [0.5 * 1, 0.5 * 8, 0.5 * 15, 0.5 * 22]);

  // Switch to a real target in the retained manifest, then return to the formula.
  const parent = getTableRevision(draft.current(), draft.tableId, revision.parent);
  const parentContext = { ...context, revision: parent.id, target: parent.nodeId };
  const parentPage = Array.from(handler.handle({ kind: 'table-preview', context: parentContext, requestId: 3 })).at(-1);
  assert.equal(parentPage.kind, 'table-preview');
  assert.equal(parentPage.value.table.columns.at(-1).id, 'draw');
  assert.equal(parentPage.value.table.rows[0].cells.draw, first.value.table.rows[0].cells.draw);
  const wrongRevision = Array.from(handler.handle({
    kind: 'table-preview', context: { ...context, revision: 'missing' }, requestId: 4,
  })).at(-1);
  assert.equal(wrongRevision.kind, 'error');
  assert.match(wrongRevision.message, /unavailable/);
  const recovered = Array.from(handler.handle({ kind: 'table-preview', context, requestId: 5 })).at(-1);
  assert.equal(recovered.kind, 'table-preview');
  assert.deepEqual(recovered.value.table.rows, first.value.table.rows);

  // Global edit and formula revision in the draft do not change the captured manifest.
  const original = draft.current();
  const edited = refreshTableGraphForVariables(original, {
    ...original, project: { ...original.project, variables: [{ ...variables[0], value: 0.25 }] },
  });
  const revised = commitTableCommand(edited, draft.tableId, revision.id,
    calc('score', binary('add', binary('multiply', column('base'), global('share')), fixed(1)), 'Score'),
    nextId, { replaceCalculation: true });
  const newRevision = getTableRevision(revised, draft.tableId);
  assert.notEqual(newRevision.id, revision.id);
  const updated = makeTablePreviewManifest(revised, draft.tableId, newRevision.id, 2, { makeJobId: () => 'new-formula-manifest' });
  const newContext = { ...context, revision: newRevision.id, target: newRevision.nodeId };
  const refreshed = Array.from(handler.handle({
    kind: 'table-preview', manifest: updated, context: newContext, requestId: 6,
  })).at(-1);
  assert.equal(refreshed.kind, 'table-preview');
  assert.deepEqual(refreshed.value.table.rows.slice(0, 2).map(row => row.cells.score), [1.25, 3]);
  assert.match(Array.from(handler.handle({ kind: 'table-preview', context, requestId: 7 })).at(-1).message, /unavailable/);
  // A new handler can reopen and replay the captured page exactly.
  const oldAgain = Array.from(createSimulationHandler().handle({ kind: 'table-preview', manifest: cloned, context, requestId: 1 })).at(-1);
  assert.equal(oldAgain.kind, 'table-preview');
  assert.deepEqual(oldAgain.value, first.value);
});

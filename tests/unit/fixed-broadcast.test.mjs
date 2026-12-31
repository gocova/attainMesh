import assert from 'node:assert/strict';
import test from 'node:test';
import {
  columnLayout, columnOffset, executeDag, operators, planDag, readColumnValue, worldView,
} from '../../src/core/columnar.ts';
import { compileDistribution } from '../../src/core/generators.ts';
import { executeUnified, planUnified, schemaForTable } from '../../src/core/unified.ts';
import { resolveGenerator } from '../../src/model/generator.ts';
import { calculationWarnings } from '../../src/model/table.ts';
import { commitTableCommand, getTableRevision, planProjectExecution, seedTableGraph, tableExecutionSources } from '../../src/model/table-graph.ts';
import { editVariables } from '../../src/model/variables.ts';
import { makeManifest, makeTablePreviewManifest } from '../../src/services/simulation-manifest.ts';
import { createSimulationHandler } from '../../src/services/simulation-handler.ts';
import { executePreviewTarget, prepareTablePreview } from '../../src/services/table-preview-execution.ts';
import { summarizeOutput } from '../../src/services/tiled-simulation.ts';

const worlds = (keys = ['w0', 'w1']) => ({ id: 'worlds', keys });
const ratioSchema = (world = worlds(), keys = ['a', 'b']) => ({
  type: 'number', storage: 'float64', unit: 'ratio', nullable: false,
  entity: { id: 'rows', keys }, ...(world ? { world } : {}),
});
const fixed = value => ({ kind: 'fixed', parameters: { value } });
const recipe = (id, distribution, bindings = []) => ({
  kind: 'generate-column', id, label: id, distribution, bindings,
});
const tableSource = table => ({ kind: 'table', table });
const sourceNode = table => ({
  id: 'source', operator: 'table.source', inputs: [], params: { source: 'source', tableSchema: schemaForTable(table) },
});
function generationNode(id, input, command, keys) {
  return {
    id, operator: 'table.generate-column', inputs: [input],
    params: { command, generation: { seed: 'fixed-broadcast', worlds: worlds(keys), variables: [] } },
  };
}
function projectionNode(id, input, column) {
  return { id, operator: 'table.column', inputs: [input], params: { column } };
}
function multiplyNode(id, left, right) {
  return { id, operator: 'multiply', inputs: [left, right] };
}
const constantNode = (id, value) => ({ id, operator: 'constant', inputs: [], params: { constant: { value, unit: 'ratio' } } });
function valuesOf(column, worldCount = column.schema.world?.keys.length ?? 1) {
  const rows = column.schema.entity?.keys.length ?? 1;
  return Array.from({ length: worldCount }, (_, world) =>
    Array.from({ length: rows }, (_, row) => readColumnValue(column, world, row)));
}
function makeDraft(rows) {
  let serial = 0;
  const id = () => `fixed-test-${++serial}`;
  const table = {
    id: 'source', label: 'Source', keyColumn: 'key',
    columns: [
      { id: 'key', label: 'Key', type: 'text' },
      { id: 'base', label: 'Base', type: 'ratio' },
      { id: 'offset', label: 'Offset', type: 'ratio' },
    ],
    rows,
  };
  let draft = seedTableGraph({
    revision: 0, diagnostics: [],
    project: { id: 'fixed-project', label: 'Fixed', tables: [table], programs: [], scenarios: [], policies: [], variables: [] },
  }, id);
  const apply = (command, options) => {
    draft = commitTableCommand(draft, table.id, getTableRevision(draft, table.id).id, command, id, options);
  };
  const nodeId = () => getTableRevision(draft, table.id).nodeId;
  const run = (keys, target, extra = [], limits = { tableRows: 10000, columnBytes: 1024 * 1024 }) => {
    const revision = getTableRevision(draft, table.id);
    const compiled = planProjectExecution(
      { ...makeManifest(draft, table.id, revision.id, Math.max(keys.length, 1)).snapshot },
      { seed: 'fixed-broadcast', worlds: { id: 'simulation-worlds', keys } }, target ?? revision.nodeId,
    );
    const plan = extra.length ? planUnified([...compiled.plan.nodes, ...extra]) : compiled.plan;
    return executeUnified(plan, tableExecutionSources(compiled), limits);
  };
  const manifest = (count, batchSize = 128) => {
    const revision = getTableRevision(draft, table.id);
    return makeManifest(draft, table.id, revision.id, count, batchSize, { makeJobId: () => 'fixed-test-job' });
  };
  return {
    tableId: table.id, apply, nodeId, run, manifest, current: () => draft,
    setFixedValue(raw) { draft = editVariables(draft, [{ id: 'fixed-value', name: 'Fixed value', type: 'number', raw }]); },
  };
}

test('compact views preserve signed zero, mapped validity and dense arithmetic and select output', () => {
  const schema = ratioSchema();
  const constant = {
    schema, values: Float64Array.of(-0), validity: Uint8Array.of(1),
    ownership: 'produced', layout: 'constant',
  };
  assert.equal(columnLayout(constant), 'constant');
  assert.equal(columnOffset(constant, 1, 1), 0);
  assert.ok(Object.is(readColumnValue(constant, 1, 1), -0));
  const viewedConstant = worldView(constant, 'w1');
  assert.equal(viewedConstant.values.buffer, constant.values.buffer);
  assert.deepEqual(viewedConstant.schema.world.keys, ['w1']);
  assert.ok(Object.is(readColumnValue(viewedConstant, 0, 0), -0));
  const rowsMapping = { indices: Uint32Array.of(1, 0), stride: 2 };
  const row = {
    schema: { ...schema, nullable: true }, values: Float64Array.of(10, 20), validity: Uint8Array.of(1, 0),
    rows: rowsMapping, ownership: 'produced', layout: 'row',
  };
  assert.equal(readColumnValue(row, 0, 0), null);
  assert.equal(readColumnValue(row, 1, 1), 10);
  assert.equal(columnOffset(row, 1, 0), 1);
  const viewedRow = worldView(row, 'w1');
  assert.equal(viewedRow.values.buffer, row.values.buffer);
  assert.equal(readColumnValue(viewedRow, 0, 0), null);
  assert.equal(viewedRow.rows, rowsMapping);
  const condition = { ...constant, values: Float64Array.of(1) };
  const api = planDag([
    { id: 'sum', operator: 'add', inputs: ['a', 'b'] },
    { id: 'selected', operator: 'select', inputs: ['condition', 'b', 'a'] },
    { id: 'a', operator: 'source', inputs: [], params: { source: 'a', schema } },
    { id: 'b', operator: 'source', inputs: [], params: { source: 'b', schema: row.schema } },
    { id: 'condition', operator: 'source', inputs: [], params: { source: 'condition', schema } },
  ], operators);
  const compact = executeDag(api, new Map([['a', constant], ['b', row], ['condition', condition]]));
  const dense = executeDag(api, new Map([
    ['a', { schema, values: Float64Array.of(-0, -0, -0, -0), validity: Uint8Array.of(1, 1, 1, 1), ownership: 'inherited' }],
    ['b', { schema: row.schema, values: Float64Array.of(20, 10, 20, 10), validity: Uint8Array.of(0, 1, 0, 1), ownership: 'inherited' }],
    ['condition', { schema, values: Float64Array.of(1, 1, 1, 1), validity: Uint8Array.of(1, 1, 1, 1), ownership: 'inherited' }],
  ]));
  assert.deepEqual(compact.diagnostics, []);
  assert.deepEqual(dense.diagnostics, []);
  for (const id of ['sum', 'selected']) {
    const output = compact.columns.get(id);
    assert.deepEqual(output, dense.columns.get(id));
    assert.deepEqual(valuesOf(output), [[null, 10], [null, 10]]);
    assert.deepEqual([...output.validity], [0, 1, 0, 1]);
  }
  const invalid = executeDag(api, new Map([
    ['a', constant], ['b', { ...row, layout: 'unknown' }], ['condition', condition],
  ]));
  assert.match(invalid.diagnostics[0].message, /Unknown column storage layout/);
});

test('fixed generate-column emits constant and row layouts with exact values and signed zero', () => {
  const rows = [
    { key: 'r0', cells: { key: 'A', base: 0, offset: 1 } },
    { key: 'r1', cells: { key: 'B', base: -0, offset: null } },
    { key: 'r2', cells: { key: 'C', base: 4, offset: 2 } },
    { key: 'r3', cells: { key: 'D', base: 2, offset: 3 } },
  ];
  const draft = makeDraft(rows);
  draft.apply({
    kind: 'calculate-column', id: 'rate', label: 'Rate',
    formula: { version: 1, expression: {
      kind: 'binary', operation: 'divide',
      left: { kind: 'column', column: 'offset' }, right: { kind: 'column', column: 'base' },
    } },
  });
  draft.apply(recipe('flat', fixed(-0)));
  assert.throws(() => draft.apply(recipe('flat', fixed(1))), /identity already exists/);
  draft.apply(recipe('bound', fixed(0), [{ kind: 'column', path: [], field: 'value', column: 'base' }]));
  draft.apply({
    kind: 'calculate-column', id: 'post', label: 'Post',
    formula: { version: 1, expression: {
      kind: 'binary', operation: 'multiply',
      left: { kind: 'column', column: 'base' }, right: { kind: 'fixed', type: 'ratio', value: 2 },
    } },
  });
  const lineageId = draft.nodeId();
  const keys = ['w0', 'w1', 'w2'];
  const result = draft.run(keys, null, [
    projectionNode('project-flat', lineageId, 'flat'),
    projectionNode('project-bound', lineageId, 'bound'),
    constantNode('two', 2),
    multiplyNode('scaled', 'project-bound', 'two'),
  ]);
  const warningMessage = 'Rate: 1 row(s) have a zero denominator; the result is null.';
  assert.deepEqual(result.diagnostics.map(({ severity, code, message }) => ({ severity, code, message })), [
    { severity: 'warning', code: 'division-by-zero', message: warningMessage },
  ]);
  const table = result.outputs.get(lineageId);
  assert.deepEqual(calculationWarnings(table.table).map(item => item.message), [warningMessage]);
  assert.deepEqual(table.table.rows.map(row => row.cells.rate), [null, null, 0.5, 1.5]);
  const flat = table.worldColumns.get('flat');
  const bound = table.worldColumns.get('bound');
  assert.equal(columnLayout(flat), 'constant');
  assert.equal(flat.values.length, 1);
  assert.equal(flat.validity.length, 1);
  assert.ok(Object.is(flat.values[0], -0));
  assert.deepEqual(flat.schema.world, { id: 'simulation-worlds', keys });
  assert.equal(columnLayout(bound), 'row');
  assert.equal(bound.values.length, rows.length);
  assert.equal(bound.validity.length, rows.length);
  assert.deepEqual([...bound.values], [0, -0, 4, 2]);
  assert.ok(Object.is(bound.values[1], -0));
  assert.deepEqual(valuesOf(flat), keys.map(() => [-0, -0, -0, -0]));
  assert.deepEqual(valuesOf(bound), keys.map(() => [0, -0, 4, 2]));
  const projected = result.outputs.get('project-flat').column;
  assert.equal(projected.values, flat.values);
  assert.equal(projected.validity, flat.validity);
  assert.equal(columnLayout(projected), 'constant');
  const scaled = result.outputs.get('scaled').column;
  assert.equal(columnLayout(scaled), 'dense');
  assert.deepEqual(valuesOf(scaled), keys.map(() => [0, -0, 8, 4]));
  const flatSummary = summarizeOutput('project-flat', result.outputs.get('project-flat'), 2);
  assert.equal(flatSummary.values.length, 4);
  assert.ok(flatSummary.values.every(value => Object.is(value, -0)));
});

test('compact fixed draws survive transforms, joins, concat, lookup, empty shapes and validation', () => {
  const baseTable = {
    id: 'left', label: 'Left', keyColumn: 'key', columns: [
      { id: 'key', label: 'Key', type: 'text' }, { id: 'base', label: 'Base', type: 'ratio' },
    ], rows: [
      { key: 'r0', cells: { key: 'A', base: 0 } },
      { key: 'r1', cells: { key: 'B', base: 2 } },
      { key: 'r2', cells: { key: 'C', base: 4 } },
      { key: 'r3', cells: { key: 'D', base: 3 } },
    ],
  };
  const rightTable = {
    id: 'right', label: 'Right', columns: [
      { id: 'key', label: 'Key', type: 'text' }, { id: 'extra', label: 'Extra', type: 'text' },
    ], rows: [
      { key: 'j0', cells: { key: 'C', extra: 'match-c' } },
      { key: 'j1', cells: { key: 'A', extra: 'match-a' } },
      { key: 'j2', cells: { key: 'C', extra: 'another-c' } },
    ],
  };
  const nodes = [
    sourceNode(baseTable),
    { id: 'right', operator: 'table.source', inputs: [], params: { source: 'right', tableSchema: schemaForTable(rightTable) } },
    generationNode('flat', 'source', recipe('flat', fixed(9)), ['w0', 'w1']),
    generationNode('bound', 'flat', recipe('bound', fixed(0), [{ kind: 'column', path: [], field: 'value', column: 'base' }]), ['w0', 'w1']),
    { id: 'sorted', operator: 'table.sort-rows', inputs: ['bound'], params: { command: { kind: 'sort-rows', keys: [{ column: 'base', direction: 'descending' }] } } },
    { id: 'filtered', operator: 'table.filter', inputs: ['sorted'], params: { command: { kind: 'filter', column: 'base', operator: 'gte', value: 2 } } },
    { id: 'all-removed', operator: 'table.filter', inputs: ['filtered'], params: { command: { kind: 'filter', column: 'base', operator: 'gte', value: 10 } } },
    { id: 'joined', operator: 'table.join', inputs: ['filtered', 'right'], params: { command: { kind: 'join', rules: [{ left: 'key', right: 'key' }], columns: ['extra'] } } },
    { id: 'concat', operator: 'table.concat', inputs: ['filtered', 'right'], params: { command: {
      kind: 'concat', mode: 'append', mappings: [{ left: 'key', right: 'key' }], includeUnmatched: true,
      columns: [{ source: 'extra', output: 'extra', label: 'Extra' }],
    } } },
    projectionNode('project-flat', 'filtered', 'flat'),
    projectionNode('project-bound', 'filtered', 'bound'),
    { id: 'lookup', operator: 'lookup', inputs: ['project-bound'], params: { lookup: {
      target: { id: 'target', keys: ['C', 'D', 'B'] }, keys: [
        { source: 'r2', target: 'C' }, { source: 'r3', target: 'D' }, { source: 'r1', target: 'B' },
      ], missing: 'null',
    } } },
    { id: 'joined-projection', operator: 'table.column', inputs: ['joined'], params: { column: 'bound' } },
    { id: 'concat-projection', operator: 'table.column', inputs: ['concat'], params: { column: 'bound' } },
  ];
  const result = executeUnified(planUnified(nodes), new Map([
    ['source', tableSource(baseTable)], ['right', tableSource(rightTable)],
  ]));
  assert.deepEqual(result.diagnostics, []);
  const filtered = result.outputs.get('filtered');
  assert.deepEqual(filtered.table.rows.map(row => row.key), ['r2', 'r3', 'r1']);
  const flat = filtered.worldColumns.get('flat');
  const bound = filtered.worldColumns.get('bound');
  assert.equal(columnLayout(flat), 'constant');
  assert.equal(columnLayout(bound), 'row');
  assert.equal(flat.rows, bound.rows);
  assert.deepEqual([...flat.rows.indices], [2, 3, 1]);
  assert.deepEqual(valuesOf(flat), [[9, 9, 9], [9, 9, 9]]);
  assert.deepEqual(valuesOf(bound), [[4, 3, 2], [4, 3, 2]]);
  assert.deepEqual(valuesOf(result.outputs.get('project-flat').column), [[9, 9, 9], [9, 9, 9]]);
  const allRemoved = result.outputs.get('all-removed');
  assert.deepEqual(allRemoved.table.rows, []);
  for (const [name, column] of [['flat', flat], ['bound', bound]]) {
    const empty = allRemoved.worldColumns.get(name);
    assert.equal(empty.values, column.values);
    const source = { id: name, operator: 'source', inputs: [], params: { source: name, schema: empty.schema } };
    const emptyResult = executeDag(planDag([source], operators), new Map([[name, empty]]), 'w1');
    assert.deepEqual(emptyResult.diagnostics, []);
    assert.deepEqual(valuesOf(emptyResult.columns.get(name)), [[]]);
  }
  const lookup = result.outputs.get('lookup').column;
  assert.deepEqual(lookup.schema.entity.keys, ['C', 'D', 'B']);
  assert.deepEqual(valuesOf(lookup), [[4, 3, 2], [4, 3, 2]]);
  const joinedProjection = result.outputs.get('joined-projection').column;
  assert.equal(columnLayout(joinedProjection), 'dense');
  assert.deepEqual(joinedProjection.schema.entity.keys, ['r2', '["r2","j2"]', 'r3', 'r1']);
  assert.deepEqual(valuesOf(joinedProjection), [[4, 4, 3, 2], [4, 4, 3, 2]]);
  assert.deepEqual(valuesOf(result.outputs.get('concat-projection').column),
    [[4, 3, 2, null, null, null], [4, 3, 2, null, null, null]]);

  // World-varying binding keeps the generic execution path and dense backing.
  const chain = executeUnified(planUnified([
    sourceNode(baseTable),
    generationNode('flat', 'source', recipe('flat', fixed(5)), ['w0', 'w1']),
    generationNode('derived', 'flat', recipe('derived', fixed(0), [{ kind: 'column', path: [], field: 'value', column: 'flat' }]), ['w0', 'w1']),
    projectionNode('derived-projection', 'derived', 'derived'),
  ]), new Map([['source', tableSource(baseTable)]]));
  assert.deepEqual(chain.diagnostics, []);
  assert.equal(columnLayout(chain.outputs.get('flat').worldColumns.get('flat')), 'constant');
  const derived = chain.outputs.get('derived').worldColumns.get('derived');
  assert.equal(columnLayout(derived), 'dense');
  assert.equal(derived.values.length, baseTable.rows.length * 2);
  assert.deepEqual(valuesOf(chain.outputs.get('derived-projection').column), [[5, 5, 5, 5], [5, 5, 5, 5]]);

  for (const value of [null, Infinity]) {
    const invalidTable = { ...baseTable, rows: [{ key: 'bad', cells: { key: 'A', base: value } }] };
    const invalid = executeUnified(planUnified([
      sourceNode(invalidTable),
      generationNode('bound', 'source', recipe('bound', fixed(0), [{ kind: 'column', path: [], field: 'value', column: 'base' }]), ['w0', 'w1']),
    ]), new Map([['source', tableSource(invalidTable)]]));
    assert.equal(invalid.outputs.size, 0);
    assert.equal(invalid.diagnostics.at(-1).message, 'bound, row bad, world w0: Parameter value needs a present number value. (input parameters: value)');
  }

  // Empty rows and empty worlds preserve the table shape without creating dense buffers.
  const emptyRows = executeUnified(planUnified([
    sourceNode({ ...baseTable, rows: [] }),
    generationNode('flat', 'source', recipe('flat', fixed(7)), ['w0', 'w1']),
    generationNode('bound', 'source', recipe('bound', fixed(0), [{ kind: 'column', path: [], field: 'value', column: 'base' }]), ['w0', 'w1']),
  ]), new Map([['source', tableSource({ ...baseTable, rows: [] })]]));
  assert.deepEqual(emptyRows.diagnostics, []);
  for (const column of ['flat', 'bound']) {
    const view = emptyRows.outputs.get(column).worldColumns.get(column);
    assert.equal(view.values.length, 0);
    assert.equal(view.validity.length, 0);
  }
  const emptyWorlds = executeUnified(planUnified([
    sourceNode(baseTable),
    generationNode('flat', 'source', recipe('flat', fixed(7)), []),
    generationNode('bound', 'source', recipe('bound', fixed(0), [{ kind: 'column', path: [], field: 'value', column: 'base' }]), []),
  ]), new Map([['source', tableSource(baseTable)]]));
  assert.deepEqual(emptyWorlds.diagnostics, []);
  for (const column of ['flat', 'bound']) {
    const view = emptyWorlds.outputs.get(column).worldColumns.get(column);
    assert.equal(view.schema.world.keys.length, 0);
    assert.equal(view.values.length, 0);
    assert.equal(view.validity.length, 0);
  }
});

test('compact fixed draws support bounded summaries, table pages, captured replay and cloned snapshots', () => {
  const rows = Array.from({ length: 519 }, (_, index) => ({
    key: `row-${index}`, cells: { key: `K${index}`, base: index % 9, offset: index % 11 === 0 ? null : index % 5 },
  }));
  const draft = makeDraft(rows);
  draft.setFixedValue('2.5');
  draft.apply({
    kind: 'calculate-column', id: 'pre', label: 'Pre',
    formula: { version: 1, expression: {
      kind: 'binary', operation: 'add',
      left: { kind: 'column', column: 'base' }, right: { kind: 'column', column: 'offset' },
    } },
  });
  draft.apply(recipe('flat', fixed(0), [{ kind: 'variable', path: [], field: 'value', variable: 'fixed-value', type: 'number' }]));
  draft.apply(recipe('bound', fixed(0), [{ kind: 'column', path: [], field: 'value', column: 'base' }]));
  draft.apply({
    kind: 'calculate-column', id: 'post', label: 'Post',
    formula: { version: 1, expression: {
      kind: 'binary', operation: 'multiply',
      left: { kind: 'column', column: 'pre' }, right: { kind: 'fixed', type: 'ratio', value: 1 },
    } },
  });
  const revision = getTableRevision(draft.current(), draft.tableId);
  const manifest = draft.manifest(129, 128);
  const compiled = planProjectExecution(manifest.snapshot, { seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: ['world:0', 'world:1'] } }, revision.nodeId);
  const projected = executeUnified(planUnified([
    ...compiled.plan.nodes,
    projectionNode('project-flat', revision.nodeId, 'flat'),
    projectionNode('project-bound', revision.nodeId, 'bound'),
  ]), tableExecutionSources(compiled));
  assert.deepEqual(projected.diagnostics, []);
  const flatView = projected.outputs.get('project-flat').column;
  const boundView = projected.outputs.get('project-bound').column;
  assert.equal(columnLayout(flatView), 'constant');
  assert.equal(columnLayout(boundView), 'row');
  assert.deepEqual(summarizeOutput('project-bound', projected.outputs.get('project-bound'), 1).values, rows.slice(0, 100).map(row => row.cells.base));
  assert.ok(summarizeOutput('project-flat', projected.outputs.get('project-flat'), 1).values.every(value => value === 2.5));

  // Captured worker replay at the final one-world tail after cloning the manifest.
  const handler = createSimulationHandler();
  const replies = Array.from(handler.handle({ kind: 'run', manifest }));
  const complete = replies.at(-1);
  assert.equal(complete.kind, 'complete', complete.message);
  const lineageSummary = complete.lastWorld.find(item => item.node === revision.nodeId);
  assert.ok(lineageSummary);
  assert.equal(lineageSummary.rows, rows.length);
  assert.deepEqual(lineageSummary.values.slice(0, 10), rows.slice(0, 10).map(row => row.cells.base));
  const cloned = structuredClone(manifest);
  const tail = Array.from(createSimulationHandler().handle({ kind: 'replay', manifest: cloned, world: 128, target: revision.nodeId })).at(-1);
  assert.equal(tail.kind, 'replay', tail.message);
  assert.deepEqual(tail.value, lineageSummary);
  for (const world of [0, 31, 32, 127]) {
    const replay = Array.from(createSimulationHandler().handle({ kind: 'replay', manifest: cloned, world, target: revision.nodeId })).at(-1);
    assert.equal(replay.kind, 'replay', replay.message);
    assert.deepEqual(replay.value, lineageSummary);
  }
  const readFirstPage = (snapshot, target) => {
    const response = Array.from(createSimulationHandler().handle({
      kind: 'table-preview', manifest: snapshot,
      context: { table: draft.tableId, revision: target.id, target: target.nodeId, world: 128, page: 0 },
    })).at(-1);
    assert.equal(response.kind, 'table-preview', response.message);
    return response.value.table.rows;
  };
  const capturedRows = readFirstPage(manifest, revision);
  assert.equal(capturedRows[1].cells.flat, 2.5);
  assert.equal(capturedRows[1].cells.post, rows[1].cells.base + rows[1].cells.offset);
  assert.equal(capturedRows[0].cells.post, null);
  draft.setFixedValue('7');
  draft.apply({
    kind: 'calculate-column', id: 'post', label: 'Post',
    formula: { version: 1, expression: {
      kind: 'binary', operation: 'add',
      left: { kind: 'column', column: 'pre' }, right: { kind: 'fixed', type: 'ratio', value: 100 },
    } },
  }, { replaceCalculation: true });
  const editedRows = readFirstPage(draft.manifest(129), getTableRevision(draft.current(), draft.tableId));
  assert.equal(editedRows[1].cells.flat, 7);
  assert.equal(editedRows[1].cells.post, capturedRows[1].cells.post + 100);
  assert.deepEqual(readFirstPage(cloned, revision), capturedRows);
  assert.deepEqual(readFirstPage(JSON.parse(JSON.stringify(manifest)), revision), capturedRows);

  // Bounded table preview uses compact page-local execution without dense draw buffers.
  const previewDraft = makeDraft(rows);
  previewDraft.apply(recipe('flat', fixed(2.5)));
  previewDraft.apply(recipe('bound', fixed(0), [{ kind: 'column', path: [], field: 'value', column: 'base' }]));
  const previewRevision = getTableRevision(previewDraft.current(), previewDraft.tableId);
  const previewManifest = makeTablePreviewManifest(previewDraft.current(), previewDraft.tableId, previewRevision.id, 129, { makeJobId: () => 'preview-job' });
  const pageReply = Array.from(createSimulationHandler().handle({
    kind: 'table-preview', manifest: previewManifest,
    context: { table: previewDraft.tableId, revision: previewRevision.id, target: previewRevision.nodeId, world: 4, page: 1 }, requestId: 1,
  })).at(-1);
  assert.equal(pageReply.kind, 'table-preview', pageReply.message);
  assert.equal(pageReply.value.totalRows, rows.length);
  assert.deepEqual(pageReply.value.table.rows.map(row => row.key), rows.slice(100, 200).map(row => row.key));
  assert.deepEqual(pageReply.value.table.rows.map(row => row.cells.bound), rows.slice(100, 200).map(row => row.cells.base));
  const fullCompiled = planProjectExecution(
    previewManifest.snapshot,
    { seed: 'simulation-v1', worlds: { id: 'simulation-worlds', keys: ['world:4'] } }, previewRevision.nodeId,
  );
  const full = executePreviewTarget(fullCompiled.plan, tableExecutionSources(fullCompiled), previewRevision.nodeId, {
    tableRows: 10000, columnBytes: 64 * 1024 * 1024,
  });
  assert.equal(columnLayout(full.worldColumns.get('bound')), 'row');
  const prepared = prepareTablePreview(fullCompiled.plan, tableExecutionSources(fullCompiled), previewRevision.nodeId, {
    tableRows: 10000, columnBytes: 64 * 1024 * 1024,
  });
  assert.ok(prepared);
  const page = prepared.page('world:4', 100, 200);
  assert.equal(columnLayout(page.worldColumns.get('flat')), 'constant');
  assert.equal(columnLayout(page.worldColumns.get('bound')), 'row');
  assert.equal(page.worldColumns.get('flat').values.length, 1);
  assert.equal(page.worldColumns.get('bound').values.length, 100);
  assert.deepEqual(page.table.rows.map(row => row.key), full.table.rows.slice(100, 200).map(row => row.key));
  for (let row = 0; row < page.table.rows.length; row++) {
    const index = rows.findIndex(item => item.key === page.table.rows[row].key);
    assert.equal(readColumnValue(page.worldColumns.get('flat'), 0, row), 2.5);
    assert.equal(readColumnValue(page.worldColumns.get('bound'), 0, row), rows[index].cells.base);
  }
});

test('buffer budgets charge compact backing bytes and stochastic draws stay on the dense control path', () => {
  const table = {
    id: 'source', label: 'Source', keyColumn: 'key',
    columns: [{ id: 'key', label: 'Key', type: 'text' }, { id: 'base', label: 'Base', type: 'ratio' }],
    rows: [{ key: 'a', cells: { key: 'A', base: 1 } }, { key: 'b', cells: { key: 'B', base: 3 } }],
  };
  const schema = schemaForTable(table);
  const source = { id: 'source', operator: 'table.source', inputs: [], params: { source: 'source', tableSchema: schema } };
  const constantPlan = planUnified([source, generationNode('draw', 'source', recipe('draw', fixed(4)), ['w0', 'w1', 'w2'])]);
  assert.match(executeUnified(constantPlan, new Map([['source', tableSource(table)]]), { columnBytes: 8, tableRows: 10 }).diagnostics.at(-1).message, /budget/);
  const constant = executeUnified(constantPlan, new Map([['source', tableSource(table)]]), { columnBytes: 9, tableRows: 10 });
  assert.deepEqual(constant.diagnostics, []);
  assert.equal(columnLayout(constant.outputs.get('draw').worldColumns.get('draw')), 'constant');

  const rowPlan = planUnified([source, generationNode('draw', 'source', recipe('draw', fixed(0), [{ kind: 'column', path: [], field: 'value', column: 'base' }]), ['w0', 'w1', 'w2'])]);
  assert.match(executeUnified(rowPlan, new Map([['source', tableSource(table)]]), { columnBytes: 17, tableRows: 10 }).diagnostics.at(-1).message, /budget/);
  const row = executeUnified(rowPlan, new Map([['source', tableSource(table)]]), { columnBytes: 18, tableRows: 10 });
  assert.deepEqual(row.diagnostics, []);
  assert.equal(columnLayout(row.outputs.get('draw').worldColumns.get('draw')), 'row');
  assert.deepEqual(valuesOf(row.outputs.get('draw').worldColumns.get('draw')), [[1, 3], [1, 3], [1, 3]]);

  const distribution = { kind: 'uniform', parameters: { lower: 0.25, upper: 0.75 } };
  const keys = ['w0', 'w1', 'w2'];
  const stochasticPlan = planUnified([source, generationNode('draw', 'source', recipe('draw', distribution), keys)]);
  const first = executeUnified(stochasticPlan, new Map([['source', tableSource(table)]]));
  assert.deepEqual(first.diagnostics, []);
  const draw = first.outputs.get('draw').worldColumns.get('draw');
  assert.equal(columnLayout(draw), 'dense');
  assert.equal(draw.values.length, 6);
  const samplers = table.rows.map(row => compileDistribution(distribution, {
    seed: 'fixed-broadcast', binding: 'draw', stream: 'generate-column', source: row.key,
  }));
  assert.deepEqual(valuesOf(draw), keys.map(key => samplers.map(sample => sample(key, 0))));
});

test('generator.draw emits compact fixed draws with constant and source-override row layouts', () => {
  const table = {
    id: 'source', label: 'Source', keyColumn: 'key',
    columns: [{ id: 'key', label: 'Key', type: 'text' }],
    rows: [{ key: 'a', cells: { key: 'A' } }, { key: 'b', cells: { key: 'B' } }],
  };
  const source = sourceNode(table);
  const project = { generators: [{ id: 'g', label: 'G', distribution: fixed(6) }], variables: [] };
  const baseNode = {
    id: 'draw-node', operation: 'generator.draw', references: [{ kind: 'generator', id: 'g' }],
    execution: { generator: { stream: 'draw-stream' } },
  };
  const makeNode = (overrides = []) => ({
    id: 'draw', operator: 'generator.draw', inputs: ['source'],
    params: { generator: {
      seed: 'draw-seed', worlds: worlds(['w0', 'w1', 'w2']),
      resolved: resolveGenerator(project, { ...baseNode, execution: { generator: { stream: 'draw-stream', ...(overrides.length && { overrides }) } } }),
    } },
  });
  const constant = executeUnified(planUnified([source, makeNode()]), new Map([['source', tableSource(table)]]));
  assert.deepEqual(constant.diagnostics, []);
  const constantColumn = constant.outputs.get('draw').column;
  assert.equal(columnLayout(constantColumn), 'constant');
  assert.equal(constantColumn.values.length, 1);
  assert.equal(constantColumn.values[0], 6);
  assert.deepEqual(valuesOf(constantColumn), [[6, 6], [6, 6], [6, 6]]);
  const overridden = executeUnified(planUnified([source, makeNode([{
    source: 'a', fields: [{ path: [], kind: 'fixed', parameters: { value: 8 } }],
  }])]), new Map([['source', tableSource(table)]]));
  assert.deepEqual(overridden.diagnostics, []);
  const rowColumn = overridden.outputs.get('draw').column;
  assert.equal(columnLayout(rowColumn), 'row');
  assert.deepEqual([...rowColumn.values], [8, 6]);
  assert.deepEqual(valuesOf(rowColumn), [[8, 6], [8, 6], [8, 6]]);
});

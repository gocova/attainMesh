import assert from 'node:assert/strict';
import test from 'node:test';
import { executeUnified, planUnified } from '../../src/core/unified.ts';
import { columnOffset, worldView } from '../../src/core/columnar.ts';
import { commitTableCommand, getTableRevision, planProjectExecution, seedTableGraph, tableExecutionSources } from '../../src/model/table-graph.ts';
import { makeManifest } from '../../src/services/simulation-manifest.ts';
import { applyTableCommand, exportCsv } from '../../src/model/table.ts';

const table = {
  id: 'roster', label: 'Roster', columns: [
    { id: 'expectation', label: 'Expected', type: 'ratio' },
    { id: 'clamp', label: 'Clamp', type: 'boolean' },
  ],
  rows: [
    { key: 'A', cells: { expectation: 0.8, clamp: true } },
    { key: 'B', cells: { expectation: 1.2, clamp: false } },
  ],
};
const volatility = { id: 'sd', name: 'Volatility', type: 'percentage', value: 0 };
const recipe = {
  kind: 'generate-column', id: 'draw', label: 'Draw',
  distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } },
  bindings: [
    { kind: 'column', path: [], field: 'center', column: 'expectation' },
    { kind: 'column', path: [], field: 'clampZero', column: 'clamp' },
    { kind: 'variable', path: [], field: 'sd', variable: 'sd', type: 'percentage' },
  ],
};
function fixture(rows = table.rows, variables = [volatility]) {
  let serial = 0;
  const next = () => `id-${++serial}`;
  let draft = seedTableGraph({ revision: 0, diagnostics: [], project: {
    id: 'project', label: 'Test', tables: [{ ...table, rows }], programs: [], scenarios: [], policies: [], variables,
  } }, next);
  const apply = (command, node) => {
    draft = commitTableCommand(draft, table.id, getTableRevision(draft, table.id).id, command, next, { nodeId: node });
    return getTableRevision(draft, table.id);
  };
  const capture = () => makeManifest(draft, table.id, getTableRevision(draft, table.id).id, 2);
  return { apply, capture, current: () => draft };
}
function run(manifest, worlds, target, extra = [], limits) {
  const compiled = planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: worlds },
  }, target);
  const plan = extra.length ? planUnified([...compiled.plan.nodes, ...extra]) : compiled.plan;
  return executeUnified(plan, tableExecutionSources(compiled), limits);
}
function columnValues(column) {
  const rows = column.schema.entity.keys.length;
  return column.schema.world.keys.flatMap((_, world) => Array.from({ length: rows }, (_, row) => {
    const index = columnOffset(column, world, row);
    return column.validity[index] ? column.values[index] : null;
  }));
}
const draws = (run, node, column = 'draw') => columnValues(run.outputs.get(node).worldColumns.get(column));

test('sort commits stable typed order, rejects world keys and replays world buffers by row', () => {
  const mixed = { id: 'mixed', label: 'Mixed', columns: [
    { id: 'n', label: 'Number', type: 'ratio' }, { id: 't', label: 'Text', type: 'text' }, { id: 'b', label: 'Bool', type: 'boolean' },
  ], rows: [
    { key: 'a', cells: { n: 0, t: '02', b: false } }, { key: 'b', cells: { n: -1, t: '', b: true } },
    { key: 'c', cells: { n: 0, t: '2', b: false } }, { key: 'd', cells: { n: null, t: 'x', b: true } },
    { key: 'e', cells: { n: 0, t: '02', b: true } }, { key: 'f', cells: { n: 0, t: '02', b: true } },
  ] };
  const command = { kind: 'sort-rows', keys: [{ column: 'n', direction: 'ascending' }, { column: 't', direction: 'descending' }, { column: 'b', direction: 'descending' }] };
  const sorted = applyTableCommand(mixed, command);
  assert.deepEqual(sorted.rows.map(row => row.key), ['b', 'c', 'e', 'f', 'a', 'd']);
  assert.deepEqual(exportCsv(sorted).trim().split('\r\n').slice(1), ['-1,"",true', '0,"2",false', '0,"02",true', '0,"02",true', '0,"02",false', ',"x",true']);
  assert.deepEqual(applyTableCommand(mixed, { kind: 'sort-rows', keys: [{ column: 'n', direction: 'descending' }] }).rows.map(row => row.key), ['a', 'c', 'e', 'f', 'b', 'd']);
  const { apply, capture, current } = fixture(undefined, [{ ...volatility, value: 0.4 }]);
  apply(recipe, 'generate');
  const before = current();
  assert.throws(() => apply({ kind: 'sort-rows', keys: [{ column: 'draw', direction: 'ascending' }] }), /Sort key 1.*varies/);
  assert.equal(current(), before);
  const old = capture();
  const result = apply({ kind: 'sort-rows', keys: [{ column: 'expectation', direction: 'descending' }] }, 'sort');
  assert.deepEqual(result.table.rows.map(row => row.key), ['B', 'A']);
  assert.equal(current().project.tableGraph.nodes.length, before.project.tableGraph.nodes.length + 1);
  assert.equal(current().project.tableGraph.revisions.length, before.project.tableGraph.revisions.length + 1);
  const sortedManifest = capture(), worlds = ['world:0', 'world:1'];
  const original = draws(run(old, worlds, 'generate'), 'generate');
  const replay = run(sortedManifest, worlds, 'sort');
  assert.deepEqual(replay.diagnostics, []);
  assert.deepEqual(draws(replay, 'sort'), [original[1], original[0], original[3], original[2]]);
  const downstream = run(sortedManifest, worlds, 'sort', [{ id: 'projection', operator: 'table.column', inputs: ['sort'], params: { column: 'draw' } }]);
  assert.deepEqual(downstream.diagnostics, []);
  assert.deepEqual(downstream.outputs.get('projection').column.schema.entity.keys, ['B', 'A']);
  assert.deepEqual(columnValues(downstream.outputs.get('projection').column), [original[1], original[0], original[3], original[2]]);
  assert.deepEqual(draws(run(sortedManifest, ['world:1'], 'sort'), 'sort'), [original[3], original[2]]);
  assert.deepEqual(run(sortedManifest, worlds, 'sort', [], { columnBytes: 44, tableRows: 10 }).diagnostics, []);
  assert.match(run(sortedManifest, worlds, 'sort', [], { columnBytes: 43, tableRows: 10 }).diagnostics[0].message, /budget/);
});

test('generate uses captured variables, row values and upstream world buffers, and projects into arithmetic', () => {
  const { apply, capture } = fixture();
  const first = apply(recipe, 'generate');
  assert.deepEqual(first.table.columns.at(-1), { id: 'draw', label: 'Draw', type: 'ratio', worldVarying: true });
  assert.equal(first.table.rows[0].cells.draw, undefined);
  apply({ ...recipe, id: 'derived', label: 'Derived', bindings: [
    { kind: 'column', path: [], field: 'center', column: 'draw' },
  ], distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0, clampZero: true } } }, 'derived');
  const manifest = capture();
  assert.deepEqual(manifest.snapshot.variables, [volatility]);
  const result = run(manifest, ['world:0', 'world:1'], 'derived', [
    { id: 'p', operator: 'table.column', inputs: ['derived'], params: { column: 'derived' } },
    { id: 'two', operator: 'constant', inputs: [], params: { constant: { value: 2, unit: 'ratio' } } },
    { id: 'scale', operator: 'multiply', inputs: ['p', 'two'] },
  ]);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(draws(result, 'derived', 'derived'), [0.8, 1.2, 0.8, 1.2]);
  assert.deepEqual([...result.outputs.get('scale').column.values], [1.6, 2.4, 1.6, 2.4]);
  assert.deepEqual(draws(run(manifest, ['world:1'], 'derived'), 'derived', 'derived'), [0.8, 1.2]);
  assert.match(run(manifest, ['world:0', 'world:1'], 'derived', [], { columnBytes: 35, tableRows: 10 }).diagnostics[0].message, /budget/);
});

test('draw addresses survive batch splits, row reordering and upstream filtering', () => {
  const noisy = { ...volatility, value: 0.4 };
  const create = (rows, filter) => {
    const { apply, capture } = fixture(rows, [noisy]);
    if (filter) apply({ kind: 'filter', column: 'expectation', operator: 'lt', value: 1 }, 'filter');
    apply(recipe, 'generate');
    return capture();
  };
  const original = create(table.rows);
  const batch = draws(run(original, ['world:0', 'world:1'], 'generate'), 'generate');
  assert.notDeepEqual(batch.slice(0, 2), batch.slice(2));
  assert.deepEqual(draws(run(original, ['world:1'], 'generate'), 'generate'), batch.slice(2));
  assert.deepEqual(draws(run(create(table.rows.toReversed()), ['world:1'], 'generate'), 'generate'), batch.slice(2).reverse());
  assert.deepEqual(draws(run(create(table.rows, true), ['world:1'], 'generate'), 'generate'), [batch[2]]);
  assert.deepEqual(draws(run(create([], true), ['world:1'], 'generate'), 'generate'), []);
});

test('invalid recipes fail atomically and filter forwards only matching world columns', () => {
  assert.throws(() => fixture().apply({ ...recipe, bindings: [{ kind: 'column', path: [], field: 'center', column: 'clamp' }] }), /center.*compatible/);
  assert.throws(() => fixture(undefined, []).apply(recipe), /sd.*project variable/);
  assert.throws(() => fixture([{ key: 'missing', cells: {} }]).apply(recipe), /row missing, world world:0: Parameter center/);
  assert.throws(() => fixture(undefined, [{ ...volatility, value: -1 }]).apply(recipe), /Standard deviation must be nonnegative/);
  const { apply, capture, current } = fixture();
  apply(recipe, 'generate');
  const original = current();
  assert.throws(() => apply({ kind: 'filter', column: 'draw', operator: 'lt', value: 1 }), /cannot consume/);
  assert.throws(() => apply({ kind: 'range', row: 0, column: 2, values: [['2']] }), /Generated columns are read-only/);
  assert.throws(() => apply({ kind: 'edit-cells', edits: [{ rowId: 'A', columnId: 'draw', value: '2' }] }), /Generated columns are read-only/);
  assert.equal(current(), original);
  apply({ kind: 'filter', column: 'expectation', operator: 'lt', value: 1 }, 'filter');
  const worlds = ['world:0', 'world:1'];
  const filtered = capture();
  assert.deepEqual(draws(run(filtered, worlds, 'filter', [], { columnBytes: 40, tableRows: 10 }), 'filter'), [0.8, 0.8]);
  assert.match(run(filtered, worlds, 'filter', [], { columnBytes: 39, tableRows: 10 }).diagnostics[0].message, /budget/);
  apply({ kind: 'edit-cells', edits: [{ rowId: 'A', columnId: 'expectation', value: '0.9' }] }, 'edit');
  const result = run(capture(), worlds, 'edit');
  assert.equal(result.outputs.get('edit').table.rows[0].cells.expectation, 0.9);
  assert.deepEqual(draws(result, 'edit'), [0.8, 0.8]);
});

test('validates scalar constraints on an empty input and defers only row-dependent constraints', () => {
  const empty = fixture([], [{ ...volatility, value: -1 }]);
  const original = empty.current();
  assert.throws(() => empty.apply(recipe), /Standard deviation must be nonnegative/);
  assert.equal(empty.current(), original);
  const { apply, capture } = fixture([]);
  apply({ ...recipe, distribution: { kind: 'uniform', parameters: { lower: 2, upper: 1 } },
    bindings: [{ kind: 'column', path: [], field: 'upper', column: 'expectation' }],
  }, 'generate');
  const result = run(capture(), ['world:0'], 'generate');
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(draws(result, 'generate'), []);
  assert.equal(result.outputs.get('generate').table.columns.at(-1).worldVarying, true);
  assert.throws(() => fixture().apply({ ...recipe, distribution: { kind: 'uniform', parameters: { lower: 2, upper: 1 } },
    bindings: [{ kind: 'column', path: [], field: 'upper', column: 'expectation' }],
  }), /row A, world world:0: Bounds must be increasing/);
});

test('a downstream parameter reads the upstream value for its specific row and world', () => {
  const { apply, capture } = fixture(table.rows, [{ ...volatility, value: 0.3 }]);
  apply(recipe, 'generate');
  apply({ ...recipe, id: 'derived', label: 'Derived',
    distribution: { kind: 'fixed', parameters: { value: 0 } },
    bindings: [{ kind: 'column', path: [], field: 'value', column: 'draw' }],
  }, 'derived');
  const manifest = capture(), worlds = ['world:0', 'world:1', 'world:2'];
  const batch = run(manifest, worlds, 'derived');
  const upstream = draws(batch, 'generate');
  assert.notDeepEqual(upstream.slice(0, 2), upstream.slice(2, 4));
  assert.deepEqual(draws(batch, 'derived', 'derived'), upstream);
  assert.deepEqual(draws(run(manifest, ['world:1'], 'derived'), 'derived', 'derived'), upstream.slice(2, 4));
});

test('reordered columns share backing storage and maps across chained row changes', () => {
  const { apply, capture } = fixture(table.rows, [{ ...volatility, value: 0.3 }]);
  apply(recipe, 'generate');
  apply({ ...recipe, id: 'other', label: 'Other' }, 'other');
  apply({ kind: 'sort-rows', keys: [{ column: 'expectation', direction: 'descending' }] }, 'sort');
  apply({ ...recipe, id: 'derived', label: 'Derived',
    distribution: { kind: 'fixed', parameters: { value: 0 } },
    bindings: [{ kind: 'column', path: [], field: 'value', column: 'draw' }],
  }, 'derived');
  apply({ kind: 'filter', column: 'expectation', operator: 'lt', value: 1 }, 'filter');
  const worlds = ['world:0', 'world:1', 'world:2'];
  const result = run(capture(), worlds, 'filter', [
    { id: 'p', operator: 'table.column', inputs: ['filter'], params: { column: 'draw' } },
    { id: 'two', operator: 'constant', inputs: [], params: { constant: { value: 2, unit: 'ratio' } } },
    { id: 'scale', operator: 'multiply', inputs: ['p', 'two'] },
  ]);
  assert.deepEqual(result.diagnostics, []);
  const original = result.outputs.get('generate').worldColumns.get('draw');
  const filtered = result.outputs.get('filter').worldColumns;
  const draw = filtered.get('draw'), derived = filtered.get('derived');
  assert.equal(draw.values, original.values);
  assert.equal(draw.validity, original.validity);
  assert.equal(draw.rows, filtered.get('other').rows);
  assert.deepEqual([...draw.rows.indices], [0]);
  assert.deepEqual([...derived.rows.indices], [1]);
  const expected = columnValues(original).filter((_, index) => index % 2 === 0);
  assert.deepEqual(columnValues(draw), expected);
  assert.deepEqual(columnValues(derived), expected);
  assert.deepEqual(columnValues(result.outputs.get('scale').column), expected.map(value => value * 2));
  const viewed = worldView(draw, 'world:1');
  assert.equal(viewed.values.buffer, original.values.buffer);
  assert.deepEqual(columnValues(viewed), [expected[1]]);
});

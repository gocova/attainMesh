import test from 'node:test';
import assert from 'node:assert/strict';
import { concatTables } from '../../src/model/table-concat.ts';
import { commitTableCommand, getTableRevision, seedTableGraph, captureProjectExecution, planProjectExecution, tableExecutionSources, updateTableJoin } from '../../src/model/table-graph.ts';
import { exportCsv } from '../../src/model/table.ts';
import { executeUnified, planUnified, schemaForTable } from '../../src/core/unified.ts';
import { columnOffset, readColumnValue } from '../../src/core/columnar.ts';

const a = { id: 'a', label: 'A', columns: [{ id: 'name', label: 'Name', type: 'text' }, { id: 'value', label: 'Value', type: 'ratio' }], rows: [
  { key: 'same', cells: { name: 'Z', value: 2 } }, { key: 'a2', cells: { name: 'A', value: null } },
] };
const b = { id: 'b', label: 'B', columns: [{ id: 'num', label: 'Value', type: 'ratio' }, { id: 'who', label: 'Name', type: 'text' }, { id: 'extra', label: 'Extra', type: 'text' }], rows: [
  { key: 'same', cells: { who: 'A', num: 3, extra: '' } }, { key: 'b2', cells: { who: 'A', num: 3, extra: 'x' } },
] };
const append = { kind: 'concat', mode: 'append', mappings: [{ left: 'name', right: 'who' }, { left: 'value', right: 'num' }], includeUnmatched: true, columns: [{ source: 'extra', output: 'extra', label: 'Extra' }] };
const side = { kind: 'concat', mode: 'columns', mappings: [], includeUnmatched: false, columns: [{ source: 'who', output: 'bname', label: 'Name (B)' }, { source: 'num', output: 'bnum', label: 'Value (B)' }] };

test('concat maps typed columns, preserves duplicates, and checks positional row counts', () => {
  const output = concatTables({ ...a, keyColumn: 'name' }, b, append).table;
  assert.deepEqual(output.rows.map(row => [row.cells.name, row.cells.value, row.cells.extra]), [['Z', 2, null], ['A', null, null], ['A', 3, ''], ['A', 3, 'x']]);
  assert.equal(new Set(output.rows.map(row => row.key)).size, 4);
  assert.equal(output.keyColumn, undefined);
  assert.throws(() => concatTables(a, b, { ...append, includeUnmatched: false, columns: [] }), /Map all/);
  assert.throws(() => concatTables(a, b, { ...append, mappings: [{ left: 'name', right: 'num' }] }), /same type/);
  const moneyA = { ...a, columns: [{ id: 'value', label: 'Value', type: 'money', currency: 'USD' }] };
  const moneyB = { ...b, columns: [{ id: 'num', label: 'Value', type: 'money', currency: 'EUR' }] };
  assert.throws(() => concatTables(moneyA, moneyB, { ...append, mappings: [{ left: 'value', right: 'num' }], columns: [] }), /currency/);
  const combined = concatTables(a, b, side).table;
  assert.deepEqual(combined.rows.map(row => [row.key, row.cells.name, row.cells.bname, row.cells.bnum]), [['same', 'Z', 'A', 3], ['a2', 'A', 'A', 3]]);
  assert.throws(() => concatTables(a, { ...b, rows: b.rows.slice(0, 1) }, side), /A has 2 rows; Input B has 1/);
  assert.equal(concatTables({ ...a, rows: [] }, { ...b, rows: [] }, side).rowCount, 0);
  assert.equal(concatTables({ ...a, rows: [] }, b, append).rowCount, 2);
  assert.equal(concatTables(a, { ...b, rows: [] }, append).rowCount, 2);
});

test('append keeps a business key only when the complete output has unique visible keys', () => {
  const keyed = { ...a, keyColumn: 'name' };
  const unique = { ...b, rows: b.rows.map((row, index) => ({ ...row, cells: { ...row.cells, who: `B${index}` } })) };
  assert.equal(concatTables(keyed, unique, append).table.keyColumn, 'name');
  assert.equal(concatTables(keyed, b, append, 1).table.keyColumn, undefined);
  const hidden = { ...unique, rows: [{ ...unique.rows[0], generatedCells: ['who'] }, unique.rows[1]] };
  const hiddenOutput = concatTables(keyed, hidden, append).table;
  assert.equal(hiddenOutput.keyColumn, undefined);
  assert.equal(hiddenOutput.rows[2].cells.name, null);

  let n = 0;
  const id = () => `key-${++n}`;
  const base = seedTableGraph({ revision: 0, diagnostics: [], project: { id: 'p', label: 'P', tables: [keyed, unique], programs: [], scenarios: [], policies: [] } }, id);
  const left = getTableRevision(base, 'a'), right = getTableRevision(base, 'b');
  const draft = commitTableCommand(base, 'a', left.id, append, id, { inputB: right.id });
  const revision = getTableRevision(draft, 'a');
  assert.equal(revision.table.keyColumn, 'name');
  const plan = planProjectExecution(captureProjectExecution(draft.project, 'a', revision.id), undefined, revision.nodeId);
  const result = executeUnified(plan.plan, tableExecutionSources(plan));
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.outputs.get(revision.nodeId).table, revision.table);
});

test('concat graph uses both revisions and preserves world values and nulls across replay', () => {
  let nextId = 0; const id = () => `id-${++nextId}`;
  let draft = seedTableGraph({ revision: 0, diagnostics: [], project: { id: 'p', label: 'P', tables: [a, b], programs: [], scenarios: [], policies: [] } }, id);
  const aRoot = getTableRevision(draft, 'a'), bRoot = getTableRevision(draft, 'b');
  const generator = { kind: 'generate-column', id: 'draw', label: 'Draw', distribution: { kind: 'gaussian', parameters: { center: 4, sd: 0.3, clampZero: false } }, bindings: [] };
  draft = commitTableCommand(draft, 'a', aRoot.id, generator, id, { nodeId: 'gen' });
  const generated = getTableRevision(draft, 'a');
  const recipe = { ...append, includeUnmatched: true, columns: [{ source: 'extra', output: 'extra', label: 'Extra' }] };
  draft = commitTableCommand(draft, 'a', generated.id, recipe, id, { nodeId: 'concat', inputB: bRoot.id });
  const revision = getTableRevision(draft, 'a');
  const node = draft.project.tableGraph.nodes.find(item => item.id === 'concat');
  assert.deepEqual([node.input, node.inputB, node.output], [generated.id, bRoot.id, revision.id]);
  const snapshot = captureProjectExecution(draft.project, 'a', revision.id);
  const run = worlds => {
    const compiled = planProjectExecution(snapshot, { seed: 'test', worlds: { id: 'simulation-worlds', keys: worlds } }, 'concat');
    return executeUnified(compiled.plan, tableExecutionSources(compiled));
  };
  const batch = run(['world:0', 'world:1']);
  assert.deepEqual(batch.diagnostics, []);
  const out = batch.outputs.get('concat'), col = out.worldColumns.get('draw');
  const values = (column, world) => column.schema.entity.keys.map((_, row) => { const offset = columnOffset(column, world, row); return column.validity[offset] ? column.values[offset] : null; });
  assert.deepEqual(values(col, 0).slice(2), [null, null]);
  assert.deepEqual(values(col, 1).slice(2), [null, null]);
  assert.deepEqual(values(run(['world:1']).outputs.get('concat').worldColumns.get('draw'), 0), values(col, 1));
  const plan = planProjectExecution(snapshot, { seed: 'test', worlds: { id: 'simulation-worlds', keys: ['world:0'] } }, 'concat');
  const projected = executeUnified(planUnified([...plan.plan.nodes, { id: 'project', operator: 'table.column', inputs: ['concat'], params: { column: 'draw' } }]), tableExecutionSources(plan));
  assert.deepEqual(projected.diagnostics, []);
  assert.deepEqual(values(projected.outputs.get('project').column, 0), values(col, 0));
  const sideDraft = commitTableCommand(draft, 'a', generated.id, side, id, { nodeId: 'side', inputB: bRoot.id });
  const sideRevision = getTableRevision(sideDraft, 'a');
  const sideSnapshot = captureProjectExecution(sideDraft.project, 'a', sideRevision.id);
  const compiled = planProjectExecution(sideSnapshot, { seed: 'test', worlds: { id: 'simulation-worlds', keys: ['world:0', 'world:1'] } }, 'side');
  const sided = executeUnified(compiled.plan, tableExecutionSources(compiled));
  assert.deepEqual(sided.diagnostics, []);
  assert.equal(sided.outputs.get('side').worldColumns.get('draw').values, sided.outputs.get('gen').worldColumns.get('draw').values);
  assert.deepEqual(sided.outputs.get('side').table.rows.map(row => row.key), ['same', 'a2']);
});

test('concat respects filtered row counts, world alignment, row indexes and buffer limits', () => {
  let next = 0; const id = () => `n${++next}`;
  let draft = seedTableGraph({ revision: 0, diagnostics: [], project: { id: 'p', label: 'P', tables: [a, b], programs: [], scenarios: [], policies: [] } }, id);
  const a0 = getTableRevision(draft, 'a'), b0 = getTableRevision(draft, 'b');
  draft = commitTableCommand(draft, 'a', a0.id, { kind: 'filter', column: 'name', operator: 'eq', value: 'Z' }, id);
  const filtered = getTableRevision(draft, 'a');
  assert.throws(() => commitTableCommand(draft, 'a', filtered.id, side, id, { inputB: b0.id }), /Input A has 1 rows; Input B has 2 rows/);
  const recipe = column => ({ kind: 'generate-column', id: column, label: column, distribution: { kind: 'gaussian', parameters: { center: 2, sd: 0.3, clampZero: false } }, bindings: [] });
  draft = commitTableCommand(draft, 'a', a0.id, recipe('leftdraw'), id, { nodeId: 'leftgen' });
  const agen = getTableRevision(draft, 'a');
  draft = commitTableCommand(draft, 'b', b0.id, recipe('rightdraw'), id, { nodeId: 'rightgen' });
  const bgen = getTableRevision(draft, 'b');
  draft = commitTableCommand(draft, 'b', bgen.id, { kind: 'sort-rows', keys: [{ column: 'who', direction: 'descending' }, { column: 'extra', direction: 'descending' }] }, id, { nodeId: 'sorted' });
  const sorted = getTableRevision(draft, 'b');
  const pair = { ...side, columns: [...side.columns, { source: 'rightdraw', output: 'rightdraw', label: 'rightdraw' }] };
  draft = commitTableCommand(draft, 'a', agen.id, pair, id, { nodeId: 'paired', inputB: sorted.id });
  const rev = getTableRevision(draft, 'a'), snapshot = captureProjectExecution(draft.project, 'a', rev.id);
  const run = worlds => { const compiled = planProjectExecution(snapshot, { seed: 'seed', worlds: { id: 'simulation-worlds', keys: worlds } }, 'paired'); return executeUnified(compiled.plan, tableExecutionSources(compiled)); };
  const batch = run(['world:0', 'world:1']), single = run(['world:1']);
  assert.deepEqual(batch.diagnostics, []);
  for (const name of ['leftdraw', 'rightdraw']) {
    const actual = batch.outputs.get('paired').worldColumns.get(name), replay = single.outputs.get('paired').worldColumns.get(name);
    assert.deepEqual([0, 1].map(i => actual.values[columnOffset(actual, 1, i)]), [0, 1].map(i => replay.values[columnOffset(replay, 0, i)]));
  }
  assert.equal(batch.outputs.get('paired').worldColumns.get('rightdraw').values, batch.outputs.get('rightgen').worldColumns.get('rightdraw').values);
  const rightSource = batch.outputs.get('rightgen').worldColumns.get('rightdraw');
  const paired = batch.outputs.get('paired').worldColumns.get('rightdraw');
  assert.deepEqual([0, 1].map(row => paired.values[columnOffset(paired, 1, row)]), [1, 0].map(row => rightSource.values[columnOffset(rightSource, 1, row)]));
  assert.deepEqual(batch.outputs.get('paired').table.rows.map(row => row.cells.extra), [undefined, undefined]);
  const compiled = planProjectExecution(snapshot, { seed: 'seed', worlds: { id: 'simulation-worlds', keys: ['world:0', 'world:1'] } }, 'paired');
  assert.match(executeUnified(compiled.plan, tableExecutionSources(compiled), { columnBytes: 71, tableRows: 10 }).diagnostics[0].message, /budget/);
  const sources = [a, b].map(table => ({ id: table.id, operator: 'table.source', inputs: [], params: { source: table.id, tableSchema: schemaForTable(table) } }));
  const filter = { id: 'filter', operator: 'table.filter', inputs: ['a'], params: { command: { kind: 'filter', column: 'name', operator: 'eq', value: 'Z' } } };
  const concat = { id: 'concat', operator: 'table.concat', inputs: ['filter', 'b'], params: { command: side } };
  const plan = planUnified([...sources, filter, concat]);
  assert.deepEqual(plan.diagnostics, []);
  const result = executeUnified(plan, new Map([['a', { kind: 'table', table: a }], ['b', { kind: 'table', table: b }]]));
  assert.match(result.diagnostics[0].message, /Input A has 1 rows; Input B has 2 rows/);
  assert.equal(result.outputs.size, 0);
});

test('append broadcasts invariant and null cells into a mapped generated output', () => {
  let serial = 0; const id = () => `x${++serial}`;
  const withHidden = { ...a, rows: [a.rows[0], { ...a.rows[1], cells: { ...a.rows[1].cells, value: 9 }, generatedCells: ['value'] }] };
  let draft = seedTableGraph({ revision: 0, diagnostics: [], project: { id: 'p', label: 'P', tables: [withHidden, b], programs: [], scenarios: [], policies: [] } }, id);
  const a0 = getTableRevision(draft, 'a'), b0 = getTableRevision(draft, 'b');
  draft = commitTableCommand(draft, 'b', b0.id, { kind: 'generate-column', id: 'random', label: 'Random', distribution: { kind: 'gaussian', parameters: { center: 5, sd: 0.3, clampZero: false } }, bindings: [] }, id, { nodeId: 'generate-b' });
  const bgen = getTableRevision(draft, 'b');
  const command = { kind: 'concat', mode: 'append', includeUnmatched: true, mappings: [{ left: 'name', right: 'who' }, { left: 'value', right: 'random' }], columns: [{ source: 'num', output: 'num', label: 'Other value' }, { source: 'extra', output: 'extra', label: 'Extra' }] };
  draft = commitTableCommand(draft, 'a', a0.id, command, id, { nodeId: 'append', inputB: bgen.id });
  const rev = getTableRevision(draft, 'a'), snapshot = captureProjectExecution(draft.project, 'a', rev.id);
  assert.ok(rev.table.rows.every(row => !Object.hasOwn(row.cells, 'value')));
  assert.equal(exportCsv(rev.table).split('\r\n')[1], '"Z",,,');
  const run = worlds => { const compiled = planProjectExecution(snapshot, { seed: 'seed', worlds: { id: 'simulation-worlds', keys: worlds } }, 'append'); return executeUnified(compiled.plan, tableExecutionSources(compiled)); };
  const batch = run(['world:0', 'world:1']), replay = run(['world:1']);
  assert.deepEqual(batch.diagnostics, []);
  const output = batch.outputs.get('append').worldColumns.get('value'), source = batch.outputs.get('generate-b').worldColumns.get('random');
  for (let world = 0; world < 2; world++) {
    const get = (column, w, row) => { const index = columnOffset(column, w, row); return column.validity[index] ? column.values[index] : null; };
    assert.deepEqual([0, 1, 2, 3].map(i => get(output, world, i)), [2, null, get(source, world, 0), get(source, world, 1)]);
    if (world === 1) assert.deepEqual([0, 1, 2, 3].map(i => get(output, 1, i)), [0, 1, 2, 3].map(i => get(replay.outputs.get('append').worldColumns.get('value'), 0, i)));
  }
});

test('updating a join refreshes its downstream concat with a pinned generated input', () => {
  let serial = 0;
  const id = () => `join-${++serial}`;
  const distinct = { ...b, rows: [{ ...b.rows[0], cells: { who: 'Z', num: 3, extra: 'original' } }, b.rows[1]] };
  let draft = seedTableGraph({ revision: 0, diagnostics: [], project: { id: 'p', label: 'P', tables: [a, distinct], programs: [], scenarios: [], policies: [] } }, id);
  const a0 = getTableRevision(draft, 'a'), b0 = getTableRevision(draft, 'b');
  const join = { kind: 'join', rules: [{ left: 'name', right: 'who' }], columns: ['extra'] };
  draft = commitTableCommand(draft, 'a', a0.id, join, id, { inputB: b0.id });
  const joined = getTableRevision(draft, 'a');
  draft = commitTableCommand(draft, 'b', b0.id, {
    kind: 'generate-column', id: 'draw', label: 'Draw', distribution: { kind: 'fixed', parameters: { value: 4 } }, bindings: [],
  }, id);
  const generated = getTableRevision(draft, 'b');
  draft = commitTableCommand(draft, 'a', joined.id, { ...side, columns: [{ source: 'draw', output: 'draw', label: 'Draw' }] }, id, { inputB: generated.id });
  const original = getTableRevision(draft, 'a');
  draft = commitTableCommand(draft, 'b', b0.id, { kind: 'range', row: 0, column: 2, values: [['updated']] }, id);
  const updated = updateTableJoin(draft, joined.nodeId, a0.id, getTableRevision(draft, 'b').id, join);
  const current = getTableRevision(updated, 'a');
  assert.equal(current.id, original.id);
  assert.equal(original.table.rows[0].cells.extra, 'original');
  assert.equal(current.table.rows[0].cells.extra, 'updated');
  assert.equal(updated.project.tableGraph.nodes.find(node => node.id === current.nodeId).inputB, generated.id);
  const snapshot = captureProjectExecution(updated.project, 'a', current.id);
  const plan = planProjectExecution(snapshot, { seed: 'test', worlds: { id: 'worlds', keys: ['world:0'] } }, current.nodeId);
  const result = executeUnified(plan.plan, tableExecutionSources(plan));
  assert.deepEqual(result.diagnostics, []);
  const draw = result.outputs.get(current.nodeId).worldColumns.get('draw');
  assert.deepEqual(draw.schema.entity.keys.map((_, row) => readColumnValue(draw, 0, row)), [4, 4]);
});

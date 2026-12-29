import test from 'node:test';
import assert from 'node:assert/strict';
import { seedTableGraph, commitTableCommand, getTableRevision, tableChildren, compileTableLineage, compileProjectExecution, tableExecutionSources, updateTableJoin } from '../../src/model/table-graph.ts';
import { executeUnified, planUnified, schemaForTable } from '../../src/core/unified.ts';
import { applyTableCommand, exportCsv, visibleColumns } from '../../src/model/table.ts';
import { createSampleDraft, fixtureService, sampleRequest } from '../../src/services/fixture.ts';
let n = 0; const id = () => `id-${++n}`;

test('join and lookup preserve the visibility of copied generated keys', () => {
  const source = createSampleDraft().project.tables[0];
  const grouped = applyTableCommand(source, {
    kind: 'group-by', keys: ['source-id'], keyColumn: 'generated', keyLabel: 'Group key',
    aggregates: [{ id: 'count', label: 'Count', operation: 'count' }],
  });
  // Older grouped snapshots used the grain and key column to identify their generated column.
  const legacy = { ...grouped, columns: grouped.columns.map(({ internal, ...column }) => column) };
  const a = { id: 'a', operator: 'table.source', inputs: [], params: { source: 'a', tableSchema: schemaForTable(source) } };
  const b = { id: 'b', operator: 'table.source', inputs: [], params: { source: 'b', tableSchema: schemaForTable(legacy) } };
  const inputs = new Map([['a', { kind: 'table', table: source }], ['b', { kind: 'table', table: legacy }]]);
  const join = { id: 'join', operator: 'table.join', inputs: ['a', 'b'], params: { command: {
    kind: 'join', rules: [{ left: 'source-id', right: 'source-id' }], columns: ['generated', 'count'],
  } } };
  const lookup = { id: 'lookup', operator: 'table.lookup', inputs: ['a', 'b'], params: { tableLookup: {
    leftKey: 'source-id', rightKey: 'source-id', columns: [{ source: 'generated', output: 'copied', label: 'Copied identity' }],
    missing: 'error',
  } } };
  const result = executeUnified(planUnified([a, b, join, lookup]), inputs);
  assert.deepEqual(result.diagnostics, []);
  const joined = result.outputs.get('join').table, lookedUp = result.outputs.get('lookup').table;
  assert.deepEqual(visibleColumns(joined).map(column => column.id), ['source-id', 'quota', 'count']);
  assert.deepEqual(visibleColumns(lookedUp).map(column => column.id), ['source-id', 'quota']);
  assert.equal(lookedUp.rows[0].cells.copied, grouped.rows[0].key);
  const edited = applyTableCommand(joined, { kind: 'range', row: 0, column: 1, values: [['400', '2']], visibleOnly: true });
  assert.equal(edited.rows[0].cells.generated, grouped.rows[0].key);
  assert.equal(exportCsv(edited), '"Source ID","Quota","Count"\r\n"001",400,2\r\n"002",750,1\r\n');
});

test('a resized blank row can receive a unique data key without changing its identity', () => {
  const source = createSampleDraft().project.tables[0];
  const resized = applyTableCommand(source, { kind: 'resize', id: 'grow', rows: 3, columns: 2, blankKeys: true });
  const row = resized.rows[2];
  assert.equal(row.cells['source-id'], null);
  assert.ok(row.key);
  const edit = value => ({ kind: 'edit-cells', edits: [{ rowId: row.key, columnId: 'source-id', value }] });
  assert.throws(() => applyTableCommand(resized, edit('001')), /Duplicate keys/);
  const filled = applyTableCommand(resized, edit('003'));
  assert.equal(filled.rows[2].key, row.key);
  assert.equal(filled.rows[2].cells['source-id'], '003');
  assert.throws(() => applyTableCommand(filled, edit(null)), /nonempty text key/);
});

test('older revisions recover key visibility from lineage without changing IDs or replay values', () => {
  const start = seedTableGraph(createSampleDraft(), id);
  const { id: tableId } = start.project.tables[0];
  const source = getTableRevision(start, tableId);
  const edited = commitTableCommand(start, tableId, source.id, { kind: 'range', row: 0, column: 0, values: [['Row 3']] }, id);
  const edit = getTableRevision(edited, tableId);
  const grown = commitTableCommand(edited, tableId, edit.id, { kind: 'resize', id: 'old-resize', rows: 3, columns: 2 }, id);
  const resize = getTableRevision(grown, tableId);
  const grouped = commitTableCommand(grown, tableId, resize.id, {
    kind: 'group-by', keys: ['source-id'], keyColumn: 'group-id', keyLabel: 'Group key',
    aggregates: [{ id: 'count', label: 'Count', operation: 'count' }],
  }, id);
  const group = getTableRevision(grouped, tableId);
  const joined = commitTableCommand(grouped, tableId, resize.id, {
    kind: 'join', rules: [{ left: 'source-id', right: 'source-id' }], columns: ['group-id', 'count'],
  }, id, { inputB: group.id });
  const head = getTableRevision(joined, tableId);
  const withoutVisibility = table => ({
    ...table, columns: table.columns.map(({ internal, ...column }) => column),
    rows: table.rows.map(({ generatedCells, ...row }) => row),
  });
  const { keyVisibilityVersion, ...graph } = joined.project.tableGraph;
  const legacy = JSON.parse(JSON.stringify({ ...joined, project: { ...joined.project,
    tables: [withoutVisibility(head.table)],
    tableGraph: { ...graph, revisions: graph.revisions.map(revision => ({
      ...revision, table: withoutVisibility(revision.table),
      columns: revision.columns.map(({ column: { internal, ...column }, ...version }) => ({ ...version, column })),
    })) },
  } }));
  const restored = seedTableGraph(legacy, id);
  assert.equal(seedTableGraph(restored, id), restored);
  assert.equal(restored.revision, legacy.revision);
  assert.deepEqual(restored.project.tableGraph.nodes, legacy.project.tableGraph.nodes);
  const historical = getTableRevision(restored, tableId, resize.id);
  assert.equal(historical.table.rows[2].cells['source-id'], 'Row 3 (2)');
  assert.equal(exportCsv(historical.table), '"Source ID","Quota"\r\n"Row 3",500\r\n"002",750\r\n,\r\n');
  const final = getTableRevision(restored, tableId);
  assert.equal(final.id, head.id);
  assert.equal(exportCsv(final.table), '"Source ID","Quota","Count"\r\n"Row 3",500,1\r\n"002",750,1\r\n,,1\r\n');
  assert.deepEqual(visibleColumns(getTableRevision(restored, tableId, group.id).table).map(col => col.id), ['source-id', 'count']);
  const lineage = compileTableLineage(restored.project.tableGraph, tableId, final.id);
  const execution = executeUnified(lineage.plan, tableExecutionSources(lineage));
  assert.deepEqual(execution.diagnostics, []);
  assert.deepEqual(JSON.parse(JSON.stringify(execution.outputs.get(lineage.outputNode).table)), final.table);
  const marked = commitTableCommand(restored, tableId, resize.id, { kind: 'range', row: 2, column: 0, values: [['Row 3 (2)']] }, id);
  assert.match(exportCsv(getTableRevision(marked, tableId).table), /"Row 3 \(2\)",/);
});

test('resize preserves retained identities and generates valid blank rows for a keyed table', () => {
  const start = seedTableGraph(createSampleDraft(), id);
  const table = start.project.tables[0], root = getTableRevision(start, table.id);
  const draft = commitTableCommand(start, table.id, root.id, { kind: 'resize', id: 'resize', rows: 3, columns: 3 }, id);
  const output = getTableRevision(draft, table.id);
  assert.deepEqual(output.table.rows.slice(0, 2).map(row => row.key), ['001', '002']);
  assert.deepEqual(output.table.rows[2].cells, { 'source-id': 'Row 3', quota: null, 'resize:column:3': null });
  const trimmed = commitTableCommand(draft, table.id, output.id, { kind: 'resize', id: 'trim', rows: 0, columns: 1 }, id);
  const result = getTableRevision(trimmed, table.id);
  const lineage = compileTableLineage(trimmed.project.tableGraph, table.id, result.id);
  assert.deepEqual(executeUnified(lineage.plan, tableExecutionSources(lineage)).outputs.get(result.nodeId).table, result.table);
  assert.equal(result.table.rows.length, 0);
  assert.deepEqual(result.table.columns.map(column => column.id), ['source-id']);
});

test('join pins the right revision, replays both lineages and projects onto realized row identities', () => {
  const sample = createSampleDraft(), left = sample.project.tables[0];
  const right = {
    id: 'notes', label: 'Notes', columns: [{ id: 'source-id', label: 'Source ID', type: 'text' }, { id: 'quota', label: 'Quota', type: 'text' }],
    rows: [
      { key: 'a', cells: { 'source-id': '001', quota: 'first' } },
      { key: 'b', cells: { 'source-id': '001', quota: 'second' } },
    ],
  };
  const start = seedTableGraph({ ...sample, project: { ...sample.project, tables: [left, right] } }, id);
  const a = getTableRevision(start, left.id), b = getTableRevision(start, right.id);
  const renamed = commitTableCommand(start, right.id, b.id, { kind: 'rename-column', id: 'quota', label: 'Detail' }, id);
  const inputB = getTableRevision(renamed, right.id).id;
  const command = { kind: 'join', rules: [{ left: 'source-id', right: 'source-id' }], columns: ['quota'] };
  const joined = commitTableCommand(renamed, left.id, a.id, command, id, { inputB });
  const output = getTableRevision(joined, left.id);
  const updatedRight = commitTableCommand(joined, right.id, inputB, { kind: 'range', row: 0, column: 1, values: [['changed']] }, id);
  assert.deepEqual(output.table.rows.map(row => row.cells['B:quota']), ['first', 'second', null]);
  assert.equal(new Set(output.table.rows.map(row => row.key)).size, 3);
  assert.equal(output.table.keyColumn, undefined);
  const compiled = compileProjectExecution(updatedRight.project, left.id, output.id, { seed: 'test', worlds: { id: 'worlds', keys: ['0'] } });
  const execution = executeUnified(compiled.plan, tableExecutionSources(compiled));
  assert.deepEqual(execution.diagnostics, []);
  assert.deepEqual(execution.outputs.get(output.nodeId).table, output.table);
  assert.deepEqual([...execution.outputs.get('sample-source').column.values], [500, 500, 750]);
});

test('updating a join keeps its identity and refreshes downstream tables atomically', () => {
  const sample = createSampleDraft(), left = sample.project.tables[0];
  const right = {
    id: 'notes', label: 'Notes', columns: [{ id: 'match', label: 'Match', type: 'text' }, { id: 'note', label: 'Note', type: 'text' }],
    rows: [
      { key: 'x', cells: { match: '001', note: 'first' } },
      { key: 'y', cells: { match: '002', note: 'second' } },
    ],
  };
  const start = seedTableGraph({ ...sample, project: { ...sample.project, tables: [left, right] } }, id);
  const a = getTableRevision(start, left.id), b = getTableRevision(start, right.id);
  const command = { kind: 'join', rules: [{ left: 'source-id', right: 'match' }], columns: ['note'] };
  const joined = commitTableCommand(start, left.id, a.id, command, id, { inputB: b.id });
  const join = getTableRevision(joined, left.id);
  const filtered = commitTableCommand(joined, left.id, join.id, { kind: 'filter', column: 'note', operator: 'eq', value: 'first' }, id);
  const filter = getTableRevision(filtered, left.id);
  const crossTable = commitTableCommand(filtered, right.id, b.id, {
    kind: 'join', rules: [{ left: 'match', right: 'source-id' }], columns: ['note'],
  }, id, { inputB: filter.id });
  const cross = getTableRevision(crossTable, right.id);
  const changedB = commitTableCommand(crossTable, right.id, b.id, { kind: 'range', row: 1, column: 1, values: [['first']] }, id);
  const nextB = getTableRevision(changedB, right.id);

  const updated = updateTableJoin(changedB, join.nodeId, a.id, nextB.id, command);
  assert.equal(updated.project.tableGraph.nodes.length, changedB.project.tableGraph.nodes.length);
  assert.equal(getTableRevision(updated, left.id, join.id).nodeId, join.nodeId);
  assert.equal(getTableRevision(updated, left.id).id, filter.id);
  assert.equal(getTableRevision(updated, left.id).table.rows.length, 2);
  assert.deepEqual(getTableRevision(updated, right.id, cross.id).table.rows.map(row => row.cells['B:note']), ['first', 'first']);
  assert.equal(getTableRevision(changedB, left.id).table.rows.length, 1);
  const lineage = compileTableLineage(updated.project.tableGraph, right.id, cross.id);
  assert.deepEqual(executeUnified(lineage.plan, tableExecutionSources(lineage)).outputs.get(cross.nodeId).table,
    getTableRevision(updated, right.id, cross.id).table);
  assert.throws(() => updateTableJoin(updated, join.nodeId, a.id, b.id, { ...command, columns: [] }), /refresh filter/i);
  assert.throws(() => updateTableJoin(updated, join.nodeId, a.id, cross.id, command), /depends on it/);
  assert.equal(getTableRevision(updated, left.id).table.rows.length, 2);
});

test('one range and one transform create linked revisions with shared untouched columns', () => {
  const start = seedTableGraph(createSampleDraft(), id), table = start.project.tables[0], original = getTableRevision(start, table.id);
  const first = commitTableCommand(start, table.id, original.id, { kind: 'range', row: 0, column: 1, values: [['10'], ['20']] }, id);
  const updated = getTableRevision(first, table.id);
  assert.equal(first.project.tableGraph.nodes.length, 2); assert.equal(first.project.tableGraph.revisions.length, 2);
  assert.equal(updated.parent, original.id); assert.equal(first.project.tableGraph.nodes[1].input, original.id);
  assert.equal(updated.rowSet, original.rowSet); assert.equal(updated.columns[0], original.columns[0]); assert.notEqual(updated.columns[1], original.columns[1]);
  assert.deepEqual(updated.table.rows.map(row => row.cells['quota']), [10, 20]);
  const second = commitTableCommand(first, table.id, updated.id, { kind: 'add-column', id: 'new', label: 'New', type: 'text' }, id);
  assert.equal(second.project.tableGraph.nodes.length, 3); assert.equal(getTableRevision(second, table.id).parent, updated.id);
  assert.equal(getTableRevision(second, table.id).columns[0], updated.columns[0]);
});

test('branching retains descendants and invalid and no-op commands leave identity untouched', () => {
  const start = seedTableGraph(createSampleDraft(), id), table = start.project.tables[0], root = getTableRevision(start, table.id);
  const one = commitTableCommand(start, table.id, root.id, { kind: 'range', row: 0, column: 1, values: [['10']] }, id);
  const first = getTableRevision(one, table.id);
  const branch = commitTableCommand(one, table.id, root.id, { kind: 'range', row: 0, column: 1, values: [['11']] }, id);
  assert.equal(tableChildren(branch.project.tableGraph, root.id).length, 2);
  assert.equal(getTableRevision(branch, table.id, first.id).table.rows[0].cells.quota, 10);
  assert.equal(getTableRevision(branch, table.id).table.rows[0].cells.quota, 11);
  assert.equal(commitTableCommand(branch, table.id, root.id, { kind: 'range', row: 0, column: 1, values: [['500']] }, id), branch);
  assert.throws(() => commitTableCommand(branch, table.id, root.id, { kind: 'range', row: 0, column: 1, values: [['bad']] }, id), /finite/);
  assert.equal(branch.project.tableGraph.nodes.length, 3);
});

 test('source lineage remains eligible for the fixture but altered lineage is blocked', async () => {
  const draft = seedTableGraph(createSampleDraft(), id), request = sampleRequest(draft, 'job');
  assert.equal((await fixtureService.run(request, draft, new AbortController().signal)).status, 'completed');
  const graph = draft.project.tableGraph;
  const table = draft.project.tables[0];
  const displayOnly = { ...draft, project: { ...draft.project, tables: [{
    ...table, label: 'Display name', rows: table.rows.map(({ cells, key }) => ({ cells, key })),
  }] } };
  assert.equal((await fixtureService.run(request, displayOnly, new AbortController().signal)).status, 'completed');
  const altered = { ...draft, project: { ...draft.project, tableGraph: { ...graph, nodes: [{ ...graph.nodes[0], operation: 'range' }] } } };
  assert.equal((await fixtureService.run(request, altered, new AbortController().signal)).status, 'blocked');
});

test('a committed range retains its original parameters and replays its materialized output', () => {
  const draft = seedTableGraph(createSampleDraft(), id);
  const table = draft.project.tables[0], root = getTableRevision(draft, table.id);
  const values = [['15'], ['30']];
  const edited = commitTableCommand(draft, table.id, root.id, { kind: 'range', row: 0, column: 1, values }, id);
  values[0][0] = '999';
  const selected = getTableRevision(edited, table.id);
  const { plan, sourceId, sourceTable, outputNode } = compileTableLineage(edited.project.tableGraph, table.id, selected.id);
  const result = executeUnified(plan, new Map([[sourceId, { kind: 'table', table: sourceTable }]]));
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.outputs.get(outputNode).table, selected.table);
  assert.deepEqual(selected.table.rows.map(row => row.cells.quota), [15, 30]);
});

test('typed add-row is atomic, copies command values, and replays', () => {
  const start = seedTableGraph(createSampleDraft(), id), table = start.project.tables[0], root = getTableRevision(start, table.id);
  const values = { quota: '25.5' };
  const next = commitTableCommand(start, table.id, root.id, { kind: 'add-row', key: '003', rowId: 'row-3', values }, id, { nodeId: 'draft-row-node' });
  values.quota = 'bad';
  const output = getTableRevision(next, table.id);
  assert.equal(output.nodeId, 'draft-row-node');
  assert.equal(output.table.rows.at(-1).cells.quota, 25.5);
  assert.equal(output.table.rows.at(-1).cells[table.keyColumn], '003');
  const lineage = compileTableLineage(next.project.tableGraph, table.id, output.id);
  const result = executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: lineage.sourceTable }]]));
  assert.deepEqual(result.outputs.get(lineage.outputNode).table, output.table);
  assert.throws(() => commitTableCommand(start, table.id, root.id, { kind: 'add-row', key: '001', rowId: 'other' }, id), /Duplicate/);
  assert.throws(() => commitTableCommand(start, table.id, root.id, { kind: 'add-row', key: '003', rowId: 'other', values: { quota: 'bad' } }, id), /finite/);
  assert.throws(() => commitTableCommand(start, table.id, root.id, { kind: 'add-row', key: '003', rowId: '' }, id), /nonempty identity/);
  assert.throws(() => commitTableCommand(start, table.id, root.id, { kind: 'add-column', id: 'new', label: 'New', type: 'unknown' }, id), /valid column type/);
  assert.equal(start.project.tableGraph.nodes.length, 1);
});

test('select and filter replay, branch, retain identity and restrict row operations', () => {
  const start = seedTableGraph(createSampleDraft(), id), table = start.project.tables[0], root = getTableRevision(start, table.id);
  const order = [...table.columns.map(c => c.id)].reverse();
  const selected = commitTableCommand(start, table.id, root.id, { kind: 'select', columns: order }, id);
  const view = getTableRevision(selected, table.id);
  assert.deepEqual(view.table.columns.map(c => c.id), order);
  assert.equal(view.rowSet, root.rowSet); assert.equal(view.columns[0], root.columns[1]);
  assert.throws(() => commitTableCommand(selected, table.id, view.id, { kind: 'add-row', key: '003', rowId: 'r3' }, id), /source lineage/);
  assert.throws(() => commitTableCommand(start, table.id, root.id, { kind: 'select', columns: [order[0], order[0]] }, id), /exactly once/);
  assert.equal(commitTableCommand(start, table.id, root.id, { kind: 'select', columns: table.columns.map(c => c.id) }, id), start);
  const filtered = commitTableCommand(selected, table.id, view.id, { kind: 'filter', column: 'quota', operator: 'gt', value: 600 }, id);
  const filterView = getTableRevision(filtered, table.id);
  assert.deepEqual(filterView.table.rows.map(row => row.cells[table.keyColumn]), ['002']);
  const branch = commitTableCommand(filtered, table.id, view.id, { kind: 'filter', column: 'quota', operator: 'gte', value: 500 }, id);
  const branchView = getTableRevision(branch, table.id);
  assert.equal(branchView.table.rows.length, 2); assert.equal(tableChildren(branch.project.tableGraph, view.id).length, 2);
  assert.throws(() => commitTableCommand(branch, table.id, filterView.id, { kind: 'remove-row', rowId: filterView.table.rows[0].key }, id), /source lineage/);
  const lineage = compileTableLineage(branch.project.tableGraph, table.id, branchView.id, [{ id: 'projection', operator: 'table.column', inputs: [branchView.nodeId], params: { column: 'quota' } }]);
  const output = executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: lineage.sourceTable }]]));
  assert.deepEqual(output.diagnostics, []); assert.deepEqual(output.outputs.get(lineage.outputNode).table, branchView.table);
  assert.deepEqual([...output.outputs.get('projection').column.values], [500, 750]);
});

test('filter predicates preserve null, empty text, booleans and dynamic downstream row schemas', () => {
  const sample = createSampleDraft(), source = sample.project.tables[0];
  const table = { ...source, columns: [...source.columns, { id: 'text', label: 'Text', type: 'text' }, { id: 'flag', label: 'Flag', type: 'boolean' }], rows: [
    { key: 'r1', cells: { [source.keyColumn]: '001', quota: 0, text: null, flag: true } },
    { key: 'r2', cells: { [source.keyColumn]: '002', quota: -2, text: '', flag: false } },
    { key: 'r3', cells: { [source.keyColumn]: '003', quota: 10, text: 'x', flag: true } },
  ] };
  const start = seedTableGraph({ ...sample, project: { ...sample.project, tables: [table] } }, id), root = getTableRevision(start, table.id);
  const run = command => getTableRevision(commitTableCommand(start, table.id, root.id, command, id), table.id).table.rows.map(row => row.key);
  assert.deepEqual(run({ kind: 'filter', column: 'text', operator: 'eq', value: '' }), ['r2']);
  assert.deepEqual(run({ kind: 'filter', column: 'text', operator: 'is-null' }), ['r1']);
  assert.deepEqual(run({ kind: 'filter', column: 'flag', operator: 'eq', value: true }), ['r1', 'r3']);
  assert.deepEqual(run({ kind: 'filter', column: 'quota', operator: 'lt', value: -2 }), []);
  assert.throws(() => commitTableCommand(start, table.id, root.id, { kind: 'filter', column: 'quota', operator: 'eq', value: '0' }, id), /column type/);
  const all = commitTableCommand(start, table.id, root.id, { kind: 'filter', column: 'quota', operator: 'gte', value: -2 }, id);
  assert.notEqual(all, start);
  const allView = getTableRevision(all, table.id);
  assert.equal(commitTableCommand(all, table.id, allView.id, { kind: 'filter', column: 'quota', operator: 'gte', value: -2 }, id), all);
  const narrowing = { kind: 'filter', column: 'quota', operator: 'gt', value: 0 };
  const narrowed = commitTableCommand(all, table.id, allView.id, narrowing, id);
  const narrowedView = getTableRevision(narrowed, table.id);
  const replaceFilter = { replaceFilter: true };
  assert.equal(commitTableCommand(narrowed, table.id, narrowedView.id, narrowing, id, replaceFilter), narrowed);
  const replaced = commitTableCommand(narrowed, table.id, narrowedView.id, { kind: 'filter', column: 'quota', operator: 'gte', value: -2 }, id, replaceFilter);
  assert.equal(getTableRevision(replaced, table.id).parent, allView.id);
  assert.equal(tableChildren(replaced.project.tableGraph, allView.id).length, 2);
  const { plan, sourceId, sourceTable, outputNode } = compileTableLineage(all.project.tableGraph, table.id, allView.id, [{ id: 'numeric', operator: 'table.column', inputs: [allView.nodeId], params: { column: 'quota' } }]);
  const changed = { ...sourceTable, rows: sourceTable.rows.map((row, i) => i === 0 ? { ...row, cells: { ...row.cells, quota: -3 } } : row) };
  const replay = executeUnified(plan, new Map([[sourceId, { kind: 'table', table: changed }]]));
  assert.deepEqual(replay.diagnostics, []);
  assert.deepEqual(replay.outputs.get(outputNode).table.rows.map(row => row.key), ['r2', 'r3']);
  assert.deepEqual([...replay.outputs.get('numeric').column.values], [-2, 10]);
});

test('sparse cell edits replay by identity and reopening can remove every edit', () => {
  const start = seedTableGraph(createSampleDraft(), id);
  const table = start.project.tables[0];
  const root = getTableRevision(start, table.id);
  const command = { kind: 'edit-cells', edits: [
    { rowId: table.rows[1].key, columnId: table.keyColumn, value: '003' },
    { rowId: table.rows[0].key, columnId: 'quota', value: '0' },
  ] };
  const edited = commitTableCommand(start, table.id, root.id, command, id);
  const first = getTableRevision(edited, table.id);
  assert.equal(edited.project.tableGraph.nodes.length, 2);
  assert.equal(first.rowSet, root.rowSet);
  assert.equal(first.table.rows[1].cells[table.keyColumn], '003');
  assert.equal(first.table.rows[0].cells.quota, 0);
  const lineage = compileTableLineage(edited.project.tableGraph, table.id, first.id);
  const replay = executeUnified(lineage.plan, new Map([[root.id, { kind: 'table', table: root.table }]]));
  assert.deepEqual(replay.outputs.get(first.nodeId).table, first.table);
  assert.equal(commitTableCommand(edited, table.id, first.id, command, id, { replaceCells: true }), edited);

  const reset = commitTableCommand(edited, table.id, first.id, { kind: 'edit-cells', edits: [] }, id, { replaceCells: true });
  assert.deepEqual(getTableRevision(reset, table.id).table, root.table);
  assert.deepEqual(getTableRevision(reset, table.id, first.id).table, first.table);
});

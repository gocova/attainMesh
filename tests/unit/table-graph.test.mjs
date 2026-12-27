import test from 'node:test';
import assert from 'node:assert/strict';
import { seedTableGraph, commitTableCommand, getTableRevision, tableChildren, compileTableLineage } from '../../src/model/table-graph.ts';
import { executeUnified } from '../../src/core/unified.ts';
import { createSampleDraft, fixtureService, sampleRequest } from '../../src/services/fixture.ts';
let n = 0; const id = () => `id-${++n}`;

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

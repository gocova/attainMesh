import test from 'node:test';
import assert from 'node:assert/strict';
import { commitTableCommand, getTableRevision, seedTableGraph, captureProjectExecution, planProjectExecution, tableExecutionSources } from '../../src/model/table-graph.ts';
import { executeUnified } from '../../src/core/unified.ts';
import { columnOffset } from '../../src/core/columnar.ts';
import { joinTables } from '../../src/model/table-join.ts';

test('join carries generated values across grouped matches, duplicates and missing rows', () => {
  const left = { id: 'a', label: 'A', columns: [{ id: 'name', label: 'Name', type: 'text' }, { id: 'value', label: 'Value', type: 'ratio' }], rows: [
    { key: 'a1', cells: { name: 'x', value: 2 } }, { key: 'a2', cells: { name: 'y', value: 3 } },
  ] };
  const right = { id: 'b', label: 'B', columns: [{ id: 'name', label: 'Name', type: 'text' }], rows: [
    { key: 'b1', cells: { name: 'x' } }, { key: 'b2', cells: { name: 'x' } },
  ] };
  let n = 0; const id = () => `id-${++n}`;
  let draft = seedTableGraph({ revision: 0, diagnostics: [], project: { id: 'p', label: 'P', tables: [left, right], programs: [], scenarios: [], policies: [] } }, id);
  const a = getTableRevision(draft, 'a'), b = getTableRevision(draft, 'b');
  const group = { kind: 'group-by', keys: ['name'], keyColumn: 'group', keyLabel: 'Group', aggregates: [{ id: 'sum', label: 'Sum', operation: 'sum', column: 'value' }] };
  draft = commitTableCommand(draft, 'a', a.id, group, id);
  const grouped = getTableRevision(draft, 'a');
  const gen = column => ({ kind: 'generate-column', id: column, label: column, distribution: { kind: 'gaussian', parameters: { center: 4, sd: 0.3, clampZero: false } }, bindings: [] });
  draft = commitTableCommand(draft, 'a', grouped.id, gen('leftdraw'), id, { nodeId: 'leftgen' });
  const generatedA = getTableRevision(draft, 'a');
  draft = commitTableCommand(draft, 'b', b.id, gen('rightdraw'), id, { nodeId: 'rightgen' });
  const generatedB = getTableRevision(draft, 'b');
  const command = { kind: 'join', rules: [{ left: 'name', right: 'name' }], columns: ['rightdraw'] };
  assert.throws(() => joinTables(generatedA.table, generatedB.table, { ...command, rules: [{ left: 'leftdraw', right: 'rightdraw' }] }), /match columns must not vary/);
  draft = commitTableCommand(draft, 'a', generatedA.id, command, id, { inputB: generatedB.id, nodeId: 'join' });
  const revision = getTableRevision(draft, 'a'), snapshot = captureProjectExecution(draft.project, 'a', revision.id);
  const run = worlds => { const plan = planProjectExecution(snapshot, { seed: 'test', worlds: { id: 'worlds', keys: worlds } }, 'join'); return executeUnified(plan.plan, tableExecutionSources(plan)); };
  const batch = run(['w0', 'w1']);
  assert.deepEqual(batch.diagnostics, []);
  const joined = batch.outputs.get('join');
  assert.deepEqual(joined.table.rows.map(row => row.cells.sum), [2, 2, 3]);
  const values = (column, world, length) => Array.from({ length }, (_, i) => { const o = columnOffset(column, world, i); return column.validity[o] ? column.values[o] : null; });
  for (let w = 0; w < 2; w++) {
    const aValues = values(batch.outputs.get('leftgen').worldColumns.get('leftdraw'), w, 2);
    const bValues = values(batch.outputs.get('rightgen').worldColumns.get('rightdraw'), w, 2);
    assert.deepEqual(values(joined.worldColumns.get('leftdraw'), w, 3), [aValues[0], aValues[0], aValues[1]]);
    assert.deepEqual(values(joined.worldColumns.get('rightdraw'), w, 3), [bValues[0], bValues[1], null]);
  }
  const replay = run(['w1']);
  assert.deepEqual(replay.diagnostics, []);
  assert.deepEqual(values(replay.outputs.get('join').worldColumns.get('rightdraw'), 0, 3), values(joined.worldColumns.get('rightdraw'), 1, 3));
});

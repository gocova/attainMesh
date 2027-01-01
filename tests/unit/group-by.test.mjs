import test from 'node:test';
import assert from 'node:assert/strict';
import { importCsv, parseCsv, exportCsv, applyTableCommand } from '../../src/model/table.ts';
import { seedTableGraph, commitTableCommand, getTableRevision, compileTableLineage, isSourceEditLineage, tableChildren } from '../../src/model/table-graph.ts';
import { executeUnified } from '../../src/core/unified.ts';
import { createSampleDraft } from '../../src/services/fixture.ts';
let counter = 0; const id = () => `group-test-${++counter}`;
const fixture = () => {
  const csv = parseCsv('ID,Team,Zone,Value\n001,a|b,c,10\n002,a,b|c,20\n003,"",x,0\n004,,x,\n005,,x,\n006,a|b,c,0\n');
  const table = importCsv(csv, [{ label: 'ID', type: 'text' }, { label: 'Team', type: 'text' }, { label: 'Zone', type: 'text' }, { label: 'Value', type: 'money', currency: 'EUR' }], 0, 'table', ['id', 'team', 'zone', 'value']);
  const draft = createSampleDraft(), seeded = seedTableGraph({ ...draft, project: { ...draft.project, tables: [table] } }, id);
  const command = { kind: 'group-by', keys: ['team', 'zone'], keyColumn: 'group-key', keyLabel: 'Group key', aggregates: [{ id: 'count', label: 'Rows', operation: 'count' }, { id: 'sum', label: 'Total', operation: 'sum', column: 'value' }, { id: 'avg', label: 'Average', operation: 'average', column: 'value' }] };
  return { table, seeded, root: getTableRevision(seeded, table.id), command };
};

test('typed groups have unambiguous stable identities and hand-calculated aggregates', () => {
  const { table, seeded, root, command } = fixture();
  const draft = commitTableCommand(seeded, table.id, root.id, command, id), view = getTableRevision(draft, table.id), rows = view.table.rows;
  assert.equal(view.table.grain, 'group'); assert.equal(view.table.keyColumn, 'group-key');
  assert.deepEqual(rows.map(row => [row.cells.team, row.cells.zone, row.cells.count, row.cells.sum, row.cells.avg]), [
    ['a|b', 'c', 2, 10, 5], ['a', 'b|c', 1, 20, 20], ['', 'x', 1, 0, 0], [null, 'x', 2, null, null],
  ]);
  assert.equal(new Set(rows.map(row => row.key)).size, 4);
  assert.deepEqual(rows.map(row => row.cells['group-key']), rows.map(row => row.key));
  assert.equal(view.table.columns.find(col => col.id === 'count').type, 'ratio');
  assert.deepEqual(view.table.columns.filter(col => col.id === 'sum' || col.id === 'avg').map(col => col.currency), ['EUR', 'EUR']);
  const lineage = compileTableLineage(draft.project.tableGraph, table.id, view.id, [{ id: 'sum-projection', operator: 'table.column', inputs: [view.nodeId], params: { column: 'sum' } }]);
  const replay = executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: lineage.sourceTable }]]));
  assert.deepEqual(replay.diagnostics, []); assert.deepEqual(replay.outputs.get(lineage.outputNode).table, view.table);
  assert.deepEqual([...replay.outputs.get('sum-projection').column.values], [10, 20, 0, 0]);
  assert.deepEqual([...replay.outputs.get('sum-projection').column.validity], [1, 1, 1, 0]);
  const changed = { ...lineage.sourceTable, rows: lineage.sourceTable.rows.map((row, index) => index === 0 ? { ...row, cells: { ...row.cells, value: 30 } } : row) };
  const changedReplay = executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: changed }]]));
  assert.equal(changedReplay.outputs.get(lineage.outputNode).table.rows[0].key, rows[0].key);
  assert.equal(changedReplay.outputs.get(lineage.outputNode).table.rows[0].cells.sum, 30);
  assert.deepEqual([...changedReplay.outputs.get('sum-projection').column.values], [30, 20, 0, 0]);
  assert.deepEqual(applyTableCommand(table, command).rows.map(row => row.key), rows.map(row => row.key));
  const alternate = applyTableCommand(table, { ...command, keys: ['zone', 'team'] });
  assert.notEqual(alternate.rows[0].key, rows[0].key);
  const quote = value => `"${String(value).replaceAll('"', '""')}"`;
  const expectedCsv = [
    '"Team","Zone","Rows","Total","Average"',
    ...[['a|b', 'c', 2, 10, 5], ['a', 'b|c', 1, 20, 20], ['', 'x', 1, 0, 0], [null, 'x', 2, null, null]].map(([team, zone, count, sum, avg]) => {
      return [team === null ? '' : quote(team), quote(zone), count, sum ?? '', avg ?? ''].join(',');
    }),
  ].join('\r\n') + '\r\n';
  assert.equal(exportCsv(view.table), expectedCsv);
  const empty = applyTableCommand({ ...table, rows: [] }, command);
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(empty.columns, view.table.columns);
  const emptyDraft = seedTableGraph({ ...seeded, project: { ...seeded.project, tableGraph: undefined, tables: [{ ...table, rows: [] }] } }, id);
  const emptySource = getTableRevision(emptyDraft, table.id);
  const emptyGrouped = getTableRevision(commitTableCommand(emptyDraft, table.id, emptySource.id, command, id), table.id);
  assert.notEqual(emptyGrouped.rowSet, emptySource.rowSet);
  assert.deepEqual(emptyGrouped.table, empty);
});

test('group configuration validates, edits branch, and grouped lineage rejects writes', () => {
  const { table, seeded, root, command } = fixture();
  assert.throws(() => applyTableCommand(table, { ...command, keys: [] }), /grouping/);
  assert.throws(() => applyTableCommand(table, { ...command, aggregates: [{ id: 'x', label: 'Bad', operation: 'sum', column: 'team' }] }), /numeric/);
  assert.throws(() => applyTableCommand(table, { ...command, aggregates: [{ id: 'x', label: 'Team', operation: 'count' }] }), /unique/);
  const huge = { ...table, rows: table.rows.slice(0, 2).map(row => ({ ...row, cells: { ...row.cells, team: 'same', zone: 'same', value: Number.MAX_VALUE } })) };
  assert.throws(() => applyTableCommand(huge, command), /non-finite/);
  const meanOnly = { ...command, aggregates: [command.aggregates[2]] };
  assert.equal(applyTableCommand(huge, meanOnly).rows[0].cells.avg, Number.MAX_VALUE);
  const cancelling = { ...huge, rows: [...huge.rows, { ...huge.rows[0], key: '003', cells: { ...huge.rows[0].cells, id: '003', value: -Number.MAX_VALUE } }] };
  const [balanced] = applyTableCommand(cancelling, command).rows;
  assert.equal(balanced.cells.sum, Number.MAX_VALUE);
  assert.equal(balanced.cells.avg, Number.MAX_VALUE / 3);
  const malformed = { ...table, rows: [{ ...table.rows[0], cells: { ...table.rows[0].cells, team: 42 } }] };
  assert.throws(() => applyTableCommand(malformed, command), /Grouping values/);
  const draft = commitTableCommand(seeded, table.id, root.id, command, id), first = getTableRevision(draft, table.id);
  const groupedSource = seedTableGraph({ ...seeded, project: { ...seeded.project, tableGraph: undefined, tables: [first.table] } }, id);
  const groupedRoot = getTableRevision(groupedSource, table.id);
  assert.equal(isSourceEditLineage(groupedSource.project.tableGraph, table.id, groupedRoot.id), false);
  for (const action of [{ kind: 'range', row: 0, column: 1, values: [['x']] }, { kind: 'add-row', key: 'new', rowId: 'new' }, { kind: 'remove-row', rowId: first.table.rows[0].key }]) assert.throws(() => commitTableCommand(draft, table.id, first.id, action, id), /read-only|source lineage/);
  const order = first.table.columns.map(col => col.id).reverse();
  const selected = commitTableCommand(draft, table.id, first.id, { kind: 'select', columns: order }, id), s = getTableRevision(selected, table.id);
  const filtered = commitTableCommand(selected, table.id, s.id, { kind: 'filter', column: 'team', operator: 'eq', value: 'a' }, id), f = getTableRevision(filtered, table.id);
  assert.equal(f.table.grain, 'group'); assert.throws(() => commitTableCommand(filtered, table.id, f.id, { kind: 'range', row: 0, column: 0, values: [['2']] }, id), /read-only/);
  const lineage = compileTableLineage(filtered.project.tableGraph, table.id, f.id);
  const replay = executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: lineage.sourceTable }]]));
  assert.deepEqual(replay.diagnostics, []); assert.deepEqual(replay.outputs.get(lineage.outputNode).table, f.table);
  assert.equal(commitTableCommand(draft, table.id, first.id, command, id, { replaceGroup: true }), draft);
  const revised = commitTableCommand(draft, table.id, first.id, { ...command, keys: ['team'] }, id, { replaceGroup: true });
  assert.equal(tableChildren(revised.project.tableGraph, root.id).length, 2);
  assert.equal(getTableRevision(revised, table.id, first.id).table.rows.length, 4);
  assert.equal(getTableRevision(revised, table.id).table.rows.length, 4);
  assert.equal(getTableRevision(revised, table.id).table.columns.some(column => column.id === 'zone'), false);
});

test('minimum and maximum preserve numeric types, skip nulls, and handle all-null groups', () => {
  const table = {
    id: 'table', label: 'Team measures', keyColumn: 'id',
    columns: [
      { id: 'id', label: 'ID', type: 'text' },
      { id: 'team', label: 'Team', type: 'text' },
      { id: 'ratioMeasure', label: 'Ratio measure', type: 'ratio' },
      { id: 'moneyMeasure', label: 'Money measure', type: 'money', currency: 'EUR' },
    ],
    rows: [
      { key: 'r1', cells: { id: '001', team: 'A', ratioMeasure: 2, moneyMeasure: 100 } },
      { key: 'r2', cells: { id: '002', team: 'A', ratioMeasure: 4, moneyMeasure: null } },
      { key: 'r3', cells: { id: '003', team: 'A', ratioMeasure: null, moneyMeasure: 80 } },
      { key: 'r4', cells: { id: '004', team: 'B', ratioMeasure: 10, moneyMeasure: -5 } },
      { key: 'r5', cells: { id: '005', team: 'B', ratioMeasure: 10, moneyMeasure: -20 } },
      { key: 'r6', cells: { id: '006', team: 'C', ratioMeasure: null, moneyMeasure: null } },
      { key: 'r7', cells: { id: '007', team: 'D', ratioMeasure: 0, moneyMeasure: -0 } },
      { key: 'r8', cells: { id: '008', team: 'D', ratioMeasure: -0, moneyMeasure: 0 } },
    ],
  };
  const aggregates = [
    { id: 'count', label: 'Rows', operation: 'count' },
    { id: 'ratioSum', label: 'Ratio sum', operation: 'sum', column: 'ratioMeasure' },
    { id: 'ratioAvg', label: 'Ratio average', operation: 'average', column: 'ratioMeasure' },
    { id: 'ratioMin', label: 'Ratio minimum', operation: 'min', column: 'ratioMeasure' },
    { id: 'ratioMax', label: 'Ratio maximum', operation: 'max', column: 'ratioMeasure' },
    { id: 'moneySum', label: 'Money sum', operation: 'sum', column: 'moneyMeasure' },
    { id: 'moneyAvg', label: 'Money average', operation: 'average', column: 'moneyMeasure' },
    { id: 'moneyMin', label: 'Money minimum', operation: 'min', column: 'moneyMeasure' },
    { id: 'moneyMax', label: 'Money maximum', operation: 'max', column: 'moneyMeasure' },
  ];
  const command = { kind: 'group-by', keys: ['team'], keyColumn: 'group-key', keyLabel: 'Group key', aggregates };
  const grouped = applyTableCommand(table, command);
  assert.equal(grouped.grain, 'group');
  assert.deepEqual(grouped.rows.map(row => [
    row.cells.team, row.cells.count,
    row.cells.ratioSum, row.cells.ratioAvg, row.cells.ratioMin, row.cells.ratioMax,
    row.cells.moneySum, row.cells.moneyAvg, row.cells.moneyMin, row.cells.moneyMax,
  ]), [
    ['A', 3, 6, 3, 2, 4, 180, 90, 80, 100],
    ['B', 2, 20, 10, 10, 10, -25, -12.5, -20, -5],
    ['C', 1, null, null, null, null, null, null, null, null],
    ['D', 2, 0, 0, -0, 0, 0, 0, -0, 0],
  ]);
  const byId = new Map(grouped.columns.map(column => [column.id, column]));
  assert.deepEqual(grouped.columns.map(column => column.id), [
    'group-key', 'team', 'count', 'ratioSum', 'ratioAvg', 'ratioMin', 'ratioMax',
    'moneySum', 'moneyAvg', 'moneyMin', 'moneyMax',
  ]);
  for (const id of ['ratioSum', 'ratioAvg', 'ratioMin', 'ratioMax']) assert.equal(byId.get(id).type, 'ratio', id);
  for (const id of ['moneySum', 'moneyAvg', 'moneyMin', 'moneyMax']) {
    assert.equal(byId.get(id).type, 'money', id);
    assert.equal(byId.get(id).currency, 'EUR', id);
  }

  const seeded = seedTableGraph({
    revision: 0, diagnostics: [],
    project: { id: 'group-extrema-project', label: 'Group extrema', tables: [table], programs: [], scenarios: [], policies: [] },
  }, id);
  const root = getTableRevision(seeded, table.id);
  const draft = commitTableCommand(seeded, table.id, root.id, command, id);
  const view = getTableRevision(draft, table.id);
  assert.deepEqual(view.table.rows, grouped.rows);
  const lineage = compileTableLineage(draft.project.tableGraph, table.id, view.id);
  const replay = executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: lineage.sourceTable }]]));
  assert.deepEqual(replay.diagnostics, []);
  assert.deepEqual(replay.outputs.get(lineage.outputNode).table, view.table);
  const csv = exportCsv(view.table);
  assert.match(csv, /"Team","Rows","Ratio sum","Ratio average","Ratio minimum","Ratio maximum","Money sum","Money average","Money minimum","Money maximum"/);
  assert.match(csv, /"A",3,6,3,2,4,180,90,80,100\r\n/);
  assert.match(csv, /"C",1,,,,,,,,\r\n/);

  const empty = applyTableCommand({ ...table, rows: [] }, command);
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(empty.columns, grouped.columns);

  assert.throws(() => applyTableCommand(table, {
    ...command, aggregates: [{ id: 'bad', label: 'Bad', operation: 'min', column: 'team' }],
  }), /numeric/);
  assert.throws(() => applyTableCommand(table, {
    ...command, aggregates: [{ id: 'bad', label: 'Bad', operation: 'max', column: 'missing' }],
  }), /numeric/);
  assert.throws(() => applyTableCommand(table, {
    ...command, aggregates: [{ id: 'bad', label: 'Bad', operation: 'median', column: 'ratioMeasure' }],
  }), /valid aggregation/);
  const worldTable = {
    ...table,
    columns: table.columns.map(column => column.id === 'ratioMeasure' ? { ...column, worldVarying: true } : column),
  };
  assert.throws(() => applyTableCommand(worldTable, command), /world-varying/);
});

test('numeric and boolean grouping keys retain their types and saved parameters are immutable', () => {
  const { table, seeded } = fixture();
  const expanded = { ...table, columns: [...table.columns, { id: 'flag', label: 'Flag', type: 'boolean' }], rows: table.rows.map((row, index) => ({ ...row, cells: { ...row.cells, flag: index < 3 } })) };
  const source = { ...seeded, project: { ...seeded.project, tableGraph: undefined, tables: [expanded] } };
  const start = seedTableGraph(source, id), input = getTableRevision(start, table.id);
  const keys = ['flag', 'value'], aggregates = [{ id: 'count', label: 'Count', operation: 'count' }];
  const draft = commitTableCommand(start, table.id, input.id, { kind: 'group-by', keys, keyColumn: 'group-key', keyLabel: 'Group key', aggregates }, id);
  keys.reverse(); aggregates[0].label = 'Changed';
  const view = getTableRevision(draft, table.id), lineage = compileTableLineage(draft.project.tableGraph, table.id, view.id);
  assert.deepEqual(view.table.columns.map(col => col.type), ['text', 'boolean', 'money', 'ratio']);
  assert.deepEqual(view.table.rows.map(row => [row.cells.flag, row.cells.value, row.cells.count]), [[true, 10, 1], [true, 20, 1], [true, 0, 1], [false, null, 2], [false, 0, 1]]);
  assert.deepEqual(executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: lineage.sourceTable }]])).outputs.get(lineage.outputNode).table, view.table);
});

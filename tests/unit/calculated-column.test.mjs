import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTableCommand, calculatedColumn, exportCsv, parseCsv, replaceTable } from '../../src/model/table.ts';
import { seedTableGraph, commitTableCommand, getTableRevision, compileTableLineage, tableChildren } from '../../src/model/table-graph.ts';
import { executeUnified } from '../../src/core/unified.ts';
import { createFormulaWarningCollector, evaluateFormula, formulaRowReader, legacyCalculationPayload, prepareFormula } from '../../src/core/formula.ts';
import { createSampleDraft } from '../../src/services/fixture.ts';
let counter = 0; const id = () => `calculation-${++counter}`;
const sample = () => {
  const draft = createSampleDraft(), base = draft.project.tables[0];
  const table = { ...base, columns: [base.columns[0], { id: 'a', label: 'A', type: 'money', currency: 'USD' }, { id: 'b', label: 'B', type: 'money', currency: 'USD' }, { id: 'ratio', label: 'Ratio', type: 'ratio' }], rows: [
    { key: 'r1', cells: { [base.keyColumn]: '001', a: 10, b: 2, ratio: .5 } },
    { key: 'r2', cells: { [base.keyColumn]: '002', a: 0, b: 0, ratio: 0 } },
    { key: 'r3', cells: { [base.keyColumn]: '003', a: null, b: 4, ratio: null } },
  ] };
  const seeded = seedTableGraph({ ...draft, project: { ...draft.project, tables: [table] } }, id);
  return { seeded, table, root: getTableRevision(seeded, table.id) };
};

test('typed blank columns validate currency and preserve legacy replay', () => {
  const { seeded, table, root } = sample();
  for (const [type, currency] of [['text'], ['ratio'], ['boolean'], ['money', 'EUR']]) {
    const command = { kind: 'add-column', id: `new-${type}`, label: `New ${type}`, type, currency, initializeNulls: true };
    const draft = commitTableCommand(seeded, table.id, root.id, command, id), output = getTableRevision(draft, table.id);
    assert.equal(output.table.columns.at(-1).type, type);
    if (type === 'money') assert.equal(output.table.columns.at(-1).currency, 'EUR');
    assert.deepEqual(output.table.rows.map(row => row.cells[command.id]), [null, null, null]);
    const lineage = compileTableLineage(draft.project.tableGraph, table.id, output.id);
    assert.deepEqual(executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: lineage.sourceTable }]])).outputs.get(lineage.outputNode).table, output.table);
  }
  assert.throws(() => applyTableCommand(table, { kind: 'add-column', id: 'bad', label: 'A', type: 'text' }), /unique/);
  assert.throws(() => applyTableCommand(table, { kind: 'add-column', id: 'bad', label: 'Bad', type: 'money', currency: 'x' }), /currency/);
  const legacy = applyTableCommand(table, { kind: 'add-column', id: 'legacy', label: 'Legacy', type: 'money' });
  assert.equal(legacy.columns.at(-1).currency, 'USD');
  assert.equal(legacy.rows[0].cells.legacy, undefined);
  const oldDraft = commitTableCommand(seeded, table.id, root.id, { kind: 'add-column', id: 'legacy', label: 'Legacy', type: 'money' }, id);
  const oldView = getTableRevision(oldDraft, table.id), oldLineage = compileTableLineage(oldDraft.project.tableGraph, table.id, oldView.id);
  assert.deepEqual(executeUnified(oldLineage.plan, new Map([[oldLineage.sourceId, { kind: 'table', table: oldLineage.sourceTable }]])).outputs.get(oldLineage.outputNode).table, oldView.table);
});

test('calculation units, nulls, zero denominator, replay, storage and branching', () => {
  const { seeded, table, root } = sample();
  const expectations = [
    ['add', 'a', 'b', [12, 0, null], 'money'], ['subtract', 'a', 'b', [8, 0, null], 'money'],
    ['multiply', 'a', 'b', [20, 0, null], 'money'],
    ['add', 'a', 'ratio', [10.5, 0, null], 'money'], ['subtract', 'ratio', 'a', [-9.5, 0, null], 'money'],
    ['multiply', 'a', 'ratio', [5, 0, null], 'money'],
    ['divide', 'a', 'b', [5, null, null], 'ratio'], ['divide', 'a', 'ratio', [20, null, null], 'money'],
    ['divide', 'ratio', 'a', [0.05, null, null], 'ratio'],
  ];
  for (const [operation, left, right, expected, type] of expectations) {
    const command = { kind: 'calculate-column', id: 'out', label: 'Output', operation, left, right };
    const draft = commitTableCommand(seeded, table.id, root.id, command, id), view = getTableRevision(draft, table.id);
    assert.equal(view.table.columns.at(-1).type, type); assert.deepEqual(view.table.rows.map(row => row.cells.out), expected);
    assert.equal(view.rowSet, root.rowSet); assert.equal(view.columns[1], root.columns[1]);
    const lineage = compileTableLineage(draft.project.tableGraph, table.id, view.id);
    const result = executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: lineage.sourceTable }]]));
    assert.deepEqual(result.outputs.get(lineage.outputNode).table, view.table);
    assert.equal(result.diagnostics.some(d => d.code === 'division-by-zero'), operation === 'divide');
    const { expression } = legacyCalculationPayload(command);
    const formula = prepareFormula(expression, { columns: table.columns }, { outputColumn: command.id });
    assert.equal(formula.ok, true);
    assert.equal(formula.prepared.type.type, type);
    if (type === 'money') assert.equal(formula.prepared.type.currency, view.table.columns.at(-1).currency);
    const warnings = createFormulaWarningCollector(formula.prepared.outputColumn);
    assert.deepEqual(table.rows.map(row => evaluateFormula(formula.prepared, formulaRowReader(row.cells), { warnings })), expected);
    assert.deepEqual(warnings.warnings(), operation === 'divide' ? [{ code: 'division-by-zero', count: 1, columnId: 'out' }] : []);
    assert.equal(draft.diagnostics.some(d => d.code === 'division-by-zero'), operation === 'divide');
    assert.deepEqual(parseCsv(exportCsv(view.table)).rows.map(row => row.at(-1).text), expected.map(value => value === null ? '' : String(value)));
    const projected = compileTableLineage(draft.project.tableGraph, table.id, view.id, [{ id: 'derived-projection', operator: 'table.column', inputs: [view.nodeId], params: { column: 'out' } }]);
    const projectedOutput = executeUnified(projected.plan, new Map([[projected.sourceId, { kind: 'table', table: projected.sourceTable }]])).outputs.get('derived-projection').column;
    assert.deepEqual([...projectedOutput.validity], expected.map(value => value === null ? 0 : 1));
    assert.deepEqual([...projectedOutput.values], expected.map(value => value ?? 0));
  }
  const multipliedMoney = calculatedColumn(table.columns, { kind: 'calculate-column', id: 'x', label: 'X', operation: 'multiply', left: 'a', right: 'b' });
  assert.equal(multipliedMoney.type, 'money');
  assert.equal(multipliedMoney.currency, 'USD');
  assert.equal(calculatedColumn(table.columns, { kind: 'calculate-column', id: 'x', label: 'X', operation: 'add', left: 'ratio', right: 'a' }).type, 'money');
  assert.equal(calculatedColumn(table.columns, { kind: 'calculate-column', id: 'x', label: 'X', operation: 'divide', left: 'ratio', right: 'a' }).type, 'ratio');
  const eur = table.columns.map(col => col.id === 'b' ? { ...col, currency: 'EUR' } : col);
  assert.throws(() => calculatedColumn(eur, { kind: 'calculate-column', id: 'x', label: 'X', operation: 'add', left: 'a', right: 'b' }), /units/);
  assert.throws(() => calculatedColumn(eur, { kind: 'calculate-column', id: 'x', label: 'X', operation: 'subtract', left: 'a', right: 'b' }), /units/);
  assert.throws(() => calculatedColumn(eur, { kind: 'calculate-column', id: 'x', label: 'X', operation: 'multiply', left: 'a', right: 'b' }), /units/);
  assert.throws(() => calculatedColumn(eur, { kind: 'calculate-column', id: 'x', label: 'X', operation: 'divide', left: 'a', right: 'b' }), /units/);
  assert.equal(calculatedColumn(table.columns, { kind: 'calculate-column', id: 'x', label: 'X', operation: 'divide', left: 'ratio', right: 'ratio' }).type, 'ratio');
  const huge = { ...table, rows: [{ ...table.rows[0], cells: { ...table.rows[0].cells, a: Number.MAX_VALUE, ratio: 2 } }] };
  assert.throws(() => applyTableCommand(huge, { kind: 'calculate-column', id: 'x', label: 'X', operation: 'multiply', left: 'a', right: 'ratio' }), /non-finite/);
  const original = { kind: 'calculate-column', id: 'out', label: 'Output', operation: 'add', left: 'a', right: 'b' };
  const one = commitTableCommand(seeded, table.id, root.id, original, id), first = getTableRevision(one, table.id);
  const revised = commitTableCommand(one, table.id, first.id, { ...original, operation: 'subtract' }, id, { replaceCalculation: true });
  assert.equal(tableChildren(revised.project.tableGraph, root.id).length, 2);
  assert.equal(getTableRevision(revised, table.id, first.id).table.rows[0].cells.out, 12);
  assert.equal(getTableRevision(revised, table.id).table.rows[0].cells.out, 8);
  assert.equal(commitTableCommand(one, table.id, first.id, original, id, { replaceCalculation: true }), one);
});

test('calculated columns reject mixed paste after select and filter and update when operands change', () => {
  const { seeded, table, root } = sample();
  const calc = commitTableCommand(seeded, table.id, root.id, { kind: 'calculate-column', id: 'out', label: 'Output', operation: 'add', left: 'a', right: 'b' }, id);
  const c = getTableRevision(calc, table.id);
  assert.throws(() => applyTableCommand(c.table, { kind: 'add-row', key: '004', rowId: 'r4', values: { out: '99' } }), /read-only/);
  assert.throws(() => commitTableCommand(calc, table.id, c.id, { kind: 'range', row: 0, column: 3, values: [['1', '2']] }, id), /read-only/);
  const select = commitTableCommand(calc, table.id, c.id, { kind: 'select', columns: ['out', table.keyColumn, 'a', 'b', 'ratio'] }, id);
  const s = getTableRevision(select, table.id);
  assert.throws(() => commitTableCommand(select, table.id, s.id, { kind: 'range', row: 0, column: 0, values: [['3']] }, id), /read-only/);
  const filtered = commitTableCommand(select, table.id, s.id, { kind: 'filter', column: 'a', operator: 'gte', value: 0 }, id), f = getTableRevision(filtered, table.id);
  assert.throws(() => commitTableCommand(filtered, table.id, f.id, { kind: 'range', row: 0, column: 0, values: [['3']] }, id), /read-only/);
  const edited = commitTableCommand(filtered, table.id, f.id, { kind: 'range', row: 0, column: 2, values: [['20']] }, id);
  assert.equal(getTableRevision(edited, table.id).table.rows[0].cells.out, 22);
  const division = commitTableCommand(seeded, table.id, root.id, { kind: 'calculate-column', id: 'div', label: 'Division', operation: 'divide', left: 'a', right: 'b' }, id);
  const divView = getTableRevision(division, table.id);
  const changed = commitTableCommand(division, table.id, divView.id, { kind: 'range', row: 0, column: 2, values: [['0']] }, id);
  const changedView = getTableRevision(changed, table.id);
  assert.equal(changedView.table.rows[0].cells.div, null);
  const lineage = compileTableLineage(changed.project.tableGraph, table.id, changedView.id);
  const replay = executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: lineage.sourceTable }]]));
  assert.ok(replay.diagnostics.some(item => item.code === 'division-by-zero' && item.node === changedView.nodeId));
});

test('division warnings describe evaluated rows and survive unrelated table edits', () => {
  const { seeded, table, root } = sample();
  const divide = { kind: 'calculate-column', id: 'div', label: 'Division', operation: 'divide', left: 'a', right: 'b' };
  const division = commitTableCommand(seeded, table.id, root.id, divide, id);
  const other = seedTableGraph(replaceTable(division, { ...table, id: 'other' }), id);
  const otherView = getTableRevision(other, 'other');
  const edited = commitTableCommand(other, 'other', otherView.id, { kind: 'range', row: 0, column: 1, values: [['5']] }, id);
  assert.deepEqual(edited.diagnostics, division.diagnostics);
  const divided = getTableRevision(edited, table.id);
  const cleared = commitTableCommand(edited, table.id, divided.id, { kind: 'range', row: 1, column: 1, values: [[null]] }, id);
  assert.equal(getTableRevision(cleared, table.id).table.rows[1].cells.div, null);
  assert.deepEqual(cleared.diagnostics, []);
});

test('relaxed legacy money arithmetic matches saved formula payloads and replays', () => {
  const { seeded, table, root } = sample();
  const legacy = commitTableCommand(seeded, table.id, root.id, {
    kind: 'calculate-column', id: 'legacySquare', label: 'Legacy square',
    operation: 'multiply', left: 'a', right: 'b',
  }, id);
  const legacyView = getTableRevision(legacy, table.id);
  const legacyColumn = legacyView.table.columns.at(-1);
  assert.equal(legacyColumn.type, 'money');
  assert.equal(legacyColumn.currency, 'USD');
  assert.deepEqual(legacyView.table.rows.map(row => row.cells.legacySquare), [20, 0, null]);
  const legacyLineage = compileTableLineage(legacy.project.tableGraph, table.id, legacyView.id);
  const legacyReplay = executeUnified(legacyLineage.plan, new Map([[legacyLineage.sourceId, { kind: 'table', table: legacyLineage.sourceTable }]]));
  assert.deepEqual(legacyReplay.outputs.get(legacyLineage.outputNode).table, legacyView.table);

  for (const [expression, expected, type, currency] of [
    [{ kind: 'binary', operation: 'multiply', left: { kind: 'column', column: 'a' }, right: { kind: 'column', column: 'b' } },
      [20, 0, null], 'money', 'USD'],
    [{ kind: 'binary', operation: 'min', left: { kind: 'column', column: 'a' }, right: { kind: 'column', column: 'b' } },
      [2, 0, null], 'money', 'USD'],
  ]) {
    const command = {
      kind: 'calculate-column', id: 'saved', label: 'Saved',
      formula: { version: 1, expression },
    };
    const draft = commitTableCommand(seeded, table.id, root.id, command, id);
    const view = getTableRevision(draft, table.id);
    assert.equal(view.table.columns.at(-1).type, type);
    assert.equal(view.table.columns.at(-1).currency, currency);
    assert.deepEqual(view.table.rows.map(row => row.cells.saved), expected);
    const lineage = compileTableLineage(draft.project.tableGraph, table.id, view.id);
    const replay = executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: lineage.sourceTable }]]));
    assert.deepEqual(replay.outputs.get(lineage.outputNode).table, view.table);
  }
});

test('saved CONVERT formula payloads persist target currency, validate operands and replay', () => {
  const { seeded, table, root } = sample();
  const convert = (amount, rate, currency) => ({
    kind: 'calculate-column', id: 'converted', label: 'Converted',
    formula: { version: 1, expression: { kind: 'convert', amount, rate, currency } },
  });
  const command = convert(
    { kind: 'column', column: 'a' },
    { kind: 'fixed', type: 'ratio', value: 0.5 },
    'EUR',
  );
  const draft = commitTableCommand(seeded, table.id, root.id, command, id);
  const view = getTableRevision(draft, table.id);
  const column = view.table.columns.at(-1);
  assert.equal(column.type, 'money');
  assert.equal(column.currency, 'EUR');
  assert.deepEqual(column.formula.expression, command.formula.expression);
  assert.deepEqual(view.table.rows.map(row => row.cells.converted), [5, 0, null]);
  const lineage = compileTableLineage(draft.project.tableGraph, table.id, view.id);
  const replay = executeUnified(lineage.plan, new Map([[lineage.sourceId, { kind: 'table', table: lineage.sourceTable }]]));
  assert.deepEqual(replay.outputs.get(lineage.outputNode).table, view.table);

  assert.throws(() => commitTableCommand(seeded, table.id, root.id,
    convert({ kind: 'column', column: 'ratio' }, { kind: 'fixed', type: 'ratio', value: 0.5 }, 'EUR'), id),
  /CONVERT amount must be money/);
  assert.throws(() => commitTableCommand(seeded, table.id, root.id,
    convert({ kind: 'column', column: 'a' }, { kind: 'column', column: 'a' }, 'EUR'), id),
  /CONVERT rate must be a ratio/);
  assert.throws(() => commitTableCommand(seeded, table.id, root.id,
    convert({ kind: 'column', column: 'a' }, { kind: 'fixed', type: 'ratio', value: 0.5 }, 'eur'), id),
  /three-letter target currency/);
});

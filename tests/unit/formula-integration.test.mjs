import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTableCommand, calculationDependencies, calculationWarnings, decodeCalculateColumnPayload,
  exportCsv, isCalculatedColumn, sameColumn, sameTableCommand, validateColumnCalculations,
} from '../../src/model/table.ts';
import {
  seedTableGraph, commitTableCommand, getTableRevision, compileTableLineage, captureProjectExecution,
  planProjectExecution, tableExecutionSources,
} from '../../src/model/table-graph.ts';
import { createWorkspace } from '../../src/application/workspace.ts';
import { createSampleDraft } from '../../src/services/fixture.ts';
import { createUnifiedBatchExecutor, executeUnified, planUnified, schemaForTable } from '../../src/core/unified.ts';
import { columnOffset, readColumnValue } from '../../src/core/columnar.ts';
import { formatFormula, formulaVersion } from '../../src/core/formula.ts';
import { makeManifest, makeTablePreviewManifest } from '../../src/services/simulation-manifest.ts';
import { createSimulationHandler } from '../../src/services/simulation-handler.ts';
import { prepareTiledSimulation, summarizeOutput } from '../../src/services/tiled-simulation.ts';

let serial = 0;
const nextId = () => `formula-integration-${++serial}`;

const formula = expression => ({ version: formulaVersion, expression });
const calc = (id, label, expression) => ({
  kind: 'calculate-column', id, label, formula: formula(expression),
});
const col = id => ({ kind: 'column', column: id });
const glob = id => ({ kind: 'global', variable: id });
const fixed = value => ({ kind: 'fixed', type: 'ratio', value });
const money = (value, currency = 'USD') => ({ kind: 'fixed', type: 'money', currency, value });
const binary = (operation, left, right) => ({ kind: 'binary', operation, left, right });
const conditional = (condition, then, elseExpr) => ({ kind: 'conditional', condition, then, else: elseExpr });

function sourceTable(rows = null, extra = {}) {
  return {
    id: 'source', label: 'Source', keyColumn: 'id',
    columns: [
      { id: 'id', label: 'ID', type: 'text' },
      { id: 'quota', label: 'Quota', type: 'money', currency: 'USD' },
      { id: 'score', label: 'Score', type: 'ratio' },
      { id: 'approved', label: 'Approved', type: 'boolean' },
      { id: 'override', label: 'Override', type: 'boolean' },
      { id: 'bonus', label: 'Bonus', type: 'money', currency: 'USD' },
      { id: 'under', label: 'Under', type: 'ratio' },
      { id: 'core', label: 'Core', type: 'ratio' },
      { id: 'over', label: 'Over', type: 'ratio' },
      { id: 'denom', label: 'Denom', type: 'ratio' },
      { id: 'note', label: 'Note', type: 'text' },
    ],
    rows: rows ?? [
      { key: 'r1', cells: { id: 'A', quota: 50, score: 4, approved: true, override: false, bonus: 12,
        under: 1, core: 2, over: 3, denom: 2, note: 'first' } },
      { key: 'r2', cells: { id: 'B', quota: 100, score: 6, approved: true, override: true, bonus: 20,
        under: 4, core: 5, over: 6, denom: 0, note: 'second' } },
      { key: 'r3', cells: { id: 'C', quota: null, score: 8, approved: false, override: true, bonus: 30,
        under: 7, core: 8, over: 9, denom: 4, note: 'third' } },
    ],
    ...extra,
  };
}

function projectDraft({ tables = [sourceTable()], variables = [] } = {}) {
  const sample = createSampleDraft();
  const table = tables[0];
  return seedTableGraph({ ...sample, project: { ...sample.project, tables, variables, programs: [] } }, nextId);
}

function defaultVariables() {
  return [
    { id: 'ratio', name: 'global_ratio', type: 'percentage', value: 0.6 },
    { id: 'target', name: 'target', type: 'number', value: 5 },
    { id: 'limit', name: 'core_limit', type: 'number', value: 0.85 },
    { id: 'disabled', name: 'disabled', type: 'boolean', value: false },
  ];
}

test('authored formula commands evaluate expression, conditional, and range roots and preserve legacy compatibility', () => {
  const table = sourceTable();
  const variables = defaultVariables();
  let draft = projectDraft({ tables: [table], variables });
  const root = getTableRevision(draft, table.id);

  const ratio = { ...calc('ratio_out', 'Ratio output',
    binary('multiply', binary('divide', glob('ratio'), fixed(3)), col('quota'))), };
  let next = commitTableCommand(draft, table.id, root.id, ratio, nextId);
  let view = getTableRevision(next, table.id);
  assert.equal(view.table.columns.at(-1).type, 'money');
  assert.equal(view.table.columns.at(-1).currency, 'USD');
  assert.deepEqual(view.table.rows.map(row => row.cells.ratio_out), [10, 20, null]);
  assert.deepEqual(view.table.columns.at(-1).formula, ratio.formula);
  assert.deepEqual(view.table.columns.at(-1).formulaVariables, [variables[0]]);
  assert.deepEqual(calculationDependencies(view.table.columns.at(-1)), ['quota']);

  const condition = calc('payout', 'Payout', conditional(
    binary('and', col('approved'), binary('or', binary('gte', col('score'), glob('target')), col('override'))),
    col('bonus'), money(0)));
  next = commitTableCommand(next, table.id, view.id, condition, nextId);
  view = getTableRevision(next, table.id);
  assert.equal(view.table.columns.at(-1).type, 'money');
  assert.deepEqual(view.table.rows.map(row => row.cells.payout), [0, 20, 0]);
  assert.deepEqual(view.table.columns.at(-1).formulaVariables, [variables[1]]);

  const range = calc('band', 'Band', {
    kind: 'range', selector: col('score'),
    branches: [
      { cutoff: fixed(0.2), result: col('under') },
      { cutoff: glob('limit'), result: col('core') },
    ],
    otherwise: col('over'),
  });
  next = commitTableCommand(next, table.id, view.id, range, nextId);
  view = getTableRevision(next, table.id);
  assert.deepEqual(view.table.rows.map(row => row.cells.band), [3, 6, 9]);
  assert.deepEqual(view.table.columns.at(-1).formulaVariables, [variables[2]]);
  assert.deepEqual(calculationDependencies(view.table.columns.at(-1)), ['score', 'under', 'core', 'over']);

  const lineage = compileTableLineage(next.project.tableGraph, table.id, view.id);
  const replay = executeUnified(lineage.plan, tableExecutionSources(lineage));
  assert.deepEqual(replay.diagnostics, []);
  assert.deepEqual(replay.outputs.get(lineage.outputNode).table, view.table);

  // Invalid and mixed payloads are rejected structurally before any table evaluation.
  for (const [command, code] of [
    [{ kind: 'calculate-column', id: 'bad', label: 'Bad', formula: { version: 2, expression: fixed(1) } }, 'formula-payload'],
    [{ kind: 'calculate-column', id: 'bad', label: 'Bad', formula: formula(fixed(1)), left: 'quota', right: 'quota', operation: 'add' }, 'invalid-table-command'],
    [{ kind: 'calculate-column', id: 'bad', label: 'Bad', formula: formula({ kind: 'unknown' }) }, 'formula-payload'],
  ]) {
    const decoded = decodeCalculateColumnPayload(command);
    assert.equal(decoded.ok, false);
    assert.equal(decoded.code, code);
  }

  // Legacy creation keeps its exact calculation metadata and canonical equality across formats.
  const legacy = { kind: 'calculate-column', id: 'old', label: 'Old', left: 'quota', right: 'quota', operation: 'add' };
  const withLegacy = commitTableCommand(next, table.id, view.id, legacy, nextId);
  const legacyView = getTableRevision(withLegacy, table.id);
  assert.deepEqual(legacyView.table.columns.at(-1).calculation, { left: 'quota', right: 'quota', operation: 'add' });
  assert.equal(legacyView.table.columns.at(-1).formula, undefined);
  assert.deepEqual(legacyView.table.rows.map(row => row.cells.old), [100, 200, null]);
  const equivalent = calc('old', 'Old', binary('add', col('quota'), col('quota')));
  assert.equal(commitTableCommand(withLegacy, table.id, legacyView.id, equivalent, nextId, { replaceCalculation: true }), withLegacy);
  assert.equal(sameTableCommand(legacy, equivalent), true);
  assert.equal(sameColumn(legacyView.table.columns.at(-1), { ...legacyView.table.columns.at(-1), calculation: undefined, formula: equivalent.formula }), true);

  // Formula columns can also produce text and Boolean outputs and remain readable through CSV-like tables.
  const text = calc('label', 'Label', conditional(binary('gt', col('score'), fixed(5)), { kind: 'fixed', type: 'text', value: 'high' }, { kind: 'fixed', type: 'text', value: 'low' }));
  const withText = commitTableCommand(withLegacy, table.id, legacyView.id, text, nextId);
  const textView = getTableRevision(withText, table.id);
  assert.equal(textView.table.columns.at(-1).type, 'text');
  assert.deepEqual(textView.table.rows.map(row => row.cells.label), ['low', 'high', 'high']);
  const bool = calc('gt', 'GT', binary('gt', col('score'), glob('target')));
  const withBool = commitTableCommand(withText, table.id, textView.id, bool, nextId);
  const boolView = getTableRevision(withBool, table.id);
  assert.equal(boolView.table.columns.at(-1).type, 'boolean');
  assert.deepEqual(boolView.table.rows.map(row => row.cells.gt), [false, true, true]);
  assert.match(exportCsv(boolView.table), /"Label","GT"/);
  assert.match(exportCsv(boolView.table), /"high",true/);

  // Command trees are cloned at the authoring boundary; later caller mutation changes neither command nor metadata.
  const mutable = calc('cloned', 'Cloned', binary('add', col('score'), fixed(1)));
  const withMutable = commitTableCommand(withBool, table.id, boolView.id, mutable, nextId);
  mutable.formula.expression.right.value = 99;
  const mutableView = getTableRevision(withMutable, table.id);
  assert.equal(mutableView.table.columns.at(-1).formula.expression.right.value, 1);
  const node = withMutable.project.tableGraph.nodes.find(item => item.output === mutableView.id);
  assert.equal(node.command.formula.expression.right.value, 1);

  // Flat and nested versioned payload shapes decode to the same canonical tree.
  const flat = { kind: 'calculate-column', id: 'flat', label: 'Flat', version: 1,
    expression: binary('add', col('score'), fixed(3)) };
  assert.equal(decodeCalculateColumnPayload(flat).ok, true);
  assert.equal(sameTableCommand(flat, calc('flat', 'Flat', binary('add', col('score'), fixed(3)))), true);
  assert.equal(decodeCalculateColumnPayload({ ...flat, formula: formula(fixed(1)) }).ok, false);

  // Reopening a formula revision with the same canonical payload is a no-op; branches retain their observed parent.
  const sameAgain = commitTableCommand(withMutable, table.id, mutableView.id, calc('cloned', 'Cloned', binary('add', col('score'), fixed(1))), nextId, { replaceCalculation: true });
  assert.equal(sameAgain, withMutable);
  const branch = commitTableCommand(withMutable, table.id, mutableView.id, calc('cloned', 'Cloned', binary('add', col('score'), fixed(2))), nextId, { replaceCalculation: true });
  assert.equal(getTableRevision(branch, table.id).parent, boolView.id);
  assert.deepEqual(getTableRevision(branch, table.id).table.rows.map(row => row.cells.cloned), [6, 8, 10]);
});

test('malformed persisted columns and scope errors fail before evaluation', () => {
  const table = sourceTable();
  const variables = defaultVariables();
  let draft = projectDraft({ tables: [table], variables });
  const root = getTableRevision(draft, table.id);
  const formulaColumnTable = getTableRevision(commitTableCommand(draft, table.id, root.id,
    calc('out', 'Out', binary('multiply', col('quota'), glob('ratio'))), nextId), table.id).table;

  const sourceNode = (source, value) => ({
    id: 'base', operator: 'table.source', inputs: [], params: { source, tableSchema: schemaForTable(value) },
  });
  const valid = planUnified([{ ...sourceNode('valid', formulaColumnTable) }]);
  assert.deepEqual(valid.diagnostics, []);
  const executed = executeUnified(valid, new Map([['valid', { kind: 'table', table: formulaColumnTable }]]));
  assert.deepEqual(executed.diagnostics, []);
  assert.deepEqual(executed.outputs.get('base').table, formulaColumnTable);
  const alternateColumn = formulaColumnTable.columns.find(column => column.id === 'out');
  const alternateTable = { ...formulaColumnTable, columns: formulaColumnTable.columns.map(column => column.id === 'out'
    ? { id: column.id, label: column.label, type: column.type === 'money' ? column.type : column.type, ...(column.currency && { currency: column.currency }),
        calculation: alternateColumn.formula, formulaVariables: alternateColumn.formulaVariables }
    : column) };
  const alternatePlan = planUnified([sourceNode('alternate', alternateTable)]);
  assert.deepEqual(alternatePlan.diagnostics, []);
  assert.equal(executeUnified(alternatePlan, new Map([['alternate', { kind: 'table', table: alternateTable }]])).diagnostics.length, 0);

  const malformedCases = [
    () => ({ ...formulaColumnTable, columns: formulaColumnTable.columns.map(column => column.id === 'out'
      ? { ...column, formula: { ...column.formula, version: 2 } } : column) }),
    () => ({ ...formulaColumnTable, columns: formulaColumnTable.columns.map(column => column.id === 'out'
      ? { ...column, calculation: { left: 'quota', right: 'quota', operation: 'add' } } : column) }),
    () => ({ ...formulaColumnTable, columns: formulaColumnTable.columns.map(column => column.id === 'out'
      ? { ...column, formulaVariables: [{ id: 'ratio', name: 'global_ratio', type: 'number', value: 'bad' }] } : column) }),
    () => ({ ...formulaColumnTable, columns: formulaColumnTable.columns.map(column => column.id === 'out'
      ? { ...column, type: 'ratio' } : column) }),
    () => ({ ...formulaColumnTable, columns: formulaColumnTable.columns.map(column => column.id === 'out'
      ? { ...column, worldVarying: true } : column) }),
  ];
  for (const make of malformedCases) {
    const broken = make();
    const plan = planUnified([sourceNode('broken', broken)]);
    assert.equal(plan.diagnostics[0]?.code, 'invalid-table-source');
    const result = executeUnified(plan, new Map([['broken', { kind: 'table', table: broken }]]));
    assert.equal(result.outputs.size, 0);
  }
  const missing = { ...formulaColumnTable, columns: formulaColumnTable.columns.map(column => column.id === 'out'
    ? { ...column, formulaVariables: [] } : column) };
  assert.match(planUnified([sourceNode('missing-global', missing)]).diagnostics[0].message, /Missing formula global binding "ratio"/);

  // A cyclic persisted recipe is rejected structurally and during recalculation.
  const cyclic = {
    ...table,
    columns: [
      ...table.columns,
      { id: 'a', label: 'A', type: 'ratio', formula: formula(col('b')) },
      { id: 'b', label: 'B', type: 'ratio', formula: formula(col('a')) },
    ],
    rows: table.rows.map(row => ({ ...row, cells: { ...row.cells, a: null, b: null } })),
  };
  assert.match(validateColumnCalculations(cyclic.columns), /cycle/);
  assert.equal(planUnified([sourceNode('cyclic', cyclic)]).diagnostics[0]?.code, 'invalid-table-source');
  assert.throws(() => applyTableCommand(cyclic, { kind: 'edit-cells', edits: [{ rowId: 'r1', columnId: 'score', value: '1' }] }), /cycle/);

  // Formula/operator diagnostics keep the originating node and do not publish outputs.
  const planCases = [
    [{ kind: 'calculate-column', id: 'bad', label: 'Bad', formula: { version: 1, expression: { kind: 'unknown' } } }, /formula payload|known node/i, 'formula-payload'],
    [calc('bad', 'Bad', binary('add', col('quota'), col('note'))), /requires numeric operands/i, 'invalid-table-command'],
    [calc('bad', 'Bad', col('missing')), /Unknown column ID/i, 'invalid-table-command'],
    [calc('bad', 'Bad', glob('missing')), /Missing formula global binding/i, 'invalid-table-command'],
    [calc('bad', 'Bad', { kind: 'range', selector: col('score'), branches: [
      { cutoff: fixed(2), result: fixed(0) }, { cutoff: fixed(1), result: fixed(1) }], otherwise: fixed(2) }), /strictly increasing/i, 'invalid-table-command'],
  ];
  for (const [command, message, code] of planCases) {
    const nodes = [
      sourceNode('base', table),
      { id: 'bad-node', operator: 'table.calculate-column', inputs: ['base'], params: { command, variables } },
    ];
    const plan = planUnified(nodes);
    assert.ok(plan.diagnostics.some(item => item.node === 'bad-node' && item.code === code && message.test(item.message)),
      JSON.stringify(plan.diagnostics));
    const result = executeUnified(plan, new Map([['base', { kind: 'table', table }]]));
    assert.equal(result.outputs.size, 0);
  }

  // A formula may consume a generated world column and becomes world-varying itself.
  const generatedProject = projectDraft({ tables: [table], variables });
  const generated = commitTableCommand(generatedProject, table.id, getTableRevision(generatedProject, table.id).id, {
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'fixed', parameters: { value: 2 } },
  }, nextId);
  const generatedView = getTableRevision(generated, table.id);
  const withDraw = commitTableCommand(generated, table.id, generatedView.id,
    calc('drawPlus', 'Draw plus', binary('add', col('draw'), fixed(1))), nextId);
  const withDrawView = getTableRevision(withDraw, table.id);
  assert.deepEqual(withDrawView.table.columns.find(column => column.id === 'draw'),
    { id: 'draw', label: 'Draw', type: 'ratio', worldVarying: true });
  assert.equal(withDrawView.table.columns.find(column => column.id === 'drawPlus')?.worldVarying, true);
  const preservedDraft = commitTableCommand(withDraw, table.id, withDrawView.id,
    calc('ok', 'OK', binary('multiply', col('score'), fixed(2))), nextId);
  const preserved = getTableRevision(preservedDraft, table.id);
  const generatedLineage = compileTableLineage(preservedDraft.project.tableGraph, table.id, preserved.id);
  const generatedReplay = executeUnified(generatedLineage.plan, tableExecutionSources(generatedLineage));
  assert.deepEqual(generatedReplay.diagnostics, []);
  const worldOutput = generatedReplay.outputs.get(generatedLineage.outputNode);
  const draw = worldOutput.worldColumns.get('draw');
  assert.equal(draw.schema.entity.keys.length, 3);
  assert.deepEqual(draw.schema.entity.keys.map((_, row) => readColumnValue(draw, 0, row)), [2, 2, 2]);
  assert.deepEqual(draw.schema.entity.keys.map((_, row) => draw.validity[columnOffset(draw, 0, row)]), [1, 1, 1]);
  const drawPlus = worldOutput.worldColumns.get('drawPlus');
  assert.equal(drawPlus.schema.entity.keys.length, 3);
  assert.deepEqual(drawPlus.schema.entity.keys.map((_, row) => readColumnValue(drawPlus, 0, row)), [3, 3, 3]);
});

test('edits, sparse rows, insertion, and lazy branches recompute formulas and keep warning counts current', () => {
  const rows = Array.from({ length: 1100 }, (_, index) => ({
    key: `row-${index}`,
    cells: { id: `ID-${index}`, quota: index + 1, score: index % 5, approved: index % 2 === 0,
      override: false, bonus: index, under: 1, core: 2, over: 3, denom: index === 0 ? 0 : 1, note: `n${index}` },
  }));
  const table = sourceTable(rows);
  let draft = projectDraft({ tables: [table], variables: defaultVariables() });
  const root = getTableRevision(draft, table.id);
  const divide = calc('ratio_out', 'Result', binary('divide', col('quota'), col('denom')));
  draft = commitTableCommand(draft, table.id, root.id, divide, nextId);
  let revision = getTableRevision(draft, table.id);
  draft = commitTableCommand(draft, table.id, revision.id,
    calc('scaled', 'Scaled', binary('multiply', col('ratio_out'), glob('ratio'))), nextId);
  revision = getTableRevision(draft, table.id);
  // 1100 rows, one zero denominator; the second formula resolves the project global in stored metadata.
  assert.equal(revision.table.columns.find(column => column.id === 'ratio_out').formula.expression.operation, 'divide');
  assert.deepEqual(revision.table.columns.find(column => column.id === 'scaled').formulaVariables,
    [{ id: 'ratio', name: 'global_ratio', type: 'percentage', value: 0.6 }]);
  assert.equal(revision.table.rows[1].cells.scaled, 0.6 * 2);
  assert.deepEqual(calculationWarnings(revision.table), [{
    severity: 'warning', code: 'division-by-zero', message: 'Result: 1 row(s) have a zero denominator; the result is null.',
    location: { table: table.id, column: 'ratio_out' },
  }]);
  assert.equal(draft.diagnostics.filter(item => item.code === 'division-by-zero').length, 1);

  const chain = calc('label', 'Label', conditional(binary('gt', col('ratio_out'), money(500)), { kind: 'fixed', type: 'text', value: 'high' }, { kind: 'fixed', type: 'text', value: 'low' }));
  draft = commitTableCommand(draft, table.id, revision.id, chain, nextId);
  revision = getTableRevision(draft, table.id);
  assert.equal(revision.table.rows[0].cells.label, null);
  assert.equal(revision.table.rows[1099].cells.label, 'high');

  // Sparse edit heals the first warning and introduces one on a new row.
  const beforeSparse = revision;
  draft = commitTableCommand(draft, table.id, revision.id, {
    kind: 'edit-cells', edits: [
      { rowId: 'row-0', columnId: 'denom', value: '2' },
      { rowId: 'row-1', columnId: 'denom', value: '0' },
    ],
  }, nextId);
  revision = getTableRevision(draft, table.id);
  assert.equal(revision.table.rows[0].cells.ratio_out, 0.5);
  assert.equal(revision.table.rows[1].cells.ratio_out, null);
  assert.equal(revision.table.rows[500], beforeSparse.table.rows[500]);
  assert.equal(revision.table.rows[0].cells.scaled, 0.5 * 0.6);
  assert.equal(calculationWarnings(revision.table).length, 1);
  assert.equal(calculationWarnings(revision.table)[0].code, 'division-by-zero');
  assert.equal(draft.diagnostics.filter(item => item.code === 'division-by-zero').length, 1);
  const lineage = compileTableLineage(draft.project.tableGraph, table.id, revision.id);
  const replay = executeUnified(lineage.plan, tableExecutionSources(lineage));
  assert.deepEqual(replay.outputs.get(lineage.outputNode).table, revision.table);
  const replayWarning = replay.diagnostics.find(item => item.code === 'division-by-zero');
  assert.ok(replayWarning);
  assert.equal(replayWarning.node, draft.project.tableGraph.nodes.find(item => item.command?.kind === 'calculate-column' && item.command.id === 'ratio_out').id);

  // A paste/range edit heals the warning again and replaces stale diagnostics.
  draft = commitTableCommand(draft, table.id, revision.id, { kind: 'range', row: 1, column: 9, values: [['3']] }, nextId);
  revision = getTableRevision(draft, table.id);
  assert.equal(revision.table.rows[1].cells.ratio_out, 2 / 3);
  assert.equal(revision.table.rows[1].cells.scaled, (2 / 3) * 0.6);
  assert.deepEqual(calculationWarnings(revision.table), []);
  assert.equal(draft.diagnostics.some(item => item.code === 'division-by-zero'), false);

  // Direct row insertion recalculates the appended row and adds its warning.
  const inserted = applyTableCommand(revision.table, { kind: 'add-row', key: 'NEW', rowId: 'new-row', values: { quota: '10', denom: '0' } });
  assert.equal(inserted.rows.at(-1).cells.ratio_out, null);
  assert.equal(calculationWarnings(inserted).filter(item => item.code === 'division-by-zero').length, 1);

  // Conditional and range branches only warn when evaluated.
  const guarded = calc('guarded', 'Guarded', conditional(col('approved'), binary('divide', col('quota'), col('denom')), money(7)));
  let branchDraft = projectDraft({ tables: [table], variables: defaultVariables() });
  const branchRoot = getTableRevision(branchDraft, table.id);
  branchDraft = commitTableCommand(branchDraft, table.id, branchRoot.id, guarded, nextId);
  let branchView = getTableRevision(branchDraft, table.id);
  // Row 1 is odd? approved = index % 2 === 0, so row 1 is false and row 0 has zero denominator.
  assert.equal(branchView.table.rows[0].cells.guarded, null);
  assert.equal(branchView.table.rows[1].cells.guarded, 7);
  assert.equal(calculationWarnings(branchView.table).filter(item => item.code === 'division-by-zero').length, 1);
  branchDraft = commitTableCommand(branchDraft, table.id, branchView.id, { kind: 'range', row: 0, column: 3, values: [['false']] }, nextId);
  branchView = getTableRevision(branchDraft, table.id);
  assert.equal(branchView.table.rows[0].cells.guarded, 7);
  assert.deepEqual(calculationWarnings(branchView.table), []);
  const rangeFormula = calc('guarded_range', 'Guarded range', {
    kind: 'range', selector: col('score'),
    branches: [{ cutoff: fixed(0.5), result: binary('divide', col('quota'), col('denom')) }],
    otherwise: money(9),
  });
  let rangeDraft = projectDraft({ tables: [table], variables: defaultVariables() });
  rangeDraft = commitTableCommand(rangeDraft, table.id, getTableRevision(rangeDraft, table.id).id, rangeFormula, nextId);
  const rangeView = getTableRevision(rangeDraft, table.id);
  // Only row 0 has score 0 and denom 0; rows with score > 0 choose Otherwise without warning.
  const rangeWarnings = calculationWarnings(rangeView.table).filter(item => item.code === 'division-by-zero');
  assert.equal(rangeWarnings.length, 1);
  assert.match(rangeWarnings[0].message, /1 row\(s\)/);

  // Numeric-domain and non-finite warnings are recorded per output and replaced after edits.
  const small = sourceTable([
    { key: 'r1', cells: { id: 'A', quota: 4, score: 4, approved: true, override: false, bonus: 0, under: 1, core: 1, over: 1, denom: 1, note: '' } },
    { key: 'r2', cells: { id: 'B', quota: 9, score: 9, approved: true, override: false, bonus: 0, under: 1, core: 1, over: 1, denom: 1, note: '' } },
  ]);
  small.columns.push({ id: 'big', label: 'Big', type: 'ratio' });
  small.rows[0].cells.big = 1e308;
  small.rows[1].cells.big = 2;
  let special = projectDraft({ tables: [small], variables: defaultVariables() });
  let specialRev = getTableRevision(special, small.id);
  special = commitTableCommand(special, small.id, specialRev.id,
    calc('domain', 'Domain', { kind: 'unary', operation: 'sqrt', operand: { kind: 'unary', operation: 'negate', operand: col('score') } }), nextId);
  specialRev = getTableRevision(special, small.id);
  special = commitTableCommand(special, small.id, specialRev.id,
    calc('finite', 'Finite', binary('multiply', col('big'), col('big'))), nextId);
  specialRev = getTableRevision(special, small.id);
  assert.deepEqual(specialRev.table.rows.map(row => row.cells.domain), [null, null]);
  assert.deepEqual(specialRev.table.rows.map(row => row.cells.finite), [null, 4]);
  assert.deepEqual(calculationWarnings(specialRev.table).map(item => [item.code, item.location.column]), [
    ['numeric-domain', 'domain'], ['non-finite', 'finite'],
  ]);
  assert.deepEqual(special.diagnostics.map(item => item.code).sort(), ['non-finite', 'numeric-domain']);
  // Heal row 1's domain warning and row 0's non-finite warning; stale warnings disappear.
  special = commitTableCommand(special, small.id, specialRev.id, {
    kind: 'edit-cells', edits: [
      { rowId: 'r1', columnId: 'score', value: '0' },
      { rowId: 'r2', columnId: 'score', value: '0' },
    ],
  }, nextId);
  specialRev = getTableRevision(special, small.id);
  assert.equal(specialRev.table.rows[0].cells.domain, 0);
  assert.equal(specialRev.table.rows[1].cells.domain, 0);
  // Row 0 still has big=1e308; its finite warning remains, and no domain warning remains.
  assert.deepEqual(calculationWarnings(specialRev.table).map(item => item.code), ['non-finite']);
  assert.deepEqual(special.diagnostics.map(item => item.code), ['non-finite']);
  special = commitTableCommand(special, small.id, specialRev.id, {
    kind: 'edit-cells', edits: [{ rowId: 'r1', columnId: 'big', value: '2' }],
  }, nextId);
  specialRev = getTableRevision(special, small.id);
  assert.deepEqual(calculationWarnings(specialRev.table), []);
  assert.deepEqual(special.diagnostics, []);
});

test('column reordering preserves rows and recalculation follows formula dependencies', () => {
  const table = sourceTable();
  const first = applyTableCommand(table, calc('first', 'First', binary('multiply', col('score'), fixed(2))));
  const second = applyTableCommand(first, calc('second', 'Second', binary('add', col('first'), fixed(1))));
  const reordered = applyTableCommand(second, { kind: 'select', columns: second.columns.map(column => column.id).reverse() });
  const edited = applyTableCommand(reordered, { kind: 'edit-cells', edits: [{ rowId: 'r1', columnId: 'score', value: '7' }] });
  assert.equal(edited.rows[0].cells.first, 14);
  assert.equal(edited.rows[0].cells.second, 15);
  assert.equal(reordered.rows, second.rows);
  const inserted = applyTableCommand(reordered, { kind: 'add-row', rowId: 'r4', key: 'D', values: { score: '9' } });
  assert.equal(inserted.rows.at(-1).cells.second, 19);

  const constant = applyTableCommand(table, calc('constant', 'Constant', fixed(9)));
  const grown = applyTableCommand(constant, { kind: 'resize', rows: 4, columns: constant.columns.length, id: 'grow' });
  assert.equal(grown.rows.at(-1).cells.constant, 9);
});

test('appending a calculation reads realized values and evaluates only the new output', () => {
  const table = sourceTable();
  const first = applyTableCommand(table, calc('first', 'First', binary('multiply', col('score'), fixed(2))));
  let reads = 0;
  const saved = { ...first, rows: first.rows.map(row => ({ ...row, cells: {
    ...row.cells, first: 21,
    get score() { reads++; return row.cells.score; },
  } })) };
  const second = applyTableCommand(saved, calc('second', 'Second', binary('add', col('first'), fixed(1))));
  assert.deepEqual(second.rows.map(row => [row.cells.first, row.cells.second]), [[21, 22], [21, 22], [21, 22]]);
  assert.equal(reads, saved.rows.length, 'existing inputs are read only while copying cells');
});

test('select, resize, remove, group, join, concat, lookup, and projections preserve or strip recipe metadata safely', () => {
  const table = sourceTable();
  let draft = projectDraft({ tables: [table], variables: defaultVariables() });
  const root = getTableRevision(draft, table.id);
  draft = commitTableCommand(draft, table.id, root.id,
    calc('out', 'Out', binary('divide', col('quota'), col('denom'))), nextId);
  let view = getTableRevision(draft, table.id);
  assert.ok(isCalculatedColumn(view.table.columns.find(column => column.id === 'out')));
  assert.throws(() => commitTableCommand(draft, table.id, view.id, { kind: 'remove-column', id: 'quota' }, nextId), /Remove dependent calculations/);
  assert.throws(() => commitTableCommand(draft, table.id, view.id, { kind: 'change-type', id: 'denom', type: 'money' }, nextId), /Calculated columns and their inputs/);
  assert.throws(() => commitTableCommand(draft, table.id, view.id, { kind: 'change-type', id: 'out', type: 'ratio' }, nextId), /Calculated columns and their inputs/);

  // Selecting only the output and one input materializes the output and drops its recipe.
  const subset = commitTableCommand(draft, table.id, view.id, { kind: 'select', columns: ['id', 'out', 'denom'] }, nextId);
  const subsetView = getTableRevision(subset, table.id);
  assert.deepEqual(subsetView.table.columns.map(column => column.id), ['id', 'out', 'denom']);
  const materialized = subsetView.table.columns.find(column => column.id === 'out');
  assert.equal(childOwn(materialized), false);
  assert.deepEqual(subsetView.table.rows.map(row => row.cells.out), [25, null, null]);
  assert.deepEqual(calculationWarnings(subsetView.table), []);
  const subsetLineage = compileTableLineage(subset.project.tableGraph, table.id, subsetView.id);
  const subsetReplay = executeUnified(subsetLineage.plan, tableExecutionSources(subsetLineage));
  assert.deepEqual(subsetReplay.outputs.get(subsetLineage.outputNode).table, subsetView.table);

  const keyless = commitTableCommand(draft, table.id, view.id, { kind: 'select', columns: ['out'] }, nextId);
  const keylessView = getTableRevision(keyless, table.id);
  assert.equal(keylessView.table.keyColumn, undefined);
  assert.deepEqual(keylessView.table.rows.map(row => [row.key, row.cells]), [
    ['r1', { out: 25 }], ['r2', { out: null }], ['r3', { out: null }],
  ]);
  assert.throws(() => applyTableCommand(view.table, { kind: 'select', columns: [] }), /at least one column/i);

  // Selecting every column preserves the recipe and rows.
  const allColumns = ['id', 'quota', 'score', 'approved', 'override', 'bonus', 'under', 'core', 'over', 'denom', 'note', 'out'];
  const all = commitTableCommand(draft, table.id, view.id, { kind: 'select', columns: [...allColumns].reverse() }, nextId);
  const allView = getTableRevision(all, table.id);
  assert.ok(isCalculatedColumn(allView.table.columns.find(column => column.id === 'out')));
  assert.equal(calculationWarnings(allView.table).length, 1);

  // Resize retaining the output while dropping a prerequisite materializes it.
  const reordered = commitTableCommand(draft, table.id, view.id, {
    kind: 'select', columns: ['id', 'out', 'quota', 'denom', 'score', 'approved', 'override', 'bonus', 'under', 'core', 'over', 'note'],
  }, nextId);
  const reorderedView = getTableRevision(reordered, table.id);
  const resized = commitTableCommand(reordered, table.id, reorderedView.id, { kind: 'resize', rows: 2, columns: 3, id: 'resize' }, nextId);
  const resizedView = getTableRevision(resized, table.id);
  assert.deepEqual(resizedView.table.columns.map(column => column.id), ['id', 'out', 'quota']);
  assert.equal(childOwn(resizedView.table.columns.find(column => column.id === 'out')), false);
  assert.deepEqual(resizedView.table.rows.map(row => row.cells.out), [25, null]);
  const resizedLineage = compileTableLineage(resized.project.tableGraph, table.id, resizedView.id);
  const resizedReplay = executeUnified(resizedLineage.plan, tableExecutionSources(resizedLineage));
  assert.deepEqual(resizedReplay.outputs.get(resizedLineage.outputNode).table, resizedView.table);
  assert.ok(resizedReplay.diagnostics.some(item => item.code === 'division-by-zero'));

  // Filtering out every warning row updates warnings without re-running the formula over all rows.
  const filteredTable = applyTableCommand(view.table, { kind: 'filter', column: 'id', operator: 'ne', value: 'B' });
  assert.deepEqual(filteredTable.rows.map(row => row.key), ['r1', 'r3']);
  assert.deepEqual(calculationWarnings(filteredTable), []);
  // Removing all rows clears warning counts too.
  const emptied = applyTableCommand(view.table, { kind: 'remove-row', rowIds: ['r1', 'r2', 'r3'] });
  assert.deepEqual(emptied.rows, []);
  assert.deepEqual(calculationWarnings(emptied), []);

  // Grouping strips a formula recipe from a grouping key.
  const grouped = commitTableCommand(draft, table.id, view.id, {
    kind: 'group-by', keys: ['out'], keyColumn: 'group', keyLabel: 'Group',
    aggregates: [{ id: 'count', label: 'Count', operation: 'count' }],
  }, nextId);
  const groupedView = getTableRevision(grouped, table.id);
  assert.equal(childOwn(groupedView.table.columns.find(column => column.id === 'out')), false);
  assert.deepEqual(groupedView.table.rows.map(row => [row.cells.out, row.cells.count]), [[25, 1], [null, 2]]);

  // Join keeps left recipes and strips copied right recipes; warnings reflect the joined rows.
  const leftTable = sourceTable();
  const rightTable = {
    id: 'right', label: 'Right',
    columns: [{ id: 'match', label: 'Match', type: 'text' }, { id: 'factor', label: 'Factor', type: 'ratio' }],
    rows: [
      { key: 'right-1', cells: { match: 'A', factor: 10 } },
      { key: 'right-2', cells: { match: 'B', factor: 20 } },
      { key: 'right-3', cells: { match: 'B', factor: 30 } },
    ],
  };
  let joinDraft = projectDraft({ tables: [leftTable, rightTable], variables: defaultVariables() });
  const leftRoot = getTableRevision(joinDraft, leftTable.id), rightRoot = getTableRevision(joinDraft, rightTable.id);
  joinDraft = commitTableCommand(joinDraft, leftTable.id, leftRoot.id,
    calc('out', 'Out', binary('divide', col('quota'), col('denom'))), nextId);
  const leftFormula = getTableRevision(joinDraft, leftTable.id);
  joinDraft = commitTableCommand(joinDraft, rightTable.id, rightRoot.id,
    calc('scaled', 'Scaled', binary('multiply', col('factor'), fixed(2))), nextId);
  const rightFormula = getTableRevision(joinDraft, rightTable.id);
  joinDraft = commitTableCommand(joinDraft, leftTable.id, leftFormula.id, {
    kind: 'join', rules: [{ left: 'id', right: 'match' }], columns: ['scaled'],
  }, nextId, { inputB: rightFormula.id });
  const joinView = getTableRevision(joinDraft, leftTable.id);
  assert.ok(isCalculatedColumn(joinView.table.columns.find(column => column.id === 'out')));
  assert.equal(childOwn(joinView.table.columns.find(column => column.id === 'scaled')), false);
  assert.ok(joinView.table.rows.length > leftTable.rows.length);
  assert.deepEqual(calculationWarnings(joinView.table).map(item => item.message),
    ['Out: 2 row(s) have a zero denominator; the result is null.']);
  const joinLineage = compileTableLineage(joinDraft.project.tableGraph, leftTable.id, joinView.id);
  const joinReplay = executeUnified(joinLineage.plan, tableExecutionSources(joinLineage));
  assert.deepEqual(joinReplay.outputs.get(joinLineage.outputNode).table, joinView.table);

  // Concat columns keeps left metadata, append strips both sides; lookup strips copied right recipes.
  let concatDraft = joinDraft;
  const concat = commitTableCommand(concatDraft, leftTable.id, leftFormula.id, {
    kind: 'concat', mode: 'columns', mappings: [], includeUnmatched: false,
    columns: [{ source: 'scaled', output: 'extra', label: 'Extra' }],
  }, nextId, { inputB: rightFormula.id });
  const concatView = getTableRevision(concat, leftTable.id);
  assert.ok(isCalculatedColumn(concatView.table.columns.find(column => column.id === 'out')));
  assert.equal(childOwn(concatView.table.columns.find(column => column.id === 'extra')), false);
  const appendColumns = commitTableCommand(concatDraft, leftTable.id, leftFormula.id, {
    kind: 'concat', mode: 'append', mappings: [{ left: 'id', right: 'match' }],
    includeUnmatched: true, columns: [{ source: 'factor', output: 'factorB', label: 'Factor B' }, { source: 'scaled', output: 'scaled', label: 'Scaled' }],
  }, nextId, { inputB: rightFormula.id });
  const appendView = getTableRevision(appendColumns, leftTable.id);
  assert.equal(appendView.table.columns.find(column => column.id === 'out').formula, undefined);
  assert.equal(appendView.table.columns.find(column => column.id === 'out').calculation, undefined);

  // Lookup preserves left recipes and strips copied right recipes.
  const lookupRight = { ...rightFormula.table, rows: [
    { key: 'r1', cells: { match: 'A', factor: 10, scaled: 20 } },
    { key: 'r2', cells: { match: 'B', factor: 30, scaled: 60 } },
  ] };
  const lookupPlan = planUnified([
    { id: 'left', operator: 'table.source', inputs: [], params: { source: 'left', tableSchema: schemaForTable(leftFormula.table) } },
    { id: 'right', operator: 'table.source', inputs: [], params: { source: 'right', tableSchema: schemaForTable(lookupRight) } },
    { id: 'lookup', operator: 'table.lookup', inputs: ['left', 'right'], params: { tableLookup: {
      leftKey: 'id', rightKey: 'match', missing: 'null',
      columns: [{ source: 'scaled', output: 'lookupScaled', label: 'Lookup scaled' }],
    } } },
  ]);
  assert.deepEqual(lookupPlan.diagnostics, []);
  const lookupResult = executeUnified(lookupPlan, new Map([
    ['left', { kind: 'table', table: leftFormula.table }],
    ['right', { kind: 'table', table: lookupRight }],
  ]));
  assert.deepEqual(lookupResult.diagnostics.filter(item => item.severity === 'error'), []);
  const lookedUp = lookupResult.outputs.get('lookup').table;
  assert.ok(isCalculatedColumn(lookedUp.columns.find(column => column.id === 'out')));
  assert.equal(childOwn(lookedUp.columns.find(column => column.id === 'lookupScaled')), false);
  assert.deepEqual(lookedUp.rows.map(row => row.cells.lookupScaled), [20, 60, null]);

  // Projecting a formula output keeps numeric values and does not carry a recipe into a column buffer.
  const projected = compileTableLineage(draft.project.tableGraph, table.id, view.id, [
    { id: 'projection', operator: 'table.column', inputs: [view.nodeId], params: { column: 'out' } },
  ]);
  const projectedResult = executeUnified(projected.plan, tableExecutionSources(projected));
  assert.ok(projectedResult.diagnostics.some(item => item.code === 'division-by-zero'));
  assert.deepEqual([...projectedResult.outputs.get('projection').column.validity], [1, 0, 0]);
  assert.deepEqual([...projectedResult.outputs.get('projection').column.values], [25, 0, 0]);
});

function childOwn(column) {
  return column.formula !== undefined || column.calculation !== undefined;
}

test('project global edits refresh affected formula revisions, rollback invalid cutoffs, and preserve captured settings', () => {
  const leftTable = {
    id: 'left', label: 'Left', keyColumn: 'id',
    columns: [
      { id: 'id', label: 'ID', type: 'text' },
      { id: 'quota', label: 'Quota', type: 'money', currency: 'USD' },
      { id: 'score', label: 'Score', type: 'ratio' },
    ],
    rows: [
      { key: 'l1', cells: { id: 'A', quota: 100, score: 0.5 } },
      { key: 'l2', cells: { id: 'B', quota: 200, score: 0.9 } },
    ],
  };
  const rightTable = {
    id: 'right', label: 'Right',
    columns: [{ id: 'match', label: 'Match', type: 'text' }, { id: 'factor', label: 'Factor', type: 'ratio' }],
    rows: [
      { key: 'r1', cells: { match: 'A', factor: 2 } },
      { key: 'r2', cells: { match: 'B', factor: 3 } },
    ],
  };
  const variables = [
    { id: 'ratio', name: 'global_ratio', type: 'percentage', value: 0.6 },
    { id: 'low', name: 'low_cut', type: 'number', value: 0.2 },
    { id: 'high', name: 'high_cut', type: 'number', value: 0.8 },
    { id: 'unused', name: 'unused', type: 'text', value: 'unused' },
  ];
  let draft = projectDraft({ tables: [leftTable, rightTable], variables });
  const leftRoot = getTableRevision(draft, leftTable.id), rightRoot = getTableRevision(draft, rightTable.id);
  draft = commitTableCommand(draft, leftTable.id, leftRoot.id,
    calc('out', 'Out', binary('multiply', col('quota'), glob('ratio'))), nextId);
  const outRev = getTableRevision(draft, leftTable.id);
  draft = commitTableCommand(draft, leftTable.id, outRev.id,
    calc('band', 'Band', { kind: 'range', selector: col('score'),
      branches: [{ cutoff: glob('low'), result: fixed(1) }, { cutoff: glob('high'), result: fixed(2) }],
      otherwise: fixed(3) }), nextId);
  const bandRev = getTableRevision(draft, leftTable.id);
  draft = commitTableCommand(draft, rightTable.id, rightRoot.id,
    calc('scaled', 'Scaled', binary('multiply', col('factor'), glob('ratio'))), nextId);
  const scaledRev = getTableRevision(draft, rightTable.id);
  draft = commitTableCommand(draft, leftTable.id, bandRev.id, {
    kind: 'join', rules: [{ left: 'id', right: 'match' }], columns: ['scaled'],
  }, nextId, { inputB: scaledRev.id });
  const joinRev = getTableRevision(draft, leftTable.id);
  assert.deepEqual(joinRev.table.rows.map(row => row.cells.out), [60, 120]);
  assert.deepEqual(joinRev.table.rows.map(row => row.cells.band), [2, 3]);
  assert.deepEqual(joinRev.table.rows.map(row => row.cells.scaled), [1.2, 3 * 0.6]);

  // Captured execution snapshots reference only formula variables and survive later edits.
  const captured = captureProjectExecution(draft.project, leftTable.id, joinRev.id);
  const capturedSnapshot = structuredClone(captured);
  assert.deepEqual(capturedSnapshot.variables.map(variable => variable.id), ['ratio', 'low', 'high']);
  const oldPlan = planProjectExecution(capturedSnapshot, undefined, joinRev.nodeId);
  assert.deepEqual(oldPlan.plan.diagnostics, []);
  const oldResult = executeUnified(oldPlan.plan, tableExecutionSources(oldPlan)).outputs.get(joinRev.nodeId).table;
  assert.deepEqual(oldResult.rows.map(row => row.cells.out), [60, 120]);

  const invalidations = [];
  const workspace = createWorkspace({
    makeId: nextId, runs: { invalidate: retain => invalidations.push(retain ?? null) },
    limits: { tableRows: 10000, columnBytes: 64 * 1024 * 1024 },
  });
  workspace.replaceProject(draft);
  invalidations.length = 0;
  const before = workspace.snapshot().draft;
  const beforeJoin = getTableRevision(before, leftTable.id);
  const beforeLeftOut = getTableRevision(before, leftTable.id, outRev.id);
  const beforeRightScaled = getTableRevision(before, rightTable.id, scaledRev.id);
  const oldRootRef = before.project.tableGraph.revisions.find(revision => revision.id === leftRoot.id);

  // Rename-only changes skip row execution and keep row arrays/objects intact while updating names.
  const rename = workspace.prepareVariables([{ id: 'ratio', name: 'share', type: 'percentage', raw: '60%' }], []);
  assert.equal(workspace.commitVariables(rename).kind, 'committed');
  const renamed = workspace.snapshot().draft;
  const renamedJoin = getTableRevision(renamed, leftTable.id);
  assert.equal(renamedJoin.table.rows, beforeJoin.table.rows);
  assert.equal(renamedJoin.table.rows[0], beforeJoin.table.rows[0]);
  assert.equal(renamedJoin.rowSet, beforeJoin.rowSet);
  assert.equal(renamedJoin.columns.find(version => version.column.id === 'out').values,
    beforeJoin.columns.find(version => version.column.id === 'out').values);
  assert.equal(getTableRevision(renamed, leftTable.id, outRev.id).table.rows, beforeLeftOut.table.rows);
  assert.equal(getTableRevision(renamed, rightTable.id, scaledRev.id).table.rows, beforeRightScaled.table.rows);
  const renamedOut = renamedJoin.table.columns.find(column => column.id === 'out');
  assert.equal(renamedOut.formulaVariables[0].name, 'share');
  assert.match(formatFormula(renamedOut.formula.expression, { columns: renamedJoin.table.columns, variables: renamedOut.formulaVariables }), /\{share\}/);
  assert.equal(getTableRevision(renamed, rightTable.id).table.columns.find(column => column.id === 'scaled').formulaVariables[0].name, 'share');
  assert.equal(renamed.project.tableGraph.revisions.find(revision => revision.id === leftRoot.id), oldRootRef);
  assert.equal(renamed.project.tableGraph.nodes, before.project.tableGraph.nodes);
  assert.equal(invalidations.length, 1);

  // A value edit refreshes all affected retained revisions and the dependent join in one transaction.
  invalidations.length = 0;
  const changed = workspace.prepareVariables([{ id: 'ratio', name: 'share', type: 'percentage', raw: '100%' }], []);
  assert.equal(workspace.commitVariables(changed).kind, 'committed');
  assert.deepEqual(invalidations, ['captured-completed']);
  const after = workspace.snapshot().draft;
  assert.equal(after.project.settingsRevision, (before.project.settingsRevision ?? 0) + 2);
  assert.equal(after.project.tableGraph.revisions.length, before.project.tableGraph.revisions.length);
  assert.deepEqual(getTableRevision(after, leftTable.id).table.rows.map(row => row.cells.out), [100, 200]);
  assert.deepEqual(getTableRevision(after, leftTable.id).table.rows.map(row => row.cells.band), [2, 3]);
  assert.deepEqual(getTableRevision(after, rightTable.id).table.rows.map(row => row.cells.scaled), [2, 3]);
  const afterJoin = getTableRevision(after, leftTable.id);
  assert.deepEqual(afterJoin.table.rows.map(row => row.cells.out), [100, 200]);
  assert.deepEqual(afterJoin.table.rows.map(row => row.cells.scaled), [2, 3]);
  assert.equal(afterJoin.id, joinRev.id);
  assert.equal(afterJoin.nodeId, joinRev.nodeId);
  // Previously observed objects and captured execution remain unchanged.
  assert.deepEqual(beforeJoin.table.rows.map(row => row.cells.out), [60, 120]);
  assert.deepEqual(getTableRevision(before, leftTable.id).table.rows.map(row => row.cells.out), [60, 120]);
  assert.deepEqual(capturedSnapshot.sourceTable, captured.sourceTable);
  assert.equal(captured.sourceTable.rows[0].cells.quota, 100);
  assert.deepEqual(capturedSnapshot.variables[0].value, 0.6);
  const replayOld = planProjectExecution(capturedSnapshot, undefined, joinRev.nodeId);
  const replayOldTable = executeUnified(replayOld.plan, tableExecutionSources(replayOld)).outputs.get(joinRev.nodeId).table;
  assert.deepEqual(replayOldTable.rows.map(row => row.cells.out), [60, 120]);
  // Lineage execution resolves refreshed graph metadata constants and agrees with the live head.
  const refreshedLineage = compileTableLineage(after.project.tableGraph, leftTable.id, afterJoin.id);
  const refreshedExecution = executeUnified(refreshedLineage.plan, tableExecutionSources(refreshedLineage));
  assert.deepEqual(refreshedExecution.diagnostics, []);
  assert.deepEqual(refreshedExecution.outputs.get(refreshedLineage.outputNode).table, afterJoin.table);

  // Invalid candidate settings reject before publication and retain previous state and invalidation state.
  for (const [edits, remove, pattern] of [
    [[{ id: 'high', name: 'high_cut', type: 'number', raw: '0.1' }], [], /Band: .*strictly increasing/i],
    [[], ['low'], /Band: .*Missing formula global binding/i],
    [[{ id: 'ratio', name: 'share', type: 'text', raw: 'half' }], [], /Out: .*numeric/i],
  ]) {
    const beforeFailure = workspace.snapshot().draft;
    invalidations.length = 0;
    assert.throws(() => workspace.prepareVariables(edits, remove), pattern);
    assert.equal(workspace.snapshot().draft, beforeFailure);
    assert.equal(invalidations.length, 0);
    assert.deepEqual(workspace.snapshot().draft.project.variables, after.project.variables);
    assert.equal(getTableRevision(workspace.snapshot().draft, leftTable.id).table.rows[0].cells.out, 100);
  }

  // A prepared change becomes stale when another draft edit intervenes.
  const stale = workspace.prepareVariables([{ id: 'ratio', name: 'share', type: 'percentage', raw: '50%' }], []);
  assert.ok(stale);
  assert.equal(workspace.applyTableCommand(rightTable.id, { kind: 'rename-column', id: 'factor', label: 'Multiplier' }).kind, 'committed');
  invalidations.length = 0;
  assert.equal(workspace.commitVariables(stale).kind, 'rejected');
  assert.equal(invalidations.length, 0);

  // A malformed snapshot with a missing formula variable reports a clear binding diagnostic.
  const malformed = structuredClone(capturedSnapshot);
  malformed.variables = [];
  const malformedPlan = planProjectExecution(malformed, undefined, joinRev.nodeId);
  assert.ok(malformedPlan.plan.diagnostics.some(item => item.severity === 'error' && /Missing formula global binding/.test(item.message)));
  const malformedResult = executeUnified(malformedPlan.plan, tableExecutionSources(malformedPlan));
  assert.equal(malformedResult.outputs.size, 0);
});

test('captured simulations and exact previews use formula settings and match normal, batched, tiled, and replay execution', () => {
  const rows = Array.from({ length: 601 }, (_, index) => ({
    key: `row-${index}`, cells: { 'source-id': String(index + 1).padStart(3, '0'), quota: (index % 17) + 1,
      denom: [2, 258, 519].includes(index) ? 0 : 1 },
  }));
  const table = {
    id: 'synthetic-roster', label: 'Synthetic roster', keyColumn: 'source-id',
    columns: [{ id: 'source-id', label: 'Source ID', type: 'text' }, { id: 'quota', label: 'Quota', type: 'money', currency: 'USD' },
      { id: 'denom', label: 'Denominator', type: 'ratio' }],
    rows,
  };
  const sample = createSampleDraft();
  const variable = { id: 'share', name: 'share', type: 'percentage', value: 0.5 };
  const extraProgramNode = {
    id: 'sample-calc', label: 'Calculated quota', operation: 'table.column',
    ports: [
      { id: 'calc-input', label: 'Rows', type: 'table', direction: 'input' },
      { id: 'calc-output', label: 'Calculated', type: 'money', direction: 'output' },
    ],
    references: [{ kind: 'table', id: table.id }],
    execution: { params: { column: 'calc' }, tableInput: { port: 'calc-input', table: table.id } },
  };
  const programs = sample.project.programs.map((program, index) => index === 0
    ? { ...program, nodes: [...program.nodes, extraProgramNode] } : program);
  let draft = seedTableGraph({
    ...sample,
    project: { ...sample.project, tables: [table], variables: [variable], programs },
  }, nextId);
  const root = getTableRevision(draft, table.id);
  draft = commitTableCommand(draft, table.id, root.id, {
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'fixed', parameters: { value: 5 } },
  }, nextId);
  const draw = getTableRevision(draft, table.id);
  draft = commitTableCommand(draft, table.id, draw.id,
    calc('calc', 'Calculated quota', binary('divide', binary('multiply', col('quota'), glob('share')), col('denom'))), nextId);
  const calculation = getTableRevision(draft, table.id);
  assert.equal(calculation.table.rows[0].cells.calc, 0.5);
  assert.equal(calculation.table.rows[1].cells.calc, 1);

  const manifest = makeManifest(draft, table.id, calculation.id, 37, 36, { makeJobId: () => 'formula-sim' });
  assert.deepEqual(manifest.snapshot.variables.map(item => item.id), ['share']);
  assert.notEqual(manifest.snapshot.variables[0], draft.project.variables[0]);
  const clonedManifest = structuredClone(manifest);
  const handler = createSimulationHandler({ now: () => 10 });
  const complete = Array.from(handler.handle({ kind: 'run', manifest })).at(-1);
  assert.equal(complete.kind, 'complete', JSON.stringify(complete));
  const clonedComplete = Array.from(createSimulationHandler({ now: () => 10 }).handle({ kind: 'run', manifest: clonedManifest })).at(-1);
  assert.deepEqual(clonedComplete.lastWorld, complete.lastWorld);
  const replay = Array.from(createSimulationHandler().handle({
    kind: 'replay', manifest: clonedManifest, world: 36, target: manifest.defaultNode,
  })).at(-1);
  assert.equal(replay.kind, 'replay');
  assert.deepEqual(replay.value, complete.lastWorld.find(item => item.node === manifest.defaultNode));
  // A batched run with a different batch width reaches the same final world summary.
  const wide = structuredClone(manifest);
  wide.batchSize = 4;
  const wideComplete = Array.from(createSimulationHandler().handle({ kind: 'run', manifest: wide })).at(-1);
  assert.deepEqual(wideComplete.lastWorld, complete.lastWorld);
  // Tiled execution is eligible and agrees with full execution for all wanted summaries.
  const keys = Array.from({ length: 37 }, (_, index) => `world:${index}`);
  const compiled = planProjectExecution(manifest.snapshot, { seed: manifest.seed, worlds: { id: 'simulation-worlds', keys } });
  const sources = tableExecutionSources(compiled);
  const wanted = new Set(compiled.plan.nodes.map(node => node.id));
  const tiled = prepareTiledSimulation(compiled.plan, sources, [...keys], wanted);
  assert.ok(tiled, 'formula lineage with a large static source table is tiled');
  tiled.execute(36);
  const full = executeUnified(compiled.plan, sources);
  assert.deepEqual(full.diagnostics.map(item => [item.node, item.code, item.message]), [[
    calculation.nodeId, 'division-by-zero', 'Calculated quota: 3 row(s) have a zero denominator; the result is null.',
  ]]);
  const batched = createUnifiedBatchExecutor(compiled.plan, sources, { tableRows: 10000, columnBytes: 64 * 1024 * 1024 });
  assert.deepEqual(batched.execute().diagnostics, full.diagnostics);
  assert.equal(full.outputs.get(calculation.nodeId).worldColumns.get('draw'), full.outputs.get(draw.nodeId).worldColumns.get('draw'));
  for (const [node, summary] of tiled.summaries) {
    const expected = summarizeOutput(node, full.outputs.get(node), 36);
    assert.deepEqual(summary, expected, `tiled summary ${node}`);
  }
  // Exact replay of the projected formula column exposes the captured variable value.
  const projectedReplay = Array.from(createSimulationHandler().handle({
    kind: 'replay', manifest: clonedManifest, world: 3, target: 'sample-calc',
  })).at(-1);
  assert.equal(projectedReplay.kind, 'replay');
  assert.deepEqual(projectedReplay.value.values.slice(0, 3), [0.5, 1, null]);

  // Table preview snapshots retain their settings after a global edit.
  const previewManifest = makeTablePreviewManifest(draft, table.id, calculation.id, 2, { makeJobId: () => 'formula-preview' });
  const previewContext = { table: table.id, revision: calculation.id, target: calculation.nodeId, world: 0, page: 0 };
  const preview = Array.from(createSimulationHandler().handle({
    kind: 'table-preview', manifest: previewManifest, context: previewContext, requestId: 1,
  })).at(-1);
  assert.equal(preview.kind, 'table-preview');
  assert.deepEqual(preview.value.table.rows.slice(0, 2).map(row => row.cells.calc), [0.5, 1]);

  const workspace = createWorkspace({
    makeId: nextId, runs: { invalidate() {} }, limits: { tableRows: 10000, columnBytes: 64 * 1024 * 1024 },
  });
  workspace.replaceProject(draft);
  const change = workspace.prepareVariables([{ id: 'share', name: 'share', type: 'percentage', raw: '100%' }], []);
  assert.equal(workspace.commitVariables(change).kind, 'committed');
  const updated = workspace.snapshot().draft;
  const updatedView = getTableRevision(updated, table.id);
  assert.equal(updatedView.id, calculation.id);
  assert.equal(updatedView.table.rows[0].cells.calc, 1);
  assert.deepEqual(updatedView.table.rows.slice(0, 2).map(row => row.cells.calc), [1, 2]);

  // Old captured manifest and preview still reproduce the old values after the edit.
  const oldReplay = Array.from(createSimulationHandler().handle({
    kind: 'replay', manifest: manifest, world: 3, target: 'sample-calc',
  })).at(-1);
  assert.deepEqual(oldReplay.value.values.slice(0, 3), [0.5, 1, null]);
  const clonedPreview = structuredClone(previewManifest);
  const oldPreview = Array.from(createSimulationHandler().handle({
    kind: 'table-preview', manifest: clonedPreview, context: previewContext, requestId: 2,
  })).at(-1);
  assert.equal(oldPreview.kind, 'table-preview');
  assert.deepEqual(oldPreview.value.table.rows.slice(0, 2).map(row => row.cells.calc), [0.5, 1]);
  // New captures use updated settings.
  const newManifest = makeTablePreviewManifest(updated, table.id, updatedView.id, 2, { makeJobId: () => 'new-preview' });
  const newPreview = Array.from(createSimulationHandler().handle({
    kind: 'table-preview', manifest: newManifest, context: previewContext, requestId: 3,
  })).at(-1);
  assert.equal(newPreview.kind, 'table-preview');
  assert.deepEqual(newPreview.value.table.rows.slice(0, 2).map(row => row.cells.calc), [1, 2]);
});


test('global value edits also refresh a concat whose second input includes a formula', () => {
  const left = {
    id: 'left', label: 'Left', keyColumn: 'id',
    columns: [{ id: 'id', label: 'ID', type: 'text' }, { id: 'value', label: 'Value', type: 'ratio' }],
    rows: [{ key: 'a', cells: { id: 'A', value: 2 } }, { key: 'b', cells: { id: 'B', value: 4 } }],
  };
  const right = {
    id: 'right', label: 'Right',
    columns: [{ id: 'match', label: 'Match', type: 'text' }, { id: 'factor', label: 'Factor', type: 'ratio' }],
    rows: [{ key: 'r1', cells: { match: 'A', factor: 10 } }, { key: 'r2', cells: { match: 'B', factor: 20 } }],
  };
  const variables = [{ id: 'share', name: 'share', type: 'percentage', value: 0.5 }];
  let draft = projectDraft({ tables: [left, right], variables });
  const leftRoot = getTableRevision(draft, left.id), rightRoot = getTableRevision(draft, right.id);
  draft = commitTableCommand(draft, left.id, leftRoot.id,
    calc('leftCalc', 'Left calc', binary('multiply', col('value'), glob('share'))), nextId);
  const leftRev = getTableRevision(draft, left.id);
  draft = commitTableCommand(draft, right.id, rightRoot.id,
    calc('rightCalc', 'Right calc', binary('multiply', col('factor'), glob('share'))), nextId);
  const rightRev = getTableRevision(draft, right.id);
  draft = commitTableCommand(draft, left.id, leftRev.id, {
    kind: 'concat', mode: 'columns', mappings: [], includeUnmatched: false,
    columns: [{ source: 'rightCalc', output: 'rightOut', label: 'Right out' }],
  }, nextId, { inputB: rightRev.id });
  const concatRev = getTableRevision(draft, left.id);
  assert.deepEqual(concatRev.table.rows.map(row => row.cells.leftCalc), [1, 2]);
  assert.deepEqual(concatRev.table.rows.map(row => row.cells.rightOut), [5, 10]);
  const oldConcat = concatRev.table;
  const workspace = createWorkspace({
    makeId: nextId, runs: { invalidate() {} }, limits: { tableRows: 10000, columnBytes: 64 * 1024 * 1024 },
  });
  workspace.replaceProject(draft);
  const change = workspace.prepareVariables([{ id: 'share', name: 'share', type: 'percentage', raw: '100%' }], []);
  assert.equal(workspace.commitVariables(change).kind, 'committed');
  const after = workspace.snapshot().draft;
  const refreshed = getTableRevision(after, left.id);
  assert.equal(refreshed.id, concatRev.id);
  assert.equal(refreshed.nodeId, concatRev.nodeId);
  assert.deepEqual(refreshed.table.rows.map(row => row.cells.leftCalc), [2, 4]);
  assert.deepEqual(refreshed.table.rows.map(row => row.cells.rightOut), [10, 20]);
  assert.equal(refreshed.table.columns.find(column => column.id === 'rightOut').formula, undefined);
  assert.ok(isCalculatedColumn(refreshed.table.columns.find(column => column.id === 'leftCalc')));
  assert.deepEqual(oldConcat.rows.map(row => row.cells.rightOut), [5, 10]);
  const lineage = compileTableLineage(after.project.tableGraph, left.id, refreshed.id);
  const replay = executeUnified(lineage.plan, tableExecutionSources(lineage));
  assert.deepEqual(replay.outputs.get(lineage.outputNode).table, refreshed.table);
});

test('capture includes formula globals in the second input source of a join', () => {
  const left = sourceTable();
  const variables = defaultVariables();
  const right = applyTableCommand(sourceTable(null, { id: 'right-source' }), calc('factor', 'Factor', glob('ratio')), { variables });
  const draft = projectDraft({ tables: [left, right], variables });
  const joined = commitTableCommand(draft, left.id, getTableRevision(draft, left.id).id, {
    kind: 'join', rules: [{ left: 'id', right: 'id' }], columns: ['factor'],
  }, nextId, { inputB: getTableRevision(draft, right.id).id });
  const head = getTableRevision(joined, left.id);
  const captured = captureProjectExecution(joined.project, left.id, head.id);
  assert.deepEqual(captured.variables, [variables[0]]);
  const replay = planProjectExecution(structuredClone(captured), undefined, head.nodeId);
  const result = executeUnified(replay.plan, tableExecutionSources(replay));
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.outputs.get(head.nodeId).table.rows.map(row => row.cells.factor), [0.6, 0.6, 0.6]);
});

test('global edits replace stale formula warnings in the draft diagnostics', () => {
  const table = {
    id: 'source', label: 'Source', keyColumn: 'id',
    columns: [{ id: 'id', label: 'ID', type: 'text' }, { id: 'q', label: 'Q', type: 'ratio' }, { id: 'd', label: 'D', type: 'ratio' }],
    rows: [{ key: 'r1', cells: { id: 'A', q: 10, d: 0 } }],
  };
  let draft = projectDraft({ tables: [table], variables: [{ id: 'mode', name: 'mode', type: 'number', value: 1 }] });
  const root = getTableRevision(draft, table.id);
  draft = commitTableCommand(draft, table.id, root.id, calc('out', 'Out', conditional(
    binary('gt', glob('mode'), fixed(0)), binary('divide', col('q'), col('d')), fixed(7))), nextId);
  assert.deepEqual(draft.diagnostics.map(item => item.code), ['division-by-zero']);
  const workspace = createWorkspace({ makeId: nextId, runs: { invalidate() {} }, limits: { tableRows: 10000, columnBytes: 64 * 1024 * 1024 } });
  workspace.replaceProject(draft);
  const change = workspace.prepareVariables([{ id: 'mode', name: 'mode', type: 'number', raw: '0' }], []);
  assert.equal(workspace.commitVariables(change).kind, 'committed');
  const after = workspace.snapshot().draft;
  const head = getTableRevision(after, table.id);
  assert.equal(head.table.rows[0].cells.out, 7);
  assert.deepEqual(after.diagnostics, []);
  assert.deepEqual(calculationWarnings(head.table), []);
  assert.equal(draft.diagnostics.length, 1);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { readColumnValue } from '../../src/core/columnar.ts';
import { executeUnified } from '../../src/core/unified.ts';
import { compileTableLineage } from '../../src/compiler/table-compiler.ts';
import { createActiveDrawService } from '../../src/application/active-draw.ts';
import {
  calculatedColumn, calculationWarnings,
} from '../../src/model/table.ts';
import { commitTableCommand, getTableRevision, planProjectExecution, seedTableGraph, tableExecutionSources } from '../../src/model/table-graph.ts';
import { createSimulationHandler } from '../../src/services/simulation-handler.ts';
import { makeManifest, makeTablePreviewManifest } from '../../src/services/simulation-manifest.ts';
import { simulationLimits } from '../../src/services/simulation-protocol.ts';
import { prepareTablePreview } from '../../src/services/table-preview-execution.ts';
import { summarizeOutput } from '../../src/services/tiled-simulation.ts';
import { evaluateFormulaForRow } from '../../src/ui/formula-values.ts';

let serial = 0;
const nextId = () => `world-formula-${++serial}`;
const col = id => ({ kind: 'column', column: id });
const fixed = (value, type = 'ratio', currency) => ({ kind: 'fixed', type, ...(currency ? { currency } : {}), value });
const money = value => fixed(value, 'money', 'USD');
const global = id => ({ kind: 'global', variable: id });
const binary = (operation, left, right) => ({ kind: 'binary', operation, left, right });
const convert = (amount, rate, currency) => ({ kind: 'convert', amount, rate, currency });
const calc = (id, expression, label = id) => ({
  kind: 'calculate-column', id, label, formula: { version: 1, expression },
});

function makeTable(rows = 3) {
  return {
    id: 'roster', label: 'Roster', keyColumn: 'id',
    columns: [
      { id: 'id', label: 'ID', type: 'text' },
      { id: 'quota', label: 'Quota', type: 'money', currency: 'USD' },
      { id: 'quota2', label: 'Quota 2', type: 'money', currency: 'USD' },
      { id: 'eur', label: 'Euro', type: 'money', currency: 'EUR' },
      { id: 'denom', label: 'Denominator', type: 'ratio' },
    ],
    rows: Array.from({ length: rows }, (_, index) => ({
      key: `row-${index}`,
      cells: rows === 3
        ? [
          { id: 'R0', quota: 100, quota2: 50, eur: 10, denom: 2 },
          { id: 'R1', quota: null, quota2: 25, eur: 20, denom: 4 },
          { id: 'R2', quota: 40, quota2: 10, eur: 30, denom: 0 },
        ][index]
        : { id: `R${index}`, quota: index + 1, quota2: 10, eur: 1, denom: index === 205 ? 0 : 1 },
    })),
  };
}

function project(rows = 3) {
  const table = makeTable(rows);
  let draft = seedTableGraph({
    revision: 0, diagnostics: [],
    project: {
      id: 'world-formula-project', label: 'World formula', tables: [table], programs: [],
      scenarios: [], policies: [], variables: [{ id: 'share', name: 'share', type: 'percentage', value: 0.5 }],
    },
  }, nextId);
  const apply = (command, options) => {
    draft = commitTableCommand(draft, table.id, getTableRevision(draft, table.id).id, command, nextId, options);
    return getTableRevision(draft, table.id);
  };
  const draw = () => apply({
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'uniform', parameters: { lower: 0.25, upper: 0.75 } },
  }, { nodeId: 'gen-draw' });
  const current = () => draft;
  return { table, apply, draw, current };
}

function executeWorlds(draft, tableId, revisionId, target, worlds) {
  const manifest = makeManifest(draft, tableId, revisionId, worlds.length, worlds.length);
  const compiled = planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: worlds },
  }, target);
  const result = executeUnified(compiled.plan, tableExecutionSources(compiled), simulationLimits);
  assert.equal(result.diagnostics.some(item => item.severity === 'error'), false, JSON.stringify(result.diagnostics));
  return result.outputs.get(target);
}

test('generated ratio inputs support both multiplication orders, chained formulas, nulls and lazy outputs in every world', () => {
  const setup = project();
  setup.draw();
  const revision = (() => {
    setup.apply(calc('value', binary('multiply', col('draw'), col('quota'))));
    setup.apply(calc('reversed', binary('multiply', col('quota'), col('draw'))));
    setup.apply(calc('divided', binary('divide', col('quota'), col('draw'))));
    setup.apply(calc('ratioDivided', binary('divide', col('draw'), col('quota'))));
    setup.apply(calc('moneyRatio', binary('divide', col('quota'), col('quota2'))));
    setup.apply(calc('added', binary('add', col('quota'), col('quota2'))));
    setup.apply(calc('literal', binary('add', col('quota'), money(10))));
    setup.apply(calc('attainment', binary('multiply', col('draw'), col('quota'))));
    setup.apply(calc('amplified', binary('multiply', col('quota'), col('attainment'))));
    setup.apply(calc('nested', binary('multiply', binary('add', col('draw'), fixed(1)), col('quota'))));
    setup.apply(calc('chained', binary('add', col('value'), money(5))));
    setup.apply(calc('discounted', binary('multiply', col('value'), global('share'))));
    setup.apply(calc('invariant', binary('multiply', col('quota'), fixed(2))));
    setup.apply(calc('minRatio', binary('min', col('draw'), fixed(1))));
    setup.apply(calc('maxMoney', binary('max', col('quota'), col('quota2'))));
    setup.apply(calc('lazy', {
      kind: 'conditional', condition: binary('gt', col('draw'), fixed(0.5)),
      then: col('quota'),
      else: { kind: 'conditional', condition: fixed(true, 'boolean'), then: money(0), else: binary('divide', col('quota'), fixed(0)) },
    }));
    return setup.apply(calc('range', {
      kind: 'range', selector: col('draw'),
      branches: [
        { cutoff: fixed(0.3), result: fixed(1) },
        { cutoff: fixed(0.6), result: fixed(2) },
      ],
      otherwise: fixed(3),
    }));
  })();
  const byId = new Map(revision.table.columns.map(column => [column.id, column]));
  for (const id of ['value', 'reversed', 'divided', 'attainment', 'amplified', 'nested', 'chained', 'discounted', 'lazy']) {
    assert.equal(byId.get(id).type, 'money', id);
    assert.equal(byId.get(id).currency, 'USD', id);
    assert.equal(byId.get(id).worldVarying, true, id);
  }
  for (const id of ['range', 'ratioDivided', 'minRatio']) {
    assert.equal(byId.get(id).type, 'ratio', id);
    assert.equal(byId.get(id).worldVarying, true, id);
  }
  for (const id of ['moneyRatio', 'added', 'literal', 'invariant', 'maxMoney']) {
    assert.equal(byId.get(id).worldVarying, undefined, id);
  }
  assert.equal(byId.get('moneyRatio').type, 'ratio');
  assert.equal(byId.get('added').type, 'money');
  assert.equal(byId.get('added').currency, 'USD');
  assert.equal(byId.get('literal').type, 'money');
  assert.equal(byId.get('literal').currency, 'USD');
  assert.equal(byId.get('invariant').type, 'money');
  assert.equal(byId.get('invariant').currency, 'USD');
  assert.equal(byId.get('maxMoney').type, 'money');
  assert.equal(byId.get('maxMoney').currency, 'USD');

  const worlds = ['world:0', 'world:1', 'world:2', 'world:3', 'world:4'];
  const output = executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, worlds);
  assert.deepEqual(calculationWarnings(output.table), []);
  assert.deepEqual([...output.worldColumns.keys()].filter(id => ['value', 'reversed', 'divided', 'ratioDivided', 'moneyRatio', 'added', 'literal', 'attainment', 'amplified', 'nested', 'chained', 'lazy', 'range', 'invariant', 'minRatio', 'maxMoney'].includes(id)).sort(),
    ['amplified', 'attainment', 'chained', 'divided', 'lazy', 'minRatio', 'nested', 'range', 'ratioDivided', 'reversed', 'value']);
  for (let world = 0; world < worlds.length; world++) {
    for (let row = 0; row < 3; row++) {
      const draw = readColumnValue(output.worldColumns.get('draw'), world, row);
      const quota = output.table.rows[row].cells.quota;
      const quota2 = output.table.rows[row].cells.quota2;
      const expected = {
        value: quota === null ? null : draw * quota,
        reversed: quota === null ? null : quota * draw,
        divided: quota === null ? null : quota / draw,
        ratioDivided: quota === null ? null : draw / quota,
        moneyRatio: quota === null ? null : quota / quota2,
        added: quota === null ? null : quota + quota2,
        literal: quota === null ? null : quota + 10,
        attainment: quota === null ? null : draw * quota,
        amplified: quota === null ? null : quota * (draw * quota),
        nested: quota === null ? null : (draw + 1) * quota,
        chained: quota === null ? null : draw * quota + 5,
        discounted: quota === null ? null : draw * quota * 0.5,
        lazy: draw > 0.5 ? quota : 0,
        minRatio: Math.min(draw, 1),
        range: draw <= 0.3 ? 1 : draw <= 0.6 ? 2 : 3,
      };
      for (const [id, value] of Object.entries(expected)) {
        const worldColumn = output.worldColumns.get(id);
        const actual = worldColumn ? readColumnValue(worldColumn, world, row) : output.table.rows[row].cells[id];
        assert.ok(Object.is(actual, value), `${id} world ${world} row ${row}: ${actual} !== ${value}`);
      }
      assert.equal(output.worldColumns.has('invariant'), false);
      assert.ok(Object.is(output.table.rows[row].cells.invariant, quota === null ? null : quota * 2));
      assert.equal(output.worldColumns.has('maxMoney'), false);
      assert.ok(Object.is(output.table.rows[row].cells.maxMoney, quota === null ? null : Math.max(quota, quota2)));
    }
  }
});

test('numeric compatibility rules are shared by formula validation and calculated column metadata', () => {
  const setup = project();
  const revision = setup.draw();
  const columns = revision.table.columns;
  const typeOf = expression => calculatedColumn(columns, calc('probe', expression));
  for (const expression of [
    binary('multiply', col('draw'), col('quota')),
    binary('multiply', col('quota'), col('draw')),
    binary('divide', col('quota'), col('draw')),
    binary('multiply', binary('add', col('draw'), fixed(1)), col('quota')),
  ]) {
    const result = typeOf(expression);
    assert.equal(result.type, 'money');
    assert.equal(result.currency, 'USD');
    assert.equal(result.worldVarying, true);
  }
  assert.equal(typeOf(binary('divide', col('quota'), col('quota2'))).type, 'ratio');
  assert.equal(typeOf(binary('add', col('quota'), col('quota2'))).type, 'money');
  assert.equal(typeOf(binary('multiply', col('quota'), col('quota2'))).type, 'money');
  assert.equal(typeOf(binary('multiply', col('quota'), col('quota2'))).currency, 'USD');
  assert.equal(typeOf(binary('add', col('quota'), money(10))).currency, 'USD');
  assert.equal(typeOf(binary('add', col('quota'), fixed(10))).currency, 'USD');
  assert.equal(typeOf(binary('subtract', fixed(10), col('quota'))).currency, 'USD');
  assert.equal(typeOf(binary('min', col('quota'), col('quota2'))).type, 'money');
  assert.equal(typeOf(binary('max', col('quota'), col('quota2'))).currency, 'USD');
  assert.equal(typeOf(binary('min', col('draw'), fixed(0.5))).type, 'ratio');
  assert.equal(typeOf(binary('divide', col('draw'), col('quota'))).type, 'ratio');
  assert.equal(typeOf(binary('divide', col('draw'), col('quota'))).worldVarying, true);
  assert.equal(typeOf(binary('add', col('draw'), fixed(1))).worldVarying, true);
  const legacy = calculatedColumn(columns, {
    kind: 'calculate-column', id: 'legacy', label: 'Legacy',
    operation: 'multiply', left: 'draw', right: 'quota',
  });
  assert.equal(legacy.type, 'money');
  assert.equal(legacy.currency, 'USD');
  assert.equal(legacy.worldVarying, true);
  const legacyProduct = calculatedColumn(columns, {
    kind: 'calculate-column', id: 'legacyProduct', label: 'Legacy product',
    operation: 'multiply', left: 'quota', right: 'quota2',
  });
  assert.equal(legacyProduct.type, 'money');
  assert.equal(legacyProduct.currency, 'USD');
  assert.equal(legacyProduct.worldVarying, undefined);

  const rejected = [
    [binary('add', col('quota'), col('eur')), /incompatible units or currencies/],
    [binary('subtract', col('quota'), col('eur')), /incompatible units or currencies/],
    [binary('multiply', col('quota'), col('eur')), /incompatible units or currencies/],
    [binary('divide', col('quota'), col('eur')), /incompatible units or currencies/],
    [binary('min', col('quota'), col('draw')), /same unit or currency/],
    [binary('max', col('quota'), fixed(1)), /same unit or currency/],
    [binary('min', col('quota'), col('eur')), /same unit or currency/],
    [{ kind: 'binary', operation: 'power', left: col('quota'), right: fixed(2) }, /ratio operands/],
    [{ kind: 'binary', operation: 'root', left: col('quota'), right: fixed(2) }, /ratio operands/],
    [{ kind: 'binary', operation: 'gt', left: col('quota'), right: fixed(1) }, /same unit or currency/],
  ];
  for (const [expression, pattern] of rejected) {
    assert.throws(() => typeOf(expression), pattern, JSON.stringify(expression));
  }
  // Boolean world-varying results need a non-numeric world column representation.
  assert.throws(() => typeOf(binary('gt', col('draw'), fixed(0.5))), /ratio or money result/);
});

test('world-varying calculated columns run through tiled simulation, checked preview fallback, warnings and captured replay', () => {
  const setup = project(601);
  setup.draw();
  setup.apply(calc('value', binary('multiply', col('quota'), col('draw'))));
  const revision = setup.apply(calc('ratio', binary('divide', col('value'), col('denom'))));
  assert.deepEqual(calculationWarnings(revision.table).map(item => [item.code, item.message]), [
    ['division-by-zero', 'ratio: 1 row(s) have a zero denominator; the result is null.'],
  ]);
  const manifest = makeManifest(setup.current(), setup.table.id, revision.id, 37, 36);
  const compiled = planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: Array.from({ length: 36 }, (_, index) => `world:${index}`) },
  }, revision.nodeId);
  assert.equal(prepareTablePreview(compiled.plan, tableExecutionSources(compiled), revision.nodeId, simulationLimits), undefined,
    'world-varying formula uses checked full replay');
  const complete = Array.from(createSimulationHandler().handle({ kind: 'run', manifest })).at(-1);
  assert.equal(complete.kind, 'complete');
  const finalWorld = `world:${manifest.count - 1}`;
  const reference = executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, [finalWorld]);
  assert.deepEqual(complete.lastWorld.find(item => item.node === revision.nodeId), summarizeOutput(revision.nodeId, reference, 0));
  const replay = Array.from(createSimulationHandler().handle({
    kind: 'replay', manifest: structuredClone(manifest), world: manifest.count - 1, target: revision.nodeId,
  })).at(-1);
  assert.equal(replay.kind, 'replay');
  assert.deepEqual(replay.value, complete.lastWorld.find(item => item.node === revision.nodeId));

  // A batch width change reaches the same final-world summary.
  const narrow = { ...manifest, batchSize: 7 };
  const narrowComplete = Array.from(createSimulationHandler().handle({ kind: 'run', manifest: narrow })).at(-1);
  assert.equal(narrowComplete.kind, 'complete');
  assert.deepEqual(narrowComplete.lastWorld, complete.lastWorld);

  // Table preview falls back to checked full execution for the requested world and page.
  const previewManifest = makeTablePreviewManifest(setup.current(), setup.table.id, revision.id, 5, { makeJobId: () => 'world-formula-preview' });
  const previewReply = Array.from(createSimulationHandler().handle({
    kind: 'table-preview', manifest: previewManifest, requestId: 1,
    context: { table: setup.table.id, revision: revision.id, target: revision.nodeId, world: 3, page: 2 },
  })).at(-1);
  assert.equal(previewReply.kind, 'table-preview');
  const worldThree = executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, ['world:3']);
  assert.ok(previewReply.value.table.rows.length > 0);
  assert.deepEqual(calculationWarnings(worldThree.table).map(item => [item.code, item.message]), [
    ['division-by-zero', 'ratio: 1 row(s) have a zero denominator; the result is null.'],
  ]);
  for (const row of previewReply.value.table.rows) {
    const worldColumn = worldThree.worldColumns.get('ratio');
    const index = worldColumn.schema.entity.keys.indexOf(row.key);
    assert.ok(index >= 0);
    assert.ok(Object.is(row.cells.ratio, readColumnValue(worldColumn, 0, index)), `preview row ${row.key}`);
  }
  assert.equal(previewReply.value.table.rows.find(row => row.key === 'row-205')?.cells.ratio, null);

  // World-varying results stay read-only and cannot be used in invariant-only downstream transforms.
  assert.throws(() => commitTableCommand(setup.current(), setup.table.id, revision.id, {
    kind: 'sort-rows', keys: [{ column: 'ratio', direction: 'ascending' }],
  }, nextId), /varies across worlds/);
  for (const [operator, expectedWarnings] of [['eq', 1], ['gt', 0]]) {
    const filtered = commitTableCommand(setup.current(), setup.table.id, revision.id, {
      kind: 'filter', column: 'denom', operator, value: 0,
    }, nextId);
    assert.equal(calculationWarnings(getTableRevision(filtered, setup.table.id).table).length, expectedWarnings);
  }
  const edited = setup.apply({
    kind: 'edit-cells', edits: [{ rowId: 'row-205', columnId: 'denom', value: '2' }],
  });
  assert.deepEqual(calculationWarnings(edited.table), []);
  assert.deepEqual(setup.current().diagnostics, []);
});

test('world calculations project as nullable numeric columns and refresh after ordinary cell edits', () => {
  const setup = project();
  setup.draw();
  setup.apply({ kind: 'sort-rows', keys: [{ column: 'quota2', direction: 'ascending' }] });
  setup.apply(calc('value', binary('multiply', col('draw'), col('quota'))));
  setup.apply(calc('total', binary('add', col('value'), money(5))));
  const revision = setup.apply({
    kind: 'edit-cells', edits: [{ rowId: 'row-0', columnId: 'quota', value: '150' }],
  });
  const projected = 'project-total';
  const lineage = compileTableLineage(setup.current().project.tableGraph, setup.table.id, revision.id,
    [{ id: projected, operator: 'table.column', inputs: [revision.nodeId], params: { column: 'total' } }]);
  const result = executeUnified(lineage.plan, tableExecutionSources(lineage), simulationLimits);
  assert.deepEqual(result.diagnostics, []);
  const { column } = result.outputs.get(projected);
  assert.deepEqual(column.schema.entity.keys, ['row-2', 'row-1', 'row-0']);
  assert.equal(column.schema.unit, 'USD');
  assert.equal(column.schema.nullable, true);
  const draw = result.outputs.get(revision.nodeId).worldColumns.get('draw');
  assert.deepEqual(column.schema.entity.keys.map((_, row) => readColumnValue(column, 0, row)), [
    readColumnValue(draw, 0, 0) * 40 + 5, null, readColumnValue(draw, 0, 2) * 150 + 5,
  ]);
});


test('legacy calculations consume generated values without changing their column identity', () => {
  const setup = project();
  setup.draw();
  const revision = setup.apply({
    kind: 'calculate-column', id: 'legacyOut', label: 'Legacy output',
    operation: 'multiply', left: 'draw', right: 'quota',
  });
  const column = revision.table.columns.find(item => item.id === 'legacyOut');
  assert.equal(column.type, 'money');
  assert.equal(column.currency, 'USD');
  assert.equal(column.worldVarying, true);
  const output = executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, ['world:0', 'world:1']);
  for (let world = 0; world < 2; world++) {
    for (let row = 0; row < 3; row++) {
      const draw = readColumnValue(output.worldColumns.get('draw'), world, row);
      const quota = output.table.rows[row].cells.quota;
      const expected = quota === null ? null : draw * quota;
      const actual = readColumnValue(output.worldColumns.get('legacyOut'), world, row);
      assert.ok(Object.is(actual, expected), `legacy world ${world} row ${row}`);
    }
  }
});

test('active draw redraw refreshes world-varying formula cells without changing simulation inputs', async () => {
  const setup = project();
  setup.draw();
  const revision = (() => {
    setup.apply(calc('value', binary('multiply', col('quota'), col('draw'))));
    return setup.apply(calc('invariant', binary('multiply', col('quota'), fixed(2))));
  })();
  const service = createActiveDrawService();
  await service.request(setup.current(), revision);
  assert.equal(service.snapshot().status, 'ready');
  const firstDraw = service.snapshot().table.rows.map(row => row.cells.draw);
  assert.deepEqual(service.snapshot().table.rows.map(row => row.cells.value),
    setup.table.rows.map((row, index) => row.cells.quota === null ? null : row.cells.quota * firstDraw[index]));
  assert.deepEqual(service.snapshot().table.rows.map(row => row.cells.invariant), [200, null, 80]);

  const manifest = makeManifest(setup.current(), setup.table.id, revision.id, 3, 2, { makeJobId: () => 'active-formula-run' });
  const handler = createSimulationHandler();
  const complete = Array.from(handler.handle({ kind: 'run', manifest })).at(-1);
  assert.equal(complete.kind, 'complete');

  await service.redraw(setup.current(), revision, 'gen-draw');
  assert.equal(service.snapshot().status, 'ready');
  const secondDraw = service.snapshot().table.rows.map(row => row.cells.draw);
  assert.notDeepEqual(secondDraw, firstDraw);
  assert.deepEqual(service.snapshot().table.rows.map(row => row.cells.value),
    setup.table.rows.map((row, index) => row.cells.quota === null ? null : row.cells.quota * secondDraw[index]));
  assert.deepEqual(service.snapshot().table.rows.map(row => row.cells.invariant), [200, null, 80]);

  const replay = Array.from(handler.handle({ kind: 'replay', manifest, target: revision.nodeId, world: 2 })).at(-1);
  assert.equal(replay.kind, 'replay');
  const reference = executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, ['world:2']);
  const expected = Array.from({ length: 3 }, (_, row) => readColumnValue(reference.worldColumns.get('value'), 0, row));
  assert.deepEqual(complete.lastWorld.find(item => item.node === revision.nodeId).values, expected);
  assert.deepEqual(replay.value.values, expected);
  assert.notDeepEqual(expected, service.snapshot().table.rows.map(row => row.cells.value));
});

test('relaxed attainment formulas match active draw, sized simulation and captured replay across worlds', async () => {
  const setup = project();
  setup.draw();
  setup.apply(calc('attainment', binary('multiply', col('draw'), col('quota'))));
  setup.apply(calc('ratioOut', binary('divide', col('attainment'), col('denom'))));
  setup.apply(calc('ratioShare', binary('divide', col('draw'), col('quota'))));
  const revision = setup.apply(calc('amplified', binary('multiply', col('quota'), col('attainment'))));
  const columns = new Map(revision.table.columns.map(column => [column.id, column]));
  assert.equal(columns.get('attainment').type, 'money');
  assert.equal(columns.get('attainment').currency, 'USD');
  assert.equal(columns.get('attainment').worldVarying, true);
  assert.equal(columns.get('amplified').type, 'money');
  assert.equal(columns.get('amplified').currency, 'USD');
  assert.equal(columns.get('amplified').worldVarying, true);
  assert.equal(columns.get('ratioOut').type, 'money');
  assert.equal(columns.get('ratioOut').currency, 'USD');
  assert.equal(columns.get('ratioOut').worldVarying, true);
  assert.equal(columns.get('ratioShare').type, 'ratio');
  assert.equal(columns.get('ratioShare').worldVarying, true);

  const expectedWarnings = [['division-by-zero', 'ratioOut: 1 row(s) have a zero denominator; the result is null.']];
  const service = createActiveDrawService();
  await service.request(setup.current(), revision);
  assert.equal(service.snapshot().status, 'ready');
  const activeTable = service.snapshot().table;
  const activeReference = executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, ['world:0']);
  assert.deepEqual(calculationWarnings(activeReference.table).map(item => [item.code, item.message]), expectedWarnings);
  for (let row = 0; row < activeTable.rows.length; row++) {
    const draw = activeTable.rows[row].cells.draw;
    const quota = activeTable.rows[row].cells.quota;
    const denom = activeTable.rows[row].cells.denom;
    const attainment = quota === null ? null : draw * quota;
    const amplified = quota === null ? null : quota * attainment;
    const ratioShare = quota === null ? null : draw / quota;
    const ratioOut = attainment === null || denom === null || denom === 0 ? null : attainment / denom;
    for (const [id, expected] of Object.entries({ attainment, amplified, ratioShare, ratioOut })) {
      assert.ok(Object.is(activeTable.rows[row].cells[id], expected), `active ${id} row ${row}`);
      const referenceColumn = activeReference.worldColumns.get(id);
      assert.ok(Object.is(activeTable.rows[row].cells[id], readColumnValue(referenceColumn, 0, row)), `active/recalc ${id} row ${row}`);
    }
  }

  const manifest = makeManifest(setup.current(), setup.table.id, revision.id, 4, 2, { makeJobId: () => 'relaxed-attainment-run' });
  const handler = createSimulationHandler();
  const complete = Array.from(handler.handle({ kind: 'run', manifest })).at(-1);
  assert.equal(complete.kind, 'complete');
  const references = new Map([0, 1, 3].map(world => [
    world, executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, [`world:${world}`]),
  ]));
  const batch = executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, ['world:0', 'world:1']);
  const warnings = table => calculationWarnings(table).map(({ code, message, location }) => [code, message, location.column]);
  assert.deepEqual(warnings(batch.table), [[...expectedWarnings[0], 'ratioOut']]);
  const columnIds = ['attainment', 'amplified', 'ratioOut', 'ratioShare'];
  const outputValues = (column, world) => column.schema.entity.keys.map((_, row) => readColumnValue(column, world, row));
  assert.notDeepEqual(outputValues(batch.worldColumns.get('amplified'), 0), outputValues(batch.worldColumns.get('amplified'), 1));

  // Check execution metadata and values before the worker reduces replay to a summary.
  for (const world of [0, 1]) {
    const reference = references.get(world);
    assert.deepEqual(warnings(reference.table), warnings(batch.table));
    assert.deepEqual(reference.table.rows.map(row => row.key), setup.table.rows.map(row => row.key));
    assert.deepEqual(reference.table.columns, batch.table.columns);
    for (const id of columnIds) {
      const replayColumn = reference.worldColumns.get(id);
      const batchColumn = batch.worldColumns.get(id);
      assert.deepEqual(replayColumn.schema.entity.keys, batchColumn.schema.entity.keys, id);
      assert.equal(replayColumn.schema.unit, batchColumn.schema.unit, id);
      assert.deepEqual(outputValues(replayColumn, 0), outputValues(batchColumn, world), id);
    }
    const replay = Array.from(handler.handle({ kind: 'replay', manifest, world, target: revision.nodeId })).at(-1);
    assert.equal(replay.kind, 'replay');
    assert.deepEqual(replay.value, summarizeOutput(revision.nodeId, reference, 0));
    const worldColumn = reference.worldColumns.get('amplified');
    for (let row = 0; row < 3; row++) {
      const draw = readColumnValue(reference.worldColumns.get('draw'), 0, row);
      const quota = reference.table.rows[row].cells.quota;
      const expected = quota === null ? null : quota * (draw * quota);
      assert.ok(Object.is(replay.value.values[row], expected), `replay world ${world} row ${row}`);
      assert.ok(Object.is(readColumnValue(worldColumn, 0, row), expected), `world column world ${world} row ${row}`);
    }
  }
  const lastWorld = manifest.count - 1;
  assert.deepEqual(complete.lastWorld.find(item => item.node === revision.nodeId),
    summarizeOutput(revision.nodeId, references.get(lastWorld), 0));
  const singleBatch = Array.from(handler.handle({
    kind: 'run', manifest: { ...manifest, batchSize: 1 },
  })).at(-1);
  assert.equal(singleBatch.kind, 'complete');
  assert.deepEqual(singleBatch.lastWorld, complete.lastWorld);
});

test('CONVERT with a generated ratio rate matches trace, active draw, simulation and captured replay', async () => {
  const setup = project();
  setup.draw();
  // Reorder the rows before authoring so active-draw and replay checks follow stable row keys.
  setup.apply({ kind: 'sort-rows', keys: [{ column: 'quota2', direction: 'ascending' }] });
  setup.apply(calc('converted', convert(col('quota'), col('draw'), 'EUR')));
  setup.apply(calc('convertedUsd', convert(col('quota'), global('share'), 'USD')));
  setup.apply(calc('addedUsd', binary('add', col('quota'), col('convertedUsd'))));
  setup.apply(calc('convertedByDenom', convert(col('quota'), col('denom'), 'JPY')));
  const revision = setup.apply(calc('addedEur', binary('add', col('converted'), fixed(10, 'money', 'EUR'))));

  const byId = new Map(revision.table.columns.map(column => [column.id, column]));
  assert.equal(byId.get('converted').type, 'money');
  assert.equal(byId.get('converted').currency, 'EUR');
  assert.equal(byId.get('converted').worldVarying, true);
  assert.equal(byId.get('convertedUsd').type, 'money');
  assert.equal(byId.get('convertedUsd').currency, 'USD');
  assert.equal(byId.get('convertedUsd').worldVarying, undefined);
  assert.deepEqual(byId.get('convertedUsd').formulaVariables,
    [{ id: 'share', name: 'share', type: 'percentage', value: 0.5 }]);
  assert.equal(byId.get('addedUsd').currency, 'USD');
  assert.equal(byId.get('convertedByDenom').currency, 'JPY');
  assert.equal(byId.get('convertedByDenom').worldVarying, undefined);
  assert.equal(byId.get('addedEur').currency, 'EUR');
  assert.equal(byId.get('addedEur').worldVarying, true);
  assert.throws(() => calculatedColumn(revision.table.columns,
    calc('probe', binary('add', col('quota'), col('converted')))), /incompatible units or currencies/);

  const expectedWarnings = [['numeric-domain', 'convertedByDenom: 1 row(s) have a numeric domain error; the result is null.']];
  const warnings = table => calculationWarnings(table).map(({ code, message, location }) => [code, message, location.column]);
  const attributedWarnings = [[...expectedWarnings[0], 'convertedByDenom']];
  const service = createActiveDrawService();
  await service.request(setup.current(), revision);
  assert.equal(service.snapshot().status, 'ready');
  const activeTable = service.snapshot().table;
  assert.deepEqual(activeTable.rows.map(row => row.key), ['row-2', 'row-1', 'row-0']);
  const activeReference = executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, ['world:0']);
  assert.deepEqual(calculationWarnings(activeReference.table).map(item => [item.code, item.message]), expectedWarnings);
  const convertedExpression = activeTable.columns.find(column => column.id === 'converted').formula.expression;
  for (const [index, row] of activeTable.rows.entries()) {
    const quota = row.cells.quota;
    const draw = row.cells.draw;
    const expected = quota === null ? null : quota * draw;
    assert.ok(Object.is(row.cells.converted, expected), `active converted ${row.key}`);
    assert.ok(Object.is(row.cells.addedEur, quota === null ? null : expected + 10), `active addedEur ${row.key}`);
    assert.ok(Object.is(row.cells.convertedUsd, quota === null ? null : quota * 0.5), `active convertedUsd ${row.key}`);
    assert.ok(Object.is(readColumnValue(activeReference.worldColumns.get('converted'), 0, index), expected));
    const trace = evaluateFormulaForRow({
      expression: convertedExpression,
      context: { columns: activeTable.columns, variables: setup.current().project.variables },
      row, rowIndex: index,
      activeDraw: (columnId, rowKey, rowIndex) => service.value(columnId, rowKey, rowIndex),
    });
    assert.equal(trace.status, 'ready');
    assert.ok(Object.is(trace.evaluation.value, expected), `trace ${row.key}`);
    assert.ok(Object.is(trace.evaluation.values.get(convertedExpression.amount), quota));
    if (quota !== null) assert.ok(Object.is(trace.evaluation.values.get(convertedExpression.rate), draw));
  }

  const manifest = makeManifest(setup.current(), setup.table.id, revision.id, 4, 2, { makeJobId: () => 'convert-run' });
  const handler = createSimulationHandler();
  const complete = Array.from(handler.handle({ kind: 'run', manifest })).at(-1);
  assert.equal(complete.kind, 'complete');
  const previewManifest = makeTablePreviewManifest(setup.current(), setup.table.id, revision.id, 4, { makeJobId: () => 'convert-preview' });
  const previewHandler = createSimulationHandler();
  const batch = executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, ['world:0', 'world:1']);
  assert.deepEqual(batch.table.rows.map(row => row.key), ['row-2', 'row-1', 'row-0']);
  assert.deepEqual(warnings(batch.table), attributedWarnings);
  assert.notEqual(readColumnValue(batch.worldColumns.get('addedEur'), 0, 0),
    readColumnValue(batch.worldColumns.get('addedEur'), 1, 0));
  for (const world of [0, 1]) {
    const reference = executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, [`world:${world}`]);
    assert.deepEqual(warnings(reference.table), attributedWarnings);
    assert.deepEqual(reference.table.columns, batch.table.columns);
    const replay = Array.from(handler.handle({ kind: 'replay', manifest, world, target: revision.nodeId })).at(-1);
    assert.equal(replay.kind, 'replay');
    assert.deepEqual(replay.value, summarizeOutput(revision.nodeId, reference, 0));
    const previewReply = Array.from(previewHandler.handle({
      kind: 'table-preview', manifest: previewManifest, requestId: world + 1,
      context: { table: setup.table.id, revision: revision.id, target: revision.nodeId, world, page: 0 },
    })).at(-1);
    assert.equal(previewReply.kind, 'table-preview');
    assert.deepEqual(previewReply.value.table.rows.map(row => row.key), batch.table.rows.map(row => row.key));
    assert.equal(previewReply.value.table.columns.find(column => column.id === 'addedEur').currency, 'EUR');
    assert.deepEqual(warnings(previewReply.value.table), attributedWarnings);
    for (const [index, row] of previewReply.value.table.rows.entries()) {
      const quota = reference.table.rows[index].cells.quota;
      const draw = readColumnValue(reference.worldColumns.get('draw'), 0, index);
      const expected = quota === null ? null : quota * draw + 10;
      assert.ok(Object.is(row.cells.addedEur, expected), `preview world ${world} row ${index}`);
      assert.ok(Object.is(replay.value.values[index], expected), `replay world ${world} row ${index}`);
      assert.ok(Object.is(readColumnValue(batch.worldColumns.get('addedEur'), world, index), expected),
        `batch world ${world} row ${index}`);
    }
  }
  const lastWorld = manifest.count - 1;
  assert.deepEqual(complete.lastWorld.find(item => item.node === revision.nodeId),
    summarizeOutput(revision.nodeId, executeWorlds(setup.current(), setup.table.id, revision.id, revision.nodeId, [`world:${lastWorld}`]), 0));
  const singleBatch = Array.from(handler.handle({
    kind: 'run', manifest: { ...manifest, batchSize: 1 },
  })).at(-1);
  assert.equal(singleBatch.kind, 'complete');
  assert.deepEqual(singleBatch.lastWorld, complete.lastWorld);
});

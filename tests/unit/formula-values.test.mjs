import assert from 'node:assert/strict';
import test from 'node:test';
import {
  displayFormulaValue, evaluateFormulaForRow, resolvePreviewRow,
} from '../../src/ui/formula-values.ts';
import { bindFormula, parseFormula } from '../../src/core/formula.ts';

const columns = [
  { id: 'quota', label: 'Quota', type: 'money', currency: 'USD' },
  { id: 'other', label: 'Other', type: 'ratio' },
  { id: 'denom', label: 'Denominator', type: 'ratio' },
  { id: 'draw', label: 'Draw', type: 'ratio', worldVarying: true },
];
const context = { columns, variables: [] };

function bound(text) {
  const parsed = parseFormula(text);
  assert.equal(parsed.ok, true, JSON.stringify(parsed.diagnostics));
  const result = bindFormula(parsed.raw, context);
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  return result.expression;
}

test('row preview tracks evaluated and skipped child expressions with lazy evaluation', () => {
  const expression = bound('TRUE ? [Other] : 1 / [Denominator]');
  const ready = evaluateFormulaForRow({
    expression, context, row: { key: 'r1', cells: { other: 100, denom: 0 } },
  });
  assert.equal(ready.status, 'ready');
  assert.equal(ready.evaluation.value, 100);
  assert.deepEqual(ready.evaluation.warnings, []);
  assert.equal(ready.evaluation.values.get(expression), 100);
  assert.equal(ready.evaluation.skipped.has(expression.else), true);
  assert.equal(ready.evaluation.skipped.has(expression.then), false);
  assert.equal(ready.evaluation.warningCodes.has(expression.else), false);

  // An explicitly selected skipped subtree evaluates on its own, with its own warnings,
  // without changing the surrounding formula's evaluation.
  const selected = evaluateFormulaForRow({
    expression: expression.else, context, row: { key: 'r1', cells: { other: 100, denom: 0 } },
  });
  assert.equal(selected.status, 'ready');
  assert.equal(selected.evaluation.value, null);
  assert.deepEqual(selected.evaluation.warnings.map(item => [item.code, item.count]), [['division-by-zero', 1]]);
  assert.equal(selected.evaluation.warningCodes.get(expression.else), 'division-by-zero');
  assert.equal(ready.evaluation.warnings.length, 0);
});

test('range previews mark unused branches skipped and preserve nulls', () => {
  const expression = bound('RANGE([Other], 0.2, 1, 0.8, [Denominator], 200)');
  const result = evaluateFormulaForRow({
    expression, context, row: { key: 'r1', cells: { other: 0.5, quota: 25, denom: 25 } },
  });
  assert.equal(result.status, 'ready');
  assert.equal(result.evaluation.value, 25);
  assert.equal(result.evaluation.skipped.has(expression.branches[0].result), true);
  assert.equal(result.evaluation.skipped.has(expression.otherwise), true);
  assert.equal(result.evaluation.skipped.has(expression.branches[1].result), false);
  const nullSelector = evaluateFormulaForRow({
    expression, context, row: { key: 'r1', cells: { other: null, quota: 25, denom: 1 } },
  });
  assert.equal(nullSelector.status, 'ready');
  assert.equal(nullSelector.evaluation.value, null);
  assert.equal(nullSelector.evaluation.skipped.has(expression.otherwise), true);
});

test('row preview uses the active authoring draw and reports loading or missing draw context', () => {
  const expression = bound('[Draw] * [Quota]');
  const loading = evaluateFormulaForRow({
    expression, context, row: { key: 'r1', cells: { quota: 10 } }, activeDrawStatus: 'loading',
    activeDraw: () => assert.fail('The retained draw must not be read while a replacement loads'),
  });
  assert.equal(loading.status, 'loading');
  const missing = evaluateFormulaForRow({
    expression, context, row: { key: 'r1', cells: { quota: 10 } }, activeDrawStatus: 'ready',
  });
  assert.equal(missing.status, 'error');
  assert.match(missing.message, /waiting for the active draw/);
  const ready = evaluateFormulaForRow({
    expression, context, row: { key: 'r1', cells: { quota: 10 } }, activeDrawStatus: 'ready',
    activeDraw: (columnId, rowKey) => columnId === 'draw' && rowKey === 'r1' ? 0.5 : undefined,
  });
  assert.equal(ready.status, 'ready');
  assert.ok(Object.is(ready.evaluation.value, 5));
  assert.deepEqual(ready.evaluation.type, { type: 'money', currency: 'USD' });

  // An invariant formula does not wait for the active draw.
  const invariant = evaluateFormulaForRow({
    expression: bound('[Quota] + MONEY(5, "USD")'), context, row: { key: 'r1', cells: { quota: 10 } }, activeDrawStatus: 'loading',
  });
  assert.equal(invariant.status, 'ready');
  assert.equal(invariant.evaluation.value, 15);
  // A null generated value produces a null result rather than falling back to the row cell.
  const nullDraw = evaluateFormulaForRow({
    expression, context, row: { key: 'r1', cells: { quota: 10, draw: 99 } }, activeDrawStatus: 'ready',
    activeDraw: () => null,
  });
  assert.equal(nullDraw.status, 'ready');
  assert.equal(nullDraw.evaluation.value, null);
});

test('preview display follows plain table/formula conventions', () => {
  assert.equal(displayFormulaValue(undefined), 'Awaiting input');
  assert.equal(displayFormulaValue(null), 'null');
  assert.equal(displayFormulaValue(-0), '0');
  assert.equal(displayFormulaValue(12.5), '12.5');
  assert.equal(displayFormulaValue(true), 'true');
  assert.equal(displayFormulaValue(false), 'false');
  assert.equal(displayFormulaValue('text'), 'text');
});

test('preview row resolution keeps stable row identity across reorder and falls back when removed', () => {
  const rows = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
  assert.deepEqual(resolvePreviewRow(rows, 'b'), { row: rows[1], index: 1 });
  assert.deepEqual(resolvePreviewRow(rows, 'b', 1), { row: rows[1], index: 1 });
  const reordered = [rows[2], rows[0], rows[1]];
  assert.deepEqual(resolvePreviewRow(reordered, 'b', 1), { row: rows[1], index: 2 });
  assert.deepEqual(resolvePreviewRow([rows[0], rows[2]], 'b', 1), { row: rows[0], index: 0 });
  assert.equal(resolvePreviewRow([], 'b', 1), undefined);
  assert.deepEqual(resolvePreviewRow(rows, undefined), { row: rows[0], index: 0 });
});

test('preview picker position avoids reading unrelated rows', () => {
  const selected = { key: 'selected' };
  const rows = [{ get key() { assert.fail('A position match should avoid scanning'); } }, selected];
  assert.deepEqual(resolvePreviewRow(rows, 'selected', 1), { row: selected, index: 1 });
});

test('preview evaluation stays scoped to one selected row as the input grows', () => {
  const rows = Array.from({ length: 10000 }, (_, index) => ({
    key: `r${index}`, cells: { quota: 2, draw: 0.5, denom: 1, other: 1 },
  }));
  const { row: selected } = resolvePreviewRow(rows, 'r9999');
  assert.equal(selected.key, 'r9999');
  const drawReads = [];
  const result = evaluateFormulaForRow({
    expression: bound('[Quota] * [Draw]'), context, row: selected, activeDrawStatus: 'ready',
    activeDraw: (columnId, rowKey) => {
      drawReads.push([columnId, rowKey]);
      return columnId === 'draw' && rowKey === 'r9999' ? 0.5 : undefined;
    },
  });
  assert.equal(result.status, 'ready');
  assert.equal(result.evaluation.value, 1);
  assert.deepEqual(drawReads, [['draw', 'r9999']]);
});

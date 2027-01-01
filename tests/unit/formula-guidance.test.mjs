import assert from 'node:assert/strict';
import test from 'node:test';
import { bindFormula, parseFormula, prepareFormula } from '../../src/core/formula.ts';
import {
  allowedValueText, columnPlaceholder, describeType, focusGuidance, formatFormulaDiagnostic,
  operationExample, requirementText,
} from '../../src/ui/formula-guidance.ts';

const context = {
  columns: [
    { id: 'quota', label: 'Quota', type: 'money', currency: 'USD' },
    { id: 'units', label: 'Units', type: 'ratio' },
    { id: 'flag', label: 'Flag', type: 'boolean' },
  ],
  variables: [
    { id: 'share', name: 'share', type: 'percentage', value: 0.5 },
  ],
};

test('expectation guidance describes allowed values, placeholders and operator requirements', () => {
  assert.equal(focusGuidance({ type: 'money', currency: 'USD' }), 'Pick a money (USD) column or enter a number.');
  assert.equal(focusGuidance({ type: 'ratio' }), 'Pick a ratio column or enter a number.');
  assert.equal(focusGuidance({ type: 'boolean' }), 'Pick a Boolean column or enter TRUE or FALSE.');
  assert.equal(focusGuidance('numeric'), 'Pick a number or money column, or enter a number.');
  assert.equal(focusGuidance('any'), 'Pick a column, global, or literal value.');
  assert.equal(allowedValueText({ type: 'money', currency: 'USD' }), 'money (USD)');
  assert.equal(columnPlaceholder({ type: 'money', currency: 'USD' }), 'Pick a money (USD) column');
  assert.equal(requirementText('boolean'), 'requires a Boolean result');
  assert.equal(requirementText({ type: 'money', currency: 'EUR' }), 'requires a money (EUR) result');
  assert.equal(describeType({ type: 'ratio' }), 'ratio');
  assert.equal(operationExample('multiply'), '[Revenue] * 2');
  assert.equal(operationExample('not'), 'NOT [Flag]');
});

test('diagnostics include offending text, correction and character span for parse errors', () => {
  const parsed = parseFormula('[Quota] +');
  assert.equal(parsed.ok, false);
  const formatted = formatFormulaDiagnostic(parsed.diagnostics[0], { context, text: '[Quota] +' });
  assert.match(formatted, /Unexpected token/);
  assert.match(formatted, /Offending text: \+/);
  assert.match(formatted, /Check brackets, quotes, commas, and operators\./);
  assert.match(formatted, /\(characters \d+–\d+\)/);
});

test('diagnostics name both operands and the correction for incompatible currencies', () => {
  const parsed = parseFormula('[Quota] + MONEY(1, "EUR")');
  assert.equal(parsed.ok, true);
  const bound = bindFormula(parsed.raw, context);
  assert.equal(bound.ok, true);
  const prepared = prepareFormula(bound.expression, context, { numericWorldOutput: true });
  assert.equal(prepared.ok, false);
  const formatted = formatFormulaDiagnostic(prepared.diagnostics[0], {
    expression: bound.expression.right,
    root: bound.expression,
    context,
  });
  assert.match(formatted, /Operands have incompatible units or currencies for add\./);
  assert.match(formatted, /\[Quota\] is money \(USD\) and MONEY\(1, "EUR"\) is money \(EUR\)\./);
  assert.match(formatted, /Use operands with compatible units or currencies for this operation\./);
});

test('comparison output is inferred as Boolean', () => {
  const parsed = parseFormula('[Quota] > MONEY(1, "USD")');
  assert.equal(parsed.ok, true);
  const bound = bindFormula(parsed.raw, context);
  assert.equal(bound.ok, true);
  const prepared = prepareFormula(bound.expression, context, { numericWorldOutput: true });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.prepared.type.type, 'boolean');
});

test('unit correction does not recommend multiplying two money values', () => {
  const parsed = parseFormula('[Quota] * MONEY(1, "USD")');
  assert.equal(parsed.ok, true);
  const bound = bindFormula(parsed.raw, context);
  assert.equal(bound.ok, true);
  const prepared = prepareFormula(bound.expression, context);
  assert.equal(prepared.ok, false);
  const formatted = formatFormulaDiagnostic(prepared.diagnostics[0], { expression: bound.expression, root: bound.expression, context });
  assert.match(formatted, /compatible units or currencies for this operation/);
  assert.doesNotMatch(formatted, /same unit or currency/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { bindFormula, parseFormula, prepareFormula } from '../../src/core/formula.ts';
import {
  allowedValueText, columnPlaceholder, describeType, focusGuidance, formatFormulaDiagnostic,
  operationExample, requirementText,
} from '../../src/ui/formula-guidance.ts';
import {
  formulaOperationCategories, formulaOperationItems, groupFormulaOperations,
} from '../../src/ui/formula-operation-groups.ts';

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
  assert.equal(allowedValueText('money'), 'a money value');
  assert.equal(focusGuidance('money'), 'Pick a money column, or enter MONEY(amount, "CODE").');
  assert.equal(columnPlaceholder('money'), 'Pick a money column');
  assert.equal(requirementText('money'), 'requires a money result');
  assert.equal(operationExample('multiply'), '[Revenue] * 2');
  assert.equal(operationExample('min'), 'MIN([Revenue], [Cost])');
  assert.equal(operationExample('max'), 'MAX([Revenue], [Cost])');
  assert.equal(operationExample('convert'), 'CONVERT([Revenue], 0.92, "EUR")');
  assert.equal(operationExample('not'), 'NOT [Flag]');
  assert.equal(focusGuidance({ operation: 'add', sibling: 'ratio', side: 'right' }),
    'Pick a ratio or money column, or enter a number.');
  assert.equal(focusGuidance({ operation: 'min', sibling: 'USD', side: 'right' }),
    'Pick a money (USD) column.');
  assert.equal(focusGuidance({ operation: 'min', sibling: 'ratio', side: 'left' }),
    'Pick a ratio column or enter a number.');
  assert.equal(allowedValueText({ operation: 'divide', sibling: 'ratio', side: 'left' }),
    'a number or money in any currency');
  assert.equal(allowedValueText({ operation: 'min', sibling: 'USD', side: 'right' }), 'money (USD)');
  assert.equal(columnPlaceholder({ operation: 'add', sibling: 'ratio', side: 'left' }),
    'Pick a ratio or money column');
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

test('operation categories group every choice once and omit empty groups', () => {
  assert.deepEqual(formulaOperationCategories, ['Arithmetic', 'Numeric functions', 'Currency', 'Comparisons', 'Logic']);
  const values = formulaOperationItems.map(item => item.value);
  assert.equal(new Set(values).size, values.length);
  assert.ok(values.includes('convert'));
  for (const item of formulaOperationItems) {
    assert.ok(formulaOperationCategories.includes(item.category), item.value);
    assert.ok(item.label && item.symbol, item.value);
  }
  const groups = groupFormulaOperations(formulaOperationItems);
  assert.deepEqual(groups.map(group => group.category), formulaOperationCategories);
  assert.deepEqual(groups.find(group => group.category === 'Currency').items.map(item => item.value), ['convert']);
  assert.deepEqual(groups.find(group => group.category === 'Arithmetic').items.map(item => item.value),
    ['negate', 'add', 'subtract', 'multiply', 'divide']);
  const filtered = groupFormulaOperations(formulaOperationItems.filter(item => item.value === 'convert'));
  assert.deepEqual(filtered.map(group => group.category), ['Currency']);
  assert.equal(filtered[0].items.length, 1);
});

test('same-currency money products prepare while incompatible currencies and mixed extrema keep located corrections', () => {
  const product = '[Quota] * MONEY(1, "USD")';
  const parsedProduct = parseFormula(product);
  assert.equal(parsedProduct.ok, true);
  const boundProduct = bindFormula(parsedProduct.raw, context);
  assert.equal(boundProduct.ok, true);
  const preparedProduct = prepareFormula(boundProduct.expression, context);
  assert.equal(preparedProduct.ok, true);
  assert.deepEqual(preparedProduct.prepared.type, { type: 'money', currency: 'USD' });

  for (const [text, message, correction] of [
    ['[Quota] * MONEY(1, "EUR")', /incompatible units or currencies for multiply/, /compatible units or currencies/],
    ['MIN([Quota], 1)', /same unit or currency/, /same unit or currency/],
  ]) {
    const parsed = parseFormula(text);
    assert.equal(parsed.ok, true, text);
    const bound = bindFormula(parsed.raw, context);
    assert.equal(bound.ok, true, text);
    const prepared = prepareFormula(bound.expression, context, { spans: bound.spans });
    assert.equal(prepared.ok, false, text);
    const formatted = formatFormulaDiagnostic(prepared.diagnostics[0], {
      expression: bound.expression.right, root: bound.expression, context,
    });
    assert.match(formatted, message, text);
    assert.match(formatted, correction, text);
    assert.match(formatted, /\(characters \d+–\d+\)/, text);
  }
});

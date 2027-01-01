import assert from 'node:assert/strict';
import test from 'node:test';
import {
  containsFormulaNode, formatStructuredFormula, formatStructuredOperand, formulaNodeAtPath,
  isCompositeFormula, replaceFormulaNode, tokenizeFormula,
} from '../../src/ui/formula-canvas.ts';

const binary = (operation, left, right) => ({ kind: 'binary', operation, left, right });
const column = id => ({ kind: 'column', column: id });
const fixed = value => ({ kind: 'fixed', type: 'ratio', value });
const global = id => ({ kind: 'global', variable: id });
const conditional = (condition, then, otherwise) => ({ kind: 'conditional', condition, then, else: otherwise });
const range = (selector, branches, otherwise) => ({ kind: 'range', selector, branches, otherwise });

test('formula tokenizer preserves every character and distinguishes references, literals and operations', () => {
  const text = '[Draw] * (MONEY(5, "USD") + [a\\]b] - {share} / 2 >= TRUE)';
  const tokens = tokenizeFormula(text);
  assert.equal(tokens.map(token => token.text).join(''), text);
  assert.ok(tokens.some(token => token.kind === 'column' && token.text === '[Draw]'));
  assert.ok(tokens.some(token => token.kind === 'column' && token.text === '[a\\]b]'));
  assert.ok(tokens.some(token => token.kind === 'global' && token.text === '{share}'));
  assert.ok(tokens.some(token => token.kind === 'literal' && token.text === '"USD"'));
  assert.ok(tokens.some(token => token.kind === 'literal' && token.text === '5'));
  assert.ok(tokens.some(token => token.kind === 'literal' && token.text === 'TRUE'));
  assert.ok(tokens.some(token => token.kind === 'operation' && token.text === '>='));
  assert.ok(tokens.some(token => token.kind === 'group' && token.text === '('));
  assert.equal(tokenizeFormula('').length, 0);
});

test('structured formatting keeps explicit grouping around composite operands', () => {
  const context = {
    columns: [
      { id: 'revenue', label: 'Revenue', type: 'money', currency: 'USD' },
      { id: 'cost', label: 'Cost', type: 'money', currency: 'USD' },
      { id: 'units', label: 'Units', type: 'ratio' },
    ],
    variables: [],
  };
  const sum = binary('add', column('revenue'), column('cost'));
  const divide = binary('divide', sum, column('units'));
  assert.equal(formatStructuredFormula(divide, context), '([Revenue] + [Cost]) / [Units]');
  assert.equal(formatStructuredOperand(sum, context), '([Revenue] + [Cost])');
  assert.equal(formatStructuredOperand(column('units'), context), '[Units]');

  // Optional parentheses stay visible in the structured view.
  const add = binary('add', column('revenue'), binary('multiply', column('cost'), fixed(2)));
  assert.equal(formatStructuredFormula(add, context), '[Revenue] + ([Cost] * 2)');
  const squareRoot = { kind: 'unary', operation: 'sqrt', operand: binary('add', column('units'), fixed(1)) };
  assert.equal(formatStructuredFormula(squareRoot, context), 'SQRT(([Units] + 1))');
  const extrema = binary('min', binary('max', column('revenue'), column('cost')), column('units'));
  assert.equal(formatStructuredFormula(extrema, context), 'MIN((MAX([Revenue], [Cost])), [Units])');

  const conditional = {
    kind: 'conditional',
    condition: binary('gt', column('units'), fixed(0)),
    then: binary('add', column('cost'), fixed(1)),
    else: fixed(0),
  };
  assert.equal(formatStructuredFormula(conditional, context),
    '([Units] > 0) ? ([Cost] + 1) : 0');
});

test('conversion expressions format and resolve through structured paths', () => {
  const context = {
    columns: [{ id: 'revenue', label: 'Revenue', type: 'money', currency: 'USD' }],
    variables: [],
  };
  const conversion = { kind: 'convert', amount: column('revenue'), rate: fixed(0.92), currency: 'EUR' };
  assert.equal(isCompositeFormula(conversion), true);
  assert.equal(formatStructuredFormula(conversion, context), 'CONVERT([Revenue], 0.92, "EUR")');
  assert.equal(formatStructuredOperand(conversion, context), '(CONVERT([Revenue], 0.92, "EUR"))');
  assert.equal(formulaNodeAtPath(conversion, 'amount'), conversion.amount);
  assert.equal(formulaNodeAtPath(conversion, 'rate'), conversion.rate);
  assert.equal(containsFormulaNode(conversion, conversion.rate), true);
  const nested = replaceFormulaNode(conversion, conversion.rate, binary('divide', fixed(92), fixed(100)));
  assert.equal(formatStructuredFormula(nested, context), 'CONVERT([Revenue], (92 / 100), "EUR")');
  assert.equal(conversion.rate.value, 0.92);
});

test('formula paths resolve the current node after immutable replacement', () => {
  const sum = binary('add', column('revenue'), column('cost'));
  const root = binary('divide', sum, column('units'));
  assert.equal(formulaNodeAtPath(root, ''), root);
  assert.equal(formulaNodeAtPath(root, 'left'), sum);
  assert.equal(formulaNodeAtPath(root, 'left/right'), sum.right);
  assert.equal(formulaNodeAtPath(root, 'right'), root.right);
  assert.equal(formulaNodeAtPath(root, 'left/missing'), undefined);
  const replaced = replaceFormulaNode(root, sum.left, column('fee'));
  assert.equal(formulaNodeAtPath(replaced, 'left/left').column, 'fee');
  assert.equal(formulaNodeAtPath(replaced, 'left/right').column, 'cost');
  const rangeRoot = range(column('score'), [{ cutoff: fixed(0.2), result: fixed(1) }], fixed(2));
  assert.equal(formulaNodeAtPath(rangeRoot, 'branches/0/result').value, 1);
  assert.equal(formulaNodeAtPath(rangeRoot, 'otherwise').value, 2);
});

test('formula tree helpers replace focused nested expressions immutably', () => {
  const left = binary('multiply', column('draw'), fixed(2));
  const right = conditional(binary('gt', column('score'), fixed(0.5)), column('bonus'), fixed(0));
  const selectorRange = range(column('score'), [{ cutoff: fixed(0.2), result: fixed(1) }], fixed(2));
  const root = binary('add', left, conditional(binary('and', fixed(true), fixed(false)), right, selectorRange));
  assert.equal(containsFormulaNode(root, left), true);
  assert.equal(containsFormulaNode(root, right), true);
  assert.equal(containsFormulaNode(root, selectorRange.branches[0].result), true);
  assert.equal(containsFormulaNode(root, binary('add', left, left)), false);

  const replacement = column('quota');
  const replaced = replaceFormulaNode(root, left.right, replacement);
  assert.notEqual(replaced, root);
  assert.equal(replaced.left.right, replacement);
  assert.equal(root.left.right, left.right, 'original tree is unchanged');
  assert.equal(containsFormulaNode(replaced, left.right), false);
  const replacedConditional = replaceFormulaNode(root, right.then, global('share'));
  assert.equal(replacedConditional.right.then.then.variable, 'share');
  assert.equal(replacedConditional.left, root.left);
  const replacedRange = replaceFormulaNode(root, selectorRange.otherwise, fixed(9));
  assert.equal(replacedRange.right.else.otherwise.value, 9);
  assert.equal(selectorRange.otherwise.value, 2);
  assert.equal(replaceFormulaNode(root, column('missing'), replacement), root);
});

test('path-aware layout links grouped spans, calls, operators, cutoffs and slots exactly', async () => {
  const module = await import('../../src/ui/formula-canvas.ts');
  const {
    buildFormulaLayout, containsSlot, firstSlotPath, toFormulaExpression, nearestExistingPath, ancestorPaths, indexFormulaReferences,
  } = module;
  const context = {
    columns: [
      { id: 'revenue', label: 'Revenue', type: 'money', currency: 'USD' },
      { id: 'cost', label: 'Cost', type: 'money', currency: 'USD' },
      { id: 'units', label: 'Units', type: 'ratio' },
      { id: 'score', label: 'Score', type: 'ratio' },
    ],
    variables: [{ id: 'limit', name: 'limit', type: 'percentage', value: 0.5 }],
  };
  context.formatReference = indexFormulaReferences(context.columns, context.variables);
  const duplicateColumns = [...context.columns, { id: 'other-revenue', label: 'Revenue', type: 'ratio' },
    { id: 'escaped', label: 'a[b]', type: 'ratio' }];
  const indexed = { ...context, columns: duplicateColumns, formatReference: indexFormulaReferences(duplicateColumns, context.variables) };
  const named = binary('add', column('revenue'), column('escaped'));
  assert.equal(buildFormulaLayout(named, indexed).text, 'COLUMN_ID("revenue") + [a\\[b\\]]');
  assert.equal(buildFormulaLayout(named, indexed).text, formatStructuredFormula(named, { ...indexed, formatReference: undefined }));
  const nested = binary('divide', binary('add', column('revenue'), column('cost')), column('units'));
  const layout = buildFormulaLayout(nested, context);
  assert.equal(layout.text, '([Revenue] + [Cost]) / [Units]');
  assert.equal(formatStructuredFormula(nested, context), layout.text);
  // The composite left range includes both grouping parentheses.
  const left = layout.valueRanges.get('left');
  const right = layout.valueRanges.get('right');
  assert.equal(layout.text.slice(left.start, left.end), '([Revenue] + [Cost])');
  assert.equal(layout.text.slice(right.start, right.end), '[Units]');
  // Distinct paths keep repeated identical references separate.
  const repeated = binary('add', column('revenue'), column('revenue'));
  const repeatedLayout = buildFormulaLayout(repeated, context);
  const leftRef = repeatedLayout.valueRanges.get('left');
  const rightRef = repeatedLayout.valueRanges.get('right');
  assert.notEqual(leftRef.start, rightRef.start);
  assert.equal(repeatedLayout.text.slice(leftRef.start, leftRef.end), '[Revenue]');
  assert.equal(repeatedLayout.operationRanges.get('operator').start,
    repeatedLayout.text.indexOf('+'));
  // Call delimiters and function names target the complete call.
  const root = { kind: 'unary', operation: 'abs', operand: nested };
  const callLayout = buildFormulaLayout(root, context);
  assert.equal(callLayout.text, 'ABS((([Revenue] + [Cost]) / [Units]))');
  assert.ok(callLayout.segments.some(segment => segment.text === 'ABS' && segment.target?.path === ''));
  const callParens = callLayout.segments.filter(segment => (segment.text === '(' || segment.text === ')')
    && segment.target?.path === '');
  assert.deepEqual(callParens.map(segment => segment.text), ['(', ')']);
  assert.equal(callLayout.text.slice(callParens[0].end, callParens[1].start),
    '(([Revenue] + [Cost]) / [Units])');
  // Range cutoffs carry range path + index; slots stay editor-only.
  const rangeRoot = {
    kind: 'range', selector: column('score'),
    branches: [{ cutoff: { kind: 'global', variable: 'limit' }, result: fixed(1) }],
    otherwise: fixed(2),
  };
  const rangeLayout = buildFormulaLayout(rangeRoot, context);
  assert.equal(rangeLayout.text, 'RANGE([Score], {limit}, 1, 2)');
  assert.equal(rangeLayout.cutoffRanges.get('#0').start, rangeLayout.text.indexOf('{limit}'));
  const slot = { kind: 'slot' };
  assert.equal(containsSlot(slot), true);
  const draft = binary('add', column('revenue'), slot);
  assert.equal(containsSlot(draft), true);
  assert.equal(firstSlotPath(draft), 'right');
  assert.equal(toFormulaExpression(draft), undefined);
  const valid = column('revenue');
  assert.equal(toFormulaExpression(valid), valid);
  const slotLayout = buildFormulaLayout(draft, context);
  assert.equal(slotLayout.text, '[Revenue] + …');
  assert.equal(ancestorPaths('left/right').join('|'), 'left');
  assert.equal(nearestExistingPath(draft, 'left/right'), 'left');
  assert.equal(nearestExistingPath(draft, 'missing/path'), '');
});

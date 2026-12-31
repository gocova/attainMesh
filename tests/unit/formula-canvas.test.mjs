import assert from 'node:assert/strict';
import test from 'node:test';
import { containsFormulaNode, replaceFormulaNode, tokenizeFormula } from '../../src/ui/formula-canvas.ts';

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

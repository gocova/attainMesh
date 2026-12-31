import { formatFormula, formulaOperations, type FormulaContext } from '../core/formula.ts';
import type { FormulaCutoff, FormulaExpression } from '../model/formula-types.ts';

export type FormulaTokenKind = 'plain' | 'column' | 'global' | 'literal' | 'operation' | 'group';
export interface FormulaToken {
  readonly kind: FormulaTokenKind;
  readonly text: string;
}

/** Split canonical formula text into display tokens without changing its exact characters. */
export function tokenizeFormula(text: string): FormulaToken[] {
  const tokens: FormulaToken[] = [];
  const push = (kind: FormulaTokenKind, start: number, end: number) => {
    tokens.push({ kind, text: text.slice(start, end) });
  };
  const numberPattern = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?%?/y;
  const identifierPattern = /[A-Za-z_][A-Za-z0-9_]*/y;
  const operationPattern = /[><=!]=|<>|[?:+*/><=,-]/y;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (/\s/.test(char)) {
      let end = index + 1;
      while (end < text.length && /\s/.test(text[end])) end++;
      push('plain', index, end);
      index = end;
      continue;
    }
    if (char === '"') {
      let end = index + 1;
      while (end < text.length) {
        if (text[end] === '\\') { end += 2; continue; }
        if (text[end] === '"') { end++; break; }
        end++;
      }
      push('literal', index, end);
      index = end;
      continue;
    }
    if (char === '[' || char === '{') {
      const closing = char === '[' ? ']' : '}';
      let end = index + 1;
      while (end < text.length) {
        if (text[end] === '\\') { end += 2; continue; }
        if (text[end] === closing) { end++; break; }
        end++;
      }
      push(char === '[' ? 'column' : 'global', index, end);
      index = end;
      continue;
    }
    if (char === '(' || char === ')') {
      push('group', index, index + 1);
      index++;
      continue;
    }
    numberPattern.lastIndex = index;
    const number = numberPattern.exec(text);
    if (number) {
      push('literal', index, index + number[0].length);
      index += number[0].length;
      continue;
    }
    identifierPattern.lastIndex = index;
    const identifier = identifierPattern.exec(text);
    if (identifier) {
      const word = identifier[0];
      const upper = word.toUpperCase();
      const kind: FormulaTokenKind = ['TRUE', 'FALSE', 'MONEY', 'RATIO'].includes(upper) ? 'literal'
        : upper === 'COLUMN_ID' ? 'column' : upper === 'GLOBAL_ID' ? 'global' : 'operation';
      push(kind, index, index + word.length);
      index += word.length;
      continue;
    }
    operationPattern.lastIndex = index;
    const operation = operationPattern.exec(text);
    if (operation) {
      push('operation', index, operationPattern.lastIndex);
      index = operationPattern.lastIndex;
      continue;
    }
    push('plain', index, index + 1);
    index++;
  }
  return tokens;
}

export function isCompositeFormula(expression: FormulaExpression): boolean {
  return expression.kind === 'unary' || expression.kind === 'binary'
    || expression.kind === 'conditional' || expression.kind === 'range';
}

/**
 * Render a formula for the structured view without dropping grouping.
 * Composite operands always keep their parentheses, even when precedence would make them optional.
 */
export function formatStructuredFormula(expression: FormulaExpression, context: FormulaContext): string {
  const formatCutoff = (cutoff: FormulaCutoff): string => formatFormula(cutoff, context);
  const formatOperand = (node: FormulaExpression): string => {
    const text = format(node);
    return isCompositeFormula(node) ? `(${text})` : text;
  };
  const format = (node: FormulaExpression): string => {
    if (node.kind === 'unary') {
      const definition = formulaOperations.unary[node.operation];
      if ('call' in definition) return `${definition.call}(${formatOperand(node.operand)})`;
      const operand = format(node.operand);
      const text = isCompositeFormula(node.operand) ? `(${operand})` : operand;
      return 'keyword' in definition ? `${definition.keyword} ${text}` : `${definition.symbol}${text}`;
    }
    if (node.kind === 'binary') {
      const definition = formulaOperations.binary[node.operation];
      if ('call' in definition) {
        return `${definition.call}(${formatOperand(node.left)}, ${formatOperand(node.right)})`;
      }
      const operator = 'symbol' in definition ? definition.symbol : definition.keyword;
      return `${formatOperand(node.left)} ${operator} ${formatOperand(node.right)}`;
    }
    if (node.kind === 'conditional') {
      return `${formatOperand(node.condition)} ? ${formatOperand(node.then)} : ${formatOperand(node.else)}`;
    }
    if (node.kind === 'range') {
      const parts = [
        formatOperand(node.selector),
        ...node.branches.flatMap(branch => [formatCutoff(branch.cutoff), formatOperand(branch.result)]),
        formatOperand(node.otherwise),
      ];
      return `${formulaOperations.range.call}(${parts.join(', ')})`;
    }
    return formatFormula(node, context);
  };
  return format(expression);
}

/** Render an expression as an operand of a surrounding structured expression. */
export function formatStructuredOperand(expression: FormulaExpression, context: FormulaContext): string {
  const text = formatStructuredFormula(expression, context);
  return isCompositeFormula(expression) ? `(${text})` : text;
}

/** Resolve an expression addressed by a stable structural path. */
export function formulaNodeAtPath(root: FormulaExpression | undefined, path: string): FormulaExpression | undefined {
  if (!root) return undefined;
  if (!path) return root;
  const segments = path.split('/');
  let current: FormulaExpression = root;
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    if (current.kind === 'unary' && segment === 'operand') { current = current.operand; continue; }
    if (current.kind === 'binary' && segment === 'left') { current = current.left; continue; }
    if (current.kind === 'binary' && segment === 'right') { current = current.right; continue; }
    if (current.kind === 'conditional' && segment === 'condition') { current = current.condition; continue; }
    if (current.kind === 'conditional' && segment === 'then') { current = current.then; continue; }
    if (current.kind === 'conditional' && segment === 'else') { current = current.else; continue; }
    if (current.kind === 'range' && segment === 'selector') { current = current.selector; continue; }
    if (current.kind === 'range' && segment === 'otherwise') { current = current.otherwise; continue; }
    if (current.kind === 'range' && segment === 'branches') {
      const branchIndex = Number(segments[index + 1]);
      const branch = current.branches[branchIndex];
      if (!branch) return undefined;
      const field = segments[index + 2];
      if (field === 'result') { current = branch.result; index += 2; continue; }
    }
    return undefined;
  }
  return current;
}

export function containsFormulaNode(root: FormulaExpression | undefined, target: FormulaExpression | undefined): boolean {
  if (!root || !target) return false;
  if (root === target) return true;
  if (root.kind === 'unary') return containsFormulaNode(root.operand, target);
  if (root.kind === 'binary') return containsFormulaNode(root.left, target) || containsFormulaNode(root.right, target);
  if (root.kind === 'conditional') {
    return containsFormulaNode(root.condition, target) || containsFormulaNode(root.then, target) || containsFormulaNode(root.else, target);
  }
  if (root.kind === 'range') {
    return containsFormulaNode(root.selector, target) || root.branches.some(branch => containsFormulaNode(branch.result, target))
      || containsFormulaNode(root.otherwise, target);
  }
  return false;
}

/** Replace one structurally focused expression without mutating the surrounding formula tree. */
export function replaceFormulaNode(
  root: FormulaExpression, target: FormulaExpression, replacement: FormulaExpression,
): FormulaExpression {
  if (root === target) return replacement;
  if (root.kind === 'unary') {
    const operand = replaceFormulaNode(root.operand, target, replacement);
    return operand === root.operand ? root : { ...root, operand };
  }
  if (root.kind === 'binary') {
    const left = replaceFormulaNode(root.left, target, replacement);
    const right = replaceFormulaNode(root.right, target, replacement);
    return left === root.left && right === root.right ? root : { ...root, left, right };
  }
  if (root.kind === 'conditional') {
    const condition = replaceFormulaNode(root.condition, target, replacement);
    const thenExpr = replaceFormulaNode(root.then, target, replacement);
    const elseExpr = replaceFormulaNode(root.else, target, replacement);
    return condition === root.condition && thenExpr === root.then && elseExpr === root.else
      ? root : { ...root, condition, then: thenExpr, else: elseExpr };
  }
  if (root.kind === 'range') {
    const selector = replaceFormulaNode(root.selector, target, replacement);
    let changed = selector !== root.selector;
    const branches = root.branches.map(branch => {
      const result = replaceFormulaNode(branch.result, target, replacement);
      if (result === branch.result) return branch;
      changed = true;
      return { ...branch, result };
    });
    const otherwise = replaceFormulaNode(root.otherwise, target, replacement);
    changed ||= otherwise !== root.otherwise;
    return changed ? { ...root, selector, branches, otherwise } : root;
  }
  return root;
}

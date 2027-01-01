import { formatFormula, formulaOperations, type FormulaContext } from '../core/formula.ts';
import type {
  FormulaBinaryOperation, FormulaColumn, FormulaCutoff,
  FormulaExpression, FormulaFixed, FormulaGlobal, FormulaUnaryOperation,
} from '../model/formula-types.ts';
import { referenceText } from './formula-reference.ts';
import { tokenizeFormula, type FormulaTokenKind } from './formula-tokens.ts';

export { tokenizeFormula } from './formula-tokens.ts';
export type { FormulaToken, FormulaTokenKind } from './formula-tokens.ts';

/** Editor-only unfinished input. Never persisted, formatted for saving, prepared or evaluated. */
export interface FormulaSlot {
  readonly kind: 'slot';
}

export interface EditorUnary {
  readonly kind: 'unary';
  readonly operation: FormulaUnaryOperation;
  readonly operand: EditorExpression;
}
export interface EditorBinary {
  readonly kind: 'binary';
  readonly operation: FormulaBinaryOperation;
  readonly left: EditorExpression;
  readonly right: EditorExpression;
}
export interface EditorConditional {
  readonly kind: 'conditional';
  readonly condition: EditorExpression;
  readonly then: EditorExpression;
  readonly else: EditorExpression;
}
export interface EditorConvert {
  readonly kind: 'convert';
  readonly amount: EditorExpression;
  readonly rate: EditorExpression;
  readonly currency: string;
}
export interface EditorRangeBranch {
  readonly cutoff: FormulaCutoff;
  readonly result: EditorExpression;
}
export interface EditorRange {
  readonly kind: 'range';
  readonly selector: EditorExpression;
  readonly branches: readonly EditorRangeBranch[];
  readonly otherwise: EditorExpression;
}

export type EditorExpression =
  | FormulaFixed
  | FormulaColumn
  | FormulaGlobal
  | FormulaSlot
  | EditorUnary
  | EditorBinary
  | EditorConditional
  | EditorConvert
  | EditorRange;

export function isSlot(node: EditorExpression): node is FormulaSlot {
  return node.kind === 'slot';
}

export function isCompositeFormula(expression: EditorExpression): boolean {
  return expression.kind === 'unary' || expression.kind === 'binary'
    || expression.kind === 'conditional' || expression.kind === 'convert' || expression.kind === 'range';
}

export function containsSlot(expression: EditorExpression): boolean {
  if (expression.kind === 'slot') return true;
  if (expression.kind === 'unary') return containsSlot(expression.operand);
  if (expression.kind === 'binary') return containsSlot(expression.left) || containsSlot(expression.right);
  if (expression.kind === 'conditional') {
    return containsSlot(expression.condition) || containsSlot(expression.then) || containsSlot(expression.else);
  }
  if (expression.kind === 'convert') return containsSlot(expression.amount) || containsSlot(expression.rate);
  if (expression.kind === 'range') {
    return containsSlot(expression.selector) || expression.branches.some(branch => containsSlot(branch.result))
      || containsSlot(expression.otherwise);
  }
  return false;
}

/** Return the complete typed tree, or undefined while editor-only slots remain. */
export function toFormulaExpression(expression: EditorExpression): FormulaExpression | undefined {
  return containsSlot(expression) ? undefined : expression as FormulaExpression;
}

/** The first unfinished input in visual order, for focus handoff and diagnostics. */
export function firstSlotPath(expression: EditorExpression, path = ''): string | undefined {
  if (expression.kind === 'slot') return path;
  if (expression.kind === 'unary') return firstSlotPath(expression.operand, childPath(path, 'operand'));
  if (expression.kind === 'binary') {
    return firstSlotPath(expression.left, childPath(path, 'left'))
      ?? firstSlotPath(expression.right, childPath(path, 'right'));
  }
  if (expression.kind === 'conditional') {
    return firstSlotPath(expression.condition, childPath(path, 'condition'))
      ?? firstSlotPath(expression.then, childPath(path, 'then'))
      ?? firstSlotPath(expression.else, childPath(path, 'else'));
  }
  if (expression.kind === 'convert') {
    return firstSlotPath(expression.amount, childPath(path, 'amount'))
      ?? firstSlotPath(expression.rate, childPath(path, 'rate'));
  }
  if (expression.kind === 'range') {
    const selector = firstSlotPath(expression.selector, childPath(path, 'selector'));
    if (selector !== undefined) return selector;
    for (let index = 0; index < expression.branches.length; index++) {
      const result = firstSlotPath(expression.branches[index].result, childPath(path, `branches/${index}/result`));
      if (result !== undefined) return result;
    }
    return firstSlotPath(expression.otherwise, childPath(path, 'otherwise'));
  }
  return undefined;
}

/** Expansion paths for every composite ancestor of a node path. */
export function ancestorPaths(path: string): string[] {
  if (!path) return [];
  const segments = path.split('/');
  const result: string[] = [];
  for (let index = 1; index < segments.length; index++) result.push(segments.slice(0, index).join('/'));
  return result;
}

/** Find the nearest existing value path, falling back to the root when an edit invalidated it. */
export function nearestExistingPath(root: EditorExpression | undefined, path: string): string | undefined {
  if (!root) return undefined;
  let current = path;
  while (current) {
    if (formulaNodeAtPath(root, current)) return current;
    const slash = current.lastIndexOf('/');
    current = slash < 0 ? '' : current.slice(0, slash);
  }
  return formulaNodeAtPath(root, '') ? '' : undefined;
}

export interface FormulaLayoutTarget {
  readonly kind: 'value' | 'operation' | 'cutoff';
  readonly path: string;
  readonly index?: number;
}
export interface FormulaLayoutSegment {
  readonly kind: FormulaTokenKind | 'slot';
  readonly text: string;
  readonly target?: FormulaLayoutTarget;
  readonly start: number;
  readonly end: number;
}
export interface FormulaLayoutRange {
  readonly start: number;
  readonly end: number;
}
export interface FormulaLayout {
  readonly text: string;
  readonly segments: readonly FormulaLayoutSegment[];
  readonly valueRanges: ReadonlyMap<string, FormulaLayoutRange>;
  readonly operationRanges: ReadonlyMap<string, FormulaLayoutRange>;
  readonly cutoffRanges: ReadonlyMap<string, FormulaLayoutRange>;
}

function childPath(base: string, segment: string | number): string {
  return base ? `${base}/${segment}` : String(segment);
}

type FormatReference = (kind: 'column' | 'global', id: string) => string;

export interface FormulaDisplayContext extends FormulaContext {
  readonly formatReference?: FormatReference;
}

export function indexFormulaReferences(columns: FormulaContext['columns'], variables: NonNullable<FormulaContext['variables']>): FormatReference {
  function index(entries: readonly { id: string; name: string }[]) {
    const namesById = new Map<string, string>();
    const nameCounts = new Map<string, number>();
    for (const { id, name } of entries) {
      namesById.set(id, namesById.has(id) ? '' : name);
      nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    }
    return { namesById, nameCounts };
  }

  const columnNames = index(columns.map(({ id, label }) => ({ id, name: label })));
  const globalNames = index(variables);
  return (kind, id) => {
    const { namesById, nameCounts } = kind === 'column' ? columnNames : globalNames;
    const name = namesById.get(id) ?? '';
    return referenceText(kind, id, name, nameCounts.get(name) !== 1);
  };
}

function formatDisplayValue(node: FormulaFixed | FormulaColumn | FormulaGlobal, context: FormulaDisplayContext): string {
  if (context.formatReference) {
    if (node.kind === 'column') return context.formatReference('column', node.column);
    if (node.kind === 'global') return context.formatReference('global', node.variable);
  }
  return formatFormula(node, context);
}

/**
 * Build path-aware display tokens and exact character ranges in one tree pass.
 * Identity comes from the structural path, never from matching displayed labels.
 */
export function buildFormulaLayout(expression: EditorExpression, context: FormulaDisplayContext): FormulaLayout {
  const segments: FormulaLayoutSegment[] = [];
  const valueRanges = new Map<string, FormulaLayoutRange>();
  const operationRanges = new Map<string, FormulaLayoutRange>();
  const cutoffRanges = new Map<string, FormulaLayoutRange>();
  let length = 0;

  const append = (text: string, kind: FormulaLayoutSegment['kind'], target?: FormulaLayoutTarget) => {
    if (!text) return;
    const start = length;
    length += text.length;
    segments.push({ kind, text, target, start, end: length });
  };
  const appendLeaf = (node: FormulaFixed | FormulaColumn | FormulaGlobal, path: string) => {
    const formatted = formatDisplayValue(node, context);
    const start = length;
    for (const token of tokenizeFormula(formatted)) {
      append(token.text, token.kind, { kind: 'value', path });
    }
    valueRanges.set(path, { start, end: length });
  };
  const appendCutoff = (cutoff: FormulaCutoff, rangePath: string, index: number) => {
    const formatted = formatDisplayValue(cutoff, context);
    const start = length;
    const target: FormulaLayoutTarget = { kind: 'cutoff', path: rangePath, index };
    for (const token of tokenizeFormula(formatted)) append(token.text, token.kind, target);
    cutoffRanges.set(`${rangePath}#${index}`, { start, end: length });
  };
  const appendOperation = (text: string, nodePath: string) => {
    const operationPath = childPath(nodePath, 'operator');
    const start = length;
    append(text, 'operation', { kind: 'operation', path: operationPath });
    operationRanges.set(operationPath, { start, end: length });
  };

  function emitOperand(node: EditorExpression, path: string) {
    if (isCompositeFormula(node)) {
      const start = length;
      append('(', 'group', { kind: 'value', path });
      emitNode(node, path);
      append(')', 'group', { kind: 'value', path });
      valueRanges.set(path, { start, end: length });
    } else {
      emitNode(node, path);
    }
  }

  function emitNode(node: EditorExpression, path: string) {
    if (node.kind === 'slot') {
      const start = length;
      append('…', 'slot', { kind: 'value', path });
      valueRanges.set(path, { start, end: length });
      return;
    }
    if (node.kind === 'unary') {
      const start = length;
      const definition = formulaOperations.unary[node.operation];
      if ('call' in definition) {
        append(definition.call, 'operation', { kind: 'value', path });
        append('(', 'group', { kind: 'value', path });
        emitOperand(node.operand, childPath(path, 'operand'));
        append(')', 'group', { kind: 'value', path });
      } else {
        const operator = 'keyword' in definition ? definition.keyword : definition.symbol;
        append(operator, 'operation', { kind: 'operation', path: childPath(path, 'operator') });
        operationRanges.set(childPath(path, 'operator'), { start, end: length });
        if ('keyword' in definition) append(' ', 'plain');
        emitOperand(node.operand, childPath(path, 'operand'));
      }
      valueRanges.set(path, { start, end: length });
      return;
    }
    if (node.kind === 'binary') {
      const start = length;
      const definition = formulaOperations.binary[node.operation];
      if ('call' in definition) {
        append(definition.call, 'operation', { kind: 'value', path });
        append('(', 'group', { kind: 'value', path });
        emitOperand(node.left, childPath(path, 'left'));
        append(', ', 'plain', { kind: 'value', path });
        emitOperand(node.right, childPath(path, 'right'));
        append(')', 'group', { kind: 'value', path });
      } else {
        emitOperand(node.left, childPath(path, 'left'));
        append(' ', 'plain');
        const operator = 'symbol' in definition ? definition.symbol : definition.keyword;
        appendOperation(operator, path);
        append(' ', 'plain');
        emitOperand(node.right, childPath(path, 'right'));
      }
      valueRanges.set(path, { start, end: length });
      return;
    }
    if (node.kind === 'conditional') {
      const start = length;
      emitOperand(node.condition, childPath(path, 'condition'));
      append(' ', 'plain');
      append('?', 'operation', { kind: 'value', path });
      append(' ', 'plain');
      emitOperand(node.then, childPath(path, 'then'));
      append(' ', 'plain');
      append(':', 'operation', { kind: 'value', path });
      append(' ', 'plain');
      emitOperand(node.else, childPath(path, 'else'));
      valueRanges.set(path, { start, end: length });
      return;
    }
    if (node.kind === 'convert') {
      const start = length;
      append('CONVERT', 'operation', { kind: 'value', path });
      append('(', 'group', { kind: 'value', path });
      emitOperand(node.amount, childPath(path, 'amount'));
      append(', ', 'plain', { kind: 'value', path });
      emitOperand(node.rate, childPath(path, 'rate'));
      append(', ', 'plain', { kind: 'value', path });
      append(JSON.stringify(node.currency), 'literal', { kind: 'value', path });
      append(')', 'group', { kind: 'value', path });
      valueRanges.set(path, { start, end: length });
      return;
    }
    if (node.kind === 'range') {
      const start = length;
      append(formulaOperations.range.call, 'operation', { kind: 'value', path });
      append('(', 'group', { kind: 'value', path });
      emitOperand(node.selector, childPath(path, 'selector'));
      node.branches.forEach((branch, index) => {
        append(', ', 'plain', { kind: 'value', path });
        appendCutoff(branch.cutoff, path, index);
        append(', ', 'plain', { kind: 'value', path });
        emitOperand(branch.result, childPath(path, `branches/${index}/result`));
      });
      append(', ', 'plain', { kind: 'value', path });
      emitOperand(node.otherwise, childPath(path, 'otherwise'));
      append(')', 'group', { kind: 'value', path });
      valueRanges.set(path, { start, end: length });
      return;
    }
    appendLeaf(node, path);
  }

  emitNode(expression, '');
  return { text: segments.map(segment => segment.text).join(''), segments, valueRanges, operationRanges, cutoffRanges };
}

/** Render a formula for the structured view without dropping grouping. */
export function formatStructuredFormula(expression: EditorExpression, context: FormulaDisplayContext): string {
  const formatCutoff = (cutoff: FormulaCutoff): string => formatDisplayValue(cutoff, context);
  const formatOperand = (node: EditorExpression): string => {
    const text = format(node);
    return isCompositeFormula(node) ? `(${text})` : text;
  };
  const format = (node: EditorExpression): string => {
    if (node.kind === 'slot') return '…';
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
    if (node.kind === 'convert') {
      return `CONVERT(${formatOperand(node.amount)}, ${formatOperand(node.rate)}, ${JSON.stringify(node.currency)})`;
    }
    if (node.kind === 'range') {
      const parts = [
        formatOperand(node.selector),
        ...node.branches.flatMap(branch => [formatCutoff(branch.cutoff), formatOperand(branch.result)]),
        formatOperand(node.otherwise),
      ];
      return `${formulaOperations.range.call}(${parts.join(', ')})`;
    }
    return formatDisplayValue(node, context);
  };
  return format(expression);
}

/** Render an expression as an operand of a surrounding structured expression. */
export function formatStructuredOperand(expression: EditorExpression, context: FormulaDisplayContext): string {
  const text = formatStructuredFormula(expression, context);
  return isCompositeFormula(expression) ? `(${text})` : text;
}

/** Resolve an expression addressed by a stable structural path. */
export function formulaNodeAtPath(root: EditorExpression | undefined, path: string): EditorExpression | undefined {
  if (!root) return undefined;
  if (!path) return root;
  const segments = path.split('/');
  let current: EditorExpression = root;
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    if (current.kind === 'unary' && segment === 'operand') { current = current.operand; continue; }
    if (current.kind === 'binary' && segment === 'left') { current = current.left; continue; }
    if (current.kind === 'binary' && segment === 'right') { current = current.right; continue; }
    if (current.kind === 'conditional' && segment === 'condition') { current = current.condition; continue; }
    if (current.kind === 'conditional' && segment === 'then') { current = current.then; continue; }
    if (current.kind === 'conditional' && segment === 'else') { current = current.else; continue; }
    if (current.kind === 'convert' && segment === 'amount') { current = current.amount; continue; }
    if (current.kind === 'convert' && segment === 'rate') { current = current.rate; continue; }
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

export function containsFormulaNode(root: EditorExpression | undefined, target: EditorExpression | undefined): boolean {
  if (!root || !target) return false;
  if (root === target) return true;
  if (root.kind === 'slot') return false;
  if (root.kind === 'unary') return containsFormulaNode(root.operand, target);
  if (root.kind === 'binary') return containsFormulaNode(root.left, target) || containsFormulaNode(root.right, target);
  if (root.kind === 'conditional') {
    return containsFormulaNode(root.condition, target) || containsFormulaNode(root.then, target) || containsFormulaNode(root.else, target);
  }
  if (root.kind === 'convert') return containsFormulaNode(root.amount, target) || containsFormulaNode(root.rate, target);
  if (root.kind === 'range') {
    return containsFormulaNode(root.selector, target) || root.branches.some(branch => containsFormulaNode(branch.result, target))
      || containsFormulaNode(root.otherwise, target);
  }
  return false;
}

/** Replace one structurally focused expression without mutating the surrounding formula tree. */
export function replaceFormulaNode(
  root: EditorExpression, target: EditorExpression, replacement: EditorExpression,
): EditorExpression {
  if (root === target) return replacement;
  if (root.kind === 'slot') return root;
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
  if (root.kind === 'convert') {
    const amount = replaceFormulaNode(root.amount, target, replacement);
    const rate = replaceFormulaNode(root.rate, target, replacement);
    return amount === root.amount && rate === root.rate ? root : { ...root, amount, rate };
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

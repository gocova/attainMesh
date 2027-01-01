import {
  formatFormula, prepareFormula, type FormulaBinaryOperation, type FormulaContext, type FormulaDiagnostic,
  type FormulaExpression, type FormulaType, type FormulaUnaryOperation,
} from '../core/formula.ts';
import { calculationUnit, type CalculationOperation } from '../core/units.ts';

export type ArithmeticExpectation = {
  readonly operation: CalculationOperation;
  readonly sibling: string;
  readonly side: 'left' | 'right';
};
export type Expectation = FormulaType | ArithmeticExpectation | 'numeric' | 'money' | 'boolean' | 'any' | undefined;

export function describeType(type: FormulaType): string {
  return type.type === 'money' ? `money (${type.currency})` : type.type;
}

export function matchesArithmetic(type: FormulaType, expectation: ArithmeticExpectation): boolean {
  if (type.type !== 'ratio' && type.type !== 'money') return false;
  const unit = type.type === 'money' ? type.currency : 'ratio';
  return !!(expectation.side === 'left'
    ? calculationUnit(expectation.operation, unit, expectation.sibling)
    : calculationUnit(expectation.operation, expectation.sibling, unit));
}

/** Return whether a ratio and a money value match this arithmetic slot. */
function arithmeticKinds(expectation: ArithmeticExpectation): { readonly ratio: boolean; readonly money: boolean } {
  // A ratio sibling accepts every money currency for arithmetic and none for MIN/MAX;
  // probing USD is therefore representative for that case.
  const money = expectation.sibling === 'ratio' ? 'USD' : expectation.sibling;
  return {
    ratio: matchesArithmetic({ type: 'ratio' }, expectation),
    money: matchesArithmetic({ type: 'money', currency: money }, expectation),
  };
}

/** Short description of what this slot accepts, for guidance and placeholders. */
export function allowedValueText(expectation: Expectation): string {
  if (!expectation || expectation === 'any') return 'any value';
  if (expectation === 'numeric') return 'a number or money value';
  if (expectation === 'money') return 'a money value';
  if (expectation === 'boolean') return 'a Boolean value';
  if ('type' in expectation) {
    if (expectation.type === 'money') return `money (${expectation.currency})`;
    return expectation.type;
  }
  const { ratio, money } = arithmeticKinds(expectation);
  if (ratio && money) {
    return expectation.sibling === 'ratio' ? 'a number or money in any currency' : `a number or money (${expectation.sibling})`;
  }
  if (money) return `money (${expectation.sibling})`;
  if (ratio) return 'a number';
  return 'a compatible value';
}

/** The smallest useful instruction for a focused or empty token slot. */
export function focusGuidance(expectation: Expectation): string {
  if (!expectation || expectation === 'any') return 'Pick a column, global, or literal value.';
  if (expectation === 'boolean') return 'Pick a Boolean column or enter TRUE or FALSE.';
  if (expectation === 'numeric') return 'Pick a number or money column, or enter a number.';
  if (expectation === 'money') return 'Pick a money column, or enter MONEY(amount, "CODE").';
  if ('type' in expectation) {
    if (expectation.type === 'money') return `Pick a money (${expectation.currency}) column or enter a number.`;
    if (expectation.type === 'ratio') return 'Pick a ratio column or enter a number.';
    if (expectation.type === 'boolean') return 'Pick a Boolean column or enter TRUE or FALSE.';
    return 'Pick a text column or enter quoted text.';
  }
  const { ratio, money } = arithmeticKinds(expectation);
  if (ratio && money) {
    return expectation.sibling === 'ratio'
      ? 'Pick a ratio or money column, or enter a number.'
      : `Pick a ratio or money (${expectation.sibling}) column, or enter a number.`;
  }
  if (money) return `Pick a money (${expectation.sibling}) column.`;
  if (ratio) return 'Pick a ratio column or enter a number.';
  return 'Pick a compatible value for this operation.';
}

export function columnPlaceholder(expectation: Expectation): string {
  if (!expectation || expectation === 'any') return 'Choose a column';
  if (expectation === 'boolean') return 'Pick a Boolean column';
  if (expectation === 'numeric') return 'Pick a number or money column';
  if (expectation === 'money') return 'Pick a money column';
  if ('type' in expectation) {
    if (expectation.type === 'money') return `Pick a money (${expectation.currency}) column`;
    if (expectation.type === 'ratio') return 'Pick a ratio column';
    if (expectation.type === 'boolean') return 'Pick a Boolean column';
    return 'Pick a text column';
  }
  const { ratio, money } = arithmeticKinds(expectation);
  if (ratio && money) return expectation.sibling === 'ratio'
    ? 'Pick a ratio or money column'
    : `Pick a ratio or money (${expectation.sibling}) column`;
  if (money) return `Pick a money (${expectation.sibling}) column`;
  if (ratio) return 'Pick a ratio column';
  return 'Pick a compatible column';
}

export function requirementText(expectation: Expectation): string {
  if (!expectation || expectation === 'any') return '';
  if (expectation === 'numeric') return 'requires a numeric result';
  if (expectation === 'money') return 'requires a money result';
  if (expectation === 'boolean') return 'requires a Boolean result';
  if ('type' in expectation) {
    if (expectation.type === 'money') return `requires a money (${expectation.currency}) result`;
    return `requires a ${expectation.type} result`;
  }
  return 'requires a compatible numeric result';
}

export type FormulaOperationName = FormulaBinaryOperation | FormulaUnaryOperation | 'convert';

const operationExamples: Readonly<Record<FormulaOperationName, string>> = {
  negate: '-[Revenue]',
  abs: 'ABS([Revenue])',
  square: 'SQUARE([Units])',
  sqrt: 'SQRT([Units])',
  not: 'NOT [Flag]',
  add: '[Revenue] + [Cost]',
  subtract: '[Revenue] - [Cost]',
  multiply: '[Revenue] * 2',
  divide: '[Revenue] / [Units]',
  min: 'MIN([Revenue], [Cost])',
  max: 'MAX([Revenue], [Cost])',
  power: 'POW([Units], 2)',
  root: 'ROOT([Units], 2)',
  convert: 'CONVERT([Revenue], 0.92, "EUR")',
  gt: '[Score] > 0.5',
  lt: '[Score] < 0.5',
  gte: '[Score] >= 0.5',
  lte: '[Score] <= 0.5',
  eq: '[Approved] == TRUE',
  ne: '[Approved] <> FALSE',
  and: '[Approved] AND [Flag]',
  or: '[Approved] OR [Flag]',
};

export function operationExample(operation: FormulaOperationName): string {
  return operationExamples[operation];
}

export interface DiagnosticGuidance {
  readonly expression?: FormulaExpression;
  readonly root?: FormulaExpression;
  readonly context: FormulaContext;
  readonly expectation?: Expectation;
  readonly text?: string;
}

function containsExpression(root: FormulaExpression, target: FormulaExpression): boolean {
  if (root === target) return true;
  if (root.kind === 'unary') return containsExpression(root.operand, target);
  if (root.kind === 'binary') return containsExpression(root.left, target) || containsExpression(root.right, target);
  if (root.kind === 'conditional') {
    return containsExpression(root.condition, target) || containsExpression(root.then, target)
      || containsExpression(root.else, target);
  }
  if (root.kind === 'convert') return containsExpression(root.amount, target) || containsExpression(root.rate, target);
  if (root.kind === 'range') {
    return containsExpression(root.selector, target)
      || root.branches.some(branch => containsExpression(branch.result, target)
        || containsExpression(branch.cutoff as FormulaExpression, target))
      || containsExpression(root.otherwise, target);
  }
  return false;
}

function parentOf(root: FormulaExpression | undefined, target: FormulaExpression | undefined): FormulaExpression | undefined {
  if (!root || !target || root === target) return undefined;
  const children: FormulaExpression[] = [];
  if (root.kind === 'unary') children.push(root.operand);
  else if (root.kind === 'binary') children.push(root.left, root.right);
  else if (root.kind === 'conditional') children.push(root.condition, root.then, root.else);
  else if (root.kind === 'convert') children.push(root.amount, root.rate);
  else if (root.kind === 'range') {
    children.push(root.selector);
    for (const branch of root.branches) children.push(branch.cutoff as FormulaExpression, branch.result);
    children.push(root.otherwise);
  }
  for (const child of children) {
    if (child === target) return root;
    if (containsExpression(child, target)) return parentOf(child, target);
  }
  return undefined;
}

function inferType(expression: FormulaExpression, context: FormulaContext): FormulaType | undefined {
  const prepared = prepareFormula(expression, context);
  return prepared.ok ? prepared.prepared.type : undefined;
}

function safeFormat(expression: FormulaExpression, context: FormulaContext): string {
  return formatFormula(expression, context);
}

function correctionFor(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('incompatible units or currencies')) return 'Use operands with compatible units or currencies for this operation.';
  if (lower.includes('convert amount must be money')) return 'Choose a money amount for CONVERT.';
  if (lower.includes('convert rate must be a ratio')) return 'Choose a ratio rate for CONVERT.';
  if (lower.includes('convert requires a quoted') || lower.includes('convert target currency')) {
    return 'Enter a three-letter uppercase target currency, for example "EUR".';
  }
  if (lower.includes('comparison operands must have the same')) return 'Use operands with the same unit or currency.';
  if (lower.includes('same unit or currency')) return 'Use operands with the same unit or currency.';
  if (lower.includes('equality operands must have matching')) return 'Use values of the same type and currency.';
  if (lower.includes('requires numeric operands') || lower.includes('requires a numeric operand')
    || lower.includes('comparisons require numeric operands')) return 'Use a numeric or money value.';
  if (lower.includes('requires ratio operands') || lower.includes('requires a ratio operand')) return 'Use a ratio value or number.';
  if (lower.includes('requires boolean operands') || lower.includes('requires a boolean operand')) {
    return 'Use a Boolean column, comparison, or TRUE/FALSE.';
  }
  if (lower.includes('conditional conditions must be boolean')) return 'Use a Boolean column or comparison as the condition.';
  if (lower.includes('conditional results must share')) return 'Make the Then and Else results the same type and currency.';
  if (lower.includes('range selector must be numeric')) return 'Use a ratio or money selector.';
  if (lower.includes('range cutoff globals must be numeric')) return 'Choose a number or percentage project global.';
  if (lower.includes('range cutoffs must match')) return 'Choose a cutoff with the same unit or currency as the selector.';
  if (lower.includes('range cutoffs must be finite')) return 'Enter a finite number for the cutoff.';
  if (lower.includes('range cutoffs must be distinct')) return 'Use a different value for each cutoff.';
  if (lower.includes('range cutoffs must be strictly increasing')) return 'Make each cutoff greater than the previous one.';
  if (lower.includes('range results must share')) return 'Make every Return and Otherwise result the same type and currency.';
  if (lower.includes('must have a finite numeric value')) return 'Set a finite number in Project variables.';
  if (lower.includes('must be boolean')) return 'Set TRUE or FALSE in Project variables.';
  if (lower.includes('must be text')) return 'Set a text value in Project variables.';
  if (lower.includes('positive integer degree')) return 'Enter a positive whole number for the degree.';
  if (lower.includes('unknown column')) return 'Choose an existing column from the input table.';
  if (lower.includes('unknown global')) return 'Add it in Project variables or choose an existing global.';
  if (lower.includes('unknown function')) return 'Use a supported function such as IF, RANGE, MONEY, MIN, MAX, POW, ROOT, ABS, SQUARE, or SQRT.';
  if (lower.includes('ambiguous')) return 'Use COLUMN_ID("...") or GLOBAL_ID("...") to identify the value explicitly.';
  if (lower.includes('unterminated column reference')) return 'Close the column name with ].';
  if (lower.includes('unterminated global reference')) return 'Close the global name with }.';
  if (lower.includes('unterminated string literal')) return 'Close the text with a double quote.';
  if (lower.includes('incomplete escape')) return 'Finish the escape or use a double backslash for a literal backslash.';
  if (lower.includes('formula text exceeds')) return 'Shorten the formula or rename long references.';
  if (lower.includes('must produce a ratio or money result')) {
    return 'Return a ratio or money expression, or wrap the Boolean result in a conditional with numeric branches.';
  }
  if (lower.includes('incompatible with the slot')) {
    return 'Choose a value that matches the type and currency this slot expects.';
  }
  if (lower.includes('unexpected token') || lower.includes('expected an expression')
    || lower.includes('unexpected character') || lower.includes('enter a formula')) {
    return 'Check brackets, quotes, commas, and operators.';
  }
  return '';
}

/**
 * Add offending value/type context and a concrete correction to an existing core
 * diagnostic while retaining its character span.
 */
export function formatFormulaDiagnostic(diagnostic: FormulaDiagnostic, guidance: DiagnosticGuidance): string {
  const { context } = guidance;
  const details: string[] = [];
  const offender = guidance.expression;
  const offenderType = offender ? inferType(offender, context) : undefined;
  const parent = offender ? parentOf(guidance.root ?? offender, offender) : undefined;
  const lower = diagnostic.message.toLowerCase();
  const textSpan = diagnostic.span && guidance.text
    ? guidance.text.slice(diagnostic.span.start, Math.max(diagnostic.span.end, diagnostic.span.start + 1)) : undefined;

  if (lower.includes('incompatible units or currencies') || lower.includes('comparison operands must have the same')
    || lower.includes('equality operands must have matching')) {
    const binary = parent?.kind === 'binary' ? parent : offender?.kind === 'binary' ? offender : undefined;
    if (binary) {
      const leftType = inferType(binary.left, context);
      const rightType = inferType(binary.right, context);
      details.push(`${safeFormat(binary.left, context)} is ${leftType ? describeType(leftType) : 'unknown'} and ${safeFormat(binary.right, context)} is ${rightType ? describeType(rightType) : 'unknown'}.`);
    } else if (offender) {
      details.push(`${safeFormat(offender, context)} is ${offenderType ? describeType(offenderType) : 'unknown'}.`);
    }
  } else if (lower.includes('conditional results must share') && parent?.kind === 'conditional') {
    const thenType = inferType(parent.then, context);
    const elseType = inferType(parent.else, context);
    details.push(`Then is ${thenType ? describeType(thenType) : 'unknown'} and Else is ${elseType ? describeType(elseType) : 'unknown'}.`);
  } else if (offender) {
    details.push(`${safeFormat(offender, context)}${offenderType ? ` is ${describeType(offenderType)}` : ''}.`);
  } else if (textSpan) {
    details.push(`Offending text: ${textSpan}.`);
  }

  if (offenderType && guidance.expectation && lower.includes('incompatible with the slot')) {
    details.push(`This slot expects ${allowedValueText(guidance.expectation)}.`);
  }
  const correction = correctionFor(diagnostic.message);
  if (correction) details.push(correction);
  if (diagnostic.span) {
    const start = diagnostic.span.start + 1;
    const end = Math.max(start, diagnostic.span.end);
    details.push(`(characters ${start}–${end})`);
  }
  return [diagnostic.message, ...details].filter(Boolean).join(' ');
}

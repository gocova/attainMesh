import type { Calculation, Cell, Column, ColumnId, ProjectVariable, VariableId } from '../model/project.ts';
import type {
  FormulaBinary, FormulaBinaryOperation, FormulaColumn, FormulaConditional, FormulaConvert, FormulaCutoff, FormulaExpression,
  FormulaFixed, FormulaFixedBoolean, FormulaFixedMoney, FormulaFixedRatio, FormulaFixedText, FormulaGlobal, FormulaPayload,
  FormulaRange, FormulaRangeBranch, FormulaType, FormulaUnary, FormulaUnaryOperation,
} from '../model/formula-types.ts';
import { calculationUnit } from './units.ts';
export type {
  FormulaBinary, FormulaBinaryOperation, FormulaColumn, FormulaConditional, FormulaConvert, FormulaCutoff, FormulaExpression,
  FormulaFixed, FormulaFixedBoolean, FormulaFixedMoney, FormulaFixedRatio, FormulaFixedText, FormulaGlobal, FormulaPayload,
  FormulaRange, FormulaRangeBranch, FormulaType, FormulaUnary, FormulaUnaryOperation,
} from '../model/formula-types.ts';

export const formulaVersion = 1 as const;
export type FormulaVersion = typeof formulaVersion;

export const formulaLimits = Object.freeze({
  textLength: 4096,
  depth: 32,
  nodes: 256,
  rangeBranches: 32,
} as const);

export interface SourceSpan { readonly start: number; readonly end: number }



/** Shared operation definitions and input restrictions for the parser, formatter, and future editors. */
export const formulaOperations = Object.freeze({
  unary: Object.freeze({
    negate: Object.freeze({ symbol: '-', label: 'Negate', accepts: ['ratio', 'money'] as const }),
    abs: Object.freeze({ call: 'ABS', label: 'Absolute value', accepts: ['ratio', 'money'] as const }),
    square: Object.freeze({ call: 'SQUARE', label: 'Square', accepts: ['ratio'] as const }),
    sqrt: Object.freeze({ call: 'SQRT', label: 'Square root', accepts: ['ratio'] as const }),
    not: Object.freeze({ keyword: 'NOT', label: 'Not', accepts: ['boolean'] as const }),
  }),
  binary: Object.freeze({
    add: Object.freeze({ precedence: 6, symbol: '+', label: 'Add', associativity: 'left' }),
    subtract: Object.freeze({ precedence: 6, symbol: '-', label: 'Subtract', associativity: 'left' }),
    multiply: Object.freeze({ precedence: 7, symbol: '*', label: 'Multiply', associativity: 'left' }),
    divide: Object.freeze({ precedence: 7, symbol: '/', label: 'Divide', associativity: 'left' }),
    min: Object.freeze({ call: 'MIN', label: 'Minimum' }),
    max: Object.freeze({ call: 'MAX', label: 'Maximum' }),
    power: Object.freeze({ call: 'POW', label: 'Power', accepts: ['ratio', 'ratio'] as const }),
    root: Object.freeze({ call: 'ROOT', label: 'Root', accepts: ['ratio', 'ratio'] as const, degree: 'positive-integer' }),
    gt: Object.freeze({ precedence: 5, symbol: '>', label: 'Greater than' }),
    lt: Object.freeze({ precedence: 5, symbol: '<', label: 'Less than' }),
    gte: Object.freeze({ precedence: 5, symbol: '>=', label: 'Greater than or equal' }),
    lte: Object.freeze({ precedence: 5, symbol: '<=', label: 'Less than or equal' }),
    eq: Object.freeze({ precedence: 4, symbol: '==', label: 'Equal' }),
    ne: Object.freeze({ precedence: 4, symbol: '<>', aliases: ['!='] as const, label: 'Not equal' }),
    and: Object.freeze({ precedence: 3, keyword: 'AND', label: 'And', associativity: 'left' }),
    or: Object.freeze({ precedence: 2, keyword: 'OR', label: 'Or', associativity: 'left' }),
  }),
  conditional: Object.freeze({ ternary: '? :', call: 'IF', condition: 'boolean' }),
  range: Object.freeze({ call: 'RANGE', cutoffKinds: ['fixed', 'global'] as const, minArguments: 4 }),
} as const);

type UnaryDefinition = typeof formulaOperations.unary[FormulaUnaryOperation];
type BinaryDefinition = typeof formulaOperations.binary[FormulaBinaryOperation];
type InfixDefinition = Extract<BinaryDefinition, { precedence: number }>;
const unaryDefinitions = Object.entries(formulaOperations.unary) as [FormulaUnaryOperation, UnaryDefinition][];
const binaryDefinitions = Object.entries(formulaOperations.binary) as [FormulaBinaryOperation, BinaryDefinition][];
const unaryCalls = new Map<string, FormulaUnaryOperation>();
const binaryCalls = new Map<string, FormulaBinaryOperation>();
const infixOperators = new Map<string, FormulaBinaryOperation>();
for (const [operation, definition] of unaryDefinitions) {
  if ('call' in definition) unaryCalls.set(definition.call, operation);
}
function infixSpelling(definition: InfixDefinition): string {
  return 'symbol' in definition ? definition.symbol : definition.keyword;
}
for (const [operation, definition] of binaryDefinitions) {
  if ('call' in definition) binaryCalls.set(definition.call, operation);
  else {
    infixOperators.set(infixSpelling(definition), operation);
    if ('aliases' in definition) {
      for (const alias of definition.aliases) infixOperators.set(alias, operation);
    }
  }
}
function isComparison(operation: FormulaBinaryOperation): boolean {
  const definition = formulaOperations.binary[operation];
  return 'precedence' in definition && (definition.precedence === 4 || definition.precedence === 5);
}

export const formulaInputRestrictions = Object.freeze({
  condition: ['boolean'] as const,
  rangeSelector: ['ratio', 'money'] as const,
  rangeCutoff: ['fixed-number', 'global'] as const,
  rootDegree: 'positive-integer',
  worldVaryingColumns: 'world-context',
  columnReference: ['[name]', 'COLUMN_ID("id")'] as const,
  globalReference: ['{name}', 'GLOBAL_ID("id")'] as const,
} as const);

export type FormulaDiagnosticCode =
  | 'formula-syntax'
  | 'formula-unknown-function'
  | 'formula-unknown-name'
  | 'formula-ambiguous-name'
  | 'formula-arity'
  | 'formula-invalid-cutoff'
  | 'formula-cutoff-order'
  | 'formula-duplicate-cutoff'
  | 'formula-type'
  | 'formula-degree'
  | 'formula-limit'
  | 'formula-payload'
  | 'formula-world-input'
  | 'formula-invalid-context';
export interface FormulaDiagnostic {
  readonly severity: 'error';
  readonly code: FormulaDiagnosticCode;
  readonly message: string;
  readonly span?: SourceSpan;
}

export type FormulaWarningCode = 'division-by-zero' | 'numeric-domain' | 'non-finite';
export interface FormulaWarning {
  readonly code: FormulaWarningCode;
  readonly count: number;
  readonly columnId?: ColumnId;
}
export interface FormulaWarningCollector {
  /** Omit the row ID when each row is evaluated once. Supply it to deduplicate repeated evaluations. */
  warn(code: FormulaWarningCode, row?: string | number): void;
  warnings(): readonly FormulaWarning[];
}

const warningOrder: readonly FormulaWarningCode[] = ['division-by-zero', 'numeric-domain', 'non-finite'];
export function createFormulaWarningCollector(outputColumn?: ColumnId): FormulaWarningCollector & {
  readonly warnedRows: ReadonlyMap<FormulaWarningCode, ReadonlySet<string | number>>;
} {
  const counts = new Map<FormulaWarningCode, number>();
  const rows = new Map<FormulaWarningCode, Set<string | number>>();
  return {
    warnedRows: rows,
    warn(code, row) {
      if (row === undefined) {
        counts.set(code, (counts.get(code) ?? 0) + 1);
        return;
      }
      let entries = rows.get(code);
      if (!entries) rows.set(code, entries = new Set());
      entries.add(row);
    },
    warnings() {
      return warningOrder.flatMap(code => {
        const count = (counts.get(code) ?? 0) + (rows.get(code)?.size ?? 0);
        if (count === 0) return [];
        return [{ code, count, ...(outputColumn !== undefined ? { columnId: outputColumn } : {}) }];
      });
    },
  };
}

export interface FormulaContext {
  readonly columns: readonly Column[];
  readonly variables?: readonly ProjectVariable[];
}
export type FormulaColumnReader = (columnId: ColumnId) => Cell | undefined;
export function formulaRowReader(cells: Readonly<Partial<Record<ColumnId, Cell>>>): FormulaColumnReader {
  return columnId => cells[columnId];
}
export interface FormulaEvaluationOptions {
  readonly warnings?: FormulaWarningCollector;
  readonly row?: string | number;
}

// Raw/spanned parse representation: names remain display text until binding.
export interface RawFormulaFixedRatio extends FormulaFixedRatio { readonly span: SourceSpan }
export interface RawFormulaFixedMoney extends FormulaFixedMoney { readonly span: SourceSpan }
export interface RawFormulaFixedBoolean extends FormulaFixedBoolean { readonly span: SourceSpan }
export interface RawFormulaFixedText extends FormulaFixedText { readonly span: SourceSpan }
export type RawFormulaFixed = RawFormulaFixedRatio | RawFormulaFixedMoney | RawFormulaFixedBoolean | RawFormulaFixedText;
export interface RawFormulaColumn { readonly kind: 'column'; readonly mode: 'name' | 'id'; readonly value: string; readonly span: SourceSpan }
export interface RawFormulaGlobal { readonly kind: 'global'; readonly mode: 'name' | 'id'; readonly value: string; readonly span: SourceSpan }
export type RawFormulaCutoff = RawFormulaFixedRatio | RawFormulaFixedMoney | RawFormulaGlobal;
export interface RawFormulaUnary { readonly kind: 'unary'; readonly operation: FormulaUnaryOperation; readonly operand: RawFormulaExpression; readonly span: SourceSpan }
export interface RawFormulaBinary {
  readonly kind: 'binary';
  readonly operation: FormulaBinaryOperation;
  readonly left: RawFormulaExpression;
  readonly right: RawFormulaExpression;
  readonly span: SourceSpan;
}
export interface RawFormulaConditional {
  readonly kind: 'conditional';
  readonly condition: RawFormulaExpression;
  readonly then: RawFormulaExpression;
  readonly else: RawFormulaExpression;
  readonly span: SourceSpan;
}
export interface RawFormulaConvert {
  readonly kind: 'convert';
  readonly amount: RawFormulaExpression;
  readonly rate: RawFormulaExpression;
  readonly currency: string;
  readonly span: SourceSpan;
}
export interface RawFormulaRangeBranch { readonly cutoff: RawFormulaCutoff; readonly result: RawFormulaExpression }
export interface RawFormulaRange {
  readonly kind: 'range';
  readonly selector: RawFormulaExpression;
  readonly branches: readonly RawFormulaRangeBranch[];
  readonly otherwise: RawFormulaExpression;
  readonly span: SourceSpan;
}
export type RawFormulaExpression =
  | RawFormulaFixed | RawFormulaColumn | RawFormulaGlobal | RawFormulaUnary | RawFormulaBinary
  | RawFormulaConditional | RawFormulaConvert | RawFormulaRange;

export type FormulaParseResult =
  | { readonly ok: true; readonly raw: RawFormulaExpression }
  | { readonly ok: false; readonly diagnostics: readonly FormulaDiagnostic[] };

class FormulaParseFailure extends Error {
  readonly diagnostic: FormulaDiagnostic;
  constructor(diagnostic: FormulaDiagnostic) {
    super(diagnostic.message);
    this.diagnostic = diagnostic;
  }
}
function parseFailure(code: FormulaDiagnosticCode, message: string, span: SourceSpan): never {
  throw new FormulaParseFailure({ severity: 'error', code, message, span });
}

type Token =
  | { readonly kind: 'number'; readonly value: number; readonly percent: boolean; readonly text: string; readonly span: SourceSpan }
  | { readonly kind: 'string'; readonly value: string; readonly text: string; readonly span: SourceSpan }
  | { readonly kind: 'identifier'; readonly text: string; readonly span: SourceSpan }
  | { readonly kind: 'column'; readonly value: string; readonly text: string; readonly span: SourceSpan }
  | { readonly kind: 'global'; readonly value: string; readonly text: string; readonly span: SourceSpan }
  | { readonly kind: 'punct'; readonly value: string; readonly text: string; readonly span: SourceSpan }
  | { readonly kind: 'eof'; readonly text: ''; readonly span: SourceSpan };

const numberPattern = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?%?/;
const identifierPattern = /^[A-Za-z_][A-Za-z0-9_]*/;
const punctuation = ['>=', '<=', '==', '<>', '!=', '(', ')', ',', '?', ':', '+', '-', '*', '/', '>', '<'] as const;

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (/\s/.test(char)) { index++; continue; }
    const start = index;
    if (char === '[' || char === '{') {
      const opening = char;
      const closing = char === '[' ? ']' : '}';
      let cursor = index + 1;
      let value = '';
      let closed = false;
      while (cursor < text.length) {
        const current = text[cursor];
        if (current === '\\') {
          if (cursor + 1 >= text.length) parseFailure('formula-syntax', 'Incomplete escape in reference name.', { start: cursor, end: text.length });
          const escaped = text[cursor + 1];
          const allowed = opening === '[' ? ['\\', '[', ']'] : ['\\', '{', '}'];
          if (!allowed.includes(escaped)) {
            parseFailure('formula-syntax', `Invalid escape \\${escaped} in reference name.`, { start: cursor, end: cursor + 2 });
          }
          value += escaped;
          cursor += 2;
          continue;
        }
        if (current === closing) { cursor++; closed = true; break; }
        value += current;
        cursor++;
      }
      if (!closed) parseFailure('formula-syntax', `Unterminated ${opening === '[' ? 'column' : 'global'} reference.`, { start, end: text.length });
      if (!value.length) parseFailure('formula-syntax', 'Reference names cannot be empty.', { start, end: cursor });
      const span = { start, end: cursor };
      tokens.push({ kind: opening === '[' ? 'column' : 'global', value, text: text.slice(start, cursor), span });
      index = cursor;
      continue;
    }
    if (char === '"') {
      let cursor = index + 1;
      let closed = false;
      while (cursor < text.length) {
        const current = text[cursor];
        if (current === '\\') { cursor += 2; continue; }
        if (current === '"') { cursor++; closed = true; break; }
        cursor++;
      }
      if (!closed) parseFailure('formula-syntax', 'Unterminated string literal.', { start, end: text.length });
      const raw = text.slice(start, cursor);
      let value: unknown;
      try { value = JSON.parse(raw); } catch { parseFailure('formula-syntax', 'Invalid string escape.', { start, end: cursor }); }
      if (typeof value !== 'string') parseFailure('formula-syntax', 'Invalid string literal.', { start, end: cursor });
      tokens.push({ kind: 'string', value, text: raw, span: { start, end: cursor } });
      index = cursor;
      continue;
    }
    if (/[0-9]/.test(char) || (char === '.' && /[0-9]/.test(text[index + 1] ?? ''))) {
      const match = numberPattern.exec(text.slice(index));
      if (!match) parseFailure('formula-syntax', 'Invalid number literal.', { start, end: start + 1 });
      const raw = match[0];
      const percent = raw.endsWith('%');
      const numeric = Number(percent ? raw.slice(0, -1) : raw);
      if (!Number.isFinite(numeric)) parseFailure('formula-syntax', 'Number literals must be finite.', { start, end: start + raw.length });
      index += raw.length;
      tokens.push({ kind: 'number', value: percent ? numeric / 100 : numeric, percent, text: raw, span: { start, end: index } });
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      const match = identifierPattern.exec(text.slice(index));
      if (!match) parseFailure('formula-syntax', 'Invalid identifier.', { start, end: start + 1 });
      const raw = match[0];
      index += raw.length;
      tokens.push({ kind: 'identifier', text: raw, span: { start, end: index } });
      continue;
    }
    const punct = punctuation.find(item => text.startsWith(item, index));
    if (!punct) parseFailure('formula-syntax', `Unexpected character ${JSON.stringify(char)}.`, { start, end: start + 1 });
    index += punct.length;
    tokens.push({ kind: 'punct', value: punct, text: punct, span: { start, end: index } });
  }
  tokens.push({ kind: 'eof', text: '', span: { start: text.length, end: text.length } });
  return tokens;
}

class FormulaParser {
  private readonly tokens: Token[];
  private index = 0;
  private nesting = 0;
  private readonly grouped = new WeakSet<RawFormulaExpression>();
  private readonly nestingLimit = Math.max(128, formulaLimits.depth * 4);

  constructor(text: string) {
    this.tokens = tokenize(text);
  }

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.index + offset, this.tokens.length - 1)];
  }
  private next(): Token {
    return this.tokens[this.index++];
  }
  private atPunct(value: string, offset = 0): boolean {
    const token = this.peek(offset);
    return token.kind === 'punct' && token.value === value;
  }
  private matchPunct(value: string): boolean {
    if (!this.atPunct(value)) return false;
    this.next();
    return true;
  }
  private expectPunct(value: string, message: string): Token {
    const token = this.peek();
    if (token.kind !== 'punct' || token.value !== value) parseFailure('formula-syntax', message, token.span);
    return this.next();
  }
  private spanFrom(start: number): SourceSpan {
    const previous = this.tokens[Math.max(0, this.index - 1)];
    return { start, end: previous.span.end };
  }
  private nested<T>(span: SourceSpan, fn: () => T): T {
    this.nesting++;
    if (this.nesting > this.nestingLimit) {
      this.nesting--;
      parseFailure('formula-limit', `Formula syntax nesting exceeds the limit of ${this.nestingLimit}.`, span);
    }
    try { return fn(); } finally { this.nesting--; }
  }

  parse(): RawFormulaExpression {
    if (this.peek().kind === 'eof') parseFailure('formula-syntax', 'Enter a formula.', this.peek().span);
    const raw = this.parseExpression();
    if (this.peek().kind !== 'eof') {
      const token = this.peek();
      parseFailure('formula-syntax', `Unexpected token ${JSON.stringify(token.text)}.`, token.span);
    }
    const measured = measureRaw(raw);
    if (measured.nodes > formulaLimits.nodes) parseFailure('formula-limit', `Formula exceeds the node limit of ${formulaLimits.nodes}.`, raw.span);
    if (measured.depth > formulaLimits.depth) parseFailure('formula-limit', `Formula exceeds the depth limit of ${formulaLimits.depth}.`, raw.span);
    return raw;
  }

  private parseExpression(): RawFormulaExpression { return this.parseConditional(); }

  private parseConditional(): RawFormulaExpression {
    const start = this.peek().span.start;
    const condition = this.parseBinary();
    if (!this.matchPunct('?')) return condition;
    const questionSpan = this.tokens[this.index - 1].span;
    const thenExpr = this.nested(questionSpan, () => this.parseConditional());
    this.expectPunct(':', 'Expected : after the conditional then branch.');
    const elseExpr = this.nested(questionSpan, () => this.parseConditional());
    return { kind: 'conditional', condition, then: thenExpr, else: elseExpr, span: this.spanFrom(start) };
  }

  private parseBinary(minPrecedence = 2): RawFormulaExpression {
    const start = this.peek().span.start;
    let left = this.parseUnary();
    while (true) {
      const token = this.peek();
      const operation = token.kind === 'identifier' ? infixOperators.get(token.text.toUpperCase())
        : token.kind === 'punct' ? infixOperators.get(token.value) : undefined;
      if (!operation) return left;
      const definition = formulaOperations.binary[operation];
      if (!('precedence' in definition) || definition.precedence < minPrecedence) return left;
      this.next();
      const right = this.parseBinary(definition.precedence + 1);
      if (isComparison(operation) && (this.isUngroupedComparison(left) || this.isUngroupedComparison(right))) {
        parseFailure('formula-syntax', 'Chained comparisons require explicit grouping.', token.span);
      }
      left = { kind: 'binary', operation, left, right, span: this.spanFrom(start) };
    }
  }

  private isUngroupedComparison(node: RawFormulaExpression): boolean {
    return node.kind === 'binary' && isComparison(node.operation) && !this.grouped.has(node);
  }

  private parseUnary(): RawFormulaExpression {
    const token = this.peek();
    if (token.kind === 'punct' && token.value === '-') {
      const start = token.span.start;
      this.next();
      const operand = this.nested(token.span, () => this.parseUnary());
      return { kind: 'unary', operation: 'negate', operand, span: this.spanFrom(start) };
    }
    if (token.kind === 'identifier' && token.text.toUpperCase() === 'NOT') {
      const start = token.span.start;
      this.next();
      const operand = this.nested(token.span, () => this.parseUnary());
      return { kind: 'unary', operation: 'not', operand, span: this.spanFrom(start) };
    }
    return this.parsePrimary();
  }

  private parseCallArguments(name: Token): { readonly args: RawFormulaExpression[]; readonly close: Token } {
    this.expectPunct('(', `Expected ( after ${name.text}.`);
    const args: RawFormulaExpression[] = [];
    if (this.matchPunct(')')) return { args, close: this.tokens[this.index - 1] };
    while (true) {
      args.push(this.nested(this.peek().span, () => this.parseExpression()));
      if (this.matchPunct(',')) {
        if (this.atPunct(')')) parseFailure('formula-syntax', 'Expected an expression after comma.', this.peek().span);
        continue;
      }
      break;
    }
    const close = this.expectPunct(')', `Expected ) after ${name.text} arguments.`);
    return { args, close };
  }
  private callSpan(name: Token, close: Token): SourceSpan {
    return { start: name.span.start, end: close.span.end };
  }
  private parseSignedNumber(name: Token): Token & { kind: 'number' } {
    this.expectPunct('(', `Expected ( after ${name.text}.`);
    let sign = 1;
    if (this.atPunct('+') || this.atPunct('-')) {
      const token = this.next();
      if (token.kind === 'punct' && token.value === '-') sign = -1;
    }
    const amount = this.peek();
    if (amount.kind !== 'number') parseFailure('formula-syntax', `${name.text} requires a numeric literal.`, amount.span);
    this.next();
    return { ...amount, value: sign * amount.value };
  }
  private parseRatio(name: Token): RawFormulaFixedRatio {
    const amount = this.parseSignedNumber(name);
    const close = this.expectPunct(')', 'Expected ) after RATIO.');
    return { kind: 'fixed', type: 'ratio', value: amount.value, span: this.callSpan(name, close) };
  }
  private parseMoney(name: Token): RawFormulaFixedMoney {
    const amount = this.parseSignedNumber(name);
    if (amount.percent) parseFailure('formula-syntax', 'MONEY amounts cannot use a percentage suffix.', amount.span);
    this.expectPunct(',', 'MONEY requires a currency after the amount.');
    const currency = this.peek();
    if (currency.kind !== 'string') parseFailure('formula-syntax', 'MONEY requires a quoted currency code.', currency.span);
    this.next();
    if (!isCurrency(currency.value)) parseFailure('formula-syntax', 'MONEY currency must be three uppercase letters.', currency.span);
    const close = this.expectPunct(')', 'Expected ) after MONEY.');
    return { kind: 'fixed', type: 'money', currency: currency.value, value: amount.value, span: this.callSpan(name, close) };
  }
  private parseIdReference(kind: 'column' | 'global', name: Token): RawFormulaColumn | RawFormulaGlobal {
    this.expectPunct('(', `Expected ( after ${name.text}.`);
    const value = this.peek();
    if (value.kind !== 'string') parseFailure('formula-syntax', `${name.text} requires a quoted ID.`, value.span);
    this.next();
    if (this.atPunct(',')) parseFailure('formula-arity', `${name.text} takes exactly one ID argument.`, name.span);
    const close = this.expectPunct(')', `Expected ) after ${name.text}.`);
    const span = this.callSpan(name, close);
    return kind === 'column'
      ? { kind: 'column', mode: 'id', value: value.value, span }
      : { kind: 'global', mode: 'id', value: value.value, span };
  }
  private normalizeCutoff(argument: RawFormulaExpression): RawFormulaCutoff {
    if (argument.kind === 'global') return argument;
    if (argument.kind === 'fixed' && (argument.type === 'ratio' || argument.type === 'money')) return argument;
    if (argument.kind === 'unary' && argument.operation === 'negate' && argument.operand.kind === 'fixed' &&
        (argument.operand.type === 'ratio' || argument.operand.type === 'money')) {
      const operand = argument.operand;
      const value = -operand.value;
      return operand.type === 'money'
        ? { kind: 'fixed', type: 'money', currency: operand.currency, value, span: argument.span }
        : { kind: 'fixed', type: 'ratio', value, span: argument.span };
    }
    parseFailure('formula-invalid-cutoff', 'Range cutoffs must be fixed numeric values or global references.', argument.span);
  }

  private parsePrimary(): RawFormulaExpression {
    const token = this.peek();
    if (token.kind === 'punct' && token.value === '(') {
      this.next();
      const value = this.nested(token.span, () => this.parseExpression());
      this.expectPunct(')', 'Expected ).');
      this.grouped.add(value);
      return value;
    }
    if (token.kind === 'number') {
      this.next();
      return { kind: 'fixed', type: 'ratio', value: token.value, span: token.span };
    }
    if (token.kind === 'string') {
      this.next();
      return { kind: 'fixed', type: 'text', value: token.value, span: token.span };
    }
    if (token.kind === 'column') {
      this.next();
      return { kind: 'column', mode: 'name', value: token.value, span: token.span };
    }
    if (token.kind === 'global') {
      this.next();
      return { kind: 'global', mode: 'name', value: token.value, span: token.span };
    }
    if (token.kind === 'identifier') {
      const upper = token.text.toUpperCase();
      if (upper === 'TRUE' || upper === 'FALSE') {
        this.next();
        return { kind: 'fixed', type: 'boolean', value: upper === 'TRUE', span: token.span };
      }
      if (upper === 'AND' || upper === 'OR') parseFailure('formula-syntax', `Unexpected keyword ${token.text}.`, token.span);
      if (this.atPunct('(', 1)) {
        if (upper === 'RATIO') { this.next(); return this.parseRatio(token); }
        if (upper === 'MONEY') { this.next(); return this.parseMoney(token); }
        if (upper === 'COLUMN_ID') { this.next(); return this.parseIdReference('column', token); }
        if (upper === 'GLOBAL_ID') { this.next(); return this.parseIdReference('global', token); }
        if (upper === 'CONVERT') {
          this.next();
          const { args, close } = this.parseCallArguments(token);
          const span = this.callSpan(token, close);
          if (args.length !== 3) parseFailure('formula-arity', 'CONVERT requires an amount, a rate, and a target currency.', token.span);
          const target = args[2];
          if (target.kind !== 'fixed' || target.type !== 'text') {
            parseFailure('formula-syntax', 'CONVERT requires a quoted three-letter target currency.', target.span);
          }
          if (!isCurrency(target.value)) parseFailure('formula-syntax', 'CONVERT target currency must be three uppercase letters.', target.span);
          return { kind: 'convert', amount: args[0], rate: args[1], currency: target.value, span };
        }
        this.next();
        const unary = unaryCalls.get(upper);
        const binary = binaryCalls.get(upper);
        if (upper === formulaOperations.range.call || upper === formulaOperations.conditional.call || unary || binary) {
          const { args, close } = this.parseCallArguments(token);
          const span = this.callSpan(token, close);
          if (upper === formulaOperations.range.call) {
            if (args.length < formulaOperations.range.minArguments || args.length % 2 !== 0) {
              parseFailure('formula-arity', 'RANGE requires a selector, complete cutoff/result pairs, and an otherwise result.', token.span);
            }
            if ((args.length - 2) / 2 > formulaLimits.rangeBranches) {
              parseFailure('formula-limit', `RANGE exceeds the limit of ${formulaLimits.rangeBranches} cutoff rows.`, span);
            }
            const branches: RawFormulaRangeBranch[] = [];
            for (let index = 1; index < args.length - 1; index += 2) {
              branches.push({ cutoff: this.normalizeCutoff(args[index]), result: args[index + 1] });
            }
            return { kind: 'range', selector: args[0], branches, otherwise: args[args.length - 1], span };
          }
          const arity = unary ? 1 : binary ? 2 : 3;
          if (args.length !== arity) parseFailure('formula-arity', `${upper} takes ${arity} argument${arity === 1 ? '' : 's'}.`, token.span);
          if (unary) return { kind: 'unary', operation: unary, operand: args[0], span };
          if (binary) return { kind: 'binary', operation: binary, left: args[0], right: args[1], span };
          return { kind: 'conditional', condition: args[0], then: args[1], else: args[2], span };
        }
        parseFailure('formula-unknown-function', `Unknown function ${token.text}.`, token.span);
      }
      parseFailure('formula-unknown-name', `Unknown name or function ${token.text}.`, token.span);
    }
    const span = token.kind === 'eof' && this.index > 0 ? this.tokens[this.index - 1].span : token.span;
    parseFailure('formula-syntax', `Unexpected token ${JSON.stringify(token.text || 'end of formula')}.`, span);
  }
}

function measureRaw(node: RawFormulaExpression, depth = 1): { nodes: number; depth: number } {
  let nodes = 1, maxDepth = depth;
  const merge = (child: RawFormulaExpression, childDepth = depth + 1) => {
    const result = measureRaw(child, childDepth);
    nodes += result.nodes;
    maxDepth = Math.max(maxDepth, result.depth);
  };
  if (node.kind === 'unary') merge(node.operand);
  else if (node.kind === 'binary') { merge(node.left); merge(node.right); }
  else if (node.kind === 'conditional') { merge(node.condition); merge(node.then); merge(node.else); }
  else if (node.kind === 'convert') { merge(node.amount); merge(node.rate); }
  else if (node.kind === 'range') {
    merge(node.selector);
    for (const branch of node.branches) {
      nodes += 1;
      maxDepth = Math.max(maxDepth, depth + 1);
      merge(branch.result);
    }
    merge(node.otherwise);
  }
  return { nodes, depth: maxDepth };
}

export function parseFormula(text: string): FormulaParseResult {
  try {
    if (typeof text !== 'string') return { ok: false, diagnostics: [{ severity: 'error', code: 'formula-syntax', message: 'Formula text must be a string.' }] };
    if (text.length > formulaLimits.textLength) {
      return { ok: false, diagnostics: [{ severity: 'error', code: 'formula-limit', message: `Formula text exceeds the limit of ${formulaLimits.textLength} characters.`, span: { start: 0, end: text.length } }] };
    }
    return { ok: true, raw: new FormulaParser(text).parse() };
  } catch (error) {
    if (error instanceof FormulaParseFailure) return { ok: false, diagnostics: [error.diagnostic] };
    throw error;
  }
}

export interface FormulaBindSuccess {
  readonly ok: true;
  readonly expression: FormulaExpression;
  readonly spans: ReadonlyMap<object, SourceSpan>;
}
export type FormulaBindResult = FormulaBindSuccess | { readonly ok: false; readonly diagnostics: readonly FormulaDiagnostic[] };

function stripFixed(raw: RawFormulaFixed): FormulaFixed {
  if (raw.type === 'money') return { kind: 'fixed', type: 'money', currency: raw.currency, value: raw.value };
  if (raw.type === 'ratio') return { kind: 'fixed', type: 'ratio', value: raw.value };
  if (raw.type === 'boolean') return { kind: 'fixed', type: 'boolean', value: raw.value };
  return { kind: 'fixed', type: 'text', value: raw.value };
}
function stripCutoffFixed(raw: RawFormulaFixedRatio | RawFormulaFixedMoney): FormulaFixedRatio | FormulaFixedMoney {
  return raw.type === 'money'
    ? { kind: 'fixed', type: 'money', currency: raw.currency, value: raw.value }
    : { kind: 'fixed', type: 'ratio', value: raw.value };
}

export function bindFormula(raw: RawFormulaExpression, context: FormulaContext): FormulaBindResult {
  const diagnostics: FormulaDiagnostic[] = [];
  const spans = new Map<object, SourceSpan>();
  const columns = context.columns ?? [];
  const variables = context.variables ?? [];
  const fail = (code: FormulaDiagnosticCode, message: string, span: SourceSpan) => {
    diagnostics.push({ severity: 'error', code, message, span });
    return undefined;
  };
  const bindColumn = (reference: RawFormulaColumn): FormulaColumn | undefined => {
    const matches = reference.mode === 'id'
      ? columns.filter(column => column.id === reference.value)
      : columns.filter(column => column.label === reference.value);
    if (!matches.length) {
      return fail('formula-unknown-name', reference.mode === 'id' ? `Unknown column ID ${JSON.stringify(reference.value)}.` : `Unknown column [${reference.value}].`, reference.span);
    }
    if (matches.length > 1) {
      return fail('formula-ambiguous-name',
        reference.mode === 'id' ? `Ambiguous column ID ${JSON.stringify(reference.value)}.` : `Column [${reference.value}] is ambiguous; use COLUMN_ID with the selected column ID.`, reference.span);
    }
    const node: FormulaColumn = { kind: 'column', column: matches[0].id };
    spans.set(node, reference.span);
    return node;
  };
  const bindGlobal = (reference: RawFormulaGlobal): FormulaGlobal | undefined => {
    const matches = reference.mode === 'id'
      ? variables.filter(variable => variable.id === reference.value)
      : variables.filter(variable => variable.name === reference.value);
    if (!matches.length) {
      return fail('formula-unknown-name', reference.mode === 'id' ? `Unknown global ID ${JSON.stringify(reference.value)}.` : `Unknown global {${reference.value}}.`, reference.span);
    }
    if (matches.length > 1) {
      return fail('formula-ambiguous-name',
        reference.mode === 'id' ? `Ambiguous global ID ${JSON.stringify(reference.value)}.` : `Global {${reference.value}} is ambiguous; use GLOBAL_ID with the selected variable ID.`, reference.span);
    }
    const node = { kind: 'global' as const, variable: matches[0].id };
    spans.set(node, reference.span);
    return node;
  };
  const bind = (input: RawFormulaExpression): FormulaExpression | undefined => {
    if (input.kind === 'fixed') {
      const node = stripFixed(input);
      spans.set(node, input.span);
      return node;
    }
    if (input.kind === 'column') return bindColumn(input);
    if (input.kind === 'global') return bindGlobal(input);
    if (input.kind === 'unary') {
      const operand = bind(input.operand);
      if (!operand) return;
      const node: FormulaUnary = { kind: 'unary', operation: input.operation, operand };
      spans.set(node, input.span);
      return node;
    }
    if (input.kind === 'binary') {
      const left = bind(input.left);
      const right = bind(input.right);
      if (!left || !right) return;
      const node: FormulaBinary = { kind: 'binary', operation: input.operation, left, right };
      spans.set(node, input.span);
      return node;
    }
    if (input.kind === 'conditional') {
      const condition = bind(input.condition);
      const thenExpr = bind(input.then);
      const elseExpr = bind(input.else);
      if (!condition || !thenExpr || !elseExpr) return;
      const node: FormulaConditional = { kind: 'conditional', condition, then: thenExpr, else: elseExpr };
      spans.set(node, input.span);
      return node;
    }
    if (input.kind === 'convert') {
      const amount = bind(input.amount);
      const rate = bind(input.rate);
      if (!amount || !rate) return;
      const node: FormulaConvert = { kind: 'convert', amount, rate, currency: input.currency };
      spans.set(node, input.span);
      return node;
    }
    const selector = bind(input.selector);
    const otherwise = bind(input.otherwise);
    const branches: FormulaRangeBranch[] = [];
    let valid = !!selector && !!otherwise;
    for (const branch of input.branches) {
      let cutoff: FormulaCutoff | undefined;
      if (branch.cutoff.kind === 'fixed') {
        cutoff = stripCutoffFixed(branch.cutoff);
        spans.set(cutoff, branch.cutoff.span);
      } else {
        cutoff = bindGlobal(branch.cutoff);
      }
      const result = bind(branch.result);
      if (!cutoff || !result) { valid = false; continue; }
      branches.push({ cutoff, result });
    }
    if (!valid || !selector || !otherwise || branches.length !== input.branches.length) return;
    const node: FormulaRange = { kind: 'range', selector, branches, otherwise };
    spans.set(node, input.span);
    return node;
  };
  const expression = bind(raw);
  if (!expression || diagnostics.length) return { ok: false, diagnostics };
  return { ok: true, expression, spans };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}
function isCurrency(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]{3}$/.test(value);
}
function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function validateFormulaExpression(input: unknown): { readonly ok: true; readonly expression: FormulaExpression } | { readonly ok: false; readonly diagnostics: readonly FormulaDiagnostic[] } {
  const diagnostics: FormulaDiagnostic[] = [];
  let nodes = 0;
  const invalid = (code: FormulaDiagnosticCode, message: string) => {
    diagnostics.push({ severity: 'error', code, message });
    return false;
  };
  const visitCutoff = (value: unknown, depth: number, path: string, stack: Set<object>): boolean => {
    if (!isPlainRecord(value)) return invalid('formula-payload', `${path} must be a fixed numeric value or global reference.`);
    if (!(value.kind === 'global' || (value.kind === 'fixed' && (value.type === 'ratio' || value.type === 'money')))) {
      return invalid('formula-payload', `${path} must be a fixed numeric value or global reference.`);
    }
    return visit(value, depth, path, stack);
  };
  const visit = (value: unknown, depth: number, path: string, stack: Set<object>): boolean => {
    nodes++;
    if (nodes > formulaLimits.nodes) return invalid('formula-limit', `Formula exceeds the node limit of ${formulaLimits.nodes}.`);
    if (depth > formulaLimits.depth) return invalid('formula-limit', `Formula exceeds the depth limit of ${formulaLimits.depth}.`);
    if (!isPlainRecord(value)) return invalid('formula-payload', `${path} must be an object.`);
    if (stack.has(value)) return invalid('formula-payload', 'Formula tree contains a cycle.');
    stack.add(value);
    try {
      const kind = value.kind;
      if (kind === 'fixed') {
        if (value.type === 'ratio') {
          if (!hasOnlyKeys(value, ['kind', 'type', 'value'])) return invalid('formula-payload', `${path} has invalid fixed ratio fields.`);
          if (typeof value.value !== 'number' || !Number.isFinite(value.value)) return invalid('formula-payload', `${path} requires a finite numeric value.`);
          return true;
        }
        if (value.type === 'money') {
          if (!hasOnlyKeys(value, ['kind', 'type', 'currency', 'value'])) return invalid('formula-payload', `${path} has invalid fixed money fields.`);
          if (typeof value.value !== 'number' || !Number.isFinite(value.value)) return invalid('formula-payload', `${path} requires a finite numeric value.`);
          if (!isCurrency(value.currency)) return invalid('formula-payload', `${path} requires a three-letter currency code.`);
          return true;
        }
        if (value.type === 'boolean') {
          if (!hasOnlyKeys(value, ['kind', 'type', 'value']) || typeof value.value !== 'boolean') return invalid('formula-payload', `${path} requires a Boolean fixed value.`);
          return true;
        }
        if (value.type === 'text') {
          if (!hasOnlyKeys(value, ['kind', 'type', 'value']) || typeof value.value !== 'string') return invalid('formula-payload', `${path} requires a text fixed value.`);
          if (value.value.length > formulaLimits.textLength) return invalid('formula-limit', 'Formula text literal exceeds the text limit.');
          return true;
        }
        return invalid('formula-payload', `${path} has an unknown fixed value type.`);
      }
      if (kind === 'column') {
        if (!hasOnlyKeys(value, ['kind', 'column']) || !isId(value.column)) return invalid('formula-payload', `${path} requires a column ID.`);
        return true;
      }
      if (kind === 'global') {
        if (!hasOnlyKeys(value, ['kind', 'variable']) || !isId(value.variable)) return invalid('formula-payload', `${path} requires a global variable ID.`);
        return true;
      }
      if (kind === 'unary') {
        if (!hasOnlyKeys(value, ['kind', 'operation', 'operand']) || typeof value.operation !== 'string' || !Object.hasOwn(formulaOperations.unary, value.operation)) {
          return invalid('formula-payload', `${path} has an unknown unary operation.`);
        }
        return visit(value.operand, depth + 1, `${path}.operand`, stack);
      }
      if (kind === 'binary') {
        if (!hasOnlyKeys(value, ['kind', 'operation', 'left', 'right']) || typeof value.operation !== 'string' || !Object.hasOwn(formulaOperations.binary, value.operation)) {
          return invalid('formula-payload', `${path} has an unknown binary operation.`);
        }
        const left = visit(value.left, depth + 1, `${path}.left`, stack);
        const right = visit(value.right, depth + 1, `${path}.right`, stack);
        return left && right;
      }
      if (kind === 'conditional') {
        if (!hasOnlyKeys(value, ['kind', 'condition', 'then', 'else'])) return invalid('formula-payload', `${path} has invalid conditional fields.`);
        const condition = visit(value.condition, depth + 1, `${path}.condition`, stack);
        const thenExpr = visit(value.then, depth + 1, `${path}.then`, stack);
        const elseExpr = visit(value.else, depth + 1, `${path}.else`, stack);
        return condition && thenExpr && elseExpr;
      }
      if (kind === 'convert') {
        if (!hasOnlyKeys(value, ['kind', 'amount', 'rate', 'currency'])) return invalid('formula-payload', `${path} has invalid convert fields.`);
        if (!isCurrency(value.currency)) return invalid('formula-payload', `${path} requires a three-letter target currency.`);
        const amount = visit(value.amount, depth + 1, `${path}.amount`, stack);
        const rate = visit(value.rate, depth + 1, `${path}.rate`, stack);
        return amount && rate;
      }
      if (kind === 'range') {
        if (!hasOnlyKeys(value, ['kind', 'selector', 'branches', 'otherwise'])) return invalid('formula-payload', `${path} has invalid range fields.`);
        const selector = visit(value.selector, depth + 1, `${path}.selector`, stack);
        if (!Array.isArray(value.branches) || value.branches.length < 1) return invalid('formula-payload', `${path} requires at least one cutoff/result pair.`);
        if (value.branches.length > formulaLimits.rangeBranches) return invalid('formula-limit', `Range exceeds the limit of ${formulaLimits.rangeBranches} cutoff rows.`);
        let branchesOk = true;
        for (const [index, branch] of value.branches.entries()) {
          if (!isPlainRecord(branch) || !hasOnlyKeys(branch, ['cutoff', 'result'])) { branchesOk = invalid('formula-payload', `${path}.branches[${index}] requires cutoff and result fields.`); continue; }
          const cutoff = visitCutoff(branch.cutoff, depth + 1, `${path}.branches[${index}].cutoff`, stack);
          const result = visit(branch.result, depth + 1, `${path}.branches[${index}].result`, stack);
          branchesOk = branchesOk && cutoff && result;
        }
        const otherwise = visit(value.otherwise, depth + 1, `${path}.otherwise`, stack);
        return selector && branchesOk && otherwise;
      }
      return invalid('formula-payload', `${path} has an unknown node kind.`);
    } finally {
      stack.delete(value);
    }
  };
  if (!visit(input, 1, 'expression', new Set())) return { ok: false, diagnostics };
  const expression = input as FormulaExpression;
  if (renderFormula(expression, true).length > formulaLimits.textLength) {
    invalid('formula-limit', `Formula exceeds the text limit of ${formulaLimits.textLength} characters.`);
    return { ok: false, diagnostics };
  }
  return { ok: true, expression };
}

export function validateFormulaPayload(input: unknown): { readonly ok: true; readonly payload: FormulaPayload } | { readonly ok: false; readonly diagnostics: readonly FormulaDiagnostic[] } {
  if (!isPlainRecord(input) || !hasOnlyKeys(input, ['version', 'expression'])) {
    return { ok: false, diagnostics: [{ severity: 'error', code: 'formula-payload', message: 'Formula payload must contain only version and expression.' }] };
  }
  if (input.version !== formulaVersion) {
    return { ok: false, diagnostics: [{ severity: 'error', code: 'formula-payload', message: `Formula payload version must be ${formulaVersion}.` }] };
  }
  const result = validateFormulaExpression(input.expression);
  if (!result.ok) return result;
  return { ok: true, payload: input as unknown as FormulaPayload };
}

export function formulaDependencies(expression: FormulaExpression): { readonly columns: readonly ColumnId[]; readonly variables: readonly VariableId[] } {
  const columns: ColumnId[] = [], variables: VariableId[] = [];
  const seenColumns = new Set<ColumnId>(), seenVariables = new Set<VariableId>();
  const addColumn = (id: ColumnId) => { if (!seenColumns.has(id)) { seenColumns.add(id); columns.push(id); } };
  const addVariable = (id: VariableId) => { if (!seenVariables.has(id)) { seenVariables.add(id); variables.push(id); } };
  const visit = (node: FormulaExpression): void => {
    if (node.kind === 'fixed') return;
    if (node.kind === 'column') { addColumn(node.column); return; }
    if (node.kind === 'global') { addVariable(node.variable); return; }
    if (node.kind === 'unary') { visit(node.operand); return; }
    if (node.kind === 'binary') { visit(node.left); visit(node.right); return; }
    if (node.kind === 'conditional') { visit(node.condition); visit(node.then); visit(node.else); return; }
    if (node.kind === 'convert') { visit(node.amount); visit(node.rate); return; }
    visit(node.selector);
    for (const branch of node.branches) {
      if (branch.cutoff.kind === 'global') addVariable(branch.cutoff.variable);
      visit(branch.result);
    }
    visit(node.otherwise);
  };
  visit(expression);
  return { columns, variables };
}

function canonicalValue(value: FormulaExpression | FormulaCutoff): unknown {
  if (value.kind === 'fixed') {
    if (value.type === 'money') return { kind: 'fixed', type: 'money', currency: value.currency, value: value.value };
    return { kind: 'fixed', type: value.type, value: value.value };
  }
  if (value.kind === 'column') return { kind: 'column', column: value.column };
  if (value.kind === 'global') return { kind: 'global', variable: value.variable };
  if (value.kind === 'unary') return { kind: 'unary', operation: value.operation, operand: canonicalValue(value.operand) };
  if (value.kind === 'binary') return { kind: 'binary', operation: value.operation, left: canonicalValue(value.left), right: canonicalValue(value.right) };
  if (value.kind === 'conditional') return { kind: 'conditional', condition: canonicalValue(value.condition), then: canonicalValue(value.then), else: canonicalValue(value.else) };
  if (value.kind === 'convert') return { kind: 'convert', amount: canonicalValue(value.amount), rate: canonicalValue(value.rate), currency: value.currency };
  return {
    kind: 'range',
    selector: canonicalValue(value.selector),
    branches: value.branches.map(branch => ({ cutoff: canonicalValue(branch.cutoff), result: canonicalValue(branch.result) })),
    otherwise: canonicalValue(value.otherwise),
  };
}
export function formulaCanonicalJson(expression: FormulaExpression): string {
  return JSON.stringify(canonicalValue(expression));
}
export function formulaEquals(left: FormulaExpression, right: FormulaExpression): boolean {
  return formulaCanonicalJson(left) === formulaCanonicalJson(right);
}

type EvalNode =
  | { readonly kind: 'fixed'; readonly type: FormulaType; readonly value: number | boolean | string }
  | { readonly kind: 'column'; readonly type: FormulaType; readonly column: ColumnId }
  | { readonly kind: 'global'; readonly type: FormulaType; readonly value: number | boolean | string }
  | { readonly kind: 'unary'; readonly type: FormulaType; readonly operation: FormulaUnaryOperation; readonly operand: EvalNode }
  | { readonly kind: 'binary'; readonly type: FormulaType; readonly operation: FormulaBinaryOperation; readonly left: EvalNode; readonly right: EvalNode }
  | { readonly kind: 'conditional'; readonly type: FormulaType; readonly condition: EvalNode; readonly then: EvalNode; readonly else: EvalNode }
  | { readonly kind: 'convert'; readonly type: FormulaType; readonly amount: EvalNode; readonly rate: EvalNode }
  | { readonly kind: 'range'; readonly type: FormulaType; readonly selector: EvalNode; readonly cutoffs: readonly number[]; readonly results: readonly EvalNode[]; readonly otherwise: EvalNode };

export interface PreparedFormula {
  readonly type: FormulaType;
  readonly dependencies: { readonly columns: readonly ColumnId[]; readonly variables: readonly VariableId[] };
  readonly outputColumn?: ColumnId;
  readonly worldVarying: boolean;
}
export interface FormulaPrepareOptions {
  readonly outputColumn?: ColumnId;
  readonly spans?: ReadonlyMap<object, SourceSpan>;
  readonly numericWorldOutput?: boolean;
  readonly trace?: boolean;
  readonly onDiagnostic?: (node: FormulaExpression | FormulaCutoff, diagnostic: FormulaDiagnostic) => void;
}
export type FormulaPrepareResult =
  | { readonly ok: true; readonly prepared: PreparedFormula }
  | { readonly ok: false; readonly diagnostics: readonly FormulaDiagnostic[] };

const preparedNodes = new WeakMap<PreparedFormula, EvalNode>();
const evalSources = new WeakMap<EvalNode, FormulaExpression>();

function sameFormulaType(left: FormulaType, right: FormulaType): boolean {
  return left.type === right.type && (left.type !== 'money' || (right.type === 'money' && left.currency === right.currency));
}
function columnFormulaType(column: Column): FormulaType {
  if (column.type === 'money') return { type: 'money', currency: column.currency };
  return { type: column.type };
}
function variableFormulaType(variable: ProjectVariable): FormulaType {
  if (variable.type === 'number' || variable.type === 'percentage') return { type: 'ratio' };
  return { type: variable.type };
}
function unitOf(type: FormulaType): string {
  return type.type === 'money' ? type.currency : 'ratio';
}
function typeFromUnit(unit: string): FormulaType {
  return unit === 'ratio' ? { type: 'ratio' } : { type: 'money', currency: unit };
}
function fixedType(fixed: FormulaFixed): FormulaType {
  if (fixed.type === 'money') return { type: 'money', currency: fixed.currency };
  return { type: fixed.type };
}

const readMissingColumn: FormulaColumnReader = () => undefined;

export function prepareFormula(expression: FormulaExpression, context: FormulaContext, options: FormulaPrepareOptions = {}): FormulaPrepareResult {
  const validation = validateFormulaExpression(expression);
  if (!validation.ok) {
    const span = options.spans?.get(expression);
    return { ok: false, diagnostics: span ? validation.diagnostics.map(diagnostic => ({ ...diagnostic, span })) : validation.diagnostics };
  }
  const diagnostics: FormulaDiagnostic[] = [];
  const columns = context.columns ?? [];
  const variables = context.variables ?? [];
  let worldVarying = false;
  const spanOf = (node: FormulaExpression | FormulaCutoff | undefined): SourceSpan | undefined =>
    node ? options.spans?.get(node as object) : undefined;
  const add = (code: FormulaDiagnosticCode, message: string, node?: FormulaExpression | FormulaCutoff) => {
    const span = spanOf(node);
    const diagnostic: FormulaDiagnostic = { severity: 'error', code, message, ...(span ? { span } : {}) };
    diagnostics.push(diagnostic);
    if (node) options.onDiagnostic?.(node, diagnostic);
  };
  const failNode = <T>(code: FormulaDiagnosticCode, message: string, node?: FormulaExpression | FormulaCutoff): T | undefined => {
    add(code, message, node);
    return undefined;
  };

  const compileInner = (node: FormulaExpression): EvalNode | undefined => {
    if (node.kind === 'fixed') {
      const type = fixedType(node);
      return { kind: 'fixed', type, value: node.value };
    }
    if (node.kind === 'column') {
      const matches = columns.filter(column => column.id === node.column);
      if (matches.length !== 1) return failNode('formula-unknown-name', `Unknown column ID ${JSON.stringify(node.column)}.`, node);
      const column = matches[0];
      worldVarying ||= column.worldVarying === true;
      return { kind: 'column', type: columnFormulaType(column), column: column.id };
    }
    if (node.kind === 'global') {
      const matches = variables.filter(variable => variable.id === node.variable);
      if (matches.length !== 1) return failNode('formula-unknown-name', `Unknown global ID ${JSON.stringify(node.variable)}.`, node);
      const variable = matches[0], type = variableFormulaType(variable);
      if (type.type === 'ratio' && (typeof variable.value !== 'number' || !Number.isFinite(variable.value))) {
        return failNode('formula-invalid-context', `Global ${variable.name} must have a finite numeric value.`, node);
      }
      if (type.type === 'boolean' && typeof variable.value !== 'boolean') return failNode('formula-invalid-context', `Global ${variable.name} must be Boolean.`, node);
      if (type.type === 'text' && typeof variable.value !== 'string') return failNode('formula-invalid-context', `Global ${variable.name} must be text.`, node);
      return { kind: 'global', type, value: variable.value };
    }
    if (node.kind === 'unary') {
      const operand = compile(node.operand);
      if (!operand) return;
      const definition = formulaOperations.unary[node.operation];
      if (!definition.accepts.some(type => type === operand.type.type)) {
        const accepted = definition.accepts.length === 2 ? 'numeric' : definition.accepts[0] === 'boolean' ? 'Boolean' : 'ratio';
        return failNode('formula-type', `${definition.label} requires a ${accepted} operand.`, node.operand);
      }
      return { kind: 'unary', type: operand.type, operation: node.operation, operand };
    }
    if (node.kind === 'binary') {
      const left = compile(node.left), right = compile(node.right);
      if (!left || !right) return;
      const op = node.operation;
      if (op === 'and' || op === 'or') {
        if (left.type.type !== 'boolean') return failNode('formula-type', `${op.toUpperCase()} requires Boolean operands.`, node.left);
        if (right.type.type !== 'boolean') return failNode('formula-type', `${op.toUpperCase()} requires Boolean operands.`, node.right);
        return { kind: 'binary', type: { type: 'boolean' }, operation: op, left, right };
      }
      if (op === 'add' || op === 'subtract' || op === 'multiply' || op === 'divide') {
        if (left.type.type !== 'ratio' && left.type.type !== 'money') return failNode('formula-type', `Operator ${op} requires numeric operands.`, node.left);
        if (right.type.type !== 'ratio' && right.type.type !== 'money') return failNode('formula-type', `Operator ${op} requires numeric operands.`, node.right);
        const unit = calculationUnit(op, unitOf(left.type), unitOf(right.type));
        if (!unit) return failNode('formula-type', `Operands have incompatible units or currencies for ${op}.`, node.right);
        return { kind: 'binary', type: typeFromUnit(unit), operation: op, left, right };
      }
      if (op === 'min' || op === 'max') {
        if (left.type.type !== 'ratio' && left.type.type !== 'money') return failNode('formula-type', `${op.toUpperCase()} requires numeric operands.`, node.left);
        if (right.type.type !== 'ratio' && right.type.type !== 'money') return failNode('formula-type', `${op.toUpperCase()} requires numeric operands.`, node.right);
        const unit = calculationUnit(op, unitOf(left.type), unitOf(right.type));
        if (!unit) return failNode('formula-type', `${op.toUpperCase()} requires operands with the same unit or currency.`, node.right);
        return { kind: 'binary', type: typeFromUnit(unit), operation: op, left, right };
      }
      if (op === 'power' || op === 'root') {
        if (left.type.type !== 'ratio') return failNode('formula-type', `${op.toUpperCase()} requires ratio operands.`, node.left);
        if (right.type.type !== 'ratio') return failNode('formula-type', `${op.toUpperCase()} requires ratio operands.`, node.right);
        if (op === 'root') {
          const degree = evaluateNode(right, readMissingColumn);
          if (typeof degree === 'number' && (!Number.isInteger(degree) || degree <= 0)) {
            return failNode('formula-degree', 'ROOT requires a positive integer degree.', node.right);
          }
        }
        return { kind: 'binary', type: { type: 'ratio' }, operation: op, left, right };
      }
      if (op === 'gt' || op === 'lt' || op === 'gte' || op === 'lte') {
        if (left.type.type !== 'ratio' && left.type.type !== 'money') return failNode('formula-type', 'Comparisons require numeric operands.', node.left);
        if (right.type.type !== 'ratio' && right.type.type !== 'money') return failNode('formula-type', 'Comparisons require numeric operands.', node.right);
        if (!sameFormulaType(left.type, right.type)) return failNode('formula-type', 'Comparison operands must have the same unit or currency.', node.right);
        return { kind: 'binary', type: { type: 'boolean' }, operation: op, left, right };
      }
      if (!sameFormulaType(left.type, right.type)) return failNode('formula-type', 'Equality operands must have matching types and currencies.', node.right);
      return { kind: 'binary', type: { type: 'boolean' }, operation: op, left, right };
    }
    if (node.kind === 'conditional') {
      const condition = compile(node.condition);
      const thenExpr = compile(node.then);
      const elseExpr = compile(node.else);
      if (!condition || !thenExpr || !elseExpr) return;
      if (condition.type.type !== 'boolean') return failNode('formula-type', 'Conditional conditions must be Boolean.', node.condition);
      if (!sameFormulaType(thenExpr.type, elseExpr.type)) return failNode('formula-type', 'Conditional results must share a type and currency.', node.else);
      return { kind: 'conditional', type: thenExpr.type, condition, then: thenExpr, else: elseExpr };
    }
    if (node.kind === 'convert') {
      const amount = compile(node.amount);
      const rate = compile(node.rate);
      if (!amount || !rate) return;
      if (amount.type.type !== 'money') return failNode('formula-type', 'CONVERT amount must be money.', node.amount);
      if (rate.type.type !== 'ratio') return failNode('formula-type', 'CONVERT rate must be a ratio.', node.rate);
      return { kind: 'convert', type: { type: 'money', currency: node.currency }, amount, rate };
    }
    const selector = compile(node.selector);
    const otherwise = compile(node.otherwise);
    if (!selector || !otherwise) return;
    if (selector.type.type !== 'ratio' && selector.type.type !== 'money') return failNode('formula-type', 'Range selector must be numeric.', node.selector);
    const cutoffs: number[] = [];
    const results: EvalNode[] = [];
    let previous: number | undefined;
    let valid = true;
    for (const branch of node.branches) {
      let cutoffType: FormulaType | undefined;
      let value: number | undefined;
      const cutoff = branch.cutoff;
      if (cutoff.kind === 'fixed') {
        cutoffType = cutoff.type === 'money' ? { type: 'money', currency: cutoff.currency } : { type: 'ratio' };
        value = cutoff.value;
      } else {
        const cutoffVariable = cutoff.variable;
        const matches = variables.filter(variable => variable.id === cutoffVariable);
        if (matches.length !== 1) { add('formula-unknown-name', `Unknown global ID ${JSON.stringify(cutoffVariable)}.`, cutoff); valid = false; continue; }
        const variable = matches[0];
        cutoffType = variableFormulaType(variable);
        if (cutoffType.type !== 'ratio') { add('formula-type', 'Range cutoff globals must be numeric.', cutoff); valid = false; continue; }
        if (typeof variable.value !== 'number' || !Number.isFinite(variable.value)) { add('formula-invalid-context', `Global ${variable.name} must have a finite numeric value.`, cutoff); valid = false; continue; }
        value = variable.value;
      }
      if (!sameFormulaType(cutoffType, selector.type)) { add('formula-type', 'Range cutoffs must match the selector unit or currency.', cutoff); valid = false; continue; }
      if (!Number.isFinite(value)) { add('formula-type', 'Range cutoffs must be finite.', cutoff); valid = false; continue; }
      if (previous !== undefined) {
        if (value === previous) { add('formula-duplicate-cutoff', 'Range cutoffs must be distinct.', cutoff); valid = false; continue; }
        if (value < previous) { add('formula-cutoff-order', 'Range cutoffs must be strictly increasing.', cutoff); valid = false; continue; }
      }
      const result = compile(branch.result);
      if (!result) { valid = false; continue; }
      if (!sameFormulaType(result.type, otherwise.type)) { add('formula-type', 'Range results must share a type and currency.', branch.result); valid = false; continue; }
      previous = value;
      cutoffs.push(value);
      results.push(result);
    }
    if (!valid || cutoffs.length !== node.branches.length || results.length !== node.branches.length) return;
    return { kind: 'range', type: otherwise.type, selector, cutoffs, results, otherwise };
  };

  const compile = options.trace ? (node: FormulaExpression): EvalNode | undefined => {
    const result = compileInner(node);
    if (result) evalSources.set(result, node);
    return result;
  } : compileInner;

  const compiled = compile(expression);
  if (!compiled || diagnostics.length) return { ok: false, diagnostics };
  if (formatFormula(expression, context).length > formulaLimits.textLength) {
    add('formula-limit', `Formula exceeds the text limit of ${formulaLimits.textLength} characters in this context.`, expression);
    return { ok: false, diagnostics };
  }
  const type = compiled.type;
  if (options.numericWorldOutput && worldVarying && type.type !== 'ratio' && type.type !== 'money') {
    add('formula-world-input', 'A calculated column that uses world-varying inputs must produce a ratio or money result.', expression);
    return { ok: false, diagnostics };
  }
  const dependencies = formulaDependencies(expression);
  const prepared: PreparedFormula = {
    type,
    dependencies,
    worldVarying,
    ...(options.outputColumn !== undefined ? { outputColumn: options.outputColumn } : {}),
  };
  preparedNodes.set(prepared, compiled);
  return { ok: true, prepared };
}

function evaluateColumn(node: Extract<EvalNode, { kind: 'column' }>, read: FormulaColumnReader,
  warnings?: FormulaWarningCollector, row?: string | number, trace?: EvaluationTraceState): Cell {
  const { column, type } = node;
  const value = read(column);
  if (value === undefined || value === null) return null;
  if (type.type === 'boolean') return typeof value === 'boolean' ? value : null;
  if (type.type === 'text') return typeof value === 'string' ? value : null;
  if (typeof value !== 'number') return null;
  if (!Number.isFinite(value)) { warnAt(node, 'non-finite', warnings, row, trace); return null; }
  return value;
}

interface EvaluationTraceState {
  readonly values: Map<EvalNode, Cell>;
  readonly warningCodes: Map<EvalNode, FormulaWarningCode>;
  readonly skipped: Set<EvalNode>;
}

function warnAt(node: EvalNode, code: FormulaWarningCode, warnings?: FormulaWarningCollector,
  row?: string | number, trace?: EvaluationTraceState) {
  warnings?.warn(code, row);
  trace?.warningCodes.set(node, code);
}

function childNodes(node: EvalNode): EvalNode[] {
  if (node.kind === 'unary') return [node.operand];
  if (node.kind === 'binary') return [node.left, node.right];
  if (node.kind === 'conditional') return [node.condition, node.then, node.else];
  if (node.kind === 'convert') return [node.amount, node.rate];
  if (node.kind === 'range') return [node.selector, ...node.results, node.otherwise];
  return [];
}

function markSkipped(node: EvalNode, trace?: EvaluationTraceState) {
  if (!trace) return;
  trace.skipped.add(node);
  for (const child of childNodes(node)) markSkipped(child, trace);
}

function recordNode(node: EvalNode, value: Cell, trace?: EvaluationTraceState): Cell {
  if (trace) trace.values.set(node, value);
  return value;
}

function evaluateNode(node: EvalNode, read: FormulaColumnReader, warnings?: FormulaWarningCollector, row?: string | number,
  trace?: EvaluationTraceState): Cell {
  if (node.kind === 'fixed' || node.kind === 'global') return recordNode(node, node.value, trace);
  if (node.kind === 'column') return recordNode(node, evaluateColumn(node, read, warnings, row, trace), trace);
  if (node.kind === 'unary') {
    const operand = evaluateNode(node.operand, read, warnings, row, trace);
    let result: Cell;
    if (operand == null) result = null;
    else if (node.operation === 'not') result = typeof operand === 'boolean' ? !operand : null;
    else {
      const value = Number(operand);
      if (node.operation === 'negate') result = -value === 0 ? 0 : -value;
      else if (node.operation === 'abs') result = Math.abs(value);
      else if (node.operation === 'square') {
        const squared = value * value;
        if (!Number.isFinite(squared)) { warnAt(node, 'non-finite', warnings, row, trace); result = null; }
        else result = squared;
      } else if (value < 0) { warnAt(node, 'numeric-domain', warnings, row, trace); result = null; }
      else result = Math.sqrt(value);
    }
    return recordNode(node, result, trace);
  }
  if (node.kind === 'binary') {
    const op = node.operation;
    if (op === 'and' || op === 'or') {
      const left = evaluateNode(node.left, read, warnings, row, trace);
      if (left == null || typeof left !== 'boolean'
        || (op === 'and' && !left) || (op === 'or' && left)) {
        markSkipped(node.right, trace);
        const result: Cell = left == null || typeof left !== 'boolean' ? null : left;
        return recordNode(node, result, trace);
      }
      const right = evaluateNode(node.right, read, warnings, row, trace);
      return recordNode(node, right == null ? null : typeof right === 'boolean' ? right : null, trace);
    }
    const left = evaluateNode(node.left, read, warnings, row, trace);
    if (left == null) {
      markSkipped(node.right, trace);
      return recordNode(node, null, trace);
    }
    const right = evaluateNode(node.right, read, warnings, row, trace);
    if (right == null) return recordNode(node, null, trace);
    if (op === 'add' || op === 'subtract' || op === 'multiply' || op === 'divide' || op === 'min' || op === 'max' || op === 'power' || op === 'root') {
      if (typeof left !== 'number' || typeof right !== 'number') return recordNode(node, null, trace);
      if (op === 'divide') {
        if (right === 0) { warnAt(node, 'division-by-zero', warnings, row, trace); return recordNode(node, null, trace); }
        const result = left / right;
        if (!Number.isFinite(result)) { warnAt(node, 'non-finite', warnings, row, trace); return recordNode(node, null, trace); }
        return recordNode(node, result, trace);
      }
      if (op === 'add' || op === 'subtract' || op === 'multiply' || op === 'min' || op === 'max') {
        const result = op === 'add' ? left + right : op === 'subtract' ? left - right : op === 'multiply' ? left * right
          : op === 'min' ? Math.min(left, right) : Math.max(left, right);
        if (!Number.isFinite(result)) { warnAt(node, 'non-finite', warnings, row, trace); return recordNode(node, null, trace); }
        return recordNode(node, result, trace);
      }
      if (op === 'power') {
        const result = left ** right;
        if (Number.isNaN(result)) { warnAt(node, 'numeric-domain', warnings, row, trace); return recordNode(node, null, trace); }
        if (!Number.isFinite(result)) { warnAt(node, 'non-finite', warnings, row, trace); return recordNode(node, null, trace); }
        return recordNode(node, result, trace);
      }
      if (!Number.isInteger(right) || right <= 0) { warnAt(node, 'numeric-domain', warnings, row, trace); return recordNode(node, null, trace); }
      if (left < 0 && right % 2 === 0) { warnAt(node, 'numeric-domain', warnings, row, trace); return recordNode(node, null, trace); }
      const result = left < 0 ? -Math.pow(-left, 1 / right) : Math.pow(left, 1 / right);
      if (!Number.isFinite(result)) { warnAt(node, 'non-finite', warnings, row, trace); return recordNode(node, null, trace); }
      return recordNode(node, result, trace);
    }
    if (op === 'gt' || op === 'lt' || op === 'gte' || op === 'lte') {
      if (typeof left !== 'number' || typeof right !== 'number') return recordNode(node, null, trace);
      const result = op === 'gt' ? left > right : op === 'lt' ? left < right : op === 'gte' ? left >= right : left <= right;
      return recordNode(node, result, trace);
    }
    return recordNode(node, op === 'eq' ? left === right : left !== right, trace);
  }
  if (node.kind === 'conditional') {
    const condition = evaluateNode(node.condition, read, warnings, row, trace);
    if (condition == null || typeof condition !== 'boolean') {
      markSkipped(node.then, trace);
      markSkipped(node.else, trace);
      return recordNode(node, null, trace);
    }
    markSkipped(condition ? node.else : node.then, trace);
    return recordNode(node, evaluateNode(condition ? node.then : node.else, read, warnings, row, trace), trace);
  }
  if (node.kind === 'convert') {
    const amount = evaluateNode(node.amount, read, warnings, row, trace);
    if (amount == null) {
      markSkipped(node.rate, trace);
      return recordNode(node, null, trace);
    }
    const rate = evaluateNode(node.rate, read, warnings, row, trace);
    if (rate == null) return recordNode(node, null, trace);
    if (typeof amount !== 'number' || typeof rate !== 'number') return recordNode(node, null, trace);
    if (rate <= 0) {
      warnAt(node, 'numeric-domain', warnings, row, trace);
      return recordNode(node, null, trace);
    }
    const result = amount * rate;
    if (!Number.isFinite(result)) {
      warnAt(node, 'non-finite', warnings, row, trace);
      return recordNode(node, null, trace);
    }
    return recordNode(node, result, trace);
  }
  const selector = evaluateNode(node.selector, read, warnings, row, trace);
  if (selector == null || typeof selector !== 'number') {
    if (trace) for (const result of node.results) markSkipped(result, trace);
    markSkipped(node.otherwise, trace);
    return recordNode(node, null, trace);
  }
  for (let index = 0; index < node.cutoffs.length; index++) {
    if (selector <= node.cutoffs[index]) {
      if (trace) {
        for (let other = 0; other < node.results.length; other++) {
          if (other !== index) markSkipped(node.results[other], trace);
        }
      }
      markSkipped(node.otherwise, trace);
      return recordNode(node, evaluateNode(node.results[index], read, warnings, row, trace), trace);
    }
  }
  if (trace) for (const result of node.results) markSkipped(result, trace);
  return recordNode(node, evaluateNode(node.otherwise, read, warnings, row, trace), trace);
}

export function evaluateFormula(prepared: PreparedFormula, read: FormulaColumnReader, options?: FormulaEvaluationOptions): Cell {
  const node = preparedNodes.get(prepared);
  if (!node) throw new Error('Formula must be prepared before evaluation.');
  return evaluateNode(node, read, options?.warnings, options?.row);
}

export interface FormulaEvaluationTrace {
  readonly value: Cell;
  readonly values: ReadonlyMap<FormulaExpression, Cell>;
  readonly skipped: ReadonlySet<FormulaExpression>;
  readonly warningCodes: ReadonlyMap<FormulaExpression, FormulaWarningCode>;
  readonly warnings: readonly FormulaWarning[];
}

/** Evaluate a formula prepared with tracing enabled, including lazy/skipped children. */
export function evaluateFormulaTrace(prepared: PreparedFormula, read: FormulaColumnReader, options?: FormulaEvaluationOptions): FormulaEvaluationTrace {
  const node = preparedNodes.get(prepared);
  if (!node || !evalSources.has(node)) throw new Error('Formula must be prepared with tracing enabled.');
  const trace: EvaluationTraceState = { values: new Map(), skipped: new Set(), warningCodes: new Map() };
  const warnings = options?.warnings ?? createFormulaWarningCollector(prepared.outputColumn);
  const value = evaluateNode(node, read, warnings, options?.row, trace);
  const values = new Map<FormulaExpression, Cell>();
  for (const [evalNode, result] of trace.values) {
    const source = evalSources.get(evalNode);
    if (source) values.set(source, result);
  }
  const skipped = new Set<FormulaExpression>();
  for (const evalNode of trace.skipped) {
    const source = evalSources.get(evalNode);
    if (source && !values.has(source)) skipped.add(source);
  }
  const warningCodes = new Map<FormulaExpression, FormulaWarningCode>();
  for (const [evalNode, code] of trace.warningCodes) {
    const expression = evalSources.get(evalNode);
    if (expression) warningCodes.set(expression, code);
  }
  return { value, values, skipped, warningCodes, warnings: warnings.warnings() };
}

export interface FormulaCompileResult {
  readonly ok: true;
  readonly prepared: PreparedFormula;
  readonly expression: FormulaExpression;
}
export type FormulaCompileFailure = { readonly ok: false; readonly diagnostics: readonly FormulaDiagnostic[] };
export function compileFormula(text: string, context: FormulaContext, options: FormulaPrepareOptions = {}): FormulaCompileResult | FormulaCompileFailure {
  const parsed = parseFormula(text);
  if (!parsed.ok) return parsed;
  const bound = bindFormula(parsed.raw, context);
  if (!bound.ok) return bound;
  const prepared = prepareFormula(bound.expression, context, { ...options, spans: bound.spans });
  if (!prepared.ok) return prepared;
  return { ok: true, prepared: prepared.prepared, expression: bound.expression };
}

function expressionPrecedence(node: FormulaExpression): number {
  if (node.kind === 'conditional') return 1;
  if (node.kind === 'binary') {
    const definition = formulaOperations.binary[node.operation];
    return 'precedence' in definition ? definition.precedence : 9;
  }
  if (node.kind === 'unary' && (node.operation === 'not' || node.operation === 'negate')) return 8;
  return 9;
}
function formatNumber(value: number, compact: boolean): string {
  if (!Number.isFinite(value)) throw new Error('Cannot format a non-finite formula number.');
  if (Object.is(value, -0)) return '-0';
  const decimal = String(value);
  if (!compact) return decimal;
  const shorterDecimal = decimal.replace(/^(-?)0\./, '$1.').replace('e+', 'e');
  const scientific = value.toExponential().replace('e+', 'e');
  return shorterDecimal.length <= scientific.length ? shorterDecimal : scientific;
}
function escapeReference(name: string, opening: string, closing: string, compact: boolean): string {
  const escaped = name.replaceAll('\\', '\\\\').replaceAll(closing, `\\${closing}`);
  return compact ? escaped : escaped.replaceAll(opening, `\\${opening}`);
}
function textReference<T extends { readonly id: string }>(
  id: string, entries: readonly T[], label: (entry: T) => string, opening: string, closing: string, call: string, compact: boolean,
): string {
  const idText = `${call}(${JSON.stringify(id)})`;
  const matches = entries.filter(entry => entry.id === id);
  if (matches.length !== 1) return idText;
  const name = label(matches[0]);
  if (!name || entries.filter(entry => label(entry) === name).length !== 1) return idText;
  const nameText = `${opening}${escapeReference(name, opening, closing, compact)}${closing}`;
  return compact && idText.length < nameText.length ? idText : nameText;
}

function renderFormula(expression: FormulaExpression, compact: boolean, context?: FormulaContext): string {
  // Without context, use the shortest possible reference tokens to check the payload's intrinsic text budget.
  const columnText = (id: ColumnId) => context
    ? textReference(id, context.columns, column => column.label, '[', ']', 'COLUMN_ID', compact)
    : '[x]';
  const globalText = (id: VariableId) => context
    ? textReference(id, context.variables ?? [], variable => variable.name, '{', '}', 'GLOBAL_ID', compact)
    : '{x}';
  const comma = compact ? ',' : ', ';
  const moneyText = (node: FormulaFixedMoney) =>
    `MONEY(${formatNumber(node.value, compact)}${comma}${JSON.stringify(node.currency)})`;
  const formatCutoff = (cutoff: FormulaCutoff): string => {
    if (cutoff.kind === 'global') return globalText(cutoff.variable);
    return cutoff.type === 'money' ? moneyText(cutoff) : formatNumber(cutoff.value, compact);
  };
  const format = (node: FormulaExpression): string => {
    if (node.kind === 'fixed') {
      if (node.type === 'ratio') {
        const value = formatNumber(node.value, compact);
        return value.startsWith('-') ? `RATIO(${value})` : value;
      }
      if (node.type === 'money') return moneyText(node);
      if (node.type === 'boolean') return node.value ? 'TRUE' : 'FALSE';
      return JSON.stringify(node.value);
    }
    if (node.kind === 'column') return columnText(node.column);
    if (node.kind === 'global') return globalText(node.variable);
    if (node.kind === 'unary') {
      const definition = formulaOperations.unary[node.operation];
      const operand = format(node.operand);
      if ('call' in definition) return `${definition.call}(${operand})`;
      const prefix = 'keyword' in definition ? `${definition.keyword} ` : definition.symbol;
      return `${prefix}${expressionPrecedence(node.operand) <= 8 ? `(${operand})` : operand}`;
    }
    if (node.kind === 'binary') {
      const definition = formulaOperations.binary[node.operation];
      const left = format(node.left);
      const right = format(node.right);
      if ('call' in definition) return `${definition.call}(${left}${comma}${right})`;
      const comparisonChild = (child: FormulaExpression) => isComparison(node.operation) &&
        child.kind === 'binary' && isComparison(child.operation);
      const leftText = comparisonChild(node.left) || expressionPrecedence(node.left) < definition.precedence ? `(${left})` : left;
      const rightText = comparisonChild(node.right) || expressionPrecedence(node.right) <= definition.precedence ? `(${right})` : right;
      const operator = infixSpelling(definition);
      const separator = compact && 'symbol' in definition ? operator : ` ${operator} `;
      return `${leftText}${separator}${rightText}`;
    }
    if (node.kind === 'conditional') {
      const condition = format(node.condition);
      const thenExpr = format(node.then);
      const elseExpr = format(node.else);
      const conditionText = expressionPrecedence(node.condition) <= 1 ? `(${condition})` : condition;
      const thenText = expressionPrecedence(node.then) <= 1 ? `(${thenExpr})` : thenExpr;
      return `${conditionText}${compact ? '?' : ' ? '}${thenText}${compact ? ':' : ' : '}${elseExpr}`;
    }
    if (node.kind === 'convert') {
      return `CONVERT(${format(node.amount)}${comma}${format(node.rate)}${comma}${JSON.stringify(node.currency)})`;
    }
    const parts = [format(node.selector), ...node.branches.flatMap(branch => [formatCutoff(branch.cutoff), format(branch.result)]), format(node.otherwise)];
    return `${formulaOperations.range.call}(${parts.join(comma)})`;
  };
  return format(expression);
}

export function formatFormula(expression: FormulaExpression, context: FormulaContext): string {
  const formatted = renderFormula(expression, false, context);
  return formatted.length <= formulaLimits.textLength ? formatted : renderFormula(expression, true, context);
}

export function formulaFromLegacyCalculation(calculation: Calculation): FormulaExpression {
  return {
    kind: 'binary',
    operation: calculation.operation,
    left: { kind: 'column', column: calculation.left },
    right: { kind: 'column', column: calculation.right },
  };
}
export function legacyCalculationPayload(calculation: Calculation): FormulaPayload {
  return { version: formulaVersion, expression: formulaFromLegacyCalculation(calculation) };
}

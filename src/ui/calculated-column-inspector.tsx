import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import type { Cell, Column, ColumnId, InputTable, ProjectVariable, RowKey } from '../model/project.ts';
import { decodeCalculateColumnPayload, visibleColumns, type CalculateColumnCommand } from '../model/table.ts';
import {
  bindFormula, createFormulaWarningCollector, evaluateFormula, formatFormula, formulaLimits,
  formulaOperations, formulaRowReader, formulaVersion, parseFormula, prepareFormula,
  type FormulaBinaryOperation, type FormulaCutoff, type FormulaDiagnostic, type FormulaExpression,
  type FormulaFixed, type FormulaRange, type FormulaType, type FormulaUnaryOperation, type SourceSpan,
} from '../core/formula.ts';
import type { FormulaBinary, FormulaConditional, FormulaConvert, FormulaUnary } from '../model/formula-types.ts';
import FormulaTextField from './formula-text.tsx';
import { findSuggestionContext, referenceText } from './formula-reference.ts';
import type { FormulaTextModeFactory, FormulaTextModeHandle } from './formula-text-mode.tsx';
import {
  containsFormulaNode, formatStructuredFormula, formatStructuredOperand, formulaNodeAtPath, isCompositeFormula,
  replaceFormulaNode,
} from './formula-canvas.ts';
import { FormulaTokens } from './formula-canvas.tsx';
import { tokenizeFormula } from './formula-tokens.ts';
import {
  allowedValueText, columnPlaceholder, describeType, focusGuidance, formatFormulaDiagnostic,
  matchesArithmetic, operationExample, requirementText, type ArithmeticExpectation, type Expectation,
} from './formula-guidance.ts';
import {
  formulaOperationItems, groupFormulaOperations, operationSymbol, type FormulaOperationChoice,
} from './formula-operation-groups.ts';
import { OperatorIcon } from './operator-icons.tsx';
import {
  displayFormulaValue, evaluateFormulaForRow, resolvePreviewRow, type RowEvaluation,
} from './formula-values.ts';

export interface CalculateColumnSettings {
  readonly key: string;
  readonly id: ColumnId;
  readonly input: InputTable;
  readonly inputLabel: string;
  readonly variables: readonly ProjectVariable[];
  readonly command?: CalculateColumnCommand;
  readonly initialPreviewRow?: RowKey;
  readonly activeDraw?: (columnId: ColumnId, rowKey: RowKey, rowIndex?: number) => Cell | undefined;
  readonly activeDrawStatus?: 'idle' | 'loading' | 'ready' | 'error';
  readonly save: (command: CalculateColumnCommand) => void;
  readonly cancel?: () => void;
}

type Mode = 'expression' | 'conditional' | 'range';
interface EditorContext {
  readonly columns: readonly Column[];
  readonly visible: readonly Column[];
  readonly variables: readonly ProjectVariable[];
  readonly types: WeakMap<FormulaExpression, FormulaType | undefined>;
}
type ContextGetter = () => EditorContext;
type CanvasSelection =
  | { readonly kind: 'value'; readonly path: string; readonly accepts: (type: FormulaType) => boolean }
  | { readonly kind: 'operation'; readonly path: string }
  | { readonly kind: 'cutoff'; readonly path: string; readonly index: number };
interface ValueSlot {
  readonly expression: FormulaExpression;
  readonly accepts: (type: FormulaType) => boolean;
  readonly finishPaste: () => void;
}
type SelectPart = (selection: CanvasSelection) => void;
type EditorMode = 'structured' | 'text';
interface ReferenceCompletionState {
  readonly path: string;
  readonly opening: '[' | '{';
  readonly query: string;
  readonly active: number;
}
interface DraftState {
  readonly mode: Mode;
  readonly drafts: Readonly<Partial<Record<Mode, ModeDraft>>>;
}

interface DraftSnapshot extends DraftState {
  readonly text: string;
  readonly textDiagnostics: readonly FormulaDiagnostic[];
  readonly textDiagnosticNodes: ReadonlyMap<FormulaDiagnostic, { node: FormulaExpression; root: FormulaExpression }>;
}
type RenderTag = (expression: FormulaExpression, options: {
  readonly label: string;
  readonly composite: boolean;
  readonly expanded: boolean;
  readonly toggle: () => void;
}) => JSX.Element;
type ReportInvalid = (element: HTMLInputElement | HTMLTextAreaElement, invalid: boolean) => void;

interface ModeDraft {
  readonly text: string;
  readonly tree?: FormulaExpression;
  readonly lastValidTree?: FormulaExpression;
  readonly spans?: ReadonlyMap<object, SourceSpan>;
  readonly diagnostics?: readonly FormulaDiagnostic[];
  readonly guideKey?: object;
}

const modeOptions: readonly { value: Mode; label: string }[] = [
  { value: 'expression', label: 'Expression' },
  { value: 'conditional', label: 'If / else' },
  { value: 'range', label: 'Range switch' },
];

const operatorSymbols: Readonly<Record<string, FormulaBinaryOperation | FormulaUnaryOperation>> = {
  '+': 'add', '-': 'subtract', '*': 'multiply', '/': 'divide',
  '>': 'gt', '<': 'lt', '=': 'eq', '!': 'not', '^': 'power',
};
const operatorKeywords: Readonly<Record<string, FormulaOperationChoice>> = {
  AND: 'and', OR: 'or', NOT: 'not', ABS: 'abs', SQUARE: 'square', SQRT: 'sqrt', POW: 'power', ROOT: 'root',
  MIN: 'min', MAX: 'max', CONVERT: 'convert',
};
const groupedOperationItems = groupFormulaOperations(formulaOperationItems);
function defaultConvert(amount: FormulaExpression, rate: FormulaExpression | undefined, context: EditorContext): FormulaConvert {
  const amountType = inferType(amount, context);
  const source = amountType?.type === 'money' ? amountType.currency : 'USD';
  return {
    kind: 'convert',
    amount,
    rate: rate ?? { kind: 'fixed', type: 'ratio', value: 1 },
    currency: source === 'USD' ? 'EUR' : 'USD',
  };
}
function candidateForOperation(node: FormulaUnary | FormulaBinary | FormulaConvert, value: FormulaOperationChoice, context: EditorContext): FormulaExpression {
  if (value === 'convert') {
    if (node.kind === 'convert') return node;
    if (node.kind === 'binary') return defaultConvert(node.left, node.right, context);
    return defaultConvert(node.operand, undefined, context);
  }
  if (Object.hasOwn(formulaOperations.unary, value)) {
    const operation = value as FormulaUnaryOperation;
    if (node.kind === 'unary') return { ...node, operation };
    if (node.kind === 'convert') return { kind: 'unary', operation, operand: node.amount };
    if (node.kind === 'binary') return { kind: 'unary', operation, operand: node.left };
  }
  const operation = value as FormulaBinaryOperation;
  if (node.kind === 'binary') return { ...node, operation };
  if (node.kind === 'unary') {
    return { kind: 'binary', operation, left: node.operand, right: defaultRightForBinary(operation, node.operand, context) };
  }
  return { kind: 'binary', operation, left: node.amount, right: node.rate };
}
function wrapWithOperation(node: FormulaExpression, value: FormulaOperationChoice, context: EditorContext): FormulaExpression {
  if (value === 'convert') return defaultConvert(node, undefined, context);
  if (Object.hasOwn(formulaOperations.unary, value)) {
    return { kind: 'unary', operation: value as FormulaUnaryOperation, operand: node };
  }
  const operation = value as FormulaBinaryOperation;
  return { kind: 'binary', operation, left: node, right: defaultRightForBinary(operation, node, context) };
}
function unwrapWithOperation(node: FormulaExpression, expectation: Expectation, context: EditorContext): FormulaExpression | undefined {
  if (node.kind === 'unary') return node.operand;
  if (node.kind === 'convert') return node.amount;
  if (node.kind !== 'binary') return undefined;
  const leftType = inferType(node.left, context);
  if (leftType && matchesExpectation(leftType, expectation)) return node.left;
  const rightType = inferType(node.right, context);
  if (rightType && matchesExpectation(rightType, expectation)) return node.right;
  return node.left;
}
function draftsDiffer(
  left: Readonly<Partial<Record<Mode, ModeDraft>>>,
  right: Readonly<Partial<Record<Mode, ModeDraft>>>,
): boolean {
  for (const option of modeOptions) {
    const a = left[option.value];
    const b = right[option.value];
    if (a === b) continue;
    if (!a || !b || a.text !== b.text || a.tree !== b.tree || a.lastValidTree !== b.lastValidTree
      || a.diagnostics !== b.diagnostics) return true;
  }
  return false;
}

const fixedTypes = [
  { type: 'ratio', label: 'Ratio' }, { type: 'money', label: 'Money' },
  { type: 'boolean', label: 'Boolean' }, { type: 'text', label: 'Text' },
] as const;

function rootMode(expression: FormulaExpression): Mode {
  if (expression.kind === 'conditional') return 'conditional';
  if (expression.kind === 'range') return 'range';
  return 'expression';
}

function sameType(left: FormulaType, right: FormulaType): boolean {
  return left.type === right.type && (left.type !== 'money' || (right.type === 'money' && left.currency === right.currency));
}

function typeLabel(type: FormulaType): string {
  return type.type === 'money' ? `money (${type.currency})` : type.type;
}

function formulaTypeOfFixed(type: FormulaType): FormulaFixed {
  if (type.type === 'money') return { kind: 'fixed', type: 'money', currency: type.currency, value: 0 };
  if (type.type === 'boolean') return { kind: 'fixed', type: 'boolean', value: false };
  if (type.type === 'text') return { kind: 'fixed', type: 'text', value: '' };
  return { kind: 'fixed', type: 'ratio', value: 0 };
}

function columnType(column: Column): FormulaType {
  return column.type === 'money' ? { type: 'money', currency: column.currency } : { type: column.type };
}

function variableType(variable: ProjectVariable): FormulaType {
  if (variable.type === 'number' || variable.type === 'percentage') return { type: 'ratio' };
  return { type: variable.type };
}

function matchesExpectation(type: FormulaType, expectation: Expectation): boolean {
  if (!expectation || expectation === 'any') return true;
  if (expectation === 'numeric') return type.type === 'ratio' || type.type === 'money';
  if (expectation === 'money') return type.type === 'money';
  if (expectation === 'boolean') return type.type === 'boolean';
  if ('operation' in expectation) return matchesArithmetic(type, expectation);
  return sameType(type, expectation);
}

function fixedTypeForExpectation(expectation: Expectation): FormulaType {
  if (expectation && typeof expectation === 'object' && 'type' in expectation) return expectation;
  if (expectation && typeof expectation === 'object' && !matchesExpectation({ type: 'ratio' }, expectation)) {
    return { type: 'money', currency: expectation.sibling };
  }
  if (expectation === 'money') return { type: 'money', currency: 'USD' };
  if (expectation === 'boolean') return { type: 'boolean' };
  return { type: 'ratio' };
}

function bindText(text: string, context: EditorContext): Pick<ModeDraft, 'tree' | 'spans' | 'diagnostics'> {
  const parsed = parseFormula(text);
  if (!parsed.ok) return { diagnostics: parsed.diagnostics };
  const bound = bindFormula(parsed.raw, context);
  if (!bound.ok) return { diagnostics: bound.diagnostics };
  return { tree: bound.expression, spans: bound.spans };
}

function defaultNumericLeaf(columns: readonly Column[]): FormulaExpression {
  const numeric = columns.find(column => column.type === 'ratio' || column.type === 'money');
  return numeric ? { kind: 'column', column: numeric.id } : { kind: 'fixed', type: 'ratio', value: 0 };
}

function defaultExpression(columns: readonly Column[]): FormulaExpression {
  const visible = columns.filter(column => !column.internal);
  const numeric = visible.filter(column => column.type === 'ratio' || column.type === 'money');
  if (numeric.length) {
    const left = numeric[0];
    const leftUnit = left.type === 'money' ? left.currency : 'ratio';
    const right = numeric.find(column => column.id !== left.id && (column.type === 'money' ? column.currency : 'ratio') === leftUnit) ?? left;
    return { kind: 'binary', operation: 'add', left: { kind: 'column', column: left.id }, right: { kind: 'column', column: right.id } };
  }
  if (visible.length) {
    return { kind: 'binary', operation: 'eq', left: { kind: 'column', column: visible[0].id }, right: { kind: 'column', column: visible[0].id } };
  }
  return { kind: 'fixed', type: 'ratio', value: 0 };
}

function defaultBooleanCondition(columns: readonly Column[]): FormulaExpression {
  const boolean = columns.find(column => column.type === 'boolean');
  return boolean ? { kind: 'column', column: boolean.id } : { kind: 'fixed', type: 'boolean', value: true };
}

function inferType(expression: FormulaExpression, context: EditorContext): FormulaType | undefined {
  if (context.types.has(expression)) return context.types.get(expression);
  const prepared = prepareFormula(expression, context);
  const type = prepared.ok ? prepared.prepared.type : undefined;
  context.types.set(expression, type);
  return type;
}

function operationDisabledReason(expression: FormulaExpression, expectation: Expectation, context: EditorContext, isRoot: boolean): string {
  const prepared = prepareFormula(expression, context, { numericWorldOutput: isRoot });
  if (!prepared.ok) return prepared.diagnostics[0]?.message ?? 'This operation is not valid for these operands.';
  return matchesExpectation(prepared.prepared.type, expectation) ? '' : requirementText(expectation);
}

function childExpectation(parent: FormulaExpression, slot: string, context: EditorContext): Expectation {
  if (parent.kind === 'unary') {
    if (parent.operation === 'not') return 'boolean';
    if (parent.operation === 'square' || parent.operation === 'sqrt') return { type: 'ratio' };
    return inferType(parent, context) ?? 'numeric';
  }
  if (parent.kind === 'binary') {
    const operation = parent.operation;
    if (operation === 'and' || operation === 'or') return 'boolean';
    if (operation === 'power' || operation === 'root') return { type: 'ratio' };
    const sibling = inferType(slot === 'left' ? parent.right : parent.left, context);
    if (operation === 'gt' || operation === 'lt' || operation === 'gte' || operation === 'lte') {
      return sibling && (sibling.type === 'ratio' || sibling.type === 'money') ? sibling : 'numeric';
    }
    if (operation === 'eq' || operation === 'ne') return sibling ?? inferType(parent, context) ?? 'any';
    if (sibling?.type === 'ratio' || sibling?.type === 'money') return {
      operation, sibling: sibling.type === 'money' ? sibling.currency : 'ratio',
      side: slot === 'left' ? 'left' : 'right',
    };
    return 'numeric';
  }
  if (parent.kind === 'conditional') {
    if (slot === 'condition') return 'boolean';
    const sibling = slot === 'then' ? parent.else : parent.then;
    return sibling.kind === 'fixed' ? 'any' : inferType(sibling, context) ?? 'any';
  }
  if (parent.kind === 'convert') {
    if (slot === 'amount') return 'money';
    if (slot === 'rate') return { type: 'ratio' };
    return 'any';
  }
  if (parent.kind === 'range') {
    if (slot === 'selector') return 'numeric';
    const sibling = slot === 'otherwise' ? parent.branches.find(branch => branch.result.kind !== 'fixed')?.result : parent.otherwise;
    return sibling && sibling.kind !== 'fixed' ? inferType(sibling, context) ?? 'any' : 'any';
  }
  return 'any';
}

function textReferenceExpectation(text: string, start: number, end: number, context: EditorContext): Expectation {
  // A neutral leaf lets the parser locate the operand while its reference is still being typed.
  const probe = text.slice(0, start) + ' 0 ' + text.slice(end);
  let parsed = parseFormula(probe);
  if (!parsed.ok) {
    const unclosed = tokenizeFormula(probe).reduce((depth, token) =>
      token.kind === 'group' ? depth + (token.text === '(' ? 1 : -1) : depth, 0);
    if (unclosed <= 0) return;
    parsed = parseFormula(probe + ')'.repeat(unclosed));
    if (!parsed.ok) return;
  }
  const bound = bindFormula(parsed.raw, context);
  if (!bound.ok) return;
  const isProbe = (node: FormulaExpression) =>
    node.kind === 'fixed' && bound.spans.get(node)?.start === start + 1;
  for (const node of bound.spans.keys() as Iterable<FormulaExpression>) {
    if (node.kind === 'convert') {
      if (isProbe(node.amount)) return childExpectation(node, 'amount', context);
      if (isProbe(node.rate)) return childExpectation(node, 'rate', context);
    }
    if (node.kind !== 'binary') continue;
    const side = isProbe(node.left) ? 'left' : isProbe(node.right) ? 'right' : undefined;
    if (!side) continue;
    const expectation = childExpectation(node, side, context);
    if (typeof expectation === 'object' && 'operation' in expectation) return expectation;
  }
}

function defaultRightForBinary(operation: FormulaBinaryOperation, left: FormulaExpression, context: EditorContext): FormulaExpression {
  const leftType = inferType(left, context);
  if (operation === 'and') return { kind: 'fixed', type: 'boolean', value: true };
  if (operation === 'or') return { kind: 'fixed', type: 'boolean', value: false };
  if (operation === 'power' || operation === 'root') return { kind: 'fixed', type: 'ratio', value: 2 };
  if (operation === 'divide' || operation === 'multiply') return { kind: 'fixed', type: 'ratio', value: 1 };
  if (leftType) return formulaTypeOfFixed(leftType);
  return { kind: 'fixed', type: 'ratio', value: 0 };
}

function wrapAsExpression(expression: FormulaExpression, context: EditorContext): FormulaExpression {
  const type = inferType(expression, context);
  if (type?.type === 'boolean') {
    return { kind: 'binary', operation: 'and', left: expression, right: { kind: 'fixed', type: 'boolean', value: true } };
  }
  if (type?.type === 'ratio' || type?.type === 'money' || !type) {
    return { kind: 'binary', operation: 'multiply', left: expression, right: { kind: 'fixed', type: 'ratio', value: 1 } };
  }
  return { kind: 'binary', operation: 'eq', left: expression, right: formulaTypeOfFixed(type) };
}

function seedModeTree(mode: Mode, existing: FormulaExpression | undefined, context: EditorContext): FormulaExpression {
  if (!existing) {
    if (mode === 'conditional') {
      return { kind: 'conditional', condition: defaultBooleanCondition(context.visible), then: { kind: 'fixed', type: 'ratio', value: 0 }, else: { kind: 'fixed', type: 'ratio', value: 0 } };
    }
    if (mode === 'range') {
      const selector = defaultNumericLeaf(context.visible);
      const selectorType = inferType(selector, context);
      const cutoff: FormulaCutoff = selectorType?.type === 'money'
        ? { kind: 'fixed', type: 'money', currency: selectorType.currency, value: 0 }
        : { kind: 'fixed', type: 'ratio', value: 0 };
      return { kind: 'range', selector, branches: [{ cutoff, result: { kind: 'fixed', type: 'ratio', value: 0 } }], otherwise: { kind: 'fixed', type: 'ratio', value: 0 } };
    }
    return defaultExpression(context.visible);
  }
  if (rootMode(existing) === mode) return existing;
  const type = inferType(existing, context);
  if (mode === 'expression') {
    if (type) return wrapAsExpression(existing, context);
    return defaultExpression(context.visible);
  }
  if (mode === 'conditional') {
    const condition = type?.type === 'boolean' ? existing : defaultBooleanCondition(context.visible);
    const result: FormulaExpression = type && type.type !== 'boolean'
      ? existing
      : formulaTypeOfFixed(type?.type === 'boolean' ? { type: 'boolean' } : { type: 'ratio' });
    const other = formulaTypeOfFixed(type && type.type !== 'boolean' ? type : type?.type === 'boolean' ? { type: 'boolean' } : { type: 'ratio' });
    return { kind: 'conditional', condition, then: result, else: other };
  }
  const selectorType = type && (type.type === 'ratio' || type.type === 'money') ? type : undefined;
  const selector: FormulaExpression = selectorType ? existing : defaultNumericLeaf(context.visible);
  const effectiveSelectorType = selectorType ?? inferType(selector, context) ?? { type: 'ratio' as const };
  const cutoff: FormulaCutoff = effectiveSelectorType.type === 'money'
    ? { kind: 'fixed', type: 'money', currency: effectiveSelectorType.currency, value: 0 }
    : { kind: 'fixed', type: 'ratio', value: 0 };
  const resultType = !selectorType && type && type.type !== 'ratio' && type.type !== 'money' ? type : { type: 'ratio' as const };
  const result = !selectorType && type ? existing : formulaTypeOfFixed(resultType);
  return { kind: 'range', selector, branches: [{ cutoff, result }], otherwise: formulaTypeOfFixed(resultType) };
}

function numericDisplay(value: number): string {
  if (Object.is(value, -0)) return '0';
  return String(value);
}

function parseNumericInput(raw: string, allowPercent: boolean): number | undefined {
  const trimmed = raw.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?%?$/.test(trimmed)) return undefined;
  const percent = trimmed.endsWith('%');
  if (percent && !allowPercent) return undefined;
  const numeric = Number(percent ? trimmed.slice(0, -1) : trimmed);
  if (!Number.isFinite(numeric)) return undefined;
  return percent ? numeric / 100 : numeric;
}

function GuidedField(props: {
  label: string;
  value: string;
  kind: 'ratio' | 'money' | 'currency';
  reportInvalid: ReportInvalid;
  onChange: (value: number | string) => void;
  hideLabel?: boolean;
  placeholder?: string;
  onInvalidChange?: (invalid: boolean) => void;
}) {
  const [focused, setFocused] = createSignal(false);
  const [raw, setRaw] = createSignal('');
  const [error, setError] = createSignal('');
  let input: HTMLInputElement | undefined;
  onCleanup(() => {
    const removed = input;
    // A tree update can dispose the field during rendering.
    if (removed) queueMicrotask(() => props.reportInvalid(removed, false));
    props.onInvalidChange?.(false);
  });

  return <div class="formula-field">
    <label><span class={props.hideLabel ? 'sr-only' : undefined}>{props.label}</span><input ref={input}
      aria-label={props.label} value={focused() || error() ? raw() : props.value}
      placeholder={props.placeholder}
      aria-invalid={error() ? 'true' : undefined} inputmode={props.kind === 'currency' ? 'text' : 'decimal'}
      maxlength={props.kind === 'currency' ? 3 : undefined}
      onFocus={event => { setRaw(event.currentTarget.value); setFocused(true); }}
      onBlur={() => setFocused(false)}
      onInput={event => {
        const text = event.currentTarget.value;
        const currency = text.trim().toUpperCase();
        const value = props.kind === 'currency' ? (/^[A-Z]{3}$/.test(currency) ? currency : undefined)
          : parseNumericInput(text, props.kind === 'ratio');
        const message = value === undefined
          ? (props.kind === 'currency' ? 'Enter a three-letter currency code.' : 'Enter a finite number.')
          : '';
        setRaw(text);
        setError(message);
        props.reportInvalid(event.currentTarget, !!message);
        props.onInvalidChange?.(!!message);
        if (value !== undefined) props.onChange(value);
      }} /></label>
    <Show when={error()}>{message => <p class="formula-inline-error" role="status">{message()}</p>}</Show>
  </div>;
}

function warningText(code: string, count: number): string {
  const label = code === 'division-by-zero' ? 'division by zero'
    : code === 'numeric-domain' ? 'numeric domain' : 'non-finite';
  return `${label}: ${count} row${count === 1 ? '' : 's'}`;
}

export default function CalculatedColumnInspector(props: {
  settings: CalculateColumnSettings;
  cancel: () => void;
  inputPicker?: JSX.Element;
}) {
  const columns = () => props.settings.input.columns;
  const visible = createMemo(() => visibleColumns(props.settings.input));
  const context = createMemo<EditorContext>(() => ({
    columns: columns(), visible: visible(), variables: props.settings.variables, types: new WeakMap(),
  }));
  // Retain the workspace's observed revision for the lifetime of this draft.
  const save = props.settings.save;
  const initial = (() => {
    const decoded = props.settings.command && decodeCalculateColumnPayload(props.settings.command);
    const tree = decoded?.ok ? decoded.payload.expression : defaultExpression(context().visible);
    const diagnostics = decoded && !decoded.ok
      ? [{ severity: 'error' as const, code: 'formula-payload' as const, message: decoded.message }]
      : undefined;
    return { mode: rootMode(tree), draft: { text: formatFormula(tree, context()), tree, diagnostics } };
  })();
  const [label, setLabel] = createSignal(props.settings.command?.label ?? '');
  const [mode, setMode] = createSignal<Mode>(initial.mode);
  const [drafts, setDrafts] = createSignal<Readonly<Partial<Record<Mode, ModeDraft>>>>({ [initial.mode]: initial.draft });
  const [applyError, setApplyError] = createSignal('');
  const [invalidByMode, setInvalidByMode] = createSignal<ReadonlyMap<Mode, ReadonlySet<HTMLElement>>>(new Map());
  let form: HTMLFormElement | undefined;
  let labelInput: HTMLInputElement | undefined;
  const [selection, setSelection] = createSignal<CanvasSelection>();
  const [canvasMessage, setCanvasMessage] = createSignal('');
  const [canvasError, setCanvasError] = createSignal('');
  const [clipboardMenuOpen, setClipboardMenuOpen] = createSignal(false);
  const [helpOpen, setHelpOpen] = createSignal(false);
  const [editorMode, setEditorMode] = createSignal<EditorMode>('structured');
  const [textEditorComponent, setTextEditorComponent] = createSignal<FormulaTextModeFactory>();
  const [textLoadState, setTextLoadState] = createSignal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [textLoadError, setTextLoadError] = createSignal('');
  const [textDraft, setTextDraft] = createSignal(initial.draft.text);
  const [textDiagnostics, setTextDiagnostics] = createSignal<readonly FormulaDiagnostic[]>([]);
  const [textDiagnosticNodes, setTextDiagnosticNodes] =
    createSignal<ReadonlyMap<FormulaDiagnostic, { node: FormulaExpression; root: FormulaExpression }>>(new Map());
  const [undoStack, setUndoStack] = createSignal<readonly DraftSnapshot[]>([]);
  const [redoStack, setRedoStack] = createSignal<readonly DraftSnapshot[]>([]);
  const [referenceCompletion, setReferenceCompletion] = createSignal<ReferenceCompletionState>();
  let wantsTextMode = false;
  let textEditorHandle: FormulaTextModeHandle | undefined;
  let textHost: HTMLDivElement | undefined;
  let textCommitTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingTextCommit: ModeDraft | undefined;
  let canvasElement: HTMLElement | undefined;
  let operatorBuffer = '';
  let operatorBufferTimer: ReturnType<typeof setTimeout> | undefined;
  const [previewSelection, setPreviewSelection] = createSignal<{ key?: RowKey; index?: number }>({
    key: props.settings.initialPreviewRow,
  });
  const [rootExpanded, setRootExpanded] = createSignal(true);
  const noExpandedPaths: ReadonlySet<string> = new Set();
  const [expansionByMode, setExpansionByMode] = createSignal<Partial<Record<Mode, ReadonlySet<string>>>>({});
  const expandedPaths = (guideMode = mode()) => expansionByMode()[guideMode] ?? noExpandedPaths;
  const setExpandedPaths = (paths: ReadonlySet<string>) =>
    setExpansionByMode(current => ({ ...current, [mode()]: paths }));

  const draft = () => drafts()[mode()]!;
  const initialGuideKey = {};
  const rootLeaf = createMemo(() => {
    const tree = drafts().expression?.tree;
    return tree && !isCompositeFormula(tree) ? tree : undefined;
  });
  function prepareDraft(active: ModeDraft) {
    if (!active.tree || active.diagnostics?.length) {
      return { ok: false as const, diagnostics: active.diagnostics ?? [] };
    }
    return prepareFormula(active.tree, context(), {
      outputColumn: props.settings.id, spans: active.spans, numericWorldOutput: true,
    });
  }
  const validation = createMemo(() => {
    const active = draft();
    const diagnostics = new Map<FormulaExpression, FormulaDiagnostic>();
    const entries: { readonly expression: FormulaExpression; readonly diagnostic: FormulaDiagnostic }[] = [];
    const result = active.tree && !active.diagnostics?.length
      ? prepareFormula(active.tree, context(), {
        outputColumn: props.settings.id, spans: active.spans, numericWorldOutput: true, trace: true,
        onDiagnostic: (node, diagnostic) => {
          diagnostics.set(node, diagnostic);
          entries.push({ expression: node, diagnostic });
        },
      })
      : { ok: false as const, diagnostics: active.diagnostics ?? [] };
    return { result, diagnostics, entries };
  });
  const result = () => validation().result;
  const firstDiagnostic = () => {
    const current = result();
    if (current.ok) return undefined;
    const entry = validation().entries[0];
    return entry ? entry.diagnostic : current.diagnostics[0];
  };
  const errorText = () => {
    if (applyError()) return applyError();
    const current = validation();
    if (current.result.ok) return '';
    const entry = current.entries[0];
    const diagnostic = entry?.diagnostic ?? current.result.diagnostics[0];
    if (!diagnostic) return '';
    return formatFormulaDiagnostic(diagnostic, {
      expression: entry?.expression, root: draft().tree, context: context(), text: draft().text,
    });
  };
  const hasInvalidFields = () => !!invalidByMode().get(mode())?.size;
  const canApply = () => result().ok && !hasInvalidFields()
    && (editorMode() !== 'text' || textDiagnostics().length === 0);

  function reportInvalidIn(guideMode: Mode): ReportInvalid {
    return (element, invalid) => {
      setInvalidByMode(current => {
        const fields = current.get(guideMode);
        if (!!fields?.has(element) === invalid) return current;
        const next = new Set(fields);
        if (invalid) next.add(element);
        else next.delete(element);
        return new Map(current).set(guideMode, next);
      });
    };
  }

  function visibleInvalidField() {
    return Array.from(invalidByMode().get(mode()) ?? []).find(field => !field.closest('[hidden]'));
  }

  function focusFirstInvalid() {
    const field = visibleInvalidField();
    if (field) { field.focus(); return; }
    const line = canvasElement?.querySelector<HTMLElement>('.formula-canvas-display[tabindex]:not([hidden])');
    line?.focus();
  }

  function lastValidTree() {
    return result().ok ? draft().tree : draft().lastValidTree;
  }

  function snapshot(state: DraftState = { mode: mode(), drafts: drafts() }): DraftSnapshot {
    const diagnostics = textDiagnostics();
    return {
      ...state, textDiagnostics: diagnostics, textDiagnosticNodes: textDiagnosticNodes(),
      text: editorMode() === 'text' || diagnostics.length ? textDraft() : state.drafts[state.mode]!.text,
    };
  }

  function recordUndo() {
    setUndoStack(stack => [...stack.slice(-99), snapshot()]);
    setRedoStack([]);
  }

  function storeDraft(next: ModeDraft, nextMode = mode(), record = true) {
    const nextDrafts = { ...drafts(), [nextMode]: next };
    if (record && (nextMode !== mode() || draftsDiffer(drafts(), nextDrafts))) recordUndo();
    setDrafts(nextDrafts);
    setMode(nextMode);
    setApplyError('');
    return { mode: nextMode, drafts: nextDrafts };
  }

  function restoreSnapshot(saved: DraftSnapshot) {
    setDrafts(saved.drafts);
    setMode(saved.mode);
    setSelection(undefined);
    setReferenceCompletion(undefined);
    setApplyError('');
    setCanvasError('');
    setCanvasMessage('');
    setTextDiagnostics(saved.textDiagnostics);
    setTextDiagnosticNodes(saved.textDiagnosticNodes);
    setTextDraft(saved.text);
  }

  function undoDraft() {
    const committed = flushTextCommit();
    const stack = undoStack();
    if (!stack.length) return;
    setUndoStack(stack.slice(0, -1));
    setRedoStack([...redoStack(), snapshot(committed)]);
    restoreSnapshot(stack[stack.length - 1]);
    if (editorMode() === 'structured' && document.activeElement === document.body) focusFormulaLine();
  }

  function redoDraft() {
    const committed = flushTextCommit();
    const stack = redoStack();
    if (!stack.length) return;
    setRedoStack(stack.slice(0, -1));
    setUndoStack([...undoStack(), snapshot(committed)]);
    restoreSnapshot(stack[stack.length - 1]);
    if (editorMode() === 'structured' && document.activeElement === document.body) focusFormulaLine();
  }

  function applyGuidedTree(tree: FormulaExpression, resetGuide = false) {
    const nextMode = rootMode(tree);
    storeDraft({
      text: formatFormula(tree, context()), tree, lastValidTree: lastValidTree(),
      guideKey: resetGuide ? {} : drafts()[nextMode]?.guideKey,
    }, nextMode);
  }

  function changeMode(nextMode: Mode) {
    if (nextMode === mode()) return;
    setSelection(undefined);
    setReferenceCompletion(undefined);
    const saved = drafts()[nextMode];
    if (saved) { storeDraft(saved, nextMode); return; }
    const tree = seedModeTree(nextMode, lastValidTree(), context());
    storeDraft({ text: formatFormula(tree, context()), tree }, nextMode);
  }

  async function loadTextMode() {
    if (textLoadState() === 'loading') return;
    if (textLoadState() !== 'ready') {
      setTextLoadState('loading');
      setTextLoadError('');
      try {
        const { createFormulaTextMode } = await import('./formula-text-mode.tsx');
        setTextEditorComponent(() => createFormulaTextMode);
        setTextLoadState('ready');
      } catch {
        setTextLoadState('error');
        setTextLoadError('Unable to load the text editor.');
        return;
      }
    }
    if (!wantsTextMode || !form?.isConnected) return;
    if (visibleInvalidField()) { focusFirstInvalid(); return; }
    if (textDiagnostics().length === 0) setTextDraft(draft().text);
    setSelection(undefined);
    setReferenceCompletion(undefined);
    setEditorMode('text');
    queueMicrotask(() => { if (editorMode() === 'text') textEditorHandle?.focus(); });
  }

  function cancelTextCommit() {
    clearTimeout(textCommitTimer);
    textCommitTimer = undefined;
    pendingTextCommit = undefined;
  }

  function flushTextCommit() {
    const pending = pendingTextCommit;
    cancelTextCommit();
    if (!pending?.tree) return;
    const nextMode = rootMode(pending.tree);
    const guideKey = invalidByMode().get(nextMode)?.size ? {} : drafts()[nextMode]?.guideKey;
    return storeDraft({ ...pending, guideKey, lastValidTree: lastValidTree() }, nextMode, false);
  }

  function requestEditorMode(next: EditorMode) {
    wantsTextMode = next === 'text';
    if (next === editorMode()) return;
    if (next === 'structured') {
      flushTextCommit();
      setEditorMode('structured');
      queueMicrotask(focusFormulaLine);
      return;
    }
    if (visibleInvalidField()) { focusFirstInvalid(); return; }
    void loadTextMode();
  }

  function toggleEditorMode() {
    requestEditorMode(editorMode() === 'text' || (textLoadState() === 'loading' && wantsTextMode)
      ? 'structured' : 'text');
  }

  function updateTextMode(value: string) {
    if (value === textDraft()) return;
    if (!textCommitTimer) recordUndo();
    clearTimeout(textCommitTimer);
    setTextDraft(value);
    setApplyError('');
    setCanvasError('');
    setCanvasMessage('');
    const next = { text: value, ...bindText(value, context()) };
    const nodes = new Map<FormulaDiagnostic, { node: FormulaExpression; root: FormulaExpression }>();
    const prepared = next.tree
      ? prepareFormula(next.tree, context(), {
        outputColumn: props.settings.id, spans: next.spans, numericWorldOutput: true,
        onDiagnostic: (node, diagnostic) => nodes.set(diagnostic, { node, root: next.tree! }),
      })
      : prepareDraft(next);
    setTextDiagnostics(prepared.ok ? [] : prepared.diagnostics);
    setTextDiagnosticNodes(prepared.ok ? new Map() : nodes);
    pendingTextCommit = prepared.ok ? next : undefined;
    textCommitTimer = setTimeout(flushTextCommit, 120);
  }

  const selectedValue = createMemo(() => {
    const current = selection();
    if (!current || current.kind !== 'value') return undefined;
    const expression = formulaNodeAtPath(draft().tree, current.path);
    return expression ? { ...current, expression } : undefined;
  });
  const selectedExpression = () => selectedValue()?.expression;
  const clearSelection = (discard = false) => {
    const invalid = discard ? undefined : visibleInvalidField();
    if (invalid) { invalid.focus(); return false; }
    setSelection(undefined);
    setReferenceCompletion(undefined);
    return true;
  };
  function selectedSlot(): ValueSlot | undefined {
    const current = selectedValue();
    if (!current || (!rootExpanded() && current.path !== '')) return undefined;
    return { expression: current.expression, accepts: current.accepts, finishPaste: () => setSelection(undefined) };
  }
  const selectPart: SelectPart = next => {
    const invalid = visibleInvalidField();
    if (invalid) { invalid.focus(); return; }
    setCanvasError('');
    setCanvasMessage('');
    if (referenceCompletion()?.path !== next.path) setReferenceCompletion(undefined);
    setSelection(next);
  };
  function togglePath(path: string, close = expandedPaths().has(path)) {
    const current = expandedPaths();
    if (!close) {
      setExpandedPaths(new Set([...current, path]));
      return;
    }
    const prefix = `${path}/`;
    const active = selection();
    if (active?.path.startsWith(prefix)) setSelection(undefined);
    setExpandedPaths(new Set([...current].filter(open => open !== path && !open.startsWith(prefix))));
  }
  function toggleRoot() {
    if (hasInvalidFields()) { focusFirstInvalid(); return; }
    if (rootExpanded()) {
      setSelection(undefined);
      setExpandedPaths(noExpandedPaths);
    }
    setRootExpanded(value => !value);
    queueMicrotask(focusFormulaLine);
  }

  function replaceAtPath(path: string, next: FormulaExpression) {
    const root = draft().tree;
    if (!root) return;
    if (!path) {
      if (isCompositeFormula(next)) {
        setSelection(undefined);
        setRootExpanded(true);
      }
      applyGuidedTree(next);
      return;
    }
    const current = formulaNodeAtPath(root, path);
    if (!current) return;
    applyGuidedTree(replaceFormulaNode(root, current, next));
  }

  function wrapAtPath(path: string, operation: FormulaOperationChoice) {
    const root = draft().tree;
    if (!root) return;
    const current = formulaNodeAtPath(root, path);
    if (!current) return;
    const next = wrapWithOperation(current, operation, context());
    const type = inferType(next, context());
    const slot = selectedSlot();
    if (type && slot?.accepts(type)) replaceAtPath(path, next);
  }

  function visibleTokenButtons(): HTMLButtonElement[] {
    if (!canvasElement) return [];
    return Array.from(canvasElement.querySelectorAll<HTMLButtonElement>('.formula-token-button'))
      .filter(button => button.closest('[hidden]') === null && button.getClientRects().length > 0);
  }

  function moveTokenFocus(current: HTMLElement, direction: 1 | -1) {
    const buttons = visibleTokenButtons();
    const index = buttons.indexOf(current as HTMLButtonElement);
    if (index < 0) return;
    const next = buttons[(index + direction + buttons.length) % buttons.length];
    next?.focus();
  }

  function focusFocusedEditor(token: HTMLElement) {
    if (visibleInvalidField()) { focusFirstInvalid(); return; }
    const row = token.closest('.formula-row');
    const field = row?.querySelector<HTMLElement>(
      '.formula-inline-editor:not([hidden]) input, .formula-inline-editor:not([hidden]) select, .formula-inline-editor:not([hidden]) textarea',
    );
    field?.focus();
  }

  function selectTokenForAction(token: HTMLButtonElement, action: (path: string) => void) {
    const path = token.closest<HTMLElement>('[data-formula-path]')?.dataset.formulaPath ?? '';
    token.click();
    queueMicrotask(() => {
      const current = selection();
      if (current?.kind === 'value' && current.path === path) action(path);
    });
  }

  function replaceFocusedNumber(token: HTMLButtonElement, digit: string) {
    const path = token.closest<HTMLElement>('[data-formula-path]')?.dataset.formulaPath ?? '';
    const node = formulaNodeAtPath(draft().tree, path);
    if (!node || node.kind !== 'fixed' || (node.type !== 'ratio' && node.type !== 'money')) return;
    selectTokenForAction(token, () => {
      const input = token.closest('.formula-row')?.querySelector<HTMLInputElement>(
        '.formula-inline-editor:not([hidden]) input[aria-label$=" value"]',
      );
      if (!input) return;
      // Seed the focused field with the first digit so subsequent typing appends to it.
      input.value = digit;
      input.focus();
      input.setSelectionRange(digit.length, digit.length);
      replaceAtPath(path, { ...node, value: Number(digit) });
    });
  }

  function canvasKeyDown(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const token = target.closest<HTMLButtonElement>('.formula-token-button');
    if (!token) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      moveTokenFocus(token, 1);
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveTokenFocus(token, -1);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      token.click();
      queueMicrotask(() => focusFocusedEditor(token));
      return;
    }
    if (token.closest('.formula-cutoff-row')) return;
    if (token.classList.contains('formula-operator-button')) return;
    const path = token.closest<HTMLElement>('[data-formula-path]')?.dataset.formulaPath ?? '';
    const node = formulaNodeAtPath(draft().tree, path);
    if (!node) return;
    if (event.key === '[' || event.key === '{') {
      if (isCompositeFormula(node)) return;
      event.preventDefault();
      selectTokenForAction(token, selectedPath => {
        if (selectedPath === path) setReferenceCompletion({ path, opening: event.key as '[' | '{', query: '', active: 0 });
      });
      return;
    }
    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      replaceFocusedNumber(token, event.key);
      return;
    }
    if (operatorSymbols[event.key]) {
      event.preventDefault();
      selectTokenForAction(token, selectedPath => {
        if (selectedPath === path) wrapAtPath(path, operatorSymbols[event.key]);
      });
      return;
    }
    if (/^[A-Za-z]$/.test(event.key)) {
      const candidate = `${operatorBuffer}${event.key}`.toUpperCase();
      const prefixes = Object.keys(operatorKeywords);
      if (!prefixes.some(keyword => keyword.startsWith(candidate))) {
        operatorBuffer = '';
        return;
      }
      event.preventDefault();
      operatorBuffer = candidate;
      if (operatorBufferTimer) clearTimeout(operatorBufferTimer);
      const matched = operatorKeywords[operatorBuffer];
      if (matched) {
        operatorBuffer = '';
        selectTokenForAction(token, selectedPath => {
          if (selectedPath === path) wrapAtPath(path, matched);
        });
        return;
      }
      operatorBufferTimer = setTimeout(() => { operatorBuffer = ''; }, 1000);
    }
  }

  const previewPosition = createMemo(() => {
    const { key, index } = previewSelection();
    return resolvePreviewRow(props.settings.input.rows, key, index);
  });
  const previewRow = () => previewPosition()?.row;
  const previewRowIndex = () => previewPosition()?.index ?? -1;
  let previewPicker: HTMLSelectElement | undefined;
  createEffect(() => previewPosition(), position => {
    if (previewPicker) previewPicker.selectedIndex = position?.index ?? -1;
    const current = previewSelection();
    if (current.key !== position?.row.key || current.index !== position?.index) {
      setPreviewSelection({ key: position?.row.key, index: position?.index });
    }
  });
  const rootEvaluation = createMemo<RowEvaluation | { readonly status: 'awaiting' }>(() => {
    const tree = draft().tree, row = previewRow();
    const active = result();
    if (!tree || !row || hasInvalidFields() || !active.ok) return { status: 'awaiting' };
    return evaluateFormulaForRow({
      expression: tree, context: context(), row, rowIndex: previewRowIndex(), prepared: active.prepared,
      activeDraw: props.settings.activeDraw, activeDrawStatus: props.settings.activeDrawStatus,
    });
  });
  const selectedEvaluation = createMemo<RowEvaluation | undefined>(() => {
    const selection = selectedSlot(), row = previewRow();
    if (!selection || !row || hasInvalidFields()) return undefined;
    return evaluateFormulaForRow({
      expression: selection.expression, context: context(), row, rowIndex: previewRowIndex(),
      activeDraw: props.settings.activeDraw, activeDrawStatus: props.settings.activeDrawStatus,
    });
  });
  const readPreview = (expression: FormulaExpression): string | undefined => {
    if (!previewRow()) return 'No rows';
    if (validation().diagnostics.get(expression)) return undefined;
    const activeSelection = selectedExpression();
    const root = rootEvaluation();
    const isRoot = expression === draft().tree;
    const focused = !isRoot && activeSelection && containsFormulaNode(activeSelection, expression);
    const evaluation = focused ? selectedEvaluation() : root;
    if (evaluation?.status === 'loading') return 'Loading…';
    if (evaluation?.status === 'error') return 'Unavailable';
    if (evaluation?.status === 'ready') {
      const trace = evaluation.evaluation;
      if (trace.skipped.has(expression)) return 'Skipped';
      if (trace.values.has(expression)) return displayFormulaValue(trace.values.get(expression));
    }
    return undefined;
  };

  const renderTag: RenderTag = (expression, options) => {
    const isRoot = () => expression === draft().tree;
    const selected = () => selectedExpression() === expression || (isRoot() && !selectedSlot());
    const tag = createMemo(() => {
      const diagnostic = validation().diagnostics.get(expression);
      if (diagnostic) {
        return {
          state: 'error', display: 'Invalid',
          detail: formatFormulaDiagnostic(diagnostic, {
            expression, root: draft().tree, context: context(), text: draft().text,
          }),
        };
      }
      if (!previewRow()) return { state: 'empty', display: 'No rows' };

      const selection = selectedExpression();
      const root = rootEvaluation();
      const focused = !isRoot() && selection && containsFormulaNode(selection, expression);
      const evaluation = focused ? selectedEvaluation() : root;
      if (evaluation?.status === 'loading') return { state: 'loading', display: 'Loading…' };
      if (evaluation?.status === 'error') return { state: 'error', display: 'Unavailable', detail: evaluation.message };
      if (evaluation?.status === 'ready') {
        const trace = evaluation.evaluation;
        if (trace.skipped.has(expression)) return { state: 'skipped', display: 'Skipped' };
        if (trace.values.has(expression)) {
          const ownWarning = trace.warningCodes.get(expression);
          const warnings = isRoot() || selected() ? trace.warnings : ownWarning ? [{ code: ownWarning, count: 1 }] : [];
          const warning = warnings.map(item => warningText(item.code, item.count)).join(', ');
          const type = inferType(expression, context());
          const skipped = focused && root.status === 'ready' && root.evaluation.skipped.has(expression);
          const detail = [type && typeLabel(type), skipped && 'Skipped in surrounding formula'].filter(Boolean).join(' · ');
          return { state: 'value', display: displayFormulaValue(trace.values.get(expression)), detail, warning };
        }
      }
      return { state: 'awaiting', display: 'Awaiting input' };
    });
    return <span class="formula-value-wrap" data-selected={selected() ? 'true' : undefined}>
      <span class={`formula-value-tag formula-value-${tag().state}`} data-formula-value={tag().state}
        title={tag().detail || undefined}
        aria-label={[`Value of ${options.label}: ${tag().display}`, tag().detail].filter(Boolean).join(' · ')}>{tag().display}</span>
      <Show when={tag().warning}>{warning =>
        <span class="formula-value-warning" role="img" aria-label={`Warnings: ${warning()}`} title={warning()}>⚠</span>
      }</Show>
      <Show when={tag().state === 'error' && tag().detail}>{problem =>
        <span class="formula-part-error" role="alert">{problem()}</span>
      }</Show>
      <Show when={options.composite}>
        <button type="button" class="formula-value-chevron"
          aria-label={`${options.expanded ? 'Collapse' : 'Open'} ${options.label} expression`}
          aria-expanded={options.expanded ? 'true' : 'false'}
          onClick={event => { event.stopPropagation(); options.toggle(); }}>{options.expanded ? '▾' : '◀'}</button>
      </Show>
    </span>;
  };

  async function copyText(text: string | undefined, label: string) {
    if (text === undefined) return;
    try {
      await navigator.clipboard.writeText(text);
      setCanvasError('');
      setCanvasMessage(`${label} copied.`);
    } catch (cause) {
      setCanvasMessage('');
      setCanvasError(cause instanceof Error ? cause.message : 'Unable to write to the clipboard.');
    }
  }

  function pasteValue(text: string, selection?: ValueSlot) {
    if (selection && visibleInvalidField()) { focusFirstInvalid(); return; }
    setCanvasError('');
    setCanvasMessage('');
    const bound = bindText(text, context());
    if (!bound.tree) {
      setCanvasError(bound.diagnostics?.[0]?.message ?? 'The pasted text is not a valid formula.');
      return;
    }
    const current = draft().tree;
    const candidate = selection && current ? replaceFormulaNode(current, selection.expression, bound.tree) : bound.tree;
    const prepared = prepareFormula(candidate, context(), {
      outputColumn: props.settings.id, numericWorldOutput: true,
    });
    if (!prepared.ok) {
      setCanvasError(prepared.diagnostics.map(item => item.message).join(' '));
      return;
    }
    if (selection) {
      const type = inferType(bound.tree, context());
      if (!type || !selection.accepts(type)) {
        setCanvasError('This formula type is incompatible with the slot.');
        return;
      }
    }
    if (!selection) setSelection(undefined);
    applyGuidedTree(candidate, !selection || (selection.expression === current && hasInvalidFields()));
    selection?.finishPaste();
    setCanvasMessage(selection ? 'Pasted into the selected part.' : 'Pasted formula.');
  }

  async function pasteFromClipboard(intoPart: boolean) {
    const activeSelection = intoPart ? selectedSlot() : undefined;
    if (intoPart && !activeSelection) return;
    const startingMode = editorMode();
    const startingText = textDraft();
    const startingDraft = draft();
    const startingPath = selection()?.kind === 'value' ? selection()?.path : undefined;
    try {
      const text = await navigator.clipboard.readText();
      const current = selection();
      if (startingMode !== editorMode()) return;
      if (startingMode === 'text') {
        if (startingText === textDraft()) {
          flushTextCommit();
          updateTextMode(text);
        }
        return;
      }
      if (startingDraft !== draft() || (intoPart && (current?.kind !== 'value' || current.path !== startingPath))) return;
      pasteValue(text, activeSelection);
    } catch (cause) {
      setCanvasMessage('');
      setCanvasError(cause instanceof Error ? cause.message : 'Unable to read or paste clipboard text.');
    }
  }

  function focusedTokenPath(): string | undefined {
    const token = (document.activeElement as HTMLElement | null)?.closest('.formula-token-button');
    return token?.closest<HTMLElement>('[data-formula-path]')?.dataset.formulaPath;
  }

  function canvasPaste(event: ClipboardEvent) {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    const slot = target.closest<HTMLElement>('[data-formula-path]');
    const slotPath = slot?.dataset.formulaPath ?? focusedTokenPath();
    const activeSelection = selectedSlot();
    if (slotPath !== undefined) {
      const node = formulaNodeAtPath(draft().tree, slotPath);
      if (!node) {
        setCanvasMessage('');
        setCanvasError('Complete the formula before pasting into this part.');
        return;
      }
      const pasteSelection: ValueSlot = activeSelection?.expression === node
        ? activeSelection
        : { expression: node, accepts: () => true, finishPaste: () => setSelection(undefined) };
      pasteValue(text, pasteSelection);
      return;
    }
    if (editorMode() === 'text') {
      flushTextCommit();
      updateTextMode(text);
    } else pasteValue(text, undefined);
  }

  function canvasCopy(event: ClipboardEvent) {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    if (editorMode() === 'text' && event.clipboardData) {
      event.preventDefault();
      event.clipboardData.setData('text/plain', textDraft());
      return;
    }
    const activeSelection = selectedSlot();
    const slot = target.closest<HTMLElement>('[data-formula-path]');
    const slotPath = slot?.dataset.formulaPath ?? focusedTokenPath();
    const activePath = selection()?.kind === 'value' ? selection()?.path : undefined;
    const expression = slotPath !== undefined
      ? (activeSelection && slotPath === activePath
        ? activeSelection.expression
        : formulaNodeAtPath(draft().tree, slotPath))
      : draft().tree;
    if (!expression || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', formatFormula(expression, context()));
    setCanvasError('');
    setCanvasMessage(slotPath !== undefined ? 'Selected part copied.' : 'Formula copied.');
  }

  const preview = createMemo(() => {
    if (hasInvalidFields()) return { error: 'Preview is unavailable until the guided inputs are valid.' };
    const active = result();
    if (!active.ok) return { error: 'Preview is unavailable until the formula is valid.' };
    try {
      const rows = props.settings.input.rows.slice(0, 5);
      const warnings = createFormulaWarningCollector(props.settings.id);
      const worldColumns = new Set(active.prepared.worldVarying
        ? columns().filter(column => column.worldVarying).map(column => column.id) : []);
      const values = rows.map((row, index) => {
        const readCell = formulaRowReader(row.cells);
        const read = (columnId: ColumnId) => {
          if (!worldColumns.has(columnId)) return readCell(columnId);
          const value = props.settings.activeDraw?.(columnId, row.key, index);
          if (value === undefined) throw new Error('Preview is waiting for the active draw of the input revision.');
          return value;
        };
        return { key: row.key, value: evaluateFormula(active.prepared, read, { warnings, row: row.key }) };
      });
      return { type: active.prepared.type, values, warnings: warnings.warnings() };
    } catch (cause) {
      return { error: cause instanceof Error ? cause.message : 'Preview failed.' };
    }
  });

  function apply() {
    const committed = flushTextCommit();
    if (editorMode() === 'text' && textDiagnostics().length) {
      setCanvasError('Fix the text formula before applying.');
      return;
    }
    const active = committed ? committed.drafts[committed.mode]! : draft();
    const validated = prepareDraft(active);
    if (hasInvalidFields() || !validated.ok || !active.tree) {
      focusFirstInvalid();
      return;
    }
    const name = label().trim();
    if (!name) { setApplyError('Enter a column name.'); labelInput?.focus(); return; }
    const command: CalculateColumnCommand = {
      kind: 'calculate-column', id: props.settings.id, label: name,
      formula: { version: formulaVersion, expression: active.tree },
    };
    try {
      save(command);
      setApplyError('');
    } catch (cause) {
      setApplyError(cause instanceof Error ? cause.message : 'Unable to apply the calculation.');
    }
  }

  function focusFormulaLine() {
    const lines = Array.from(canvasElement?.querySelectorAll<HTMLElement>('.formula-canvas-display[tabindex]') ?? []);
    const line = lines.find(element => element.closest('[hidden]') === null && element.getClientRects().length > 0);
    line?.focus();
  }
  function closeHelp() {
    setHelpOpen(false);
    queueMicrotask(focusFormulaLine);
  }
  const keyboardModifier = () => {
    if (typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)) return '⌘';
    return 'Ctrl+';
  };
  const keyboardHint = () => {
    const mod = keyboardModifier();
    if (editorMode() === 'text' && textDiagnostics().length) {
      return `Text formula has ${textDiagnostics().length} error${textDiagnostics().length === 1 ? '' : 's'} · fix it or switch to Structured · Cancel discards changes`;
    }
    if (editorMode() === 'text') {
      return `Text mode · ${mod}E returns to Structured · ${mod}Z undo · type [ for columns and { for globals`;
    }
    const current = selection();
    if (current?.kind === 'value') {
      const node = formulaNodeAtPath(draft().tree, current.path);
      if (node) {
        const text = formatStructuredOperand(node, context());
        const type = inferType(node, context());
        return `Selected ${text}${type ? ` (${typeLabel(type)})` : ''} · [ columns · { globals · number replaces · operator wraps · Backspace removes · Esc closes`;
      }
    }
    if (current?.kind === 'operation') {
      return 'Operation selected · choose or type an operator · Backspace unwraps to a compatible operand · Esc closes';
    }
    if (current?.kind === 'cutoff') {
      return `Cutoff ${current.index + 1} selected · choose Fixed or Global and edit its value · Esc closes`;
    }
    return `Arrows or Tab select a token · Enter edits · [ columns · { globals · operator wraps · ${mod}Z undo · ${mod}E Text`;
  };
  const windowKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest?.('.cm-editor')) return;
    const insideCanvas = !!target?.closest?.('.formula-canvas');
    const insideForm = !!target && !!form && form.contains(target);
    const active = document.activeElement;
    if (!insideCanvas && !insideForm && active !== document.body && active !== document.documentElement) return;
    const key = event.key.toLowerCase();
    if (key === 'e') { event.preventDefault(); toggleEditorMode(); return; }
    if (!insideCanvas && target?.closest?.('input, textarea, select')) return;
    if (key === 'z') { event.preventDefault(); if (event.shiftKey) redoDraft(); else undoDraft(); return; }
    if (key === 'y') { event.preventDefault(); redoDraft(); }
  };
  window.addEventListener('keydown', windowKeyDown);
  onCleanup(() => window.removeEventListener('keydown', windowKeyDown));
  createEffect(() => ({
    factory: textEditorComponent(),
    text: textDraft(),
    columns: context().visible,
    variables: context().variables,
    diagnostics: textDiagnostics(),
  }), state => {
    if (!state.factory || !textHost) return;
    if (!textEditorHandle) {
      textEditorHandle = state.factory({
        host: textHost, text: state.text, columns: state.columns, variables: state.variables,
        diagnostics: state.diagnostics, onChange: updateTextMode, onToggleMode: toggleEditorMode,
        onUndo: undoDraft, onRedo: redoDraft,
        tokenize: tokenizeFormula, findSuggestionContext, referenceText,
        completionFilter: (text, start, end) => {
          const expectation = textReferenceExpectation(text, start, end, context());
          return expectation && (value => matchesExpectation('label' in value ? columnType(value) : variableType(value), expectation));
        },
      });
    } else {
      textEditorHandle.update({
        text: state.text, columns: state.columns, variables: state.variables, diagnostics: state.diagnostics,
      });
    }
  });
  onCleanup(() => {
    cancelTextCommit();
    if (operatorBufferTimer) clearTimeout(operatorBufferTimer);
    textEditorHandle?.destroy();
  });

  return <form ref={form} class="group-inspector calculated-column-inspector" aria-label="Calculated column settings"
    onSubmit={event => { event.preventDefault(); apply(); }} onInput={() => setApplyError('')}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target as HTMLElement;
      if (helpOpen()) {
        event.preventDefault();
        event.stopPropagation();
        closeHelp();
        return;
      }
      if (clipboardMenuOpen()) {
        event.preventDefault();
        event.stopPropagation();
        setClipboardMenuOpen(false);
        return;
      }
      if (selection()) {
        event.preventDefault();
        event.stopPropagation();
        clearSelection();
        return;
      }
      if (referenceCompletion()) {
        event.preventDefault();
        event.stopPropagation();
        setReferenceCompletion(undefined);
        return;
      }
      if (target.closest('.formula-canvas')) {
        event.preventDefault();
        event.stopPropagation();
        focusFormulaLine();
        return;
      }
      props.cancel();
    }}>
    <h3 class="operator-label"><OperatorIcon operation="table.calculate-column" />Calculated column</h3>
    {props.inputPicker ?? <p class="muted">Input: {props.settings.inputLabel}</p>}
    <label>Column name <input ref={labelInput} autofocus value={label()} onInput={event => { setLabel(event.currentTarget.value); setApplyError(''); }} /></label>
    <label hidden={editorMode() === 'text'}>Mode <select aria-label="Mode" value={mode()} onChange={event => changeMode(event.currentTarget.value as Mode)}>
      <For each={modeOptions}>{item => <option value={item.value}>{item.label}</option>}</For>
    </select></label>
    <section ref={element => { canvasElement = element; }} class="formula-canvas" aria-label="Formula canvas"
      tabindex={-1} onPaste={canvasPaste} onCopy={canvasCopy} onKeyDown={canvasKeyDown}>
      <div class="formula-canvas-top">
        <div class="formula-overflow">
          <button type="button" class="formula-overflow-button" aria-label="Formula actions"
            aria-haspopup="true" aria-expanded={clipboardMenuOpen() ? 'true' : 'false'}
            onClick={() => setClipboardMenuOpen(open => !open)}>⋯</button>
          <Show when={clipboardMenuOpen()}>
            <div class="formula-overflow-menu" role="group" aria-label="Formula actions menu">
              <div role="group" aria-label="Formula clipboard">
                <button type="button" disabled={editorMode() === 'structured' && !draft().tree}
                  onClick={() => {
                    const tree = draft().tree;
                    void copyText(editorMode() === 'text' ? textDraft() : tree && formatFormula(tree, context()), 'Formula');
                  }}>Copy formula</button>
                <button type="button" disabled={!selectedExpression()} onClick={() => {
                  const part = selectedExpression();
                  if (part) void copyText(formatFormula(part, context()), 'Selected part');
                }}>Copy selected part</button>
                <button type="button" onClick={() => void pasteFromClipboard(false)}>Paste formula</button>
                <button type="button" disabled={!selectedExpression()} onClick={() => void pasteFromClipboard(true)}>Paste into selected part</button>
              </div>
              <div class="formula-overflow-history" role="group" aria-label="Formula history">
                <button type="button" disabled={!undoStack().length} onClick={undoDraft}>Undo</button>
                <button type="button" disabled={!redoStack().length} onClick={redoDraft}>Redo</button>
              </div>
            </div>
          </Show>
        </div>
        <div class="formula-editor-mode" role="group" aria-label="Formula editor">
          <button type="button" aria-pressed={editorMode() === 'structured' ? 'true' : 'false'}
            onClick={() => { setClipboardMenuOpen(false); requestEditorMode('structured'); }}>Structured</button>
          <button type="button" aria-pressed={editorMode() === 'text' ? 'true' : 'false'}
            onClick={() => { setClipboardMenuOpen(false); requestEditorMode('text'); }}>Text</button>
          <button type="button" class="formula-help-button" aria-label="Formula help"
            aria-expanded={helpOpen() ? 'true' : 'false'} aria-controls="formula-help-panel"
            onClick={() => setHelpOpen(open => !open)}>?</button>
        </div>
        <div class="formula-preview-row-bar">
          <Show when={props.settings.input.rows.length} fallback={<p class="muted" role="status">No rows in the input.</p>}>
            <label>Preview row
              <select aria-label="Preview row" ref={previewPicker}
                onChange={event => setPreviewSelection({
                  key: event.currentTarget.value as RowKey, index: event.currentTarget.selectedIndex,
                })}>
                <For each={props.settings.input.rows}>{(row, index) =>
                  <option value={row.key}>Row {index() + 1}</option>}
                </For>
              </select>
            </label>
          </Show>
        </div>
      </div>
      <Show when={helpOpen()}>
        <div id="formula-help-panel" class="formula-help-panel" role="dialog" aria-label="Formula help">
          <div class="formula-help-header">
            <strong>Formula help</strong>
            <button type="button" class="formula-help-close" onClick={closeHelp}>Close formula help</button>
          </div>
          <p class="formula-help-section"><strong>Keyboard shortcuts</strong></p>
          <ul class="formula-help-list">
            <li><kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> — move between visible tokens, operators, and cutoffs</li>
            <li><kbd>Tab</kbd> / <kbd>Shift+Tab</kbd> — move through controls in focus order</li>
            <li><kbd>Enter</kbd> — edit the focused token or open its chooser</li>
            <li><kbd>Escape</kbd> — close the token editor or return focus to the formula line</li>
            <li><kbd>Backspace</kbd> / <kbd>Delete</kbd> — unwrap an operator or clear a composite child, preserving its sibling</li>
            <li><kbd>[</kbd> — choose a compatible column; <kbd>{'{'}</kbd> — choose a compatible global</li>
            <li><kbd>0</kbd>–<kbd>9</kbd> — replace a focused numeric literal</li>
            <li><kbd>+</kbd> <kbd>-</kbd> <kbd>*</kbd> <kbd>/</kbd> <kbd>&gt;</kbd> <kbd>&lt;</kbd> <kbd>=</kbd> or keywords <kbd>AND</kbd> <kbd>OR</kbd> <kbd>NOT</kbd> <kbd>ABS</kbd> <kbd>SQUARE</kbd> <kbd>SQRT</kbd> <kbd>POW</kbd> <kbd>ROOT</kbd> <kbd>MIN</kbd> <kbd>MAX</kbd> <kbd>CONVERT</kbd> — wrap the focused operand</li>
            <li><kbd>{keyboardModifier()}E</kbd> (Mod+E; ⌘E on macOS, Ctrl+E elsewhere) — toggle Structured and Text mode</li>
            <li><kbd>{keyboardModifier()}Z</kbd> (Mod+Z) — undo; <kbd>{keyboardModifier()}Shift+Z</kbd> (Mod+Shift+Z) or <kbd>{keyboardModifier()}Y</kbd> (Mod+Y) — redo</li>
            <li><kbd>{keyboardModifier()}C</kbd> / <kbd>{keyboardModifier()}V</kbd> (Mod+C / Mod+V) — copy/paste the focused token or the whole formula</li>
            <li>Text mode: type <kbd>[</kbd> or <kbd>{'{'}</kbd> for completion, use <kbd>↑</kbd>/<kbd>↓</kbd> and <kbd>Enter</kbd> to choose, <kbd>Escape</kbd> to dismiss.</li>
          </ul>
          <p><strong>References:</strong> <code>[Column name]</code> or <code>{'{Global name}'}</code>; escape a closing bracket with a backslash, or use <code>COLUMN_ID("id")</code> / <code>GLOBAL_ID("id")</code> for duplicate names.</p>
          <p><strong>Currency conversion:</strong> <code>CONVERT(amount, rate, "EUR")</code> converts a money amount with a ratio rate; the rate is target currency per source unit.</p>
          <p><strong>Operators and examples:</strong></p>
          <For each={groupedOperationItems}>{group =>
            <div class="formula-help-operation-group" role="group" aria-label={`${group.category} examples`}>
              <p><strong>{group.category}</strong></p>
              <ul class="formula-help-operations">
                <For each={group.items}>{item =>
                  <li><code>{item.symbol}</code> <strong>{item.label}</strong> — <code>{operationExample(item.value)}</code></li>}
                </For>
              </ul>
            </div>
          }</For>
          <p><strong>Preview and current row:</strong> Use <strong>Preview row</strong> to choose the input row. The value tag at the right shows that row's result, inferred type, and any skipped state or warnings. Selecting a token previews that part on its own without changing the surrounding formula's result.</p>
        </div>
      </Show>
      <Show when={textLoadError()}>
        <p role="alert" class="formula-canvas-error" aria-label="Text editor error">{textLoadError()}</p>
      </Show>
      <Show when={textLoadState() === 'loading'}>
        <p role="status" class="formula-canvas-message">Loading text editor…</p>
      </Show>
      <Show when={canvasMessage()}><p role="status" class="formula-canvas-message">{canvasMessage()}</p></Show>
      <Show when={canvasError()}><p role="alert" class="formula-canvas-error">{canvasError()}</p></Show>
      <p class="formula-keyboard-hint" role="status" aria-live="polite">{keyboardHint()}</p>
      <Show when={editorMode() === 'structured' && !draft().tree}>
        <div class="formula-canvas-display" tabindex="0">
          <code class="formula-display" aria-label="Compact formula">{draft().text}</code>
          <span class="formula-value-tag formula-value-awaiting" data-formula-value="awaiting">Awaiting input</span>
        </div>
        <p class="formula-token-guidance" role="status">
          Pick a column like [Revenue] to start, or switch to Text mode and type a formula.
        </p>
      </Show>
      <Show when={editorMode() === 'structured' && draft().tree && isCompositeFormula(draft().tree!)}>
        <div class="formula-canvas-display" tabindex="0">
          <FormulaTokens text={formatStructuredFormula(draft().tree!, context())} label="Compact formula" />
          {renderTag(draft().tree!, {
            label: 'Formula', composite: true, get expanded() { return rootExpanded(); }, toggle: toggleRoot,
          })}
        </div>
      </Show>
      <Show when={rootLeaf() && (drafts().expression?.guideKey ?? initialGuideKey)} keyed>{_key =>
        <div class="formula-canvas-display formula-canvas-leaf" tabindex="0" hidden={editorMode() !== 'structured' || mode() !== 'expression' || !draft().tree}>
          <FormulaRow node={rootLeaf()!} path="" depth={0} roleLabel="Formula" expectation="any"
            compactLabel={mode() === 'expression'}
            context={context} readPreview={readPreview}
            referenceCompletion={referenceCompletion} setReferenceCompletion={setReferenceCompletion}
            selection={selection} selectPart={selectPart} clearSelection={clearSelection}
            reportInvalid={reportInvalidIn('expression')} renderTag={renderTag}
            expandedPaths={() => noExpandedPaths} togglePath={togglePath}
            onChange={next => {
              if (isCompositeFormula(next)) {
                clearSelection();
                setRootExpanded(true);
              }
              applyGuidedTree(next);
            }} />
        </div>
      }</Show>
      <div class="formula-structured" hidden={editorMode() !== 'structured'}>
        <Show when={errorText()}>
          <p role="alert" aria-label="Calculation error">{errorText()}</p>
        </Show>
        <div class="formula-guides" hidden={!rootExpanded() || !draft().tree || !isCompositeFormula(draft().tree!)}>
          <For each={modeOptions}>{option => {
            const initialKey = {};
            const authored = createMemo(() => drafts()[option.value]);
            const guideTree = () => {
              const current = authored();
              return current?.tree && rootMode(current.tree) === option.value ? current.tree : current?.lastValidTree;
            };
            const reportInvalid = reportInvalidIn(option.value);
            return <Show when={authored() && (authored()?.guideKey ?? initialKey)} keyed>{_key =>
              <div role="group" aria-label="Formula guide" hidden={mode() !== option.value}>
                <Show when={guideTree()} fallback={<p class="muted">Complete the formula text to edit it with the guide.</p>}>{tree =>
                  <FormulaChildren node={tree()} path="" depth={0} expectation="any"
                    context={context} readPreview={readPreview} selection={selection} selectPart={selectPart} clearSelection={clearSelection}
                    referenceCompletion={referenceCompletion} setReferenceCompletion={setReferenceCompletion}
                    onChange={applyGuidedTree} reportInvalid={reportInvalid}
                    renderTag={renderTag} expandedPaths={() => expandedPaths(option.value)} togglePath={togglePath} />
                }</Show>
              </div>
            }</Show>;
          }}</For>
        </div>
      </div>
      <div class="formula-text-mode" hidden={editorMode() !== 'text'}>
        <Show when={editorMode() === 'text' && draft().tree}>{tree =>
          <div class="formula-canvas-display" tabindex="0">
            {renderTag(tree(), { label: 'Formula', composite: false, expanded: false, toggle: () => {} })}
          </div>
        }</Show>
        <div ref={element => { textHost = element; }} class="formula-codemirror" />
        <Show when={textDiagnostics().length}>
          <ul class="formula-diagnostics" role="alert" aria-label="Formula diagnostics">
            <For each={textDiagnostics()}>{diagnostic => <li>{formatFormulaDiagnostic(diagnostic, {
              expression: textDiagnosticNodes().get(diagnostic)?.node, root: textDiagnosticNodes().get(diagnostic)?.root,
              context: context(), text: textDraft(),
            })}</li>}</For>
          </ul>
        </Show>
      </div>
    </section>
    <section class="formula-preview" aria-label="Calculation preview">
      <h3>Preview</h3>
      <Show when={preview().type} fallback={<p class="formula-preview-error">{preview().error}</p>}>
        <p aria-label="Inferred type">{typeLabel(preview().type!)} · first five rows</p>
        <Show when={preview().values?.length} fallback={<p class="muted">No rows in the observed input.</p>}>
          <ul class="formula-preview-values">
            <For each={preview().values}>{row => <li>{row.value == null ? 'null' : String(row.value)}</li>}</For>
          </ul>
        </Show>
        <Show when={preview().warnings?.length}>
          <div class="formula-preview-warnings">
            <For each={preview().warnings}>{warning => <p>{warningText(warning.code, warning.count)}</p>}</For>
          </div>
        </Show>
      </Show>
    </section>
    <div class="prompt-actions">
      <button type="button" data-action="cancel" onClick={props.cancel}>Cancel</button>
      <button type="submit" data-action="apply" disabled={!canApply()}>Apply</button>
    </div>
  </form>;
}

function childPath(base: string, segment: string | number): string {
  return base ? `${base}/${segment}` : String(segment);
}

interface TreeProps {
  readonly context: ContextGetter;
  readonly readPreview: (expression: FormulaExpression) => string | undefined;
  readonly selection: () => CanvasSelection | undefined;
  readonly selectPart: SelectPart;
  readonly clearSelection: (discard?: boolean) => boolean;
  readonly reportInvalid: ReportInvalid;
  readonly renderTag: RenderTag;
  readonly expandedPaths: () => ReadonlySet<string>;
  readonly togglePath: (path: string, close?: boolean) => void;
  readonly referenceCompletion: () => ReferenceCompletionState | undefined;
  readonly setReferenceCompletion: (next: ReferenceCompletionState | undefined) => void;
}

interface FormulaChildrenProps extends TreeProps {
  readonly node: FormulaExpression;
  readonly path: string;
  readonly depth: number;
  readonly expectation: Expectation;
  readonly onChange: (next: FormulaExpression) => void;
}

function FormulaChildren(props: FormulaChildrenProps) {
  const node = () => props.node;
  const conditional = () => node().kind === 'conditional' ? node() as FormulaConditional : undefined;
  const range = () => node().kind === 'range' ? node() as FormulaRange : undefined;
  const unary = () => node().kind === 'unary' ? node() as FormulaUnary : undefined;
  const binary = () => node().kind === 'binary' ? node() as FormulaBinary : undefined;
  const convert = () => node().kind === 'convert' ? node() as FormulaConvert : undefined;
  const [invalidTarget, setInvalidTarget] = createSignal(false);
  const convertDirection = () => {
    const current = convert();
    if (!current || invalidTarget()) return '';
    const amountType = inferType(current.amount, props.context());
    const output = `money (${current.currency})`;
    return amountType?.type === 'money'
      ? `${amountType.currency} → ${current.currency} · Output: ${output}`
      : `Choose a money amount · Output: ${output}`;
  };

  return <>
    <Show when={conditional()}>{conditional =>
      <div class="formula-conditional" role="group" aria-label="If else guide">
        <FormulaRow node={conditional().condition} path={childPath(props.path, 'condition')} depth={props.depth}
          roleLabel="Condition" visibleLabel="Condition" expectation="boolean"
          context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
          onChange={condition => props.onChange({ ...conditional(), condition })}
          reportInvalid={props.reportInvalid} renderTag={props.renderTag}
          expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
        <FormulaRow node={conditional().then} path={childPath(props.path, 'then')} depth={props.depth}
          roleLabel="Then" visibleLabel="Then" expectation={childExpectation(conditional(), 'then', props.context())}
          context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
          onChange={thenExpr => props.onChange({ ...conditional(), then: thenExpr })}
          reportInvalid={props.reportInvalid} renderTag={props.renderTag}
          expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
        <FormulaRow node={conditional().else} path={childPath(props.path, 'else')} depth={props.depth}
          roleLabel="Else" visibleLabel="Else" expectation={childExpectation(conditional(), 'else', props.context())}
          context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
          onChange={elseExpr => props.onChange({ ...conditional(), else: elseExpr })}
          reportInvalid={props.reportInvalid} renderTag={props.renderTag}
          expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
      </div>
    }</Show>
    <Show when={range()}>{range =>
      <RangeChildren range={range()} path={props.path} depth={props.depth} context={props.context}
        readPreview={props.readPreview}
        selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
        referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion}
        onChange={props.onChange} reportInvalid={props.reportInvalid} renderTag={props.renderTag}
        expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
    }</Show>
    <Show when={convert()}>{convert =>
      <div class="formula-convert" role="group" aria-label="Convert expression">
        <p class="formula-convert-direction" role="status" aria-label="Conversion direction">{convertDirection()}</p>
        <FormulaRow node={convert().amount} path={childPath(props.path, 'amount')} depth={props.depth}
          roleLabel="Amount" visibleLabel="Amount" expectation="money"
          context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
          onChange={amount => props.onChange({ ...convert(), amount })}
          reportInvalid={props.reportInvalid} renderTag={props.renderTag}
          expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
        <OperatorRow node={convert()} path={childPath(props.path, 'operator')}
          expectation={props.expectation} context={props.context} selection={props.selection} selectPart={props.selectPart}
          clearSelection={props.clearSelection} onChange={props.onChange} />
        <FormulaRow node={convert().rate} path={childPath(props.path, 'rate')} depth={props.depth}
          roleLabel="Rate" visibleLabel="Rate" expectation={{ type: 'ratio' }}
          context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
          onChange={rate => props.onChange({ ...convert(), rate })}
          reportInvalid={props.reportInvalid} renderTag={props.renderTag}
          expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
        <GuidedField label="Target currency" value={convert().currency} kind="currency"
          reportInvalid={props.reportInvalid} placeholder="USD" onInvalidChange={setInvalidTarget}
          onChange={currency => props.onChange({ ...convert(), currency: String(currency) })} />
      </div>
    }</Show>
    <Show when={unary()}>{unary =>
      <div class="formula-operation" role="group" aria-label="Expression controls">
        <OperatorRow node={unary()} path={childPath(props.path, 'operator')}
          expectation={props.expectation} context={props.context} selection={props.selection} selectPart={props.selectPart}
          clearSelection={props.clearSelection} onChange={props.onChange} />
        <FormulaRow node={unary().operand} path={childPath(props.path, 'operand')} depth={props.depth}
          roleLabel="Operand"
          expectation={unary().operation === 'not' ? 'boolean'
            : unary().operation === 'square' || unary().operation === 'sqrt' ? { type: 'ratio' }
              : inferType(unary(), props.context()) ?? 'numeric'}
          context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
          onRemove={() => props.onChange(unary().operand)}
          onChange={operand => props.onChange({ ...unary(), operand })}
          reportInvalid={props.reportInvalid} renderTag={props.renderTag}
          expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
      </div>
    }</Show>
    <Show when={binary()}>{binary =>
      <div class="formula-operation" role="group" aria-label="Expression controls">
        <FormulaRow node={binary().left} path={childPath(props.path, 'left')} depth={props.depth}
          roleLabel="Left operand" expectation={childExpectation(binary(), 'left', props.context())}
          context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
          onRemove={() => props.onChange(binary().right)}
          onChange={left => props.onChange({ ...binary(), left })}
          reportInvalid={props.reportInvalid} renderTag={props.renderTag}
          expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
        <OperatorRow node={binary()} path={childPath(props.path, 'operator')}
          expectation={props.expectation} context={props.context} selection={props.selection} selectPart={props.selectPart}
          clearSelection={props.clearSelection} onChange={props.onChange} />
        <FormulaRow node={binary().right} path={childPath(props.path, 'right')} depth={props.depth}
          roleLabel="Right operand" expectation={childExpectation(binary(), 'right', props.context())}
          context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
          onRemove={() => props.onChange(binary().left)}
          onChange={right => props.onChange({ ...binary(), right })}
          reportInvalid={props.reportInvalid} renderTag={props.renderTag}
          expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
      </div>
    }</Show>
  </>;
}

interface FormulaRowProps extends TreeProps {
  readonly node: FormulaExpression;
  readonly path: string;
  readonly depth: number;
  readonly roleLabel: string;
  readonly visibleLabel?: string;
  readonly expectation: Expectation;
  readonly compactLabel?: boolean;
  readonly onChange: (next: FormulaExpression) => void;
  readonly onRemove?: () => void;
}

function FormulaRow(props: FormulaRowProps) {
  const node = () => props.node;
  const context = () => props.context();
  const composite = () => isCompositeFormula(node());
  const expanded = () => props.expandedPaths().has(props.path);
  const selected = () => {
    const current = props.selection();
    return current?.kind === 'value' && current.path === props.path;
  };
  const rowText = createMemo(() => formatStructuredOperand(node(), context()));
  const [slotDiagnostics, setSlotDiagnostics] = createSignal<readonly FormulaDiagnostic[]>([]);
  let rowElement: HTMLDivElement | undefined;
  const rowGuidance = () => {
    const current = node();
    const expectation = props.expectation;
    const type = inferType(current, context());
    const preview = props.readPreview(current);
    const parts = [focusGuidance(expectation)];
    if (type && !matchesExpectation(type, expectation)) {
      parts.push(`Current ${formatStructuredOperand(current, context())} is ${describeType(type)}, which is not compatible yet.`);
    } else if (type && expectation && expectation !== 'any') {
      parts.push(`Current ${formatStructuredOperand(current, context())} is ${describeType(type)}.`);
    } else if (type) {
      parts.push(`Current token is ${describeType(type)}.`);
    }
    if (preview !== undefined) parts.push(`Preview: ${preview}.`);
    return parts.join(' ');
  };

  function select() {
    props.selectPart({ kind: 'value', path: props.path, accepts: type => matchesExpectation(type, props.expectation) });
  }
  let suppressFocusSelect = false;
  function toggle() {
    const invalid = rowElement?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (composite() && expanded() && invalid) { invalid.focus(); return; }
    props.togglePath(props.path);
    queueMicrotask(() => {
      const button = rowElement?.querySelector<HTMLButtonElement>('.formula-token-button');
      if (!button) return;
      suppressFocusSelect = true;
      button.focus();
      suppressFocusSelect = false;
    });
  }

  return <div ref={rowElement} class="formula-row"
    role="group" aria-label={`${props.roleLabel} slot`}
    data-formula-path={props.path}
    onKeyDown={event => {
      if (event.key === 'Escape' && selected()) {
        event.preventDefault();
        event.stopPropagation();
        if (!props.clearSelection()) return;
        queueMicrotask(() => rowElement?.closest('.formula-canvas')?.querySelector<HTMLElement>('.formula-canvas-display')?.focus());
        return;
      }
      if (selected() && (event.key === 'Backspace' || event.key === 'Delete') && props.onRemove
        && (event.target as HTMLElement).closest('.formula-token-button')?.closest('.formula-row') === event.currentTarget) {
        event.preventDefault();
        event.stopPropagation();
        const invalid = rowElement?.querySelector<HTMLElement>('[aria-invalid="true"]');
        if (invalid) { invalid.focus(); return; }
        props.clearSelection(true);
        props.onRemove();
      }
    }}>
    <div class="formula-row-line" onClick={event => {
      if ((event.target as HTMLElement).closest('.formula-value-chevron')) return;
      select();
    }}>
      <Show when={props.visibleLabel}>{label => <span class="formula-row-label">{label()}</span>}</Show>
      <button type="button" class="formula-token-button"
        aria-label={`${rowText()} · ${props.roleLabel}`}
        aria-pressed={selected() ? 'true' : undefined}
        onFocus={() => { if (!suppressFocusSelect && !selected()) select(); }}
        onClick={event => { event.stopPropagation(); select(); }}>
        <FormulaTokens text={rowText()} label={(props.compactLabel ?? (props.path === '')) ? 'Compact formula' : undefined} />
      </button>
      {props.renderTag(node(), {
        label: props.roleLabel,
        composite: composite(),
        get expanded() { return expanded(); },
        toggle,
      })}
    </div>
    <Show when={selected()}>
      <p class="formula-token-guidance" role="status">{rowGuidance()}</p>
    </Show>
    <Show when={composite()}>
      <CompositeEditor node={node()} path={props.path} roleLabel={props.roleLabel}
        expectation={props.expectation} selected={selected()} context={props.context}
        onChange={props.onChange} reportInvalid={props.reportInvalid}
        clearSelection={props.clearSelection} diagnostics={slotDiagnostics} setDiagnostics={setSlotDiagnostics} />
    </Show>
    <Show when={!composite()}>
      <LeafEditor node={node()} path={props.path} roleLabel={props.roleLabel} expectation={props.expectation}
        selected={selected()} context={props.context}
        referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion}
        onChange={props.onChange} reportInvalid={props.reportInvalid} />
    </Show>
    <Show when={composite() && expanded()}>
      <div class={props.depth >= 4 ? 'formula-children formula-children-deep' : 'formula-children'}>
        <FormulaChildren node={node()} path={props.path} depth={props.depth + 1}
          expectation={props.expectation}
          context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart}
          clearSelection={props.clearSelection} onChange={props.onChange}
          reportInvalid={props.reportInvalid} renderTag={props.renderTag}
          expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
      </div>
    </Show>
  </div>;
}

function OperatorRow(props: {
  readonly node: FormulaUnary | FormulaBinary | FormulaConvert;
  readonly path: string;
  readonly expectation: Expectation;
  readonly context: ContextGetter;
  readonly selection: () => CanvasSelection | undefined;
  readonly selectPart: SelectPart;
  readonly clearSelection: (discard?: boolean) => boolean;
  readonly onChange: (next: FormulaExpression) => void;
}) {
  const [query, setQuery] = createSignal('');
  let rowElement: HTMLDivElement | undefined;
  const selected = () => {
    const current = props.selection();
    return current?.kind === 'operation' && current.path === props.path;
  };
  const operation = (): FormulaOperationChoice => props.node.kind === 'convert' ? 'convert' : props.node.operation;
  const operator = () => operationSymbol(operation());
  const choices = createMemo(() => {
    const current = props.node;
    const context = props.context();
    return formulaOperationItems.map(item => {
      const candidate = candidateForOperation(current, item.value, context);
      const reason = operationDisabledReason(candidate, props.expectation, context, props.path === 'operator');
      return { ...item, compatible: !reason, reason, example: operationExample(item.value) };
    });
  });
  const filteredChoices = createMemo(() => {
    const q = query().trim().toLowerCase();
    const matches = q
      ? choices().filter(item => `${item.symbol} ${item.label} ${item.example}`.toLowerCase().includes(q))
      : choices();
    return [...matches.filter(item => item.compatible), ...matches.filter(item => !item.compatible)];
  });
  const groupedChoices = createMemo(() => groupFormulaOperations(filteredChoices()));
  function unwrapOperation() {
    const next = unwrapWithOperation(props.node, props.expectation, props.context());
    if (next) props.onChange(next);
  }
  function choose(value: FormulaOperationChoice) {
    const choice = choices().find(item => item.value === value);
    if (!choice?.compatible) return;
    const canvas = rowElement?.closest('.formula-canvas');
    const path = props.path;
    props.onChange(candidateForOperation(props.node, value, props.context()));
    setQuery('');
    queueMicrotask(() => {
      const button = Array.from(canvas?.querySelectorAll<HTMLButtonElement>('.formula-operator-button') ?? [])
        .find(candidate => candidate.closest<HTMLElement>('[data-formula-path]')?.dataset.formulaPath === path
          && candidate.closest('[hidden]') === null && candidate.getClientRects().length > 0);
      button?.focus();
    });
  }

  return <div ref={rowElement} class="formula-row formula-operator-row" role="group" aria-label="Operator slot"
    data-formula-path={props.path}
    onKeyDown={event => {
      if (event.key === 'Escape' && selected()) {
        event.preventDefault();
        event.stopPropagation();
        const row = event.currentTarget;
        if (!props.clearSelection()) return;
        queueMicrotask(() => row.closest('.formula-canvas')?.querySelector<HTMLElement>('.formula-canvas-display')?.focus());
        return;
      }
      const token = (event.target as HTMLElement).closest('.formula-operator-button');
      if (!token || event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      const operation = operatorSymbols[event.key];
      if (operation && selected()) {
        event.preventDefault();
        choose(operation);
        return;
      }
      if (selected() && (event.key === 'Backspace' || event.key === 'Delete')) {
        event.preventDefault();
        event.stopPropagation();
        props.clearSelection(true);
        unwrapOperation();
      }
    }}>
    <div class="formula-row-line">
      <button type="button" class="formula-token-button formula-operator-button"
        aria-label={`${operator()} · Operation`} aria-pressed={selected() ? 'true' : undefined}
        onFocus={() => { if (!selected()) props.selectPart({ kind: 'operation', path: props.path }); }}
        onClick={() => props.selectPart({ kind: 'operation', path: props.path })}>
        <code class="formula-token-operation">{operator()}</code>
      </button>
    </div>
    <Show when={selected()}>
      <div class="formula-inline-editor formula-operator-chooser">
        <p class="formula-token-guidance" role="status">
          Choose an operation for the current operands.
          {requirementText(props.expectation) ? ` This slot ${requirementText(props.expectation)}.` : ''}
        </p>
        <label class="formula-field">
          <span class="sr-only">Search operations</span>
          <input type="search" aria-label="Search operations" placeholder="Search operations…"
            value={query()}
            onInput={event => setQuery(event.currentTarget.value)}
            onKeyDown={event => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                rowElement?.querySelector<HTMLButtonElement>('.formula-operation-option:not(:disabled)')?.focus();
              } else if (event.key === 'Enter') {
                event.preventDefault();
                const first = groupedChoices().flatMap(group => group.items).find(item => item.compatible);
                if (first) choose(first.value);
              }
            }} />
        </label>
        <Show when={filteredChoices().length} fallback={<p class="muted">No matching operations.</p>}>
          <div class="formula-operation-menu" role="group" aria-label="Operation chooser">
            <For each={groupedChoices()}>{group =>
              <div class="formula-operation-group" role="group" aria-label={`${group.category} operations`}>
                <h4 class="formula-operation-group-title">{group.category}</h4>
                <For each={group.items}>{item =>
                  <button type="button" class="formula-operation-option" disabled={!item.compatible}
                    aria-disabled={!item.compatible ? 'true' : undefined}
                    aria-current={item.value === operation() ? 'true' : undefined}
                    title={item.example}
                    onClick={() => choose(item.value)}>
                    <span class="formula-operation-symbol">{item.symbol}</span>
                    <strong>{item.label}</strong>
                    <code class="formula-operation-example">{item.example}</code>
                    <Show when={item.reason}>
                      <span class="formula-operation-reason">{item.reason}</span>
                    </Show>
                  </button>
                }</For>
              </div>
            }</For>
          </div>
        </Show>
      </div>
    </Show>
  </div>;
}

function LeafEditor(props: {
  readonly node: FormulaExpression;
  readonly path: string;
  readonly roleLabel: string;
  readonly expectation: Expectation;
  readonly selected: boolean;
  readonly context: ContextGetter;
  readonly onChange: (next: FormulaExpression) => void;
  readonly reportInvalid: ReportInvalid;
  readonly referenceCompletion: () => ReferenceCompletionState | undefined;
  readonly setReferenceCompletion: (next: ReferenceCompletionState | undefined) => void;
}) {
  const [invalidValue, setInvalidValue] = createSignal(false);
  const [invalidCurrency, setInvalidCurrency] = createSignal(false);
  const invalid = () => invalidValue() || invalidCurrency();
  const context = () => props.context();
  const visibleColumns = () => context().visible;
  const compatibleColumns = createMemo(() => visibleColumns().filter(column => matchesExpectation(columnType(column), props.expectation)));
  const compatibleGlobals = createMemo(() => context().variables.filter(variable => matchesExpectation(variableType(variable), props.expectation)));
  const columnId = () => props.node.kind === 'column' ? props.node.column : undefined;
  const globalId = () => props.node.kind === 'global' ? props.node.variable : undefined;
  const fixed = () => props.node.kind === 'fixed' ? props.node as FormulaFixed : undefined;
  function fixedChange(patch: Partial<FormulaFixed>) {
    const current = props.node;
    if (current.kind !== 'fixed') return;
    props.onChange({ ...current, ...patch } as FormulaExpression);
  }
  function selectedFixedType(type: FormulaType['type']): FormulaType {
    if (type !== 'money') return { type };
    const expectation = props.expectation;
    if (expectation && typeof expectation === 'object' && 'sibling' in expectation && expectation.sibling !== 'ratio') {
      return { type, currency: expectation.sibling };
    }
    const expected = fixedTypeForExpectation(expectation);
    return expected.type === 'money' ? expected : { type: 'money', currency: 'USD' };
  }
  const replacementTypes = () => fixedTypes
    .map(item => ({ label: item.label, type: selectedFixedType(item.type) }))
    .filter(item => matchesExpectation(item.type, props.expectation));
  const completion = () => {
    const current = props.referenceCompletion();
    return current?.path === props.path ? current : undefined;
  };
  const completionOptions = createMemo(() => {
    const current = completion();
    if (!current) return [];
    const query = current.query.toLowerCase();
    if (current.opening === '[') {
      return compatibleColumns()
        .filter(column => column.label.toLowerCase().includes(query))
        .slice(0, 12)
        .map(column => ({
          id: String(column.id), label: column.label,
          detail: `${column.type === 'money' ? `money (${column.currency})` : column.type} · ${column.id}`,
        }));
    }
    return compatibleGlobals()
      .filter(variable => variable.name.toLowerCase().includes(query))
      .slice(0, 12)
      .map(variable => ({
        id: String(variable.id), label: variable.name, detail: `${variable.type} · ${variable.id}`,
      }));
  });
  const activeCompletionIndex = () =>
    Math.min(completion()?.active ?? 0, Math.max(0, completionOptions().length - 1));
  let completionInput: HTMLInputElement | undefined;
  let editorElement: HTMLDivElement | undefined;
  function restoreTokenFocus() {
    const row = editorElement?.closest('.formula-row');
    queueMicrotask(() => row?.querySelector<HTMLButtonElement>('.formula-token-button')?.focus());
  }
  createEffect(() => completion()?.opening, opening => {
    if (opening) queueMicrotask(() => completionInput?.focus());
  });
  function closeCompletion() {
    const row = completionInput?.closest('.formula-row');
    props.setReferenceCompletion(undefined);
    queueMicrotask(() => row?.querySelector<HTMLButtonElement>('.formula-token-button')?.focus());
  }
  function chooseCompletion(index: number) {
    const current = completion();
    const option = completionOptions()[index];
    if (!current || !option) return;
    const row = completionInput?.closest('.formula-row');
    if (current.opening === '[') props.onChange({ kind: 'column', column: option.id as ColumnId });
    else props.onChange({ kind: 'global', variable: option.id as ProjectVariable['id'] });
    props.setReferenceCompletion(undefined);
    queueMicrotask(() => row?.querySelector<HTMLButtonElement>('.formula-token-button')?.focus());
  }

  const wrapChoices = createMemo(() => new Map(formulaOperationItems.map(({ value }) => {
    const next = wrapWithOperation(props.node, value, context());
    return [value, { next, reason: operationDisabledReason(next, props.expectation, context(), props.path === '') }] as const;
  })));
  return <Show when={props.selected || invalid()}>
    <div ref={editorElement} class="formula-inline-editor" hidden={!props.selected}>
      <Show when={props.node.kind === 'column'}>
        <label class="formula-field">
          <span class="sr-only">{props.roleLabel} column</span>
          <select aria-label={`${props.roleLabel} column`} value={columnId() ?? ''}
            onChange={event => { props.onChange({ kind: 'column', column: event.currentTarget.value as ColumnId }); restoreTokenFocus(); }}>
            <option value="">{columnPlaceholder(props.expectation)}</option>
            <Show when={columnId() !== undefined && !compatibleColumns().some(column => column.id === columnId())}>
              <option value={columnId() ?? ''}>
                {visibleColumns().find(column => column.id === columnId())?.label ?? 'Unavailable'} (incompatible)
              </option>
            </Show>
            <For each={compatibleColumns()}>{column => <option value={column.id}>{column.label}</option>}</For>
          </select>
        </label>
      </Show>
      <Show when={props.node.kind === 'global'}>
        <label class="formula-field">
          <span class="sr-only">{props.roleLabel} global</span>
          <select aria-label={`${props.roleLabel} global`} value={globalId() ?? ''}
            onChange={event => { props.onChange({ kind: 'global', variable: event.currentTarget.value as ProjectVariable['id'] }); restoreTokenFocus(); }}>
            <option value="">Pick a compatible global</option>
            <Show when={globalId() !== undefined && !compatibleGlobals().some(variable => variable.id === globalId())}>
              <option value={globalId() ?? ''}>
                {context().variables.find(variable => variable.id === globalId())?.name ?? 'Unavailable'} (incompatible)
              </option>
            </Show>
            <For each={compatibleGlobals()}>{variable => <option value={variable.id}>{variable.name}</option>}</For>
          </select>
        </label>
      </Show>
      <Show when={fixed()}>{fixed =>
        <>
          <label class="formula-field">
            <span class="sr-only">{props.roleLabel} type</span>
            <select aria-label={`${props.roleLabel} type`} value={fixed().type}
              onChange={event => { props.onChange(formulaTypeOfFixed(selectedFixedType(event.currentTarget.value as FormulaType['type']))); restoreTokenFocus(); }}>
              <For each={fixedTypes}>{item => <option value={item.type} disabled={fixed().type !== item.type &&
                !matchesExpectation(selectedFixedType(item.type), props.expectation)}>{item.label}</option>}</For>
            </select>
          </label>
          <Show when={fixed().type === 'money' || fixed().type === 'ratio'
            ? fixed() as Extract<FormulaFixed, { type: 'money' | 'ratio' }> : undefined}>{numeric =>
            <GuidedField label={`${props.roleLabel} value`} value={numericDisplay(numeric().value)}
              kind={numeric().type} reportInvalid={props.reportInvalid} hideLabel placeholder="Enter a number"
              onInvalidChange={setInvalidValue}
              onChange={value => fixedChange({ value: Number(value) })} />
          }</Show>
          <Show when={fixed().type === 'money' && fixed() as Extract<FormulaFixed, { type: 'money' }>}>{money =>
            <GuidedField label={`${props.roleLabel} currency`} value={money().currency}
              kind="currency" reportInvalid={props.reportInvalid} hideLabel placeholder="USD"
              onInvalidChange={setInvalidCurrency}
              onChange={currency => fixedChange({ currency: String(currency) })} />
          }</Show>
          <Show when={fixed().type === 'boolean'}>
            <label class="formula-field">
              <span class="sr-only">{props.roleLabel} value</span>
              <select aria-label={`${props.roleLabel} value`}
                value={fixed()?.type === 'boolean' ? String(fixed()?.value) : 'false'}
                onChange={event => { fixedChange({ value: event.currentTarget.value === 'true' }); restoreTokenFocus(); }}>
                <option value="true">TRUE</option><option value="false">FALSE</option>
              </select>
            </label>
          </Show>
          <Show when={fixed().type === 'text'}>
            <label class="formula-field">
              <span class="sr-only">{props.roleLabel} value</span>
              <input aria-label={`${props.roleLabel} value`} placeholder="Text"
                value={fixed()?.type === 'text' ? String(fixed()?.value) : ''}
                onInput={event => fixedChange({ value: event.currentTarget.value })} />
            </label>
          </Show>
        </>
      }</Show>
      <label class="formula-field">
        <span class="sr-only">Replace {props.roleLabel}</span>
        <select aria-label={`Replace ${props.roleLabel}`} disabled={invalid()} value=""
          onChange={event => {
            const [kind, position] = event.currentTarget.value.split(':');
            const index = Number(position);
            event.currentTarget.value = '';
            if (kind === 'column') props.onChange({ kind, column: compatibleColumns()[index].id });
            if (kind === 'global') props.onChange({ kind, variable: compatibleGlobals()[index].id });
            if (kind === 'fixed') props.onChange(formulaTypeOfFixed(replacementTypes()[index].type));
            restoreTokenFocus();
          }}>
          <option value="">Replace token…</option>
          <Show when={props.node.kind !== 'column' && compatibleColumns().length}>
            <optgroup label="Columns">
              <For each={compatibleColumns()}>{(column, index) =>
                <option value={`column:${index()}`}>{column.label}</option>}
              </For>
            </optgroup>
          </Show>
          <Show when={props.node.kind !== 'global' && compatibleGlobals().length}>
            <optgroup label="Globals">
              <For each={compatibleGlobals()}>{(variable, index) =>
                <option value={`global:${index()}`}>{variable.name}</option>}
              </For>
            </optgroup>
          </Show>
          <Show when={props.node.kind !== 'fixed' && replacementTypes().length}>
            <optgroup label="Literals">
              <For each={replacementTypes()}>{(item, index) =>
                <option value={`fixed:${index()}`}>{item.label}</option>}
              </For>
            </optgroup>
          </Show>
        </select>
      </label>
      <label class="formula-field formula-wrap">
        <span class="sr-only">Wrap in operation</span>
        <select aria-label={`Wrap ${props.roleLabel} in operation`} disabled={invalid()} value=""
          onChange={event => {
            const choice = wrapChoices().get(event.currentTarget.value as FormulaOperationChoice);
            if (!choice || choice.reason) return;
            props.onChange(choice.next);
            event.currentTarget.value = '';
            restoreTokenFocus();
          }}>
          <option value="">Wrap in operation…</option>
          <For each={groupedOperationItems}>{group =>
            <optgroup label={group.category}>
              <For each={group.items}>{item => {
                const reason = () => wrapChoices().get(item.value)?.reason;
                return <option value={item.value} disabled={!!reason()}>
                  {item.label}{reason() ? ` — ${reason()}` : ''}
                </option>;
              }}
              </For>
            </optgroup>
          }</For>
        </select>
      </label>
      <Show when={completion()}>{current =>
        <div class="formula-token-completion">
          <span class="formula-completion-prefix" aria-hidden="true">{current().opening}</span>
          <input ref={completionInput} type="text" autocomplete="off"
            aria-label={current().opening === '[' ? 'Filter columns' : 'Filter globals'}
            placeholder={current().opening === '[' ? `Filter ${allowedValueText(props.expectation)} columns…` : 'Filter globals…'}
            value={current().query}
            onInput={event => props.setReferenceCompletion({
              ...current(), query: event.currentTarget.value, active: 0,
            })}
            onKeyDown={event => {
              const options = completionOptions();
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                if (!options.length) return;
                const active = Math.min(current().active, options.length - 1);
                const next = (active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
                props.setReferenceCompletion({ ...current(), active: next });
              } else if (event.key === 'Enter') {
                event.preventDefault();
                if (options.length) chooseCompletion(Math.min(current().active, options.length - 1));
              } else if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                closeCompletion();
              }
            }} />
          <div class="formula-suggestions" role="listbox"
            aria-label={current().opening === '[' ? 'Column suggestions' : 'Global suggestions'}>
            <For each={completionOptions()}>{(item, index) =>
              <div role="option" aria-selected={index() === activeCompletionIndex() ? 'true' : 'false'}
                class={index() === activeCompletionIndex() ? 'formula-suggestion active' : 'formula-suggestion'}
                onMouseDown={event => { event.preventDefault(); chooseCompletion(index()); }}>
                <strong>{item.label}</strong><span>{item.detail}</span>
              </div>
            }</For>
            <Show when={!completionOptions().length}>
              <p class="muted">No compatible {current().opening === '[' ? 'columns' : 'globals'}.</p>
            </Show>
          </div>
        </div>
      }</Show>
    </div>
  </Show>;
}

function CompositeEditor(props: {
  readonly node: FormulaExpression;
  readonly path: string;
  readonly roleLabel: string;
  readonly expectation: Expectation;
  readonly selected: boolean;
  readonly context: ContextGetter;
  readonly onChange: (next: FormulaExpression) => void;
  readonly reportInvalid: ReportInvalid;
  readonly clearSelection: (discard?: boolean) => boolean;
  readonly diagnostics: () => readonly FormulaDiagnostic[];
  readonly setDiagnostics: (diagnostics: readonly FormulaDiagnostic[]) => void;
}) {
  const [text, setText] = createSignal(formatFormula(props.node, props.context()));
  let textArea: HTMLTextAreaElement | undefined;
  let wasSelected = false;
  let lastPath = props.path;
  createEffect(() => ({
    selected: props.selected,
    path: props.path,
    diagnostics: props.diagnostics().length,
  }), state => {
    if (state.selected && (!wasSelected || lastPath !== state.path) && state.diagnostics === 0) {
      setText(formatFormula(props.node, props.context()));
    }
    wasSelected = state.selected;
    lastPath = state.path;
  });
  onCleanup(() => {
    const removed = textArea;
    if (removed) queueMicrotask(() => props.reportInvalid(removed, false));
    props.setDiagnostics([]);
  });
  const mounted = () => props.selected || props.diagnostics().length > 0;
  function setDiagnostics(diagnostics: readonly FormulaDiagnostic[]) {
    props.setDiagnostics(diagnostics);
    if (textArea) props.reportInvalid(textArea, diagnostics.length > 0);
  }
  function update(value: string) {
    setText(value);
    const bound = bindText(value, props.context());
    if (!bound.tree) { setDiagnostics(bound.diagnostics ?? []); return; }
    const result = prepareFormula(bound.tree, props.context(), { spans: bound.spans });
    if (!result.ok) { setDiagnostics(result.diagnostics); return; }
    if (!matchesExpectation(result.prepared.type, props.expectation)) {
      setDiagnostics([{
        severity: 'error', code: 'formula-type', span: { start: 0, end: value.length },
        message: `This formula produces ${describeType(result.prepared.type)}, which is incompatible with the slot. Use ${allowedValueText(props.expectation)}.`,
      }]);
      return;
    }
    setDiagnostics([]);
    props.onChange(bound.tree);
  }
  return <Show when={mounted()}>
    <div class="formula-inline-editor" hidden={!props.selected}>
      <FormulaTextField label={`${props.roleLabel} expression`} text={text()}
        columns={props.context().columns} variables={props.context().variables} rows={2}
        filterColumn={column => props.context().visible.includes(column)}
        filterGlobal={variable => matchesExpectation(variableType(variable), props.expectation)}
        invalid={props.diagnostics().length > 0}
        fieldRef={element => { textArea = element; }}
        onInput={value => update(value)}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (props.diagnostics().length === 0) props.clearSelection();
            else props.reportInvalid(event.currentTarget, true);
          }
        }} />
      <Show when={props.diagnostics().length}>
        <p class="formula-inline-error" role="alert">{formatFormulaDiagnostic(props.diagnostics()[0], {
          context: props.context(), expectation: props.expectation,
        })}</p>
      </Show>
    </div>
  </Show>;
}

function RangeChildren(props: TreeProps & {
  readonly range: FormulaRange;
  readonly path: string;
  readonly depth: number;
  readonly onChange: (next: FormulaExpression) => void;
}) {
  const context = () => props.context();
  const range = () => props.range;
  type Branch = FormulaRange['branches'][number];
  const branchKeys = new WeakMap<Branch, object>();
  function branchKey(branch: Branch) {
    let key = branchKeys.get(branch);
    if (!key) {
      key = {};
      branchKeys.set(branch, key);
    }
    return key;
  }
  function replaceBranch(branch: Branch, patch: Partial<Branch>): Branch {
    const replacement = { ...branch, ...patch };
    branchKeys.set(replacement, branchKey(branch));
    return replacement;
  }
  const selectorType = createMemo(() => inferType(range().selector, context()));
  const resolveCutoff = (cutoff: FormulaCutoff): { value?: number; type?: FormulaType; isGlobal: boolean; percentage?: boolean; error?: string } => {
    if (cutoff.kind === 'fixed') {
      return {
        value: cutoff.value, isGlobal: false,
        type: cutoff.type === 'money' ? { type: 'money', currency: cutoff.currency } : { type: 'ratio' },
      };
    }
    const variable = context().variables.find(item => item.id === cutoff.variable);
    if (!variable) return { isGlobal: true, error: `Unknown global ID ${JSON.stringify(cutoff.variable)}.` };
    const type = variableType(variable);
    if (type.type !== 'ratio') return { isGlobal: true, error: 'Range cutoff globals must be numeric.' };
    if (typeof variable.value !== 'number' || !Number.isFinite(variable.value)) {
      return { isGlobal: true, error: `Global ${variable.name} must have a finite numeric value.` };
    }
    return { value: variable.value, type, isGlobal: true, percentage: variable.type === 'percentage' };
  };
  const issues = createMemo(() => {
    const result: (string | undefined)[] = range().branches.map(() => undefined);
    const selector = selectorType();
    if (!selector || (selector.type !== 'ratio' && selector.type !== 'money')) return result;
    let previous: number | undefined;
    for (let index = 0; index < range().branches.length; index++) {
      const resolved = resolveCutoff(range().branches[index].cutoff);
      const type = resolved.type;
      const value = resolved.value;
      if (resolved.error) { result[index] = resolved.error; break; }
      if (!type || !sameType(type, selector)) { result[index] = 'Range cutoffs must match the selector unit or currency.'; break; }
      if (value === undefined || !Number.isFinite(value)) { result[index] = 'Range cutoffs must be finite.'; break; }
      if (previous !== undefined) {
        if (value === previous) { result[index] = 'Range cutoffs must be distinct.'; break; }
        if (value < previous) { result[index] = 'Range cutoffs must be strictly increasing.'; break; }
      }
      previous = value;
    }
    return result;
  });
  const firstIssue = () => issues().findIndex(issue => issue !== undefined);
  const cutoffCorrection = (index: number): string | undefined => {
    const issue = issues()[index];
    if (!issue) return undefined;
    const branch = range().branches[index];
    if (!branch) return undefined;
    const resolved = resolveCutoff(branch.cutoff);
    const cutoffType = resolved.type ? describeType(resolved.type) : 'unknown';
    const selector = selectorType();
    const selectorText = selector ? describeType(selector) : 'unknown';
    if (issue.includes('must match the selector')) {
      return `Cutoff ${index + 1} is ${cutoffType}, but the selector is ${selectorText}. Choose a cutoff with the selector's unit or currency.`;
    }
    if (issue.includes('must be strictly increasing')) {
      const previous = index > 0 ? resolveCutoff(range().branches[index - 1].cutoff) : undefined;
      return `Cutoff ${index + 1} is ${resolved.value ?? 'unknown'}; enter a value greater than ${previous?.value ?? 'the previous cutoff'}.`;
    }
    if (issue.includes('must be distinct')) {
      return `Cutoff ${index + 1} repeats ${resolved.value ?? 'the previous value'}; enter a different cutoff.`;
    }
    if (issue.includes('must be finite')) return `Enter a finite number for Cutoff ${index + 1}.`;
    if (issue.includes('Unknown global')) return `Choose an existing project global for Cutoff ${index + 1}.`;
    if (issue.includes('must be numeric')) return `Choose a number or percentage project global for Cutoff ${index + 1}.`;
    if (issue.includes('finite numeric value')) return 'Set a finite number for that project global in Project variables.';
    return `Fix Cutoff ${index + 1} before applying.`;
  };
  const formatCutoffValue = (cutoff: ReturnType<typeof resolveCutoff>) => cutoff.percentage
    ? new Intl.NumberFormat('en', { style: 'percent', maximumSignificantDigits: 15 }).format(cutoff.value!)
    : numericDisplay(cutoff.value!);
  const interval = (index: number): string => {
    if (firstIssue() >= 0 && firstIssue() <= index) return '';
    const current = resolveCutoff(range().branches[index].cutoff);
    if (current.value === undefined) return '';
    const previous = index > 0 ? resolveCutoff(range().branches[index - 1].cutoff) : undefined;
    const part = `${previous ? `> ${formatCutoffValue(previous)} and ` : ''}≤ ${formatCutoffValue(current)}`;
    return current.isGlobal ? `Current ${formatCutoffValue(current)} · ${part}` : part;
  };
  const otherwiseInterval = () => {
    const last = range().branches.at(-1);
    return last && firstIssue() < 0 ? `> ${formatCutoffValue(resolveCutoff(last.cutoff))}` : undefined;
  };
  const compatibleGlobals = () => {
    const selector = selectorType();
    return context().variables.filter(variable => sameType(variableType(variable), selector ?? { type: 'ratio' }));
  };
  function defaultCutoff(): FormulaCutoff {
    const selector = selectorType();
    if (selector?.type === 'money') return { kind: 'fixed', type: 'money', currency: selector.currency, value: 0 };
    return { kind: 'fixed', type: 'ratio', value: 0 };
  }
  function updateBranch(index: number, patch: Partial<Branch>) {
    props.onChange({
      ...range(),
      branches: range().branches.map((branch, i) => i === index ? replaceBranch(branch, patch) : branch),
    });
  }
  function cutoffSource(index: number, source: 'fixed' | 'global') {
    if (source === 'fixed') { updateBranch(index, { cutoff: defaultCutoff() }); return; }
    const variable = compatibleGlobals()[0];
    if (variable) updateBranch(index, { cutoff: { kind: 'global', variable: variable.id } });
  }
  function addCutoff() {
    const branches = range().branches;
    let cutoff = defaultCutoff();
    const previous = branches.length ? resolveCutoff(branches[branches.length - 1].cutoff) : undefined;
    if (previous?.value !== undefined && previous.type) {
      if (previous.type.type === 'money') cutoff = { kind: 'fixed', type: 'money', currency: previous.type.currency, value: previous.value + 1 };
      else cutoff = { kind: 'fixed', type: 'ratio', value: previous.value + 1 };
    }
    const resultType = inferType(range().otherwise, context()) ?? { type: 'ratio' as const };
    const result = formulaTypeOfFixed(resultType);
    props.onChange({ ...range(), branches: [...branches, { cutoff, result }] });
  }
  function removeCutoff(index: number) {
    props.clearSelection(true);
    const branches = range().branches;
    for (let removed = index; removed < branches.length; removed++) {
      props.togglePath(childPath(props.path, `branches/${removed}`), true);
    }
    props.onChange({ ...range(), branches: branches.filter((_, i) => i !== index) });
  }
  function changeSelector(selector: FormulaExpression) {
    const nextType = inferType(selector, context()) ?? selectorType();
    const branches = range().branches.map(branch => {
      if (branch.cutoff.kind !== 'fixed') return branch;
      if (nextType?.type === 'ratio' && branch.cutoff.type === 'money') {
        return replaceBranch(branch, { cutoff: { kind: 'fixed' as const, type: 'ratio' as const, value: branch.cutoff.value } });
      }
      if (nextType?.type === 'money' && branch.cutoff.type === 'ratio') {
        return replaceBranch(branch, { cutoff: { kind: 'fixed' as const, type: 'money' as const, currency: nextType.currency, value: branch.cutoff.value } });
      }
      if (nextType?.type === 'money' && branch.cutoff.type === 'money' && branch.cutoff.currency !== nextType.currency) {
        return replaceBranch(branch, { cutoff: { ...branch.cutoff, currency: nextType.currency } });
      }
      return branch;
    });
    props.onChange({ ...range(), selector, branches });
  }

  return <div class="formula-range" role="group" aria-label="Range switch expression">
    <FormulaRow node={range().selector} path={childPath(props.path, 'selector')} depth={props.depth}
      roleLabel="Compare" visibleLabel="Compare" expectation="numeric"
      context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
      onChange={changeSelector} reportInvalid={props.reportInvalid} renderTag={props.renderTag}
      expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
    <div class="range-rows">
      <div class="range-row-headings" aria-hidden="true"><span>Up to, inclusive</span><span>Return</span></div>
      <For each={range().branches} keyed={branchKey}>{(branch, index) => {
        const number = () => index() + 1;
        const cutoff = () => branch().cutoff;
        const fixedCutoff = () => cutoff().kind === 'fixed' ? cutoff() as Extract<FormulaCutoff, { kind: 'fixed' }> : undefined;
        const globalCutoff = () => cutoff().kind === 'global' ? cutoff() as Extract<FormulaCutoff, { kind: 'global' }> : undefined;
        const cutoffPath = () => childPath(props.path, `branches/${index()}/cutoff`);
        const cutoffSelected = () => {
          const current = props.selection();
          return current?.kind === 'cutoff' && current.path === props.path && current.index === index();
        };
        const cutoffText = () => formatFormula(cutoff(), context());
        return <div class="range-row" role="group" aria-label={`Range row ${number()}`}>
          <div class="formula-row formula-cutoff-row" role="group" aria-label={`Cutoff ${number()} slot`}
            data-formula-path={cutoffPath()}
            onKeyDown={event => {
              if (event.key === 'Escape' && cutoffSelected()) {
                event.preventDefault();
                event.stopPropagation();
                const row = event.currentTarget;
                props.clearSelection();
                queueMicrotask(() =>
                  row.closest('.formula-canvas')?.querySelector<HTMLElement>('.formula-canvas-display')?.focus());
              }
            }}>
            <div class="formula-row-line" onClick={() => props.selectPart({ kind: 'cutoff', path: props.path, index: index() })}>
              <span class="formula-row-label">Cutoff {number()}</span>
              <button type="button" class="formula-token-button"
                aria-label={`${cutoffText()} · Cutoff ${number()}`}
                aria-pressed={cutoffSelected() ? 'true' : undefined}
                onFocus={() => {
                  if (!cutoffSelected()) props.selectPart({ kind: 'cutoff', path: props.path, index: index() });
                }}
                onClick={event => { event.stopPropagation(); props.selectPart({ kind: 'cutoff', path: props.path, index: index() }); }}>
                <FormulaTokens text={cutoffText()} />
              </button>
            </div>
            <Show when={firstIssue() === index()}>
              <p class="formula-inline-error" role="alert">{issues()[index()]}</p>
            </Show>
            <Show when={cutoffCorrection(index())}>
              {text => <p class="formula-inline-correction">{text()}</p>}
            </Show>
            <Show when={interval(index())}>
              {text => <p class="range-interval">{text()}</p>}
            </Show>
            <div class="formula-inline-editor" hidden={!cutoffSelected()}>
              <div class="range-cutoff">
                <p class="formula-token-guidance" role="status">
                  Pick a fixed number or a project global with the same unit as the selector ({selectorType() ? describeType(selectorType()!) : 'unknown'}).
                </p>
                <label class="formula-field">
                  <span>Source</span>
                  <select aria-label={`Cutoff ${number()} source`} value={cutoff().kind}
                    onChange={event => cutoffSource(index(), event.currentTarget.value as 'fixed' | 'global')}>
                    <option value="fixed">Fixed</option>
                    <option value="global" disabled={!compatibleGlobals().length}>Global</option>
                  </select>
                </label>
                <Show when={fixedCutoff()} fallback={
                  <label class="formula-field">
                    <span>Global</span>
                    <select aria-label={`Cutoff ${number()} global`} value={globalCutoff()?.variable ?? ''}
                      onChange={event => updateBranch(index(), { cutoff: { kind: 'global', variable: event.currentTarget.value as ProjectVariable['id'] } })}>
                      <option value="">Select a global</option>
                      <For each={compatibleGlobals()}>{variable => <option value={variable.id}>{variable.name}</option>}</For>
                    </select>
                  </label>
                }>{fixed => <>
                  <GuidedField label={`Cutoff ${number()} value`} value={numericDisplay(fixed().value)}
                    kind={fixed().type} reportInvalid={props.reportInvalid} placeholder="Enter a number"
                    onChange={value => updateBranch(index(), { cutoff: { ...fixed(), value: Number(value) } })} />
                  <Show when={fixed().type === 'money' && fixed() as Extract<FormulaCutoff, { kind: 'fixed'; type: 'money' }>}>{money =>
                    <GuidedField label={`Cutoff ${number()} currency`} value={money().currency}
                      kind="currency" reportInvalid={props.reportInvalid}
                      onChange={currency => updateBranch(index(), { cutoff: { ...money(), currency: String(currency) } })} />
                  }</Show>
                </>}</Show>
                <button type="button" class="range-remove" aria-label={`Remove cutoff ${number()}`}
                  onClick={() => removeCutoff(index())}>Remove</button>
              </div>
            </div>
          </div>
          <FormulaRow node={branch().result} path={childPath(props.path, `branches/${index()}/result`)} depth={props.depth}
            roleLabel={`Return ${number()}`} visibleLabel={`Return ${number()}`}
            expectation={childExpectation(range(), 'return', context())}
            context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
            onChange={result => updateBranch(index(), { result })}
            reportInvalid={props.reportInvalid} renderTag={props.renderTag}
            expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
        </div>;
      }}</For>
    </div>
    <button type="button" class="range-add" disabled={range().branches.length >= formulaLimits.rangeBranches}
      onClick={addCutoff}>Add cutoff</button>
    <Show when={otherwiseInterval()}>{intervalText => <p class="range-interval">Otherwise {intervalText()}</p>}</Show>
    <FormulaRow node={range().otherwise} path={childPath(props.path, 'otherwise')} depth={props.depth}
      roleLabel="Otherwise" visibleLabel="Otherwise" expectation={childExpectation(range(), 'otherwise', context())}
      context={props.context} readPreview={props.readPreview} referenceCompletion={props.referenceCompletion} setReferenceCompletion={props.setReferenceCompletion} selection={props.selection} selectPart={props.selectPart} clearSelection={props.clearSelection}
      onChange={otherwise => props.onChange({ ...range(), otherwise })}
      reportInvalid={props.reportInvalid} renderTag={props.renderTag}
      expandedPaths={props.expandedPaths} togglePath={props.togglePath} />
  </div>;
}

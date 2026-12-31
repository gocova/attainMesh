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
import { arithmeticUnit } from '../core/units.ts';
import type { FormulaBinary, FormulaConditional, FormulaUnary } from '../model/formula-types.ts';
import FormulaTextField from './formula-text.tsx';
import { containsFormulaNode, replaceFormulaNode } from './formula-canvas.ts';
import { FormulaTokens } from './formula-canvas.tsx';
import { OperatorIcon } from './operator-icons.tsx';
import { displayFormulaValue, evaluateFormulaForRow, resolvePreviewRow, type RowEvaluation } from './formula-values.ts';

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
type ArithmeticExpectation = {
  readonly operation: Parameters<typeof arithmeticUnit>[0];
  readonly sibling: string;
  readonly side: 'left' | 'right';
};
type Expectation = FormulaType | ArithmeticExpectation | 'numeric' | 'boolean' | 'any' | undefined;
interface EditorContext {
  readonly columns: readonly Column[];
  readonly visible: readonly Column[];
  readonly variables: readonly ProjectVariable[];
  readonly types: WeakMap<FormulaExpression, FormulaType | undefined>;
}
type ContextGetter = () => EditorContext;
interface FormulaSlotSelection {
  readonly element: HTMLDivElement;
  readonly expression: FormulaExpression;
  readonly accepts: (type: FormulaType) => boolean;
  readonly finishPaste: () => void;
}
type SelectSlot = (selection: FormulaSlotSelection) => void;
type RenderTag = (expression: FormulaExpression, options: {
  readonly label: string;
  readonly composite: boolean;
  readonly expanded: boolean;
  readonly toggle: () => void;
}) => JSX.Element;
const invalidFormulaField = ':is([aria-invalid="true"], [data-formula-invalid-cutoff="true"] input, [data-formula-invalid-cutoff="true"] select)';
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

const unaryOptions = Object.entries(formulaOperations.unary) as [FormulaUnaryOperation, typeof formulaOperations.unary[FormulaUnaryOperation]][];
const binaryOptions = Object.entries(formulaOperations.binary) as [FormulaBinaryOperation, typeof formulaOperations.binary[FormulaBinaryOperation]][];
function operationText(operation: FormulaBinaryOperation | FormulaUnaryOperation): string {
  const definition = operation in formulaOperations.unary
    ? formulaOperations.unary[operation as FormulaUnaryOperation]
    : formulaOperations.binary[operation as FormulaBinaryOperation];
  if ('symbol' in definition) return definition.symbol;
  return 'keyword' in definition ? definition.keyword : definition.call;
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

function isComplexExpression(expression: FormulaExpression): boolean {
  return expression.kind === 'unary' || expression.kind === 'binary' || expression.kind === 'conditional' || expression.kind === 'range';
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
  if (expectation === 'boolean') return type.type === 'boolean';
  if ('operation' in expectation) {
    if (type.type !== 'ratio' && type.type !== 'money') return false;
    const unit = type.type === 'money' ? type.currency : 'ratio';
    return !!(expectation.side === 'left'
      ? arithmeticUnit(expectation.operation, unit, expectation.sibling)
      : arithmeticUnit(expectation.operation, expectation.sibling, unit));
  }
  return sameType(type, expectation);
}

function fixedTypeForExpectation(expectation: Expectation): FormulaType {
  if (expectation && typeof expectation === 'object' && 'type' in expectation) return expectation;
  if (expectation && typeof expectation === 'object' && !matchesExpectation({ type: 'ratio' }, expectation)) {
    return { type: 'money', currency: expectation.sibling };
  }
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
  if (parent.kind === 'range') {
    if (slot === 'selector') return 'numeric';
    const sibling = slot === 'otherwise' ? parent.branches.find(branch => branch.result.kind !== 'fixed')?.result : parent.otherwise;
    return sibling && sibling.kind !== 'fixed' ? inferType(sibling, context) ?? 'any' : 'any';
  }
  return 'any';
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
}) {
  const [focused, setFocused] = createSignal(false);
  const [raw, setRaw] = createSignal('');
  const [error, setError] = createSignal('');
  let input: HTMLInputElement | undefined;
  onCleanup(() => {
    const removed = input;
    // A tree update can dispose the field during rendering.
    if (removed) queueMicrotask(() => props.reportInvalid(removed, false));
  });

  return <div>
    <label>{props.label}<input ref={input} value={focused() || error() ? raw() : props.value}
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
        if (value !== undefined) props.onChange(value);
      }} /></label>
    <Show when={error()}>{message => <p class="formula-inline-error" role="status">{message()}</p>}</Show>
  </div>;
}

function formatDiagnostic(diagnostic: FormulaDiagnostic): string {
  if (!diagnostic.span) return diagnostic.message;
  const start = diagnostic.span.start + 1;
  const end = Math.max(start, diagnostic.span.end);
  return `${diagnostic.message} (characters ${start}–${end})`;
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
  let formulaArea: HTMLTextAreaElement | undefined;
  const [focusedSlot, setFocusedSlot] = createSignal<FormulaSlotSelection>();
  const [canvasMessage, setCanvasMessage] = createSignal('');
  const [canvasError, setCanvasError] = createSignal('');

  const draft = () => drafts()[mode()]!;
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
    const result = active.tree && !active.diagnostics?.length
      ? prepareFormula(active.tree, context(), {
        outputColumn: props.settings.id, spans: active.spans, numericWorldOutput: true, trace: true,
        onDiagnostic: (node, diagnostic) => diagnostics.set(node, diagnostic),
      })
      : { ok: false as const, diagnostics: active.diagnostics ?? [] };
    return { result, diagnostics };
  });
  const result = () => validation().result;
  const firstDiagnostic = () => {
    const current = result();
    return current.ok ? undefined : current.diagnostics[0];
  };
  const errorText = () => {
    const diagnostic = firstDiagnostic();
    return applyError() || (diagnostic ? formatDiagnostic(diagnostic) : '');
  };
  const hasInvalidFields = () => !!invalidByMode().get(mode())?.size;
  const canApply = () => result().ok && !hasInvalidFields();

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

  function focusFirstInvalid() {
    const field = form?.querySelector<HTMLElement>(`.formula-guides > :not([hidden]) ${invalidFormulaField}`);
    if (field) { field.focus(); return; }
    const span = firstDiagnostic()?.span;
    formulaArea?.focus();
    if (span) formulaArea?.setSelectionRange(span.start, span.end);
  }

  function lastValidTree() {
    return result().ok ? draft().tree : draft().lastValidTree;
  }

  function storeDraft(next: ModeDraft, nextMode = mode()) {
    setDrafts(current => ({ ...current, [nextMode]: next }));
    setMode(nextMode);
    setApplyError('');
  }

  function applyGuidedTree(tree: FormulaExpression, resetGuide = false) {
    const nextMode = rootMode(tree);
    storeDraft({
      text: formatFormula(tree, context()), tree, lastValidTree: lastValidTree(),
      guideKey: resetGuide ? {} : drafts()[nextMode]?.guideKey,
    }, nextMode);
  }

  function updateText(text: string) {
    const bound = bindText(text, context());
    const next = { text, ...bound, lastValidTree: lastValidTree() };
    const requestedMode = bound.tree ? rootMode(bound.tree) : mode();
    const nextMode = requestedMode === mode() || prepareDraft(next).ok ? requestedMode : mode();
    const guideKey = bound.tree && invalidByMode().get(nextMode)?.size ? {} : drafts()[nextMode]?.guideKey;
    storeDraft({ ...next, guideKey }, nextMode);
  }

  function changeMode(nextMode: Mode) {
    if (nextMode === mode()) return;
    const saved = drafts()[nextMode];
    if (saved) { storeDraft(saved, nextMode); return; }
    const tree = seedModeTree(nextMode, lastValidTree(), context());
    storeDraft({ text: formatFormula(tree, context()), tree }, nextMode);
  }

  function selectedSlot() {
    const selection = focusedSlot();
    if (rootExpanded() && selection?.element.isConnected && !selection.element.closest('[hidden]')
      && containsFormulaNode(draft().tree, selection.expression)) return selection;
  }

  const selectedExpression = () => selectedSlot()?.expression;
  const selectSlot: SelectSlot = selection => {
    if (focusedSlot()?.element !== selection.element) {
      setCanvasError('');
      setCanvasMessage('');
    }
    setFocusedSlot(selection);
  };
  const [previewRowKey, setPreviewRowKey] = createSignal<RowKey | undefined>(props.settings.initialPreviewRow);
  const [rootExpanded, setRootExpanded] = createSignal(true);
  const [rootCompactChildren, setRootCompactChildren] = createSignal(false);
  const previewRow = createMemo(() => resolvePreviewRow(props.settings.input.rows, previewRowKey()));
  createEffect(() => previewRow()?.key, setPreviewRowKey);
  const previewRowIndex = createMemo(() => {
    const row = previewRow();
    return row ? props.settings.input.rows.indexOf(row) : -1;
  });
  let previewPicker: HTMLSelectElement | undefined;
  createEffect(() => previewRowIndex(), index => {
    if (previewPicker) previewPicker.selectedIndex = index;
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
  const renderTag: RenderTag = (expression, options) => {
    const isRoot = () => expression === draft().tree;
    const selected = () => isRoot() ? !selectedSlot() : selectedExpression() === expression;
    const tag = createMemo(() => {
      const diagnostic = validation().diagnostics.get(expression);
      if (diagnostic) return { state: 'error', display: 'Invalid', detail: diagnostic.message };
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
        <span class="formula-part-error" role="note">{problem()}</span>
      }</Show>
      <Show when={options.composite}>
        <button type="button" class="formula-value-chevron"
          aria-label={`${options.expanded ? 'Collapse' : 'Open'} ${options.label} expression`}
          aria-expanded={options.expanded ? 'true' : 'false'}
          onClick={options.toggle}>{options.expanded ? '▾' : '◀'}</button>
      </Show>
    </span>;
  };

  async function copyText(expression: FormulaExpression | undefined, label: string) {
    if (!expression) return;
    try {
      await navigator.clipboard.writeText(formatFormula(expression, context()));
      setCanvasError('');
      setCanvasMessage(`${label} copied.`);
    } catch (cause) {
      setCanvasMessage('');
      setCanvasError(cause instanceof Error ? cause.message : 'Unable to write to the clipboard.');
    }
  }

  function pasteValue(text: string, selection?: FormulaSlotSelection) {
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
    applyGuidedTree(candidate, !selection);
    selection?.finishPaste();
    setCanvasMessage(selection ? 'Pasted into the selected part.' : 'Pasted formula.');
  }

  async function pasteFromClipboard(intoPart: boolean) {
    const selection = intoPart ? selectedSlot() : undefined;
    if (intoPart && !selection) return;
    const startingDraft = draft();
    try {
      const text = await navigator.clipboard.readText();
      if (startingDraft !== draft() || (selection && selection.element !== selectedSlot()?.element)) return;
      pasteValue(text, selection);
    } catch (cause) {
      setCanvasMessage('');
      setCanvasError(cause instanceof Error ? cause.message : 'Unable to read or paste clipboard text.');
    }
  }

  function canvasPaste(event: ClipboardEvent) {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    const slot = target.closest('.formula-slot');
    const selection = selectedSlot();
    if (slot && slot !== selection?.element) {
      setCanvasMessage('');
      setCanvasError('Complete the formula before pasting into this part.');
      return;
    }
    pasteValue(text, slot ? selection : undefined);
  }

  function canvasCopy(event: ClipboardEvent) {
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
    const selection = selectedSlot();
    const slot = target.closest('.formula-slot');
    const expression = slot ? (slot === selection?.element ? selection.expression : undefined) : draft().tree;
    if (!expression || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', formatFormula(expression, context()));
    setCanvasError('');
    setCanvasMessage(slot ? 'Selected part copied.' : 'Formula copied.');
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
    const active = draft();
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

  return <form ref={form} class="group-inspector calculated-column-inspector" aria-label="Calculated column settings"
    onSubmit={event => { event.preventDefault(); apply(); }} onInput={() => setApplyError('')}
    onKeyDown={event => { if (event.key === 'Escape') props.cancel(); }}>
    <h3 class="operator-label"><OperatorIcon operation="table.calculate-column" />Calculated column</h3>
    {props.inputPicker ?? <p class="muted">Input: {props.settings.inputLabel}</p>}
    <label>Column name <input ref={labelInput} autofocus value={label()} onInput={event => { setLabel(event.currentTarget.value); setApplyError(''); }} /></label>
    <label>Mode <select aria-label="Mode" value={mode()} onChange={event => changeMode(event.currentTarget.value as Mode)}>
      <For each={modeOptions}>{item => <option value={item.value}>{item.label}</option>}</For>
    </select></label>
    <div class="formula-preview-row-bar">
      <Show when={props.settings.input.rows.length} fallback={<p class="muted" role="status">No rows in the input.</p>}>
        <label>Preview row
          <select aria-label="Preview row" ref={previewPicker}
            onChange={event => setPreviewRowKey(event.currentTarget.value as RowKey)}>
            <For each={props.settings.input.rows}>{(row, index) =>
              <option value={row.key}>Row {index() + 1}</option>}
            </For>
          </select>
        </label>
      </Show>
    </div>
    <section class="formula-canvas" aria-label="Formula canvas" tabindex={-1} onPaste={canvasPaste} onCopy={canvasCopy}>
      <div class="formula-canvas-toolbar" role="group" aria-label="Formula clipboard">
        <button type="button" disabled={!draft().tree} onClick={() => void copyText(draft().tree, 'Formula')}>Copy formula</button>
        <button type="button" disabled={!selectedExpression()} onClick={() => void copyText(selectedExpression(), 'Selected part')}>Copy selected part</button>
        <button type="button" onClick={() => void pasteFromClipboard(false)}>Paste formula</button>
        <button type="button" disabled={!selectedExpression()} onClick={() => void pasteFromClipboard(true)}>Paste into selected part</button>
      </div>
      <div class="formula-canvas-display">
        <Show when={draft().tree} fallback={<>
          <code class="formula-display" aria-label="Compact formula">{draft().text}</code>
          <span class="formula-value-tag formula-value-awaiting" data-formula-value="awaiting">Awaiting input</span>
        </>}>
          {tree => <>
            <FormulaTokens text={formatFormula(tree(), context())} label="Compact formula" />
            {renderTag(tree(), {
              label: 'Formula', composite: isComplexExpression(tree()), get expanded() { return rootExpanded(); },
              toggle: () => {
                if (hasInvalidFields()) { focusFirstInvalid(); return; }
                setFocusedSlot(undefined);
                setRootExpanded(value => !value);
                setRootCompactChildren(true);
              },
            })}
          </>}
        </Show>
      </div>
      <Show when={canvasMessage()}><p role="status" class="formula-canvas-message">{canvasMessage()}</p></Show>
      <Show when={canvasError()}><p role="alert" class="formula-canvas-error">{canvasError()}</p></Show>
      <label>Formula
        <FormulaTextField label="Formula" text={draft().text} columns={context().columns} variables={context().variables}
          filterColumn={column => context().visible.includes(column)} invalid={!!firstDiagnostic()?.span}
          rows={3} fieldRef={element => { formulaArea = element; }}
          onInput={text => { setCanvasMessage(''); setCanvasError(''); updateText(text); }} />
      </label>
      <Show when={errorText()}>
        <p role="alert" aria-label="Calculation error">{errorText()}</p>
      </Show>
      <Show when={rootExpanded()}>
        <div class="formula-guides">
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
                  <ExpressionGuide node={tree()} context={context} onChange={applyGuidedTree} reportInvalid={reportInvalid}
                    onSelect={selectSlot} renderTag={renderTag} collapseNested={rootCompactChildren()} />
                }</Show>
              </div>
            }</Show>;
          }}</For>
        </div>
      </Show>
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

function ExpressionGuide(props: {
  node: FormulaExpression;
  depth?: number;
  context: ContextGetter;
  onChange: (next: FormulaExpression) => void;
  reportInvalid: ReportInvalid;
  onSelect: SelectSlot;
  renderTag: RenderTag;
  collapseNested?: boolean;
}) {
  const node = () => props.node;
  const depth = props.depth ?? 0;
  const operations = () => <>
    <optgroup label="Unary"><For each={unaryOptions}>{([value, item]) => <option value={value}>{item.label}</option>}</For></optgroup>
    <optgroup label="Binary"><For each={binaryOptions}>{([value, item]) => <option value={value}>{item.label}</option>}</For></optgroup>
  </>;

  function changeOperation(value: string) {
    const current = node();
    if (Object.hasOwn(formulaOperations.unary, value)) {
      const operation = value as FormulaUnaryOperation;
      if (current.kind === 'unary') props.onChange({ ...current, operation });
      else if (current.kind === 'binary') props.onChange({ kind: 'unary', operation, operand: current.left });
      else props.onChange({ kind: 'unary', operation, operand: current });
      return;
    }
    if (!Object.hasOwn(formulaOperations.binary, value)) return;
    const operation = value as FormulaBinaryOperation;
    if (current.kind === 'binary') { props.onChange({ ...current, operation }); return; }
    if (current.kind === 'unary') {
      props.onChange({ kind: 'binary', operation, left: current.operand, right: defaultRightForBinary(operation, current.operand, props.context()) });
      return;
    }
    props.onChange({ kind: 'binary', operation, left: current, right: defaultRightForBinary(operation, current, props.context()) });
  }

  const conditional = () => node().kind === 'conditional' ? node() as FormulaConditional : undefined;
  const range = () => node().kind === 'range' ? node() as FormulaRange : undefined;
  const unary = () => node().kind === 'unary' ? node() as FormulaUnary : undefined;
  const binary = () => node().kind === 'binary' ? node() as FormulaBinary : undefined;

  return <>
    <Show when={conditional()}>{conditional =>
      <div class="formula-conditional" role="group" aria-label="If else guide">
        <SlotEditor renderTag={props.renderTag} depth={depth} label="Condition" kind="condition" node={conditional().condition}
          expectation="boolean" context={props.context} onSelect={props.onSelect} forceCollapsed={props.collapseNested}
          onChange={condition => props.onChange({ ...conditional(), condition })}
          reportInvalid={props.reportInvalid} />
        <SlotEditor renderTag={props.renderTag} depth={depth} label="Then" kind="regular" node={conditional().then}
          expectation={childExpectation(conditional(), 'then', props.context())}
          context={props.context} onSelect={props.onSelect} forceCollapsed={props.collapseNested} onChange={thenExpr => props.onChange({ ...conditional(), then: thenExpr })}
          reportInvalid={props.reportInvalid} />
        <SlotEditor renderTag={props.renderTag} depth={depth} label="Else" kind="regular" node={conditional().else}
          expectation={childExpectation(conditional(), 'else', props.context())}
          context={props.context} onSelect={props.onSelect} forceCollapsed={props.collapseNested} onChange={elseExpr => props.onChange({ ...conditional(), else: elseExpr })}
          reportInvalid={props.reportInvalid} />
      </div>
    }</Show>
    <Show when={range()}>{range =>
      <RangeGuide depth={depth} node={range()} context={props.context} renderTag={props.renderTag} onSelect={props.onSelect} forceCollapsed={props.collapseNested} onChange={props.onChange} reportInvalid={props.reportInvalid} />
    }</Show>
    <Show when={unary()}>{unary =>
      <div class="formula-operation" role="group" aria-label="Expression controls">
        <label><code class="formula-token-operation" aria-hidden="true">{operationText(unary().operation)}</code><select aria-label="Operation" value={unary().operation}
          onChange={event => changeOperation(event.currentTarget.value)}>
          {operations()}
        </select></label>
        <SlotEditor renderTag={props.renderTag} depth={depth} label="Operand" kind="regular" node={unary().operand}
          expectation={unary().operation === 'not' ? 'boolean'
            : unary().operation === 'square' || unary().operation === 'sqrt' ? { type: 'ratio' }
              : inferType(unary(), props.context()) ?? 'numeric'}
          context={props.context} onSelect={props.onSelect} forceCollapsed={props.collapseNested} onChange={operand => props.onChange({ ...unary(), operand })}
          reportInvalid={props.reportInvalid} />
      </div>
    }</Show>
    <Show when={binary()}>{binary =>
      <div class="formula-operation" role="group" aria-label="Expression controls">
        <SlotEditor renderTag={props.renderTag} depth={depth} label="Left" kind="regular" node={binary().left}
          expectation={childExpectation(binary(), 'left', props.context())}
          context={props.context} onSelect={props.onSelect} forceCollapsed={props.collapseNested} onChange={left => props.onChange({ ...binary(), left })}
          reportInvalid={props.reportInvalid} />
        <label><code class="formula-token-operation" aria-hidden="true">{operationText(binary().operation)}</code><select aria-label="Operation" value={binary().operation}
          onChange={event => changeOperation(event.currentTarget.value)}>
          {operations()}
        </select></label>
        <SlotEditor renderTag={props.renderTag} depth={depth} label="Right" kind="regular" node={binary().right}
          expectation={childExpectation(binary(), 'right', props.context())}
          context={props.context} onSelect={props.onSelect} forceCollapsed={props.collapseNested} onChange={right => props.onChange({ ...binary(), right })}
          reportInvalid={props.reportInvalid} />
      </div>
    }</Show>
    <Show when={!conditional() && !range() && !unary() && !binary()}>
      <SlotEditor renderTag={props.renderTag} depth={depth} node={node()} label="Expression" expectation="any" kind="regular"
        context={props.context} onSelect={props.onSelect} forceCollapsed={props.collapseNested} onChange={props.onChange} reportInvalid={props.reportInvalid} />
    </Show>
  </>;
}

function RangeGuide(props: {
  node: FormulaRange;
  depth: number;
  context: ContextGetter;
  onChange: (next: FormulaRange) => void;
  reportInvalid: ReportInvalid;
  onSelect: SelectSlot;
  renderTag: RenderTag;
  forceCollapsed?: boolean;
}) {
  const context = () => props.context();
  const node = () => props.node;
  const depth = props.depth;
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
  const selectorType = createMemo(() => inferType(node().selector, context()));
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
    const result: (string | undefined)[] = node().branches.map(() => undefined);
    const selector = selectorType();
    if (!selector || (selector.type !== 'ratio' && selector.type !== 'money')) return result;
    let previous: number | undefined;
    for (let index = 0; index < node().branches.length; index++) {
      const resolved = resolveCutoff(node().branches[index].cutoff);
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
  const formatCutoff = (cutoff: ReturnType<typeof resolveCutoff>) => cutoff.percentage
    ? new Intl.NumberFormat('en', { style: 'percent', maximumSignificantDigits: 15 }).format(cutoff.value!)
    : numericDisplay(cutoff.value!);
  const interval = (index: number): string => {
    if (firstIssue() >= 0 && firstIssue() <= index) return '';
    const current = resolveCutoff(node().branches[index].cutoff);
    if (current.value === undefined) return '';
    const previous = index > 0 ? resolveCutoff(node().branches[index - 1].cutoff) : undefined;
    const part = `${previous ? `> ${formatCutoff(previous)} and ` : ''}≤ ${formatCutoff(current)}`;
    return current.isGlobal ? `Current ${formatCutoff(current)} · ${part}` : part;
  };
  const otherwiseInterval = () => {
    const last = node().branches.at(-1);
    return last && firstIssue() < 0 ? `> ${formatCutoff(resolveCutoff(last.cutoff))}` : undefined;
  };
  const compatibleGlobals = () => {
    const selector = selectorType();
    return context().variables.filter(variable => {
      const type = variableType(variable);
      return sameType(type, selector ?? { type: 'ratio' });
    });
  };
  function defaultCutoff(): FormulaCutoff {
    const selector = selectorType();
    if (selector?.type === 'money') return { kind: 'fixed', type: 'money', currency: selector.currency, value: 0 };
    return { kind: 'fixed', type: 'ratio', value: 0 };
  }
  function updateBranch(index: number, patch: Partial<FormulaRange['branches'][number]>) {
    props.onChange({ ...node(), branches: node().branches.map((branch, i) => i === index ? replaceBranch(branch, patch) : branch) });
  }
  function cutoffSource(index: number, source: 'fixed' | 'global') {
    if (source === 'fixed') {
      updateBranch(index, { cutoff: defaultCutoff() });
      return;
    }
    const variable = compatibleGlobals()[0];
    if (variable) updateBranch(index, { cutoff: { kind: 'global', variable: variable.id } });
  }
  function addCutoff() {
    const branches = node().branches;
    let cutoff = defaultCutoff();
    const previous = branches.length ? resolveCutoff(branches[branches.length - 1].cutoff) : undefined;
    if (previous?.value !== undefined && previous.type) {
      if (previous.type.type === 'money') cutoff = { kind: 'fixed', type: 'money', currency: previous.type.currency, value: previous.value + 1 };
      else cutoff = { kind: 'fixed', type: 'ratio', value: previous.value + 1 };
    }
    const resultType = inferType(node().otherwise, context()) ?? { type: 'ratio' as const };
    const result = formulaTypeOfFixed(resultType);
    props.onChange({ ...node(), branches: [...branches, { cutoff, result }] });
  }
  function removeCutoff(index: number) {
    props.onChange({ ...node(), branches: node().branches.filter((_, i) => i !== index) });
  }
  function changeSelector(selector: FormulaExpression) {
    const nextType = inferType(selector, context()) ?? selectorType();
    const branches = node().branches.map(branch => {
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
    props.onChange({ ...node(), selector, branches });
  }

  return <div class="formula-range" role="group" aria-label="Range switch expression">
    <SlotEditor renderTag={props.renderTag} depth={depth} label="Compare" kind="regular" node={node().selector} expectation="numeric"
      context={props.context} onSelect={props.onSelect} forceCollapsed={props.forceCollapsed} onChange={changeSelector} reportInvalid={props.reportInvalid} />
    <div class="range-rows">
      <div class="range-row-headings" aria-hidden="true"><span>Up to, inclusive</span><span>Return</span></div>
      <For each={node().branches} keyed={branchKey}>{(branch, index) => {
        const number = () => index() + 1;
        const cutoff = () => branch().cutoff;
        const fixedCutoff = () => cutoff().kind === 'fixed' ? cutoff() as Extract<FormulaCutoff, { kind: 'fixed' }> : undefined;
        const globalCutoff = () => cutoff().kind === 'global' ? cutoff() as Extract<FormulaCutoff, { kind: 'global' }> : undefined;
        return <div class="range-row" role="group" aria-label={`Range row ${number()}`}
          data-formula-invalid-cutoff={firstIssue() === index() ? 'true' : undefined}>
          <div class="range-cutoff">
            <label>Cutoff {number()} source<select aria-label={`Cutoff ${number()} source`} value={cutoff().kind}
              onChange={event => cutoffSource(index(), event.currentTarget.value as 'fixed' | 'global')}>
              <option value="fixed">Fixed</option>
              <option value="global" disabled={!compatibleGlobals().length}>Global</option>
            </select></label>
            <Show when={fixedCutoff()} fallback={
              <label>Cutoff {number()} global<select aria-label={`Cutoff ${number()} global`}
                value={globalCutoff()?.variable ?? ''}
                onChange={event => updateBranch(index(), { cutoff: { kind: 'global', variable: event.currentTarget.value as ProjectVariable['id'] } })}>
                <option value="">Select a global</option>
                <For each={compatibleGlobals()}>{variable => <option value={variable.id}>{variable.name}</option>}</For>
              </select></label>
            }>{fixed => <>
              <GuidedField label={`Cutoff ${number()} value`} value={numericDisplay(fixed().value)}
                kind={fixed().type} reportInvalid={props.reportInvalid}
                onChange={value => updateBranch(index(), { cutoff: { ...fixed(), value: Number(value) } })} />
              <Show when={fixed().type === 'money' && fixed() as Extract<FormulaCutoff, { kind: 'fixed'; type: 'money' }>}>{money =>
                <GuidedField label={`Cutoff ${number()} currency`} value={money().currency}
                  kind="currency" reportInvalid={props.reportInvalid}
                  onChange={currency => updateBranch(index(), { cutoff: { ...money(), currency: String(currency) } })} />
              }</Show>
            </>}</Show>
          </div>
          <SlotEditor renderTag={props.renderTag} depth={depth} label={`Return ${number()}`} kind="regular"
            node={branch().result} expectation={childExpectation(node(), 'return', context())}
            context={props.context} onSelect={props.onSelect} forceCollapsed={props.forceCollapsed} onChange={result => updateBranch(index(), { result })}
            reportInvalid={props.reportInvalid} />
          <Show when={firstIssue() === index()}><p class="formula-inline-error">{issues()[index()]}</p></Show>
          <Show when={interval(index())}><p class="range-interval">{interval(index())}</p></Show>
          <button type="button" class="range-remove" aria-label={`Remove cutoff ${number()}`} onClick={() => removeCutoff(index())}>Remove</button>
        </div>;
      }}</For>
    </div>
    <button type="button" disabled={node().branches.length >= formulaLimits.rangeBranches} onClick={addCutoff}>Add cutoff</button>
    <Show when={otherwiseInterval()}>{interval => <p class="range-interval">Otherwise {interval()}</p>}</Show>
    <SlotEditor renderTag={props.renderTag} depth={depth} label="Otherwise" kind="regular" node={node().otherwise}
      expectation={childExpectation(node(), 'otherwise', context())}
      context={props.context} onSelect={props.onSelect} forceCollapsed={props.forceCollapsed} onChange={otherwise => props.onChange({ ...node(), otherwise })}
      reportInvalid={props.reportInvalid} />
  </div>;
}

function SlotEditor(props: {
  node: FormulaExpression;
  label: string;
  expectation: Expectation;
  kind: 'regular' | 'condition';
  depth: number;
  context: ContextGetter;
  onChange: (next: FormulaExpression) => void;
  reportInvalid: ReportInvalid;
  onSelect: SelectSlot;
  renderTag: RenderTag;
  forceCollapsed?: boolean;
}) {
  const isComplex = () => isComplexExpression(props.node);
  const [expanded, setExpanded] = createSignal(!isComplex() || (!props.forceCollapsed && props.depth < 3));
  const [compactChildren, setCompactChildren] = createSignal(false);
  const [editingText, setEditingText] = createSignal(false);
  const [slotText, setSlotText] = createSignal('');
  const [slotDiagnostics, setSlotDiagnostics] = createSignal<readonly FormulaDiagnostic[]>([]);
  let slot: HTMLDivElement | undefined;
  const context = () => props.context();
  const sourceKind = () => {
    const current = props.node;
    if (current.kind === 'column' || current.kind === 'fixed' || current.kind === 'global') return current.kind;
    return 'expression';
  };
  const sourceOptions = () => {
    return [{ value: 'column', label: 'Column' }, { value: 'fixed', label: 'Fixed' }, { value: 'global', label: 'Global' }, { value: 'expression', label: 'Expression' }];
  };
  const visibleColumns = () => context().visible;
  const compatibleColumns = createMemo(() => visibleColumns().filter(column => matchesExpectation(columnType(column), props.expectation)));
  const compatibleGlobals = createMemo(() => context().variables.filter(variable => matchesExpectation(variableType(variable), props.expectation)));
  const columnId = () => props.node.kind === 'column' ? props.node.column : undefined;
  const globalId = () => props.node.kind === 'global' ? props.node.variable : undefined;
  const summary = () => formatFormula(props.node, context());
  function changeSource(source: string) {
    const current = props.node;
    if (source === sourceKind()) return;
    if (source === 'column') {
      const column = compatibleColumns()[0];
      if (!column) return;
      props.onChange({ kind: 'column', column: column.id });
      return;
    }
    if (source === 'fixed') {
      const currentType = inferType(current, context());
      const type = currentType && matchesExpectation(currentType, props.expectation)
        ? currentType : fixedTypeForExpectation(props.expectation);
      props.onChange(formulaTypeOfFixed(type));
      return;
    }
    if (source === 'global') {
      const variable = compatibleGlobals()[0];
      if (!variable) return;
      props.onChange({ kind: 'global', variable: variable.id });
      return;
    }
    props.onChange(wrapAsExpression(current, context()));
  }
  function columnChange(columnId: string) {
    props.onChange({ kind: 'column', column: columnId as ColumnId });
  }
  function globalChange(variableId: string) {
    props.onChange({ kind: 'global', variable: variableId as ProjectVariable['id'] });
  }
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
  const [applyIssue, setApplyIssue] = createSignal('');
  function expandSlot() {
    setCompactChildren(true);
    setExpanded(true);
    queueMicrotask(() => slot?.querySelector('select')?.focus());
  }
  function foldSlot() {
    closeTextEditor();
    setApplyIssue('');
    setExpanded(false);
    queueMicrotask(() => {
      slot?.focus();
      rememberPart();
    });
  }
  function applySlot() {
    const invalid = slot?.querySelector<HTMLElement>(invalidFormulaField);
    if (invalid) { invalid.focus(); return; }
    const type = inferType(props.node, context());
    if (!type || !matchesExpectation(type, props.expectation)) {
      setApplyIssue('Complete this part with a compatible formula before applying it.');
      return;
    }
    foldSlot();
  }
  function collapseSlot() {
    const invalid = slot?.querySelector<HTMLElement>(invalidFormulaField);
    if (invalid) invalid.focus();
    else foldSlot();
  }
  function slotKeyDown(event: KeyboardEvent & { currentTarget: HTMLDivElement }) {
    const target = event.target as HTMLElement;
    if (event.isComposing || target.closest('.formula-slot') !== event.currentTarget) return;
    if (event.defaultPrevented) {
      if (event.key === 'Enter') queueMicrotask(rememberPart);
      return;
    }
    if (event.key === 'Enter' && expanded() && (target === slot || target instanceof HTMLInputElement)) {
      event.preventDefault();
      applySlot();
    } else if (event.key === 'Escape' && expanded() && !(target instanceof HTMLSelectElement)) {
      if (slot?.querySelector(invalidFormulaField)) return;
      event.preventDefault();
      foldSlot();
    } else if (target === slot && ((event.key === '[' && compatibleColumns().length)
      || (event.key === '{' && compatibleGlobals().length))) {
      event.preventDefault();
      setExpanded(true);
      openTextEditor(event.key);
    }
  }
  let textArea: HTMLTextAreaElement | undefined;
  function setTextDiagnostics(diagnostics: readonly FormulaDiagnostic[]) {
    setSlotDiagnostics(diagnostics);
    if (textArea) props.reportInvalid(textArea, diagnostics.length > 0);
  }
  function closeTextEditor() {
    setTextDiagnostics([]);
    setEditingText(false);
    textArea = undefined;
  }
  onCleanup(() => {
    const removed = textArea;
    if (removed) queueMicrotask(() => props.reportInvalid(removed, false));
  });

  function openTextEditor(reference?: '[' | '{') {
    if (!reference && editingText()) { closeTextEditor(); return; }
    if (reference) {
      setSlotText(reference);
      setTextDiagnostics([{ severity: 'error', code: 'formula-syntax', message: 'Choose a reference.' }]);
    } else setSlotText(formatFormula(props.node, context()));
    setEditingText(true);
    queueMicrotask(() => {
      if (textArea) props.reportInvalid(textArea, slotDiagnostics().length > 0);
      textArea?.focus();
    });
  }
  function updateSlotText(text: string) {
    setSlotText(text);
    const bound = bindText(text, context());
    if (!bound.tree) { setTextDiagnostics(bound.diagnostics ?? []); return; }
    const result = prepareFormula(bound.tree, context(), { spans: bound.spans });
    if (!result.ok) { setTextDiagnostics(result.diagnostics); return; }
    if (!matchesExpectation(result.prepared.type, props.expectation)) {
      setTextDiagnostics([{
        severity: 'error', code: 'formula-type', span: { start: 0, end: text.length },
        message: 'This formula type is incompatible with the slot.',
      }]);
      return;
    }
    setTextDiagnostics([]);
    props.onChange(bound.tree);
  }

  const columnFilter = (column: Column) => context().visible.includes(column) && matchesExpectation(columnType(column), props.expectation);
  const globalFilter = (variable: ProjectVariable) => matchesExpectation(variableType(variable), props.expectation);
  function rememberPart() {
    if (!slot?.isConnected) return;
    props.onSelect({ element: slot, expression: props.node,
      accepts: type => matchesExpectation(type, props.expectation), finishPaste: foldSlot });
  }
  function selectPart(event: Event) {
    const target = event.target as HTMLElement;
    // A chevron is a visibility control, independent of operand selection.
    if (target.closest('.formula-value-wrap')) return;
    if (target.closest('.formula-slot') === slot) rememberPart();
  }
  function refreshPart(event: Event) {
    if ((event.target as HTMLElement).closest('.formula-slot') === slot) queueMicrotask(rememberPart);
  }

  return <div ref={slot} role="group" aria-label={`${props.label} slot`} tabindex={0}
    class={props.depth >= 3 ? 'formula-slot formula-slot-deep' : 'formula-slot'}
    onFocusIn={selectPart} onInput={refreshPart} onChange={refreshPart} onKeyDown={slotKeyDown}>
    <Show when={expanded()} fallback={
      <div class="formula-slot-compact-row">
        <button type="button" class="formula-compact" aria-label={`Expand expression in ${props.label}`} aria-expanded="false"
          onClick={expandSlot}>
          <FormulaTokens text={summary()} />
        </button>
        {props.renderTag(props.node, { label: props.label, composite: isComplex(), expanded: false, toggle: expandSlot })}
      </div>
    }>
      <div class="formula-slot-header">
        <label>{props.label}
          <select aria-label={props.label} value={sourceKind()} onChange={event => changeSource(event.currentTarget.value)}>
            <For each={sourceOptions()}>{option =>
              <option value={option.value} disabled={option.value !== sourceKind() &&
                ((option.value === 'column' && !compatibleColumns().length) || (option.value === 'global' && !compatibleGlobals().length))}>{option.label}</option>
            }</For>
          </select>
        </label>
        <Show when={isComplex()}>
          <button type="button" class="formula-expand" aria-label={`Collapse expression in ${props.label}`}
            aria-expanded="true" onClick={() => {
              if (!slot?.querySelector(invalidFormulaField)) foldSlot();
            }}>Collapse</button>
          <span class="formula-summary" title={summary()}>{summary()}</span>
        </Show>
        <button type="button" class="formula-text-toggle" onClick={() => openTextEditor()}>Edit as text</button>
        {props.renderTag(props.node, { label: props.label, composite: isComplex(), expanded: true, toggle: collapseSlot })}
      </div>
      <Show when={editingText()}>
        <div class="formula-slot-text">
          <FormulaTextField label={`${props.label} text`} text={slotText()} columns={context().columns} variables={context().variables}
            rows={2} filterColumn={columnFilter} filterGlobal={globalFilter}
            invalid={!!slotDiagnostics().length} fieldRef={element => { textArea = element; }}
            onInput={text => updateSlotText(text)}
            onKeyDown={event => {
              if (event.key === 'Enter') { event.preventDefault(); applySlot(); }
              else if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                closeTextEditor();
                queueMicrotask(() => slot?.focus());
              }
            }} />
          <Show when={slotDiagnostics().length}>
            <p class="formula-inline-error">{formatDiagnostic(slotDiagnostics()[0])}</p>
          </Show>
        </div>
      </Show>
      <Show when={!editingText()}>
        <Show when={props.node.kind === 'column'}>
          <label>{props.label} column<select aria-label={`${props.label} column`} value={columnId() ?? ''}
            onChange={event => columnChange(event.currentTarget.value)}>
            <option value="">Choose a column</option>
            <Show when={columnId() !== undefined && !compatibleColumns().some(column => column.id === columnId())}>
              <option value={columnId() ?? ''}>
                {visibleColumns().find(column => column.id === columnId())?.label ?? 'Unavailable'} (incompatible)
              </option>
            </Show>
            <For each={compatibleColumns()}>{column => <option value={column.id}>{column.label}</option>}</For>
          </select></label>
        </Show>
        <Show when={props.node.kind === 'global'}>
          <label>{props.label} global<select aria-label={`${props.label} global`} value={globalId() ?? ''}
            onChange={event => globalChange(event.currentTarget.value)}>
            <option value="">Choose a global</option>
            <Show when={globalId() !== undefined && !compatibleGlobals().some(variable => variable.id === globalId())}>
              <option value={globalId() ?? ''}>
                {context().variables.find(variable => variable.id === globalId())?.name ?? 'Unavailable'} (incompatible)
              </option>
            </Show>
            <For each={compatibleGlobals()}>{variable => <option value={variable.id}>{variable.name}</option>}</For>
          </select></label>
        </Show>
        <Show when={props.node.kind === 'fixed'}>
          <Show when={props.node.kind === 'fixed' ? props.node : undefined}>{fixed => <>
            <Show when={props.kind !== 'condition'}>
              <label>{props.label} type<select value={fixed().type} onChange={event =>
                props.onChange(formulaTypeOfFixed(selectedFixedType(event.currentTarget.value as FormulaType['type'])))}>
                <For each={fixedTypes}>{item => <option value={item.type} disabled={fixed().type !== item.type &&
                  !matchesExpectation(selectedFixedType(item.type), props.expectation)}>{item.label}</option>}</For>
              </select></label>
            </Show>
            <Show when={fixed().type === 'money' || fixed().type === 'ratio' ? fixed() as Extract<FormulaFixed, { type: 'money' | 'ratio' }> : undefined}>{numeric =>
              <GuidedField label={`${props.label} value`} value={numericDisplay(numeric().value)}
                kind={numeric().type} reportInvalid={props.reportInvalid} onChange={value => fixedChange({ value: Number(value) })} />
            }</Show>
            <Show when={fixed().type === 'money' && fixed() as Extract<FormulaFixed, { type: 'money' }>}>{money =>
              <GuidedField label={`${props.label} currency`} value={money().currency}
                kind="currency" reportInvalid={props.reportInvalid} onChange={currency => fixedChange({ currency: String(currency) })} />
            }</Show>
          </>}</Show>
          <Show when={props.node.kind === 'fixed' && props.node.type === 'boolean'}>
            <label>{props.label} value<select aria-label={`${props.label} value`}
              value={props.node.kind === 'fixed' && props.node.type === 'boolean' ? String(props.node.value) : 'false'}
              onChange={event => fixedChange({ value: event.currentTarget.value === 'true' })}>
              <option value="true">TRUE</option><option value="false">FALSE</option>
            </select></label>
          </Show>
          <Show when={props.node.kind === 'fixed' && props.node.type === 'text'}>
            <label>{props.label} value<input aria-label={`${props.label} value`}
              value={props.node.kind === 'fixed' && props.node.type === 'text' ? props.node.value : ''}
              onInput={event => fixedChange({ value: event.currentTarget.value })} /></label>
          </Show>
        </Show>
        <Show when={isComplex()}>
          <label>{props.label} layout<select value={rootMode(props.node)} onChange={event =>
            props.onChange(seedModeTree(event.currentTarget.value as Mode, props.node, context()))}>
            <For each={modeOptions}>{item => <option value={item.value}>{item.label}</option>}</For>
          </select></label>
          <span class="formula-group-delimiter" aria-hidden="true">(</span>
          <ExpressionGuide depth={props.depth + 1} node={props.node} context={props.context}
            onChange={props.onChange} reportInvalid={props.reportInvalid}
            onSelect={props.onSelect} renderTag={props.renderTag} collapseNested={compactChildren()} />
          <span class="formula-group-delimiter" aria-hidden="true">)</span>
        </Show>
        <Show when={!isComplex()}>
          <button type="button" class="formula-add-operation" onClick={() => props.onChange(wrapAsExpression(props.node, context()))}>Add operation</button>
        </Show>
      </Show>
      <Show when={applyIssue()}>{message => <p role="status" class="formula-inline-error">{message()}</p>}</Show>
      <div class="formula-slot-actions">
        <button type="button" class="formula-slot-apply" aria-label={`Apply ${props.label}`} onClick={applySlot}>Apply</button>
      </div>
    </Show>
  </div>;
}

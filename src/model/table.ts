import { findRowPositions, indexRows, markRowsValidated, storeSparseRows, type IndexedRows } from './sparse-rows.ts';
import type { GenerateColumn } from './generated-column.ts';
import type { Calculation, Cell, Column, ColumnId, Diagnostic, Draft, InputTable, ProjectVariable, Revision, RowKey, TableId, ValueType, VariableId } from './project.ts';
import { calculationUnit } from '../core/units.ts';
import { allocateColumnBuffers, readColumnValue, type Axis, type ColumnSchema, type ColumnView } from '../core/columnar.ts';
import {
  createFormulaWarningCollector, evaluateFormula, formulaDependencies, formulaEquals,
  formulaRowReader, formulaVersion, legacyCalculationPayload, prepareFormula, validateFormulaPayload,
  type FormulaColumnReader, type FormulaDiagnostic, type FormulaPayload, type FormulaWarningCode, type PreparedFormula,
} from '../core/formula.ts';

export interface CsvCell { readonly text: string; readonly quoted: boolean }
export interface CsvPreview { readonly headers: readonly string[]; readonly rows: readonly (readonly CsvCell[])[] }
export interface Mapping { readonly label: string; readonly type: ValueType; readonly currency?: string }

export type CalculateColumnCommand = { readonly kind: 'calculate-column'; readonly id: ColumnId; readonly label: string } & (
  | { readonly left: ColumnId; readonly right: ColumnId; readonly operation: Calculation['operation']; readonly formula?: never }
  | { readonly formula: FormulaPayload; readonly left?: never; readonly right?: never; readonly operation?: never }
);

type CalculationDecode =
  | { readonly ok: true; readonly payload: FormulaPayload; readonly legacy: boolean }
  | { readonly ok: false; readonly code: string; readonly message: string };

export function decodeCalculateColumnPayload(input: unknown): CalculationDecode {
  if (!isRecord(input)) return { ok: false, code: 'invalid-table-command', message: 'A calculation needs a command payload.' };
  const hasFormula = Object.hasOwn(input, 'formula');
  const hasCalculation = Object.hasOwn(input, 'calculation');
  const hasFlatPayload = Object.hasOwn(input, 'version') || Object.hasOwn(input, 'expression');
  const hasLegacy = ['left', 'right', 'operation'].some(key => Object.hasOwn(input, key));
  const payloadForms = Number(hasFormula) + Number(hasCalculation) + Number(hasFlatPayload);
  if ((payloadForms > 0 && hasLegacy) || payloadForms > 1) {
    return { ok: false, code: 'invalid-table-command', message: 'A calculation cannot mix legacy fields or multiple formula payload shapes.' };
  }
  if (payloadForms === 1) {
    const raw = hasFormula ? input.formula : hasCalculation ? input.calculation
      : { version: input.version, expression: input.expression };
    const validated = validateFormulaPayload(raw);
    if (!validated.ok) {
      const diagnostic = validated.diagnostics[0];
      return { ok: false, code: diagnostic?.code ?? 'formula-payload', message: diagnostic?.message ?? 'Invalid formula payload.' };
    }
    return { ok: true, payload: validated.payload, legacy: false };
  }
  if (!hasLegacy) return { ok: false, code: 'invalid-table-command', message: 'A calculation needs left and right columns and an operation.' };
  const { left, right, operation } = input;
  if (typeof left !== 'string' || !left || typeof right !== 'string' || !right ||
      !['add', 'subtract', 'multiply', 'divide'].some(value => value === operation)) {
    return { ok: false, code: 'invalid-table-command', message: 'Choose two numeric input columns and a valid calculation operation.' };
  }
  return { ok: true, payload: legacyCalculationPayload({ left: left as ColumnId, right: right as ColumnId, operation: operation as Calculation['operation'] }), legacy: true };
}

function isFormulaPayloadValue(value: unknown): value is FormulaPayload {
  return isRecord(value) && (Object.hasOwn(value, 'version') || Object.hasOwn(value, 'expression'));
}

function legacyCalculationOf(column: Column): Calculation | undefined {
  if (column.calculation === undefined || isFormulaPayloadValue(column.calculation)) return undefined;
  return column.calculation;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneFormulaPayload(payload: FormulaPayload): FormulaPayload {
  return { version: payload.version, expression: structuredClone(payload.expression) };
}

function cloneProjectVariable(variable: ProjectVariable): ProjectVariable {
  return { ...variable };
}

export function isCalculatedColumn(column: Column): boolean {
  return column.calculation !== undefined || column.formula !== undefined;
}

export function columnFormulaPayload(column: Column): FormulaPayload | undefined {
  if (column.calculation !== undefined && column.formula !== undefined) throw new Error('A calculated column cannot mix legacy and formula metadata.');
  if (column.formula !== undefined) return column.formula;
  if (column.calculation !== undefined) {
    return isFormulaPayloadValue(column.calculation) ? column.calculation : legacyCalculationPayload(column.calculation);
  }
  return undefined;
}

export function calculationDependencies(column: Column): readonly ColumnId[] {
  const payload = columnFormulaPayload(column);
  if (!payload) return [];
  const legacy = legacyCalculationOf(column);
  if (legacy) return [...new Set([legacy.left, legacy.right])];
  return formulaDependencies(payload.expression).columns;
}

export function dependentCalculations(columns: readonly Column[], columnId: ColumnId): readonly Column[] {
  return columns.filter(column => isCalculatedColumn(column) && calculationDependencies(column).includes(columnId));
}

export function materializeColumn(column: Column): Column {
  if (!isCalculatedColumn(column)) return column;
  const { calculation: _calculation, formula: _formula, formulaVariables: _formulaVariables, ...materialized } = column;
  return materialized as Column;
}

export function cloneTableCommand(command: TableCommand): TableCommand {
  if (command.kind === 'calculate-column') {
    const record = command as unknown as Record<string, unknown>;
    const clonePayload = (value: unknown) => isRecord(value)
      ? { ...value, ...(Object.hasOwn(value, 'expression') && { expression: structuredClone(value.expression) }) }
      : structuredClone(value);
    if (Object.hasOwn(record, 'formula')) return { ...record, formula: clonePayload(record.formula) } as unknown as CalculateColumnCommand;
    if (Object.hasOwn(record, 'calculation')) return { ...record, calculation: clonePayload(record.calculation) } as unknown as CalculateColumnCommand;
    if (Object.hasOwn(record, 'version') || Object.hasOwn(record, 'expression')) {
      return { ...record, expression: structuredClone(record.expression) } as unknown as CalculateColumnCommand;
    }
    return { ...command } as TableCommand;
  }
  if (command.kind === 'generate-column' || command.kind === 'sort-rows' || command.kind === 'concat') return structuredClone(command);
  if (command.kind === 'join') return { ...command, rules: command.rules.map(rule => ({ ...rule })), columns: [...command.columns] };
  if (command.kind === 'edit-cells') return { ...command, edits: command.edits.map(edit => ({ ...edit })) };
  if (command.kind === 'range') return { ...command, values: command.values.map(row => [...row]) };
  if (command.kind === 'add-row') return { ...command, ...(command.values && { values: { ...command.values } }) };
  if (command.kind === 'remove-row' && 'rowIds' in command && Array.isArray(command.rowIds)) return { ...command, rowIds: [...command.rowIds] };
  if (command.kind === 'select') return { ...command, columns: [...command.columns] };
  if (command.kind === 'group-by') return { ...command, keys: [...command.keys], aggregates: command.aggregates.map(item => ({ ...item })) };
  return { ...command };
}

export function sameCalculateColumnCommand(a: CalculateColumnCommand, b: CalculateColumnCommand): boolean {
  if (a.id !== b.id || a.label !== b.label) return false;
  const left = decodeCalculateColumnPayload(a), right = decodeCalculateColumnPayload(b);
  return left.ok && right.ok && formulaEquals(left.payload.expression, right.payload.expression);
}

export function sameTableCommand(a: TableCommand, b: TableCommand): boolean {
  if (a.kind === 'calculate-column' && b.kind === 'calculate-column') return sameCalculateColumnCommand(a, b);
  return JSON.stringify(a) === JSON.stringify(b);
}

function sameResolvedVariables(a: readonly ProjectVariable[] | undefined, b: readonly ProjectVariable[] | undefined): boolean {
  const left = a ?? [], right = b ?? [];
  if (left.length !== right.length) return false;
  const byId = new Map(left.map(variable => [variable.id, variable]));
  return right.every(variable => {
    const other = byId.get(variable.id);
    return !!other && other.name === variable.name && other.type === variable.type && Object.is(other.value, variable.value);
  });
}

function formulaDiagnosticMessage(diagnostics: readonly FormulaDiagnostic[]): string {
  return diagnostics.map(diagnostic => diagnostic.message).join(' ');
}

function resolvedVariables(variables: readonly ProjectVariable[], ids: readonly VariableId[]): ProjectVariable[] {
  const byId = new Map(variables.map(variable => [variable.id, variable]));
  return ids.flatMap(id => {
    const variable = byId.get(id);
    return variable ? [cloneProjectVariable(variable)] : [];
  });
}

function prepareCalculation(column: Column, columns: readonly Column[]): PreparedFormula {
  const payload = columnFormulaPayload(column);
  if (!payload) throw new Error('Calculation metadata is unavailable.');
  const variables = legacyCalculationOf(column) ? [] : column.formulaVariables ?? [];
  for (const id of formulaDependencies(payload.expression).variables) {
    if (!variables.some(variable => variable.id === id)) throw new Error(`Missing formula global binding ${JSON.stringify(id)}.`);
  }
  const prepared = prepareFormula(payload.expression, { columns, variables }, { outputColumn: column.id });
  if (!prepared.ok) throw new Error(formulaDiagnosticMessage(prepared.diagnostics));
  return prepared.prepared;
}

const warningOrder: readonly FormulaWarningCode[] = ['division-by-zero', 'numeric-domain', 'non-finite'];
type WarningTotals = Map<ColumnId, Map<FormulaWarningCode, number>>;
const tableWarnings = new WeakMap<InputTable, WarningTotals>();
type WarnedRows = ReturnType<typeof createFormulaWarningCollector>['warnedRows'];
const worldCalculationWarnings = new WeakMap<InputTable, Map<ColumnId, WarnedRows>>();

function cloneWarnings(warnings: WarningTotals): WarningTotals {
  return new Map([...warnings].map(([id, codes]) => [id, new Map(codes)]));
}

function normalizeWarnings(warnings: WarningTotals): WarningTotals {
  const output: WarningTotals = new Map();
  for (const [id, codes] of warnings) {
    const clean = new Map([...codes].filter(([, count]) => count > 0));
    if (clean.size) output.set(id, clean);
  }
  return output;
}

function addWarnings(target: WarningTotals, source: WarningTotals, sign = 1): void {
  for (const [id, codes] of source) {
    let entries = target.get(id);
    if (!entries) { entries = new Map(); target.set(id, entries); }
    for (const [code, count] of codes) entries.set(code, (entries.get(code) ?? 0) + sign * count);
  }
}

function warningsForColumn(collector: ReturnType<typeof createFormulaWarningCollector>): Map<FormulaWarningCode, number> {
  return new Map(collector.warnings().flatMap(warning => warning.count > 0 ? [[warning.code, warning.count] as const] : []));
}

function storeTableWarnings(table: InputTable, warnings: WarningTotals): void {
  const stored = normalizeWarnings(warnings);
  for (const column of table.columns) {
    if (isCalculatedColumn(column) && !stored.has(column.id)) stored.set(column.id, new Map());
  }
  tableWarnings.set(table, stored);
}

function hasCalculatedColumns(columns: readonly Column[]): boolean {
  return columns.some(isCalculatedColumn);
}

function latestWarnings(table: InputTable, output?: ColumnId): WarningTotals {
  const stored = tableWarnings.get(table) ?? new Map<ColumnId, Map<FormulaWarningCode, number>>();
  for (const column of table.columns) {
    if ((output !== undefined && output !== column.id) || !isCalculatedColumn(column) || column.worldVarying || stored.has(column.id)) continue;
    const { read, warnings } = calculationEvaluator(column, table.columns);
    for (const row of table.rows) read(formulaRowReader(row.cells));
    stored.set(column.id, warningsForColumn(warnings));
  }
  tableWarnings.set(table, stored);
  return cloneWarnings(new Map([...stored].filter(([id, codes]) => codes.size && (output === undefined || output === id))));
}

export function preserveTableWarnings(source: InputTable, target: InputTable): void {
  const stored = tableWarnings.get(source);
  if (!stored) return;
  const columns = new Set(target.columns.filter(isCalculatedColumn).map(column => column.id));
  tableWarnings.set(target, new Map([...stored].filter(([id]) => columns.has(id))));
}

/** A retained world calculation carries warnings for the row identities that survive the operation. */
export function preserveWorldCalculationWarnings(source: InputTable, target: InputTable, sourceRow?: (index: number) => RowKey): void {
  if (source === target) return;
  const previous = worldCalculationWarnings.get(source);
  if (!previous && !worldCalculationWarnings.has(target)) return;
  const totals = tableWarnings.get(target) ?? new Map();
  const retained = new Map<ColumnId, WarnedRows>();
  for (const column of target.columns) {
    if (!column.worldVarying || !isCalculatedColumn(column)) continue;
    totals.delete(column.id);
    const codes = previous?.get(column.id);
    if (!codes) continue;
    const rowsByCode = new Map<FormulaWarningCode, ReadonlySet<string | number>>();
    const counts = new Map<FormulaWarningCode, number>();
    for (const [code, rows] of codes) {
      const kept = target.rows === source.rows && !sourceRow ? rows : new Set(target.rows
        .filter((row, index) => rows.has(sourceRow ? sourceRow(index) : row.key))
        .map(row => row.key));
      if (!kept.size) continue;
      rowsByCode.set(code, kept);
      counts.set(code, kept.size);
    }
    if (counts.size) {
      retained.set(column.id, rowsByCode);
      totals.set(column.id, counts);
    }
  }
  if (retained.size) worldCalculationWarnings.set(target, retained);
  else worldCalculationWarnings.delete(target);
  tableWarnings.set(target, totals);
}

/** A left join keeps one copy of every left row and may append more matches. */
export function addRepeatedRowWarnings(source: InputTable, target: InputTable, repeatedRows: Iterable<InputTable['rows'][number]>): void {
  const totals = latestWarnings(source);
  if (totals.size) {
    const calculations = source.columns.filter(column => totals.has(column.id) && !column.worldVarying)
      .map(column => calculationEvaluator(column, source.columns));
    for (const row of repeatedRows) {
      const readColumn = formulaRowReader(row.cells);
      for (const calculation of calculations) calculation.read(readColumn);
    }
    for (const { column, warnings } of calculations) addWarnings(totals, new Map([[column.id, warningsForColumn(warnings)]]));
  }
  storeTableWarnings(target, totals);
}

function warningMessage(column: Column, code: FormulaWarningCode, count: number): string {
  if (code === 'division-by-zero') return `${column.label}: ${count} row(s) have a zero denominator; the result is null.`;
  if (code === 'numeric-domain') return `${column.label}: ${count} row(s) have a numeric domain error; the result is null.`;
  return `${column.label}: ${count} row(s) produced a non-finite result; the result is null.`;
}

export function calculationWarnings(table: InputTable, output?: ColumnId): Diagnostic[] {
  const warnings = latestWarnings(table, output);
  return table.columns.flatMap(column => {
    if (output !== undefined && column.id !== output) return [];
    if (!isCalculatedColumn(column)) return [];
    const codes = warnings.get(column.id);
    if (!codes?.size) return [];
    return warningOrder.flatMap(code => {
      const count = codes.get(code) ?? 0;
      return count ? [{ severity: 'warning' as const, code, message: warningMessage(column, code, count), location: { table: table.id, column: column.id } }] : [];
    });
  });
}

function parseDelimited(text: string, delimiter: ',' | '\t'): CsvCell[][] {
  const rows: CsvCell[][] = []; let row: CsvCell[] = [], value = '', quoted = false, inQuote = false, closed = false, started = false;
  const field = () => { row.push({ text: value, quoted }); value = ''; quoted = false; closed = false; started = false; };
  const line = () => { field(); rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuote) { if (c === '"') { if (text[i + 1] === '"') { value += '"'; i++; } else { inQuote = false; closed = true; } } else value += c; continue; }
    if (c === '"' && !started) { quoted = true; inQuote = true; started = true; }
    else if (c === delimiter) field();
    else if (c === '\r' || c === '\n') { line(); if (c === '\r' && text[i + 1] === '\n') i++; }
    else {
      if (closed || (c === '"' && delimiter === ',')) throw new Error('Unexpected characters in a delimited field.');
      value += c;
      started = true;
    }
  }
  if (inQuote) throw new Error('Unclosed quoted field.');
  if (started || closed || row.length) line();
  return rows;
}

/** RFC-style CSV fields, including quoted commas, quotes and line breaks. */
export function parseCsv(text: string): CsvPreview {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = parseDelimited(text, ',');
  if (!rows.length || !rows[0].length || rows[0].some(c => !c.text.trim())) throw new Error('CSV needs nonempty column headers.');
  const headers = rows[0].map(c => c.text);
  if (new Set(headers).size !== headers.length) throw new Error('CSV column headers must be unique.');
  if (rows.slice(1).some(r => r.length !== headers.length)) throw new Error('Every CSV row must have the same number of fields as the header.');
  return { headers, rows: rows.slice(1) };
}

const fieldValue = (field: CsvCell) => field.text === '' && !field.quoted ? null : field.text;

export function parseClipboardRange(text: string): (string | null)[][] {
  return parseDelimited(text, '\t').map(row => row.map(fieldValue));
}
function convert(raw: string | null, type: ValueType): Cell {
  if (raw === null) return null;
  if (typeof raw !== 'string') throw new Error('Enter text or null for the cell value.');
  if (type === 'text') return raw;
  const value = raw.trim();
  if (!value) throw new Error(`Empty value is not a ${type}; use null instead.`);
  if (type === 'boolean') { if (value === 'true') return true; if (value === 'false') return false; throw new Error('Expected true or false.'); }
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || !Number.isFinite(Number(value))) throw new Error(`Expected a finite ${type} number.`);
  return Number(value);
}
export function parseTypedValue(raw: string, type: ValueType): Exclude<Cell, null> {
  return convert(raw, type) as Exclude<Cell, null>;
}
function column(id: ColumnId, mapping: Mapping): Column {
  if (typeof id !== 'string' || !id.trim()) throw new Error('A column requires a nonempty identity.');
  if (!['text', 'money', 'ratio', 'boolean'].includes(mapping.type)) throw new Error('Choose a valid column type.');
  if (mapping.type !== 'money') return { id, label: mapping.label, type: mapping.type };
  const currency = (mapping.currency ?? 'USD').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Enter a three-letter currency code.');
  return { id, label: mapping.label, type: 'money', currency };
}
function validate(table: InputTable, keyEdits?: ReadonlyMap<RowKey, Cell>, diagnostics: CellEditDiagnostic[] = []): void {
  const rowIds = new Set<RowKey>();
  for (const { key } of table.rows) {
    if (typeof key !== 'string' || !key.trim() || rowIds.has(key)) throw new Error('Row identities must be nonempty and unique.');
    rowIds.add(key);
  }
  const keyId = table.keyColumn;
  if (keyId === undefined) { markRowsValidated(table); return; }
  const keyColumn = table.columns.find(c => c.id === keyId);
  if (!keyColumn) throw new Error('A key column is required.');
  if (keyColumn.type !== 'text') throw new Error('The key column must be text.');
  const keys = new Set<Cell | undefined>();
  const duplicates = new Set<Cell | undefined>();
  let invalidKey = false;
  for (const row of table.rows) {
    const value = row.cells[keyId];
    if (row.awaitingKey && value == null) continue;
    if (typeof value !== 'string' || !value.trim()) invalidKey = true;
    if (keys.has(value)) duplicates.add(value);
    else keys.add(value);
  }
  if (keyEdits?.size) {
    for (const [rowId, value] of keyEdits) {
      const message = typeof value !== 'string' || !value.trim() ? 'Every row requires a nonempty text key.'
        : duplicates.has(value) ? 'Duplicate keys are not allowed.' : '';
      if (message) diagnostics.push({ rowId, columnId: keyId, message });
    }
  }
  if (diagnostics.length) return;
  if (invalidKey) throw new Error('Every row requires a nonempty text key.');
  if (duplicates.size) throw new Error('Duplicate keys are not allowed.');
  markRowsValidated(table);
}
export function importCsv(preview: CsvPreview, mappings: readonly Mapping[], identity: number | (() => RowKey), id: TableId, columnIds: readonly ColumnId[]): InputTable {
  const keyIndex = typeof identity === 'number' ? identity : undefined;
  if (mappings.length !== preview.headers.length || columnIds.length !== mappings.length ||
      new Set(columnIds).size !== columnIds.length) {
    throw new Error(keyIndex === undefined ? 'Map every column.' : 'Map every column and select a key.');
  }
  if (keyIndex !== undefined && (!Number.isInteger(keyIndex) || keyIndex < 0 || keyIndex >= mappings.length)) {
    throw new Error('Map every column and select a key.');
  }
  if (keyIndex !== undefined && mappings[keyIndex].type !== 'text') throw new Error('The key column must be text.');
  if (mappings.some(m => !m.label.trim()) || new Set(mappings.map(m => m.label)).size !== mappings.length) throw new Error('Column names must be nonempty and unique.');
  const columns = mappings.map((m, i) => column(columnIds[i], m));
  const rows = preview.rows.map((fields, index) => {
    const cells: Partial<Record<ColumnId, Cell>> = {};
    fields.forEach((f, i) => { try { cells[columnIds[i]] = convert(fieldValue(f), mappings[i].type); } catch (e) { throw new Error(`Row ${index + 2}, ${mappings[i].label}: ${e instanceof Error ? e.message : 'invalid value'}`); } });
    return { key: typeof identity === 'function' ? identity() : String(cells[columnIds[identity]] ?? '') as RowKey, cells };
  });
  const table: InputTable = { id, label: 'Imported roster', columns, ...(keyIndex === undefined ? {} : { keyColumn: columnIds[keyIndex] }), rows };
  validate(table); return table;
}
const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
export type ColumnLayout = Pick<InputTable, 'columns' | 'keyColumn' | 'grain'>;

export function isInternalColumn(table: ColumnLayout, column: Column): boolean {
  // Older grouped revisions identify their generated column through keyColumn.
  return column.internal === true || (table.grain === 'group' && column.id === table.keyColumn);
}

export function visibleColumns(table: ColumnLayout, retain: readonly string[] = []): readonly Column[] {
  return table.columns.filter(column => !isInternalColumn(table, column) || retain.includes(column.id));
}

export function preserveColumnVisibility(table: ColumnLayout, column: Column): Column {
  return isInternalColumn(table, column) && !column.internal ? { ...column, internal: true } : column;
}

export function orderWithInternalColumns(table: ColumnLayout, visibleOrder: readonly ColumnId[]): ColumnId[] {
  const order = [...visibleOrder];
  table.columns.forEach((column, index) => {
    if (isInternalColumn(table, column)) order.splice(index, 0, column.id);
  });
  return order;
}

export function visibleCell(row: InputTable['rows'][number], column: ColumnId): Cell | undefined {
  return row.generatedCells?.includes(column) ? null : row.cells[column];
}

export function compareCells(left: Cell | undefined, right: Cell | undefined, direction: 'ascending' | 'descending'): number {
  if (left == null) return right == null ? 0 : 1;
  if (right == null) return -1;
  const comparison = left < right ? -1 : left > right ? 1 : 0;
  return direction === 'ascending' ? comparison : -comparison;
}

export function exportCsv(table: InputTable): string {
  const columns = visibleColumns(table);
  return [columns.map(c => quote(c.label)).join(','), ...table.rows.map(row => columns.map(c => {
    const value = visibleCell(row, c.id); return value == null ? '' : typeof value === 'string' ? quote(value) : String(value);
  }).join(','))].join('\r\n') + '\r\n';
}
export type CellEdit = { readonly rowId: RowKey; readonly columnId: ColumnId; readonly value: string | null };

export type ResizeCommand = { kind: 'resize'; rows: number; columns: number; id: string; visibleOnly?: true; blankKeys?: true };
export type JoinRule = { readonly left: ColumnId; readonly right: ColumnId };
export type JoinCommand = { kind: 'join'; rules: readonly JoinRule[]; columns: readonly ColumnId[] };
export type ConcatCommand = { kind: 'concat'; mode: 'append' | 'columns'; mappings: readonly { readonly left: ColumnId; readonly right: ColumnId }[]; includeUnmatched: boolean; columns: readonly { readonly source: ColumnId; readonly output: ColumnId; readonly label: string }[] };

export type GroupByAggregateOperation = 'count' | 'sum' | 'average' | 'min' | 'max';
export type GroupByAggregate = {
  readonly id: ColumnId;
  readonly label: string;
  readonly operation: GroupByAggregateOperation;
  readonly column?: ColumnId;
};
export type GroupByCommand = {
  readonly kind: 'group-by';
  readonly keys: readonly ColumnId[];
  readonly keyColumn: ColumnId;
  readonly keyLabel: string;
  readonly aggregates: readonly GroupByAggregate[];
};

export type TableCommand =
  | ResizeCommand | JoinCommand | ConcatCommand
  | { kind: 'edit-cells'; edits: readonly CellEdit[] }
  | { kind: 'range'; row: number; column: number; values: readonly (readonly (string | null)[])[]; visibleOnly?: true }
  | { kind: 'add-row'; key?: string; rowId: RowKey; values?: Readonly<Partial<Record<ColumnId, string | null>>> }
  | { kind: 'remove-row'; rowId: RowKey }
  | { kind: 'remove-row'; rowIds: readonly RowKey[] }
  | { kind: 'select'; columns: readonly ColumnId[] }
  | { kind: 'filter'; column: ColumnId; operator: 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte' | 'is-null' | 'not-null'; value?: string | number | boolean }
  | { kind: 'sort-rows'; keys: readonly { readonly column: ColumnId; readonly direction: 'ascending' | 'descending' }[] }
  | GroupByCommand
  | { kind: 'add-column'; id: ColumnId; label: string; type: ValueType; currency?: string; initializeNulls?: boolean }
  | GenerateColumn
  | CalculateColumnCommand
  | { kind: 'rename-column'; id: ColumnId; label: string }
  | { kind: 'remove-column'; id: ColumnId }
  | { kind: 'change-type'; id: ColumnId; type: ValueType };
interface TableStructure {
  readonly columns: readonly Column[];
  readonly keyColumn?: ColumnId;
  readonly rows: readonly RowKey[];
  readonly grain?: 'group';
}

export function validateSortKeys(input: ColumnLayout, keys: Extract<TableCommand, { kind: 'sort-rows' }>['keys']) {
  if (!Array.isArray(keys) || !keys.length) throw new Error('Choose at least one sort key.');
  const columns = new Map(visibleColumns(input).map(column => [column.id, column]));
  const seen = new Set<ColumnId>();
  for (const [index, key] of keys.entries()) {
    const column = columns.get(key?.column);
    if (!column) throw new Error(`Sort key ${index + 1}: choose an available column.`);
    if (column.worldVarying) throw new Error(`Sort key ${index + 1} (${column.label}) varies across worlds. Choose a shared column.`);
    if (seen.has(column.id)) throw new Error(`Sort key ${index + 1} (${column.label}) is already in use.`);
    if (key.direction !== 'ascending' && key.direction !== 'descending') throw new Error(`Sort key ${index + 1}: choose a direction.`);
    seen.add(column.id);
  }
}

export function availableName(used: Set<string>, base: string): string {
  let name = base;
  for (let suffix = 2; used.has(name); suffix++) name = `${base} (${suffix})`;
  used.add(name);
  return name;
}

export function groupKeyLabel(
  input: InputTable, keys: readonly ColumnId[],
  aggregates: Extract<TableCommand, { kind: 'group-by' }>['aggregates'], base = 'Group key',
): string {
  const labels = new Set(input.columns.filter(column => keys.includes(column.id)).map(column => column.label));
  for (const aggregate of aggregates) labels.add(aggregate.label);
  return availableName(labels, base);
}

export function checkTableSize(rows: number, columns: number) {
  if (rows * columns > 1_000_000) throw new Error('The result would exceed 1,000,000 cells.');
}

export function validateResizeSize(command: ResizeCommand) {
  if (!Number.isSafeInteger(command.rows) || command.rows < 0 ||
      !Number.isSafeInteger(command.columns) || command.columns < 1) {
    throw new Error('Enter zero or more rows and at least one column, using whole numbers.');
  }
  if (typeof command.id !== 'string' || !command.id.trim()) throw new Error('Resize requires an identity.');
  checkTableSize(Math.max(1, command.rows), command.columns);
}

export function resizeColumnSelection(input: ColumnLayout, command: ResizeCommand) {
  let remaining = command.columns;
  return command.visibleOnly
    ? input.columns.filter(column => isInternalColumn(input, column) || remaining-- > 0)
    : input.columns.slice(0, command.columns);
}

function describeResize<T extends TableStructure>(input: T, command: ResizeCommand): T {
  validateResizeSize(command);
  const keptColumns = resizeColumnSelection(input, command);
  const internalCount = command.visibleOnly ? keptColumns.filter(column => isInternalColumn(input, column)).length : 0;
  const totalColumns = command.columns + internalCount;
  checkTableSize(Math.max(1, command.rows), totalColumns);
  if (input.rows.length === command.rows && input.columns.length === totalColumns) return input;
  const columnIds = new Set(keptColumns.map(col => col.id));
  const columnNames = new Set(keptColumns.map(col => col.label));
  const columns = keptColumns.map(col => {
    const dependencies = calculationDependencies(col);
    return isCalculatedColumn(col) && dependencies.some(id => !columnIds.has(id)) ? materializeColumn(col) : col;
  });
  for (let index = columns.length; index < totalColumns; index++) {
    columns.push({
      id: availableName(columnIds, `${command.id}:column:${index + 1}`) as ColumnId,
      label: availableName(columnNames, `Column ${index + 1 - internalCount}`), type: 'text',
    });
  }
  const rows = input.rows.slice(0, command.rows);
  const rowIds = new Set(rows);
  for (let index = rows.length; index < command.rows; index++) {
    rows.push(availableName(rowIds, `${command.id}:row:${index + 1}`) as RowKey);
  }
  const keyColumn = keptColumns.some(col => col.id === input.keyColumn) ? input.keyColumn : undefined;
  return { ...input, columns, rows, keyColumn };
}

export function sameColumn(a: Column, b: Column): boolean {
  if (a.id !== b.id || a.label !== b.label || a.type !== b.type || a.internal !== b.internal ||
      a.worldVarying !== b.worldVarying || a.worldNullable !== b.worldNullable ||
      (a.type === 'money' && (b.type !== 'money' || a.currency !== b.currency))) return false;
  const left = columnFormulaPayload(a), right = columnFormulaPayload(b);
  if (!left || !right) return left === right;
  return formulaEquals(left.expression, right.expression) &&
    sameResolvedVariables(a.formulaVariables, b.formulaVariables);
}

export interface CalculationContext { readonly variables?: readonly ProjectVariable[] }

function outputColumnType(type: { readonly type: 'ratio' } | { readonly type: 'money'; readonly currency: string } | { readonly type: 'boolean' } | { readonly type: 'text' }): Pick<Column, 'type'> & { readonly currency?: string } {
  if (type.type === 'money') return { type: 'money', currency: type.currency };
  return { type: type.type };
}

export function calculatedColumn(columns: readonly Column[], command: CalculateColumnCommand, context: CalculationContext = {}): Column {
  if (typeof command.id !== 'string' || !command.id.trim()) throw new Error('A column requires a nonempty identity.');
  const decoded = decodeCalculateColumnPayload(command);
  if (!decoded.ok) throw new Error(decoded.message);
  if (decoded.legacy) {
    const legacy = command as Extract<CalculateColumnCommand, { readonly left: ColumnId }>;
    const left = columns.find(col => col.id === legacy.left), right = columns.find(col => col.id === legacy.right);
    if (!left || !right || !['money', 'ratio'].includes(left.type) || !['money', 'ratio'].includes(right.type)) throw new Error('Choose two numeric input columns.');
    if (!['add', 'subtract', 'multiply', 'divide'].includes(legacy.operation)) throw new Error('Choose a valid calculation.');
    const leftUnit = left.type === 'money' ? left.currency : 'ratio', rightUnit = right.type === 'money' ? right.currency : 'ratio';
    const unit = calculationUnit(legacy.operation, leftUnit, rightUnit);
    if (!unit) throw new Error('These units cannot be combined by this operation.');
    const calculation = { left: legacy.left, right: legacy.right, operation: legacy.operation };
    const worldVarying = left.worldVarying || right.worldVarying;
    const result = unit === 'ratio'
      ? { id: command.id, label: command.label, type: 'ratio' as const, calculation }
      : { id: command.id, label: command.label, type: 'money' as const, currency: unit, calculation };
    return worldVarying ? { ...result, worldVarying: true, worldNullable: true } : result;
  }
  const variables = context.variables ?? [];
  for (const id of formulaDependencies(decoded.payload.expression).variables) {
    if (!variables.some(variable => variable.id === id)) throw new Error(`Missing formula global binding ${JSON.stringify(id)}.`);
  }
  const prepared = prepareFormula(decoded.payload.expression, { columns, variables }, {
    outputColumn: command.id, numericWorldOutput: true,
  });
  if (!prepared.ok) throw new Error(formulaDiagnosticMessage(prepared.diagnostics));
  const type = outputColumnType(prepared.prepared.type);
  const resolved = resolvedVariables(variables, prepared.prepared.dependencies.variables);
  return {
    id: command.id, label: command.label, ...type,
    formula: cloneFormulaPayload(decoded.payload),
    ...(resolved.length ? { formulaVariables: resolved } : {}),
    ...(prepared.prepared.worldVarying ? { worldVarying: true, worldNullable: true } : {}),
  } as Column;
}

/** Prepare a calculation over the table's logical row order and the requested world axis. */
export function prepareWorldCalculation(table: InputTable, column: Column, entity: Axis) {
  const prepared = prepareCalculation(column, table.columns);
  const worldInputs = table.columns.filter(input => input.worldVarying && prepared.dependencies.columns.includes(input.id));
  return (worldColumns: ReadonlyMap<ColumnId, ColumnView>, world: Axis, allocate = allocateColumnBuffers): ColumnView => {
    for (const input of worldInputs) {
      if (!worldColumns.has(input.id)) throw new Error(`World values for [${input.label}] are unavailable.`);
    }
    const schema: ColumnSchema = {
      type: 'number', storage: 'float64', unit: column.type === 'money' ? column.currency : 'ratio',
      nullable: true, entity, world,
    };
    const buffers = allocate(schema);
    const calculation = calculationEvaluator(column, table.columns, prepared);
    const rowCount = table.rows.length;
    let rowIndex = 0, worldIndex = 0;
    let cells: InputTable['rows'][number]['cells'];
    // World views share the table's logical axes. readColumnValue also handles broadcast and row remapping.
    const readColumn: FormulaColumnReader = id => {
      const view = worldColumns.get(id);
      return view ? readColumnValue(view, worldIndex, rowIndex) : cells[id];
    };
    for (rowIndex = 0; rowIndex < rowCount; rowIndex++) {
      const row = table.rows[rowIndex];
      cells = row.cells;
      for (worldIndex = 0; worldIndex < world.keys.length; worldIndex++) {
        const value = calculation.read(readColumn, row.key);
        if (value == null) continue;
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Expected a finite numeric calculation result.');
        const index = worldIndex * rowCount + rowIndex;
        buffers.values[index] = value;
        buffers.validity[index] = 1;
      }
    }
    const warnings = tableWarnings.get(table) ?? new Map();
    warnings.set(column.id, warningsForColumn(calculation.warnings));
    tableWarnings.set(table, warnings);
    if (calculation.warnings.warnedRows.size) {
      const rows = worldCalculationWarnings.get(table) ?? new Map();
      rows.set(column.id, calculation.warnings.warnedRows);
      worldCalculationWarnings.set(table, rows);
    } else {
      worldCalculationWarnings.get(table)?.delete(column.id);
    }
    return { schema, ...buffers, ownership: 'produced' };
  };
}

export function prepareWorldRecalculations(table: InputTable, entity: Axis) {
  return orderedCalculationColumns(table.columns).filter(column => column.worldVarying)
    .map(column => ({ id: column.id, evaluate: prepareWorldCalculation(table, column, entity) }));
}

export function validateColumnCalculations(columns: readonly Column[]): string | undefined {
  try {
    for (const column of orderedCalculationColumns(columns)) calculationEvaluator(column, columns);
    return undefined;
  } catch (cause) {
    return cause instanceof Error ? cause.message : 'Invalid calculation dependency graph.';
  }
}

function calculationEvaluator(column: Column, columns: readonly Column[], prepared = prepareCalculation(column, columns)) {
  if (prepared.type.type !== column.type || (prepared.type.type === 'money' &&
      (column.type !== 'money' || prepared.type.currency !== column.currency))) {
    throw new Error(`${column.label}: Calculation output type does not match its column.`);
  }
  const warnings = createFormulaWarningCollector(column.id);
  const legacy = legacyCalculationOf(column);
  const options: { warnings: typeof warnings; row?: string | number } = { warnings };
  const read = legacy ? (readColumn: FormulaColumnReader, row?: string | number): Cell => {
    const a = readColumn(legacy.left), b = readColumn(legacy.right);
    if (a == null || b == null) return null;
    if (legacy.operation === 'divide' && b === 0) {
      warnings.warn('division-by-zero', row);
      return null;
    }
    if (typeof a !== 'number' || typeof b !== 'number') throw new Error('Calculation inputs must be numeric.');
    const value = legacy.operation === 'add' ? a + b : legacy.operation === 'subtract' ? a - b : legacy.operation === 'multiply' ? a * b : a / b;
    if (!Number.isFinite(value)) throw new Error('Calculation produced a non-finite result.');
    return value;
  } : (readColumn: FormulaColumnReader, row?: string | number) => {
    options.row = row;
    return evaluateFormula(prepared, readColumn, options);
  };
  return { column, read, warnings };
}

function orderedCalculationColumns(columns: readonly Column[]): Column[] {
  const calculated = columns.filter(isCalculatedColumn);
  if (!calculated.length) return [];
  const byId = new Map(columns.map(column => [column.id, column]));
  const ordered = new Map<ColumnId, Column>();
  const active = new Set<ColumnId>();
  const visit = (column: Column): void => {
    if (!isCalculatedColumn(column) || ordered.has(column.id)) return;
    if (active.has(column.id)) throw new Error('Calculation dependencies contain a cycle.');
    active.add(column.id);
    for (const id of calculationDependencies(column)) {
      const dependency = byId.get(id);
      if (!dependency) throw new Error('Calculation input column is unavailable.');
      visit(dependency);
    }
    ordered.set(column.id, column);
    active.delete(column.id);
  };
  for (const column of calculated) visit(column);
  return [...ordered.values()];
}

function evaluateTableRows(rows: InputTable['rows'], columns: readonly Column[], calculations = orderedCalculationColumns(columns)
  .filter(column => !column.worldVarying).map(column => calculationEvaluator(column, columns))):
  { rows: InputTable['rows']; warnings: WarningTotals } {
  if (!calculations.length) return { rows, warnings: new Map() };
  const output = rows.map(row => {
    const cells = { ...row.cells };
    const readColumn = formulaRowReader(cells);
    for (const { column, read } of calculations) cells[column.id] = read(readColumn);
    return { ...row, cells };
  });
  const warnings: WarningTotals = new Map();
  for (const calculation of calculations) {
    const codes = warningsForColumn(calculation.warnings);
    if (codes.size) warnings.set(calculation.column.id, codes);
  }
  return { rows: output, warnings };
}

function filterWarningsToColumns(warnings: WarningTotals, columns: readonly Column[]): WarningTotals {
  const active = new Set(columns.filter(isCalculatedColumn).map(column => column.id));
  for (const id of [...warnings.keys()]) if (!active.has(id)) warnings.delete(id);
  return warnings;
}

function warningsAfterPartialRecalculation(oldTable: InputTable, nextTable: InputTable, oldRows: readonly InputTable['rows'][number][],
  recalculated: { readonly warnings: WarningTotals }): WarningTotals {
  if (!hasCalculatedColumns(oldTable.columns)) return new Map();
  const warnings = latestWarnings(oldTable);
  if (warnings.size && oldRows.length) addWarnings(warnings, evaluateTableRows(oldRows, oldTable.columns).warnings, -1);
  addWarnings(warnings, recalculated.warnings, 1);
  return filterWarningsToColumns(warnings, nextTable.columns);
}

function warningsForSubset(oldTable: InputTable, nextTable: InputTable, retainedRows: readonly InputTable['rows'][number][],
  removedRows: readonly InputTable['rows'][number][]): WarningTotals {
  if (!hasCalculatedColumns(oldTable.columns) || !hasCalculatedColumns(nextTable.columns)) return new Map();
  const previous = latestWarnings(oldTable);
  if (!previous.size) return new Map();
  let warnings: WarningTotals;
  if (retainedRows.length <= removedRows.length) warnings = evaluateTableRows(retainedRows, oldTable.columns).warnings;
  else {
    warnings = cloneWarnings(previous);
    if (removedRows.length) addWarnings(warnings, evaluateTableRows(removedRows, oldTable.columns).warnings, -1);
  }
  return filterWarningsToColumns(warnings, nextTable.columns);
}

/** Validate references and derive row and column metadata without touching values. */
export function describeTableCommand<T extends TableStructure>(input: T, command: TableCommand, context: CalculationContext = {}): T {
  if ((command.kind === 'resize' || command.kind === 'group-by' || command.kind === 'add-row' || command.kind === 'remove-row') &&
      input.columns.some(column => column.worldVarying)) {
    throw new Error('This table operation cannot consume world-varying columns. Remove generated columns first.');
  }
  if (command.kind === 'resize') return describeResize(input, command);
  if (command.kind === 'join' || command.kind === 'concat') throw new Error('This operation requires two table inputs.');
  let { columns, rows, keyColumn } = input;
  if (input.grain === 'group' && ['range', 'edit-cells', 'add-row', 'remove-row'].includes(command.kind)) throw new Error('Grouped views are read-only.');
  if (command.kind === 'range') {
    const targets = command.visibleOnly ? visibleColumns(input) : columns;
    const width = command.values[0]?.length;
    if (!width || command.values.some(row => row.length !== width)) throw new Error('Enter a rectangular range.');
    if (!Number.isInteger(command.row) || !Number.isInteger(command.column) || command.row < 0 || command.column < 0 ||
        command.row + command.values.length > rows.length || command.column + width > targets.length) {
      throw new Error('The range extends beyond the table.');
    }
    const editedColumns = targets.slice(command.column, command.column + width);
    if (editedColumns.some(isCalculatedColumn)) throw new Error('Calculated columns are read-only.');
    if (editedColumns.some(col => col.worldVarying)) throw new Error('Generated columns are read-only.');
  } else if (command.kind === 'edit-cells') {
    if (!Array.isArray(command.edits)) throw new Error('Provide a list of cell edits.');
    if (command.edits.length) {
      const missingRows = new Set(command.edits.map(edit => edit?.rowId));
      for (const row of rows) {
        missingRows.delete(row);
        if (!missingRows.size) break;
      }
      const byColumn = new Map(columns.map(column => [column.id, column]));
      const seen = new Map<RowKey, Set<ColumnId>>();
      for (const edit of command.edits) {
        if (!edit) throw new Error('An edited row is unavailable.');
        const message = cellEditProblem(edit, !missingRows.has(edit.rowId), byColumn.get(edit.columnId), seen);
        if (message) throw new Error(message);
      }
    }
  } else if (command.kind === 'add-row') {
    if (typeof command.rowId !== 'string' || !command.rowId.trim()) throw new Error('A row requires a nonempty identity.');
    if (rows.includes(command.rowId)) throw new Error('Row identity already exists.');
    if (input.keyColumn !== undefined && (typeof command.key !== 'string' || !command.key.trim())) throw new Error('Every row requires a nonempty text key.');
    for (const id of Object.keys(command.values ?? {})) {
      const target = columns.find(c => c.id === id);
      if (!target || id === input.keyColumn) throw new Error('Invalid row value column.');
      if (isCalculatedColumn(target) || target.worldVarying) throw new Error('Calculated columns are read-only.');
    }
    rows = [...rows, command.rowId];
  } else if (command.kind === 'remove-row') {
    const selected = 'rowIds' in command ? command.rowIds : [command.rowId];
    if (!Array.isArray(selected) || !selected.length) throw new Error('Select rows to remove.');
    const ids = new Set(selected);
    const remaining = rows.filter(id => !ids.has(id));
    if (remaining.length + ids.size !== rows.length) throw new Error('Row not found.');
    rows = remaining;
  } else if (command.kind === 'select') {
    if (!Array.isArray(command.columns) || new Set(command.columns).size !== command.columns.length ||
        command.columns.some(id => !columns.some(col => col.id === id))) throw new Error('Include each selected input column exactly once.');
    if (!command.columns.length) throw new Error('Keep at least one column in the table.');
    if (command.columns.length !== columns.length || command.columns.some((id, i) => id !== columns[i].id)) {
      const kept = new Set(command.columns);
      columns = command.columns.map(id => {
        const column = columns.find(col => col.id === id)!;
        return calculationDependencies(column).some(dependency => !kept.has(dependency)) ? materializeColumn(column) : column;
      });
      if (keyColumn !== undefined && !kept.has(keyColumn)) keyColumn = undefined;
    }
  } else if (command.kind === 'sort-rows') {
    validateSortKeys(input, command.keys);
    return { ...input, dynamicRows: true, rowSetKind: 'permutation' };
  } else if (command.kind === 'filter') {
    const col = columns.find(item => item.id === command.column);
    if (!col) throw new Error('Filter column not found.');
    if (col.worldVarying) throw new Error('A filter cannot consume a generated column. Choose an invariant column.');
    if (!['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'is-null', 'not-null'].includes(command.operator)) throw new Error('Invalid filter operator.');
    if (command.operator === 'is-null' || command.operator === 'not-null') {
      if (command.value !== undefined) throw new Error('Null checks take no value.');
    } else {
      const expected = col.type === 'money' || col.type === 'ratio' ? 'number' : col.type === 'text' ? 'string' : 'boolean';
      if (typeof command.value !== expected || (typeof command.value === 'number' && !Number.isFinite(command.value))) throw new Error('Filter value does not match the column type.');
      if (col.type === 'boolean' && command.operator !== 'eq' && command.operator !== 'ne') throw new Error('Boolean filters support equality only.');
    }
    return { ...input, dynamicRows: true, rowSetKind: 'subset' };
  } else if (command.kind === 'group-by') {
    if (!command.keys.length || new Set(command.keys).size !== command.keys.length) throw new Error('Choose one or more distinct grouping columns.');
    const groups = command.keys.map(id => columns.find(col => col.id === id));
    if (groups.some(col => !col)) throw new Error('Grouping column not found.');
    if (!command.aggregates.length) throw new Error('Add at least one aggregation.');
    const ids = [command.keyColumn, ...command.keys, ...command.aggregates.map(aggregate => aggregate.id)];
    if (ids.some(id => !id) || new Set(ids).size !== ids.length) throw new Error('Output column IDs must be distinct.');
    const output: Column[] = [{ id: command.keyColumn, label: command.keyLabel, type: 'text', internal: true }, ...groups.map(col => materializeColumn(preserveColumnVisibility(input, col!)))];
    for (const aggregate of command.aggregates) {
      if (!['count', 'sum', 'average', 'min', 'max'].includes(aggregate.operation)) throw new Error('Choose a valid aggregation.');
      if (aggregate.operation === 'count') {
        if (aggregate.column !== undefined) throw new Error('Row count does not take an input column.');
        output.push({ id: aggregate.id, label: aggregate.label, type: 'ratio' });
      } else {
        const source = columns.find(col => col.id === aggregate.column);
        if (!source || (source.type !== 'money' && source.type !== 'ratio')) throw new Error('Sum, average, minimum and maximum require a numeric column.');
        output.push(source.type === 'money' ? { id: aggregate.id, label: aggregate.label, type: 'money', currency: source.currency } : { id: aggregate.id, label: aggregate.label, type: 'ratio' });
      }
    }
    if (output.some(col => !col.label.trim()) || new Set(output.map(col => col.label)).size !== output.length) throw new Error('Output column names must be nonempty and unique.');
    return { ...input, columns: output, keyColumn: command.keyColumn, rows: [], grain: 'group', dynamicRows: true, rowSetKind: 'grouped' };
  } else if (command.kind === 'add-column') {
    if (columns.some(c => c.id === command.id)) throw new Error('Column identity already exists.');
    columns = [...columns, column(command.id, command)];
  } else if (command.kind === 'generate-column') {
    if (!command.id || columns.some(c => c.id === command.id)) throw new Error('Column identity already exists or is missing.');
    columns = [...columns, { id: command.id, label: command.label.trim(), type: 'ratio', worldVarying: true }];
  } else if (command.kind === 'calculate-column') {
    if (columns.some(c => c.id === command.id)) throw new Error('Column identity already exists.');
    columns = [...columns, calculatedColumn(columns, command, context)];
  } else {
    const found = columns.find(c => c.id === command.id);
    if (!found) throw new Error('Column not found.');
    switch (command.kind) {
      case 'rename-column':
        if (found.label !== command.label) columns = columns.map(c => c.id === command.id ? { ...c, label: command.label } : c);
        break;
      case 'remove-column':
        if (command.id === input.keyColumn) throw new Error('The key column cannot be removed.');
        if (columns.length === 1) throw new Error('Keep at least one column in the table.');
        if (dependentCalculations(columns, command.id).length) throw new Error('Remove dependent calculations first.');
        columns = columns.filter(c => c.id !== command.id);
        break;
      case 'change-type':
        if (command.id === input.keyColumn && command.type !== 'text') throw new Error('The key column must remain text.');
        if (found.worldVarying) throw new Error('Generated columns cannot change type.');
        if (isCalculatedColumn(found) || dependentCalculations(columns, command.id).length) throw new Error('Calculated columns and their inputs cannot change type.');
        if (found.type !== command.type) {
          columns = columns.map(c => c.id === command.id
            ? { ...column(c.id, { label: c.label, type: command.type }), ...(c.internal && { internal: true }) } : c);
        }
        break;
    }
  }
  if (columns.some(c => !c.label.trim()) || new Set(columns.map(c => c.label)).size !== columns.length) {
    throw new Error('Column names must be nonempty and unique.');
  }
  return columns === input.columns && rows === input.rows ? input : {
    ...input, columns, rows, ...(keyColumn !== input.keyColumn && { keyColumn }),
  };
}

export const cellEditAddress = (edit: Pick<CellEdit, 'rowId' | 'columnId'>) => JSON.stringify([edit.rowId, edit.columnId]);

export function sameCellEdits(a: readonly CellEdit[], b: readonly CellEdit[]): boolean {
  if (a.length !== b.length) return false;
  const values = new Map(a.map(edit => [cellEditAddress(edit), edit.value]));
  return values.size === a.length && b.every(edit => {
    const address = cellEditAddress(edit);
    return values.get(address) === edit.value && values.delete(address);
  });
}

export type CellEditDiagnostic = { readonly rowId: RowKey; readonly columnId: ColumnId; readonly message: string };
export class CellEditError extends Error {
  readonly diagnostics: readonly CellEditDiagnostic[];

  constructor(diagnostics: readonly CellEditDiagnostic[]) {
    super(diagnostics[0].message);
    this.diagnostics = diagnostics;
  }
}

function cellEditProblem(edit: CellEdit, hasRow: boolean, column: Column | undefined, seen: Map<RowKey, Set<ColumnId>>): string | undefined {
  if (!hasRow) return 'An edited row is unavailable.';
  if (!column) return 'An edited column is unavailable.';
  if (isCalculatedColumn(column)) return 'Calculated columns are read-only.';
  if (column.worldVarying) return 'Generated columns are read-only.';
  const edited = seen.get(edit.rowId);
  if (edited?.has(edit.columnId)) return 'A cell can only be edited once in a batch.';
  if (edited) edited.add(edit.columnId);
  else seen.set(edit.rowId, new Set([edit.columnId]));
}

export function applyIndexedCellEdits(table: InputTable, edits: readonly CellEdit[]) {
  return applyCellEdits(table, edits, indexRows(table, validate));
}

function applyCellEdits(table: InputTable, edits: readonly CellEdit[], index?: IndexedRows): {
  table: InputTable;
  changedColumns?: ReadonlySet<ColumnId>;
} {
  if (table.grain === 'group') throw new Error('Grouped views are read-only.');
  if (!Array.isArray(edits)) throw new Error('Provide a list of cell edits.');
  if (!edits.length) return { table, changedColumns: new Set() };
  if (index?.validationError) index = undefined;
  const byRow = new Map<RowKey, Map<ColumnId, Cell>>();
  const columns = new Map(table.columns.map(column => [column.id, column]));
  const positions = index ? findRowPositions(table, new Set(edits.map(edit => edit?.rowId))) : findEditedRows(table, edits);
  const diagnostics: CellEditDiagnostic[] = [];
  const seen = new Map<RowKey, Set<ColumnId>>();
  const keyEdits = new Map<RowKey, Cell>();
  for (const edit of edits) {
    if (!edit) throw new Error('An edited row is unavailable.');
    const { rowId, columnId } = edit;
    const position = positions.get(rowId);
    const column = columns.get(columnId);
    let message = cellEditProblem(edit, position !== undefined, column, seen);
    if (!message && column && position !== undefined) {
      try {
        const value = convert(edit.value, column.type);
        const cells = byRow.get(rowId) ?? new Map<ColumnId, Cell>();
        cells.set(columnId, value);
        byRow.set(rowId, cells);
        if (columnId === table.keyColumn && !(value === null && (index ? index.rowAt(position) : table.rows[position]).awaitingKey)) keyEdits.set(rowId, value);
        continue;
      } catch (error) {
        message = `Row ${position + 1}, ${column.label}: ${error instanceof Error ? error.message : 'invalid value'}`;
      }
    }
    if (message) diagnostics.push({ rowId, columnId, message });
  }
  if (diagnostics.length && !keyEdits.size) throw new CellEditError(diagnostics);
  const rows = index ? undefined : table.rows.slice();
  const changes = index ? new Map<number, InputTable['rows'][number]>() : undefined;
  for (const [rowId, cells] of byRow) {
    const position = positions.get(rowId)!;
    const row = index ? index.rowAt(position) : rows![position];
    const updated = { ...row.cells };
    for (const [id, value] of cells) updated[id] = value;
    const next = updateTableRow(table, row, updated, id => cells.has(id));
    if (changes) changes.set(position, next);
    else rows![position] = next;
  }
  if (index && changes) {
    const keyChanges = validateIndexedKeys(table, index, positions, keyEdits, diagnostics);
    if (diagnostics.length) throw new CellEditError(diagnostics);
    const oldRows = [...changes.keys()].map(position => index.rowAt(position));
    const recalculated = recalculateChangedRows(table, changes);
    const changedColumns = new Set<ColumnId>();
    for (const [position, row] of changes) {
      const original = index.rowAt(position);
      let changed = row.awaitingKey !== original.awaitingKey ||
        row.generatedCells?.length !== original.generatedCells?.length;
      for (const { id } of table.columns) {
        if (Object.is(row.cells[id], original.cells[id])) continue;
        changedColumns.add(id);
        changed = true;
      }
      if (!changed) changes.delete(position);
    }
    const output = storeSparseRows(table, index, changes, keyChanges);
    if (output !== table) {
      storeTableWarnings(output, warningsAfterPartialRecalculation(table, output, oldRows, recalculated));
    }
    return { table: output, changedColumns };
  }
  const editedPositions = [...byRow.keys()].map(rowId => positions.get(rowId)!);
  const oldRows = editedPositions.map(position => table.rows[position]);
  const output = { ...table, rows: rows! };
  validate(output, keyEdits, diagnostics);
  if (diagnostics.length) throw new CellEditError(diagnostics);
  if (hasCalculatedColumns(table.columns)) {
    const recalculated = evaluateTableRows(editedPositions.map(position => rows![position]), table.columns);
    editedPositions.forEach((position, offset) => { rows![position] = recalculated.rows[offset]; });
    storeTableWarnings(output, warningsAfterPartialRecalculation(table, output, oldRows, recalculated));
  }
  return { table: output };
}

function findEditedRows(table: InputTable, edits: readonly CellEdit[]): ReadonlyMap<RowKey, number> {
  const pending = new Set(edits.map(edit => edit?.rowId));
  const positions = new Map<RowKey, number>();
  const rows = table.rows;
  for (let index = 0; index < rows.length && pending.size; index++) {
    if (pending.delete(rows[index].key)) positions.set(rows[index].key, index);
  }
  return positions;
}

function recalculateChangedRows(table: InputTable, changes: Map<number, InputTable['rows'][number]>) {
  if (!hasCalculatedColumns(table.columns)) return { rows: [...changes.values()], warnings: new Map() as WarningTotals };
  const recalculated = evaluateTableRows([...changes.values()], table.columns);
  let offset = 0;
  for (const position of changes.keys()) changes.set(position, recalculated.rows[offset++]);
  return recalculated;
}

function validateIndexedKeys(table: InputTable, index: IndexedRows, positions: ReadonlyMap<RowKey, number>, edits: ReadonlyMap<RowKey, Cell>,
  diagnostics: CellEditDiagnostic[]): ReadonlyMap<string, RowKey | null> {
  const replacements = new Map<string, RowKey | null>();
  if (!edits.size) return replacements;
  const key = table.keyColumn!;
  const counts = new Map<string, number>();
  const candidates = new Set<string>();
  for (const [rowId, value] of edits) {
    const old = index.rowAt(positions.get(rowId)!).cells[key];
    if (typeof old === 'string') replacements.set(old, null);
    if (typeof value === 'string' && value.trim()) {
      counts.set(value, (counts.get(value) ?? 0) + 1);
      candidates.add(value);
    }
  }
  const owners = index.findKeyOwners(candidates);
  for (const [rowId, value] of edits) {
    let message: string | undefined;
    if (typeof value !== 'string' || !value.trim()) message = 'Every row requires a nonempty text key.';
    else {
      const owner = owners.get(value);
      if ((owner !== undefined && !edits.has(owner)) || counts.get(value)! > 1) message = 'Duplicate keys are not allowed.';
      else replacements.set(value, rowId);
    }
    if (message) diagnostics.push({ rowId, columnId: key, message });
  }
  return replacements;
}

function updateTableRow(table: InputTable, row: InputTable['rows'][number], cells: InputTable['rows'][number]['cells'], edited: (id: ColumnId) => boolean): InputTable['rows'][number] {
  const generatedCells = row.generatedCells?.filter(id => !edited(id));
  const awaitingKey = row.awaitingKey && (table.keyColumn === undefined || cells[table.keyColumn] == null);
  return { key: row.key, cells, ...(generatedCells?.length && { generatedCells }), ...(awaitingKey && { awaitingKey }) };
}

export function applyTableCommand(table: InputTable, command: TableCommand, context: CalculationContext = {}): InputTable {
  if (command.kind === 'edit-cells') return applyCellEdits(table, command.edits).table;
  const input = { columns: table.columns, rows: table.rows.map(row => row.key), keyColumn: table.keyColumn, grain: table.grain };
  const output = describeTableCommand(input, command, context);
  const { columns, rows: rowIds, keyColumn } = output;
  if (command.kind === 'resize') {
    if (output === input) return table;
    const retained = table.rows.slice(0, command.rows);
    const keys = new Set(keyColumn === undefined ? [] : retained.map(row => String(row.cells[keyColumn])));
    const blankKey = command.blankKeys && columns.some(col => col.id === keyColumn && !isInternalColumn(table, col));
    const addedColumns = new Set(columns.slice(table.columns.length).map(col => col.id));
    const rows = rowIds.map((key, index): InputTable['rows'][number] => {
      const row = retained[index];
      if (row && columns.length === table.columns.length) return row;
      const cells = Object.fromEntries(columns
        .filter(col => !row || addedColumns.has(col.id) || Object.hasOwn(row.cells, col.id))
        .map(col => [col.id, row?.cells[col.id] ?? null]));
      const generatedCells = row?.generatedCells?.filter(id => Object.hasOwn(cells, id));
      if (!row && keyColumn !== undefined && !blankKey) cells[keyColumn] = availableName(keys, `Row ${index + 1}`);
      const hidden = !row && keyColumn !== undefined && !blankKey ? [keyColumn] : generatedCells;
      const awaitingKey = keyColumn !== undefined && (row ? row.awaitingKey : blankKey);
      return { key, cells, ...(awaitingKey && { awaitingKey: true }), ...(hidden?.length && { generatedCells: hidden }) };
    });
    const resized = { ...table, columns, rows, keyColumn };
    validate(resized);
    if (hasCalculatedColumns(resized.columns)) {
      const removed = table.rows.slice(command.rows);
      const warnings = warningsForSubset(table, resized, retained, removed);
      if (rows.length > retained.length) {
        const appended = evaluateTableRows(rows.slice(retained.length), columns);
        appended.rows.forEach((row, offset) => { rows[retained.length + offset] = row; });
        addWarnings(warnings, appended.warnings);
      }
      storeTableWarnings(resized, warnings);
    }
    return resized;
  }
  let rows = table.rows;
  let pendingWarnings: ((result: InputTable) => WarningTotals) | undefined;
  switch (command.kind) {
    case 'range': {
      const targets = command.visibleOnly ? visibleColumns(table) : columns;
      const start = command.row, end = start + command.values.length;
      const oldRows = table.rows.slice(start, end);
      rows = rows.map((row, ri) => {
        const values = command.values[ri - command.row];
        if (!values) return row;
        const cells = { ...row.cells };
        values.forEach((value, ci) => {
          const col = targets[command.column + ci];
          try {
            cells[col.id] = convert(value, col.type);
          } catch (error) {
            const message = error instanceof Error ? error.message : 'invalid value';
            throw new Error(`Row ${ri + 1}, ${col.label}: ${message}`);
          }
        });
        return updateTableRow(table, row, cells, id => targets.slice(command.column, command.column + values.length).some(col => col.id === id));
      });
      if (hasCalculatedColumns(columns)) {
        const recalculated = evaluateTableRows(rows.slice(start, end), columns);
        rows = [...rows.slice(0, start), ...recalculated.rows, ...rows.slice(end)];
        pendingWarnings = result => warningsAfterPartialRecalculation(table, result, oldRows, recalculated);
      }
      break;
    }
    case 'add-row':
      {
        const cells: Partial<Record<ColumnId, Cell>> = {};
        if (table.keyColumn !== undefined) cells[table.keyColumn] = command.key;
        for (const col of columns) {
          const raw = command.values?.[col.id];
          if (raw !== undefined) {
            try { cells[col.id] = convert(raw, col.type); }
            catch (error) { throw new Error(`${col.label}: ${error instanceof Error ? error.message : 'invalid value'}`); }
          }
        }
        const newRow = { key: command.rowId, cells };
        const recalculated = hasCalculatedColumns(columns)
          ? evaluateTableRows([newRow], columns)
          : { rows: [newRow], warnings: new Map() as WarningTotals };
        rows = [...rows, recalculated.rows[0]];
        pendingWarnings = result => {
          if (!hasCalculatedColumns(result.columns)) return new Map();
          const warnings = latestWarnings(table);
          addWarnings(warnings, recalculated.warnings, 1);
          return filterWarningsToColumns(warnings, result.columns);
        };
      }
      break;
    case 'add-column':
      if (command.initializeNulls) rows = rows.map(row => ({ ...row, cells: { ...row.cells, [command.id]: null } }));
      pendingWarnings = result => hasCalculatedColumns(result.columns) ? filterWarningsToColumns(latestWarnings(table), result.columns) : new Map();
      break;
    case 'generate-column':
      pendingWarnings = result => hasCalculatedColumns(result.columns) ? filterWarningsToColumns(latestWarnings(table), result.columns) : new Map();
      break;
    case 'calculate-column': {
      const column = columns[columns.length - 1];
      if (column.worldVarying) {
        const result = { ...table, columns };
        preserveTableWarnings(table, result);
        return result;
      }
      const calculation = calculationEvaluator(column, table.columns);
      const evaluated = evaluateTableRows(rows, columns, [calculation]);
      const result = { ...table, columns, rows: evaluated.rows };
      validate(result);
      preserveTableWarnings(table, result);
      const warnings = tableWarnings.get(result) ?? new Map();
      warnings.set(command.id, evaluated.warnings.get(command.id) ?? new Map());
      tableWarnings.set(result, warnings);
      return result;
    }
    case 'remove-row': {
      const remaining = new Set(rowIds);
      rows = rows.filter(row => remaining.has(row.key));
      const retainedRows = rows;
      const retained = new Set(retainedRows);
      const removedRows = table.rows.filter(row => !retained.has(row));
      pendingWarnings = result => warningsForSubset(table, result, retainedRows, removedRows);
      break;
    }
    case 'select': {
      if (columns.length !== table.columns.length) {
        const selected = new Set(columns.map(column => column.id));
        rows = rows.map(row => {
          const cells: Partial<Record<ColumnId, Cell>> = {};
          for (const column of columns) if (Object.hasOwn(row.cells, column.id)) cells[column.id] = row.cells[column.id];
          const generatedCells = row.generatedCells?.filter(id => selected.has(id));
          return { key: row.key, cells, ...(generatedCells?.length && { generatedCells }), ...(keyColumn !== undefined && row.awaitingKey && { awaitingKey: true as const }) };
        });
      }
      pendingWarnings = result => hasCalculatedColumns(result.columns) ? filterWarningsToColumns(latestWarnings(table), result.columns) : new Map();
      break;
    }
    case 'sort-rows':
      rows = [...rows].sort((a, b) => {
        for (const key of command.keys) {
          const comparison = compareCells(visibleCell(a, key.column), visibleCell(b, key.column), key.direction);
          if (comparison) return comparison;
        }
        return 0;
      });
      pendingWarnings = result => hasCalculatedColumns(result.columns) ? filterWarningsToColumns(latestWarnings(table), result.columns) : new Map();
      break;
    case 'filter': {
      rows = rows.filter(row => {
        const value = row.cells[command.column], target = command.value;
        if (command.operator === 'is-null') return value == null;
        if (command.operator === 'not-null') return value != null;
        if (value == null || target === undefined) return false;
        switch (command.operator) {
          case 'eq': return value === target;
          case 'ne': return value !== target;
          case 'lt': return value < target;
          case 'lte': return value <= target;
          case 'gt': return value > target;
          case 'gte': return value >= target;
        }
      });
      const retainedRows = rows;
      const retained = new Set(retainedRows);
      const removedRows = table.rows.filter(row => !retained.has(row));
      pendingWarnings = result => warningsForSubset(table, result, retainedRows, removedRows);
      break;
    }
    case 'group-by': {
      type Measure = { total: number; scale: number; count: number };
      type Bucket = { values: (Cell | null)[]; generatedCells: Set<ColumnId>; count: number; measures: Measure[] };
      const buckets = new Map<string, Bucket>();
      const groupingColumns = command.keys.map(id => table.columns.find(column => column.id === id)!);
      for (const row of rows) {
        const values = command.keys.map(id => row.cells[id] ?? null);
        values.forEach((value, index) => {
          if (value === null) return;
          const type = groupingColumns[index].type;
          const expected = type === 'money' || type === 'ratio' ? 'number' : type === 'text' ? 'string' : 'boolean';
          if (typeof value !== expected || (typeof value === 'number' && !Number.isFinite(value))) throw new Error('Grouping values must match their column types and be finite.');
        });
        const key = `group:${JSON.stringify(groupingColumns.map((column, index) => [column.id, column.type, column.type === 'money' ? column.currency : null, values[index]]))}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = { values, generatedCells: new Set(row.generatedCells), count: 0, measures: command.aggregates.map(() => ({ total: 0, scale: 1, count: 0 })) };
          buckets.set(key, bucket);
        }
        const group = bucket;
        for (const id of group.generatedCells) if (!row.generatedCells?.includes(id)) group.generatedCells.delete(id);
        group.count++;
        command.aggregates.forEach((aggregate, index) => {
          if (aggregate.operation === 'count') return;
          const value = row.cells[aggregate.column!];
          if (value == null) return;
          if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Aggregation inputs must be finite numbers.');
          const measure = group.measures[index];
          if (aggregate.operation === 'min' || aggregate.operation === 'max') {
            // Extrema use the accumulator directly and leave its scale at 1.
            if (measure.count === 0) measure.total = value;
            else if (aggregate.operation === 'min') measure.total = Math.min(measure.total, value);
            else measure.total = Math.max(measure.total, value);
            measure.count++;
            return;
          }
          const total = measure.total + value / measure.scale;
          if (Number.isFinite(total)) measure.total = total;
          else {
            // Scale by a power of two so a finite mean or later cancellation can still be represented.
            measure.scale *= 2;
            measure.total = measure.total / 2 + value / measure.scale;
          }
          measure.count++;
        });
      }
      rows = [...buckets].map(([key, bucket]) => {
        const cells: Partial<Record<ColumnId, Cell>> = { [command.keyColumn]: key };
        command.keys.forEach((id, index) => { cells[id] = bucket.values[index]; });
        command.aggregates.forEach((aggregate, index) => {
          const { total, scale, count } = bucket.measures[index];
          const value = aggregate.operation === 'count' ? bucket.count : count === 0 ? null : (aggregate.operation === 'average' ? total / count : total) * scale;
          if (value !== null && !Number.isFinite(value)) throw new Error('Aggregation produced a non-finite result.');
          cells[aggregate.id] = value;
        });
        const generatedCells = command.keys.filter(id => bucket.generatedCells.has(id));
        return { key: key as RowKey, cells, ...(generatedCells.length && { generatedCells }) };
      });
      pendingWarnings = () => new Map();
      break;
    }
    case 'remove-column':
      rows = rows.map(row => {
        const cells = { ...row.cells };
        delete cells[command.id];
        return updateTableRow(table, row, cells, id => id === command.id);
      });
      pendingWarnings = result => hasCalculatedColumns(result.columns) ? filterWarningsToColumns(latestWarnings(table), result.columns) : new Map();
      break;
    case 'change-type':
      if (columns !== table.columns) rows = rows.map(row => {
        const value = row.cells[command.id];
        return value === undefined ? row : {
          ...row, cells: { ...row.cells, [command.id]: convert(value === null ? null : String(value), command.type) },
        };
      });
      pendingWarnings = result => hasCalculatedColumns(result.columns) ? filterWarningsToColumns(latestWarnings(table), result.columns) : new Map();
      break;
    case 'rename-column':
      pendingWarnings = result => hasCalculatedColumns(result.columns) ? filterWarningsToColumns(latestWarnings(table), result.columns) : new Map();
      break;
  }
  if (columns === table.columns && rows === table.rows) return table;
  const result = { ...table, columns, rows, ...(keyColumn !== table.keyColumn && { keyColumn }),
    ...(command.kind === 'group-by' ? { keyColumn: command.keyColumn, grain: 'group' as const } : {}) };
  validate(result);
  if (pendingWarnings) storeTableWarnings(result, pendingWarnings(result));
  return result;
}
export function replaceTable(draft: Draft, table: InputTable): Draft {
  return { ...draft, revision: (draft.revision + 1) as Revision, project: { ...draft.project, tables: draft.project.tables.some(t => t.id === table.id) ? draft.project.tables.map(t => t.id === table.id ? table : t) : [...draft.project.tables, table] } };
}

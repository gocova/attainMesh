import { findRowPositions, indexRows, markRowsValidated, storeSparseRows, type IndexedRows } from './sparse-rows.ts';
import type { GenerateColumn } from './generated-column.ts';
import type { Calculation, Cell, Column, ColumnId, Diagnostic, Draft, InputTable, Revision, RowKey, TableId, ValueType } from './project.ts';
import { arithmeticUnit } from '../core/units.ts';

export interface CsvCell { readonly text: string; readonly quoted: boolean }
export interface CsvPreview { readonly headers: readonly string[]; readonly rows: readonly (readonly CsvCell[])[] }
export interface Mapping { readonly label: string; readonly type: ValueType; readonly currency?: string }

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
  | { kind: 'group-by'; keys: readonly ColumnId[]; keyColumn: ColumnId; keyLabel: string; aggregates: readonly { readonly id: ColumnId; readonly label: string; readonly operation: 'count' | 'sum' | 'average'; readonly column?: ColumnId }[] }
  | { kind: 'add-column'; id: ColumnId; label: string; type: ValueType; currency?: string; initializeNulls?: boolean }
  | GenerateColumn
  | ({ kind: 'calculate-column'; id: ColumnId; label: string } & Calculation)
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
    const { calculation, ...materialized } = col;
    return calculation && (!columnIds.has(calculation.left) || !columnIds.has(calculation.right)) ? materialized : col;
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
  return a.id === b.id && a.label === b.label && a.type === b.type && a.internal === b.internal &&
    a.worldVarying === b.worldVarying && a.worldNullable === b.worldNullable && a.calculation?.left === b.calculation?.left && a.calculation?.right === b.calculation?.right && a.calculation?.operation === b.calculation?.operation &&
    (a.type !== 'money' || (b.type === 'money' && a.currency === b.currency));
}

export function calculatedColumn(columns: readonly Column[], command: Extract<TableCommand, { kind: 'calculate-column' }>): Column {
  if (typeof command.id !== 'string' || !command.id.trim()) throw new Error('A column requires a nonempty identity.');
  const left = columns.find(col => col.id === command.left), right = columns.find(col => col.id === command.right);
  if (!left || !right || !['money', 'ratio'].includes(left.type) || !['money', 'ratio'].includes(right.type)) throw new Error('Choose two numeric input columns.');
  if (!['add', 'subtract', 'multiply', 'divide'].includes(command.operation)) throw new Error('Choose a valid calculation.');
  const leftUnit = left.type === 'money' ? left.currency : 'ratio', rightUnit = right.type === 'money' ? right.currency : 'ratio';
  const unit = arithmeticUnit(command.operation, leftUnit, rightUnit);
  if (!unit) throw new Error('These units cannot be combined by this operation.');
  const calculation = { left: command.left, right: command.right, operation: command.operation };
  return unit === 'ratio' ? { id: command.id, label: command.label, type: 'ratio', calculation } : { id: command.id, label: command.label, type: 'money', currency: unit, calculation };
}

export function divisionWarnings(table: InputTable, output?: ColumnId): Diagnostic[] {
  return table.columns.flatMap(column => {
    const calc = column.calculation;
    if (calc?.operation !== 'divide' || (output !== undefined && column.id !== output)) return [];
    let count = 0;
    for (const { cells } of table.rows) {
      if (cells[calc.left] != null && cells[calc.right] === 0) count++;
    }
    return count ? [{
      severity: 'warning' as const, code: 'division-by-zero',
      message: `${column.label}: ${count} row(s) have a zero denominator; the result is null.`,
      location: { table: table.id, column: column.id },
    }] : [];
  });
}

function calculateRows(rows: InputTable['rows'], columns: readonly Column[]): InputTable['rows'] {
  const calculated = columns.filter(col => col.calculation);
  if (!calculated.length) return rows;
  return rows.map(row => {
    const cells = { ...row.cells }, done = new Set<ColumnId>(), active = new Set<ColumnId>();
    const evaluate = (col: Column): void => {
      const calc = col.calculation; if (!calc || done.has(col.id)) return;
      if (active.has(col.id)) throw new Error('Calculation dependencies contain a cycle.');
      active.add(col.id);
      const left = columns.find(item => item.id === calc.left), right = columns.find(item => item.id === calc.right);
      if (!left || !right) throw new Error('Calculation input column is unavailable.');
      evaluate(left); evaluate(right);
      const a = cells[calc.left], b = cells[calc.right];
      if (a == null || b == null || (calc.operation === 'divide' && b === 0)) cells[col.id] = null;
      else {
        if (typeof a !== 'number' || typeof b !== 'number') throw new Error('Calculation inputs must be numeric.');
        const value = calc.operation === 'add' ? a + b : calc.operation === 'subtract' ? a - b : calc.operation === 'multiply' ? a * b : a / b;
        if (!Number.isFinite(value)) throw new Error('Calculation produced a non-finite result.');
        cells[col.id] = value;
      }
      active.delete(col.id); done.add(col.id);
    };
    calculated.forEach(evaluate);
    return { ...row, cells };
  });
}

/** Validate references and derive row and column metadata without touching values. */
export function describeTableCommand<T extends TableStructure>(input: T, command: TableCommand): T {
  if ((command.kind === 'resize' || command.kind === 'group-by' || command.kind === 'add-row' || command.kind === 'remove-row') &&
      input.columns.some(column => column.worldVarying)) {
    throw new Error('This table operation cannot consume world-varying columns. Remove generated columns first.');
  }
  if (command.kind === 'resize') return describeResize(input, command);
  if (command.kind === 'join' || command.kind === 'concat') throw new Error('This operation requires two table inputs.');
  let { columns, rows } = input;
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
    if (editedColumns.some(col => col.worldVarying)) throw new Error('Generated columns are read-only.');
    if (editedColumns.some(col => col.calculation)) throw new Error('Calculated columns are read-only.');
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
      if (target.calculation || target.worldVarying) throw new Error('Calculated columns are read-only.');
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
    if (command.columns.length !== columns.length || new Set(command.columns).size !== columns.length || command.columns.some(id => !columns.some(col => col.id === id))) throw new Error('Column order must contain every column exactly once.');
    if (command.columns.some((id, i) => id !== columns[i].id)) columns = command.columns.map(id => columns.find(col => col.id === id)!);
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
    const output: Column[] = [{ id: command.keyColumn, label: command.keyLabel, type: 'text', internal: true }, ...groups.map(col => {
      const { calculation: _calculation, ...group } = preserveColumnVisibility(input, col!);
      return group;
    })];
    for (const aggregate of command.aggregates) {
      if (!['count', 'sum', 'average'].includes(aggregate.operation)) throw new Error('Choose a valid aggregation.');
      if (aggregate.operation === 'count') {
        if (aggregate.column !== undefined) throw new Error('Row count does not take an input column.');
        output.push({ id: aggregate.id, label: aggregate.label, type: 'ratio' });
      } else {
        const source = columns.find(col => col.id === aggregate.column);
        if (!source || (source.type !== 'money' && source.type !== 'ratio')) throw new Error('Sum and average require a numeric column.');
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
    if (columns.some(col => col.worldVarying && (col.id === command.left || col.id === command.right))) {
      throw new Error('Project the generated column into graph arithmetic.');
    }
    columns = [...columns, calculatedColumn(columns, command)];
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
        if (columns.some(c => c.calculation?.left === command.id || c.calculation?.right === command.id)) throw new Error('Remove dependent calculations first.');
        columns = columns.filter(c => c.id !== command.id);
        break;
      case 'change-type':
        if (command.id === input.keyColumn && command.type !== 'text') throw new Error('The key column must remain text.');
        if (found.worldVarying) throw new Error('Generated columns cannot change type.');
        if (found.calculation || columns.some(c => c.calculation?.left === command.id || c.calculation?.right === command.id)) throw new Error('Calculated columns and their inputs cannot change type.');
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
  return columns === input.columns && rows === input.rows ? input : { ...input, columns, rows };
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
  if (column.worldVarying) return 'Generated columns are read-only.';
  if (column.calculation) return 'Calculated columns are read-only.';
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
    updateCalculatedEdits(table, changes);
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
    return { table: storeSparseRows(table, index, changes, keyChanges), changedColumns };
  }
  const output = { ...table, rows: rows! };
  validate(output, keyEdits, diagnostics);
  if (diagnostics.length) throw new CellEditError(diagnostics);
  if (table.columns.some(column => column.calculation)) {
    const editedPositions = [...byRow.keys()].map(rowId => positions.get(rowId)!);
    const calculated = calculateRows(editedPositions.map(position => rows![position]), table.columns);
    editedPositions.forEach((position, offset) => { rows![position] = calculated[offset]; });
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

function updateCalculatedEdits(table: InputTable, changes: Map<number, InputTable['rows'][number]>): void {
  if (!table.columns.some(column => column.calculation)) return;
  const calculated = calculateRows([...changes.values()], table.columns);
  let offset = 0;
  for (const position of changes.keys()) changes.set(position, calculated[offset++]);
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

export function applyTableCommand(table: InputTable, command: TableCommand): InputTable {
  if (command.kind === 'edit-cells') return applyCellEdits(table, command.edits).table;
  const input = { columns: table.columns, rows: table.rows.map(row => row.key), keyColumn: table.keyColumn, grain: table.grain };
  const output = describeTableCommand(input, command);
  const { columns, rows: rowIds, keyColumn } = output;
  if (command.kind === 'resize') {
    if (output === input) return table;
    const retained = table.rows.slice(0, command.rows);
    const keys = new Set(keyColumn === undefined ? [] : retained.map(row => String(row.cells[keyColumn])));
    const blankKey = command.blankKeys && columns.some(col => col.id === keyColumn && !isInternalColumn(table, col));
    const addedColumns = new Set(columns.slice(table.columns.length).map(col => col.id));
    const rows: InputTable['rows'] = rowIds.map((key, index) => {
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
    return resized;
  }
  let rows = table.rows;
  switch (command.kind) {
    case 'range': {
      const targets = command.visibleOnly ? visibleColumns(table) : columns;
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
        rows = [...rows, ...calculateRows([{ key: command.rowId, cells }], columns)];
      }
      break;
    case 'add-column':
      if (command.initializeNulls) rows = rows.map(row => ({ ...row, cells: { ...row.cells, [command.id]: null } }));
      break;
    case 'generate-column':
      break;
    case 'calculate-column':
      rows = calculateRows(rows, columns);
      break;
    case 'remove-row': {
      const remaining = new Set(rowIds);
      rows = rows.filter(row => remaining.has(row.key));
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
      break;
    case 'filter':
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
      break;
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
      break;
    }
    case 'remove-column':
      rows = rows.map(row => {
        const cells = { ...row.cells };
        delete cells[command.id];
        return updateTableRow(table, row, cells, id => id === command.id);
      });
      break;
    case 'change-type':
      if (columns !== table.columns) rows = rows.map(row => {
        const value = row.cells[command.id];
        return value === undefined ? row : {
          ...row, cells: { ...row.cells, [command.id]: convert(value === null ? null : String(value), command.type) },
        };
      });
      break;
  }
  if (columns === table.columns && rows === table.rows) return table;
  if (command.kind === 'range' && columns.some(col => col.calculation)) {
    const end = command.row + command.values.length;
    rows = [...rows.slice(0, command.row), ...calculateRows(rows.slice(command.row, end), columns), ...rows.slice(end)];
  }
  const result = { ...table, columns, rows, ...(command.kind === 'group-by' ? { keyColumn: command.keyColumn, grain: 'group' as const } : {}) };
  validate(result);
  return result;
}
export function replaceTable(draft: Draft, table: InputTable): Draft {
  return { ...draft, revision: (draft.revision + 1) as Revision, project: { ...draft.project, tables: draft.project.tables.some(t => t.id === table.id) ? draft.project.tables.map(t => t.id === table.id ? table : t) : [...draft.project.tables, table] } };
}

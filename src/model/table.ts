import type { Cell, Column, ColumnId, Draft, InputTable, Revision, RowKey, TableId, ValueType } from './project.ts';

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
  if (mapping.type !== 'money') return { id, label: mapping.label, type: mapping.type };
  const currency = (mapping.currency ?? 'USD').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Enter a three-letter currency code.');
  return { id, label: mapping.label, type: 'money', currency };
}
function validate(table: InputTable): void {
  if (!table.columns.length || !table.columns.some(c => c.id === table.keyColumn)) throw new Error('A key column is required.');
  const keyColumn = table.columns.find(c => c.id === table.keyColumn)!;
  if (keyColumn.type !== 'text') throw new Error('The key column must be text.');
  const keys = table.rows.map(row => row.cells[table.keyColumn]);
  if (keys.some(key => typeof key !== 'string' || !key.trim())) throw new Error('Every row requires a nonempty text key.');
  if (new Set(keys).size !== keys.length) throw new Error('Duplicate keys are not allowed.');
}
export function importCsv(preview: CsvPreview, mappings: readonly Mapping[], keyIndex: number, id: TableId, columnIds: readonly ColumnId[]): InputTable {
  if (mappings.length !== preview.headers.length || columnIds.length !== mappings.length ||
      new Set(columnIds).size !== columnIds.length || !Number.isInteger(keyIndex) || keyIndex < 0 || keyIndex >= mappings.length) {
    throw new Error('Map every column and select a key.');
  }
  if (mappings[keyIndex].type !== 'text') throw new Error('The key column must be text.');
  if (mappings.some(m => !m.label.trim()) || new Set(mappings.map(m => m.label)).size !== mappings.length) throw new Error('Column names must be nonempty and unique.');
  const columns = mappings.map((m, i) => column(columnIds[i], m));
  const rows = preview.rows.map((fields, index) => {
    const cells: Partial<Record<ColumnId, Cell>> = {};
    fields.forEach((f, i) => { try { cells[columnIds[i]] = convert(fieldValue(f), mappings[i].type); } catch (e) { throw new Error(`Row ${index + 2}, ${mappings[i].label}: ${e instanceof Error ? e.message : 'invalid value'}`); } });
    return { key: String(cells[columnIds[keyIndex]] ?? '') as RowKey, cells };
  });
  const table: InputTable = { id, label: 'Imported roster', columns, keyColumn: columnIds[keyIndex], rows };
  validate(table); return table;
}
const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
export function exportCsv(table: InputTable): string {
  return [table.columns.map(c => quote(c.label)).join(','), ...table.rows.map(row => table.columns.map(c => {
    const value = row.cells[c.id]; return value == null ? '' : typeof value === 'string' ? quote(value) : String(value);
  }).join(','))].join('\r\n') + '\r\n';
}
export type TableCommand =
  | { kind: 'range'; row: number; column: number; values: readonly (readonly (string | null)[])[] }
  | { kind: 'add-row'; key: string; rowId: RowKey; values?: Readonly<Partial<Record<ColumnId, string | null>>> }
  | { kind: 'remove-row'; rowId: RowKey }
  | { kind: 'select'; columns: readonly ColumnId[] }
  | { kind: 'filter'; column: ColumnId; operator: 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte' | 'is-null' | 'not-null'; value?: string | number | boolean }
  | { kind: 'add-column'; id: ColumnId; label: string; type: ValueType }
  | { kind: 'rename-column'; id: ColumnId; label: string }
  | { kind: 'remove-column'; id: ColumnId }
  | { kind: 'change-type'; id: ColumnId; type: ValueType };
interface TableStructure {
  readonly columns: readonly Column[];
  readonly keyColumn: ColumnId;
  readonly rows: readonly RowKey[];
}

export function sameColumn(a: Column, b: Column): boolean {
  return a.id === b.id && a.label === b.label && a.type === b.type &&
    (a.type !== 'money' || (b.type === 'money' && a.currency === b.currency));
}

/** Validate references and derive row and column metadata without touching values. */
export function describeTableCommand<T extends TableStructure>(input: T, command: TableCommand): T {
  let { columns, rows } = input;
  if (command.kind === 'range') {
    const width = command.values[0]?.length;
    if (!width || command.values.some(row => row.length !== width)) throw new Error('Enter a rectangular range.');
    if (!Number.isInteger(command.row) || !Number.isInteger(command.column) || command.row < 0 || command.column < 0 ||
        command.row + command.values.length > rows.length || command.column + width > columns.length) {
      throw new Error('The range extends beyond the table.');
    }
  } else if (command.kind === 'add-row') {
    if (rows.includes(command.rowId)) throw new Error('Row identity already exists.');
    if (!command.key.trim()) throw new Error('Every row requires a nonempty text key.');
    for (const id of Object.keys(command.values ?? {})) {
      if (!columns.some(c => c.id === id) || id === input.keyColumn) throw new Error('Invalid row value column.');
    }
    rows = [...rows, command.rowId];
  } else if (command.kind === 'remove-row') {
    if (!rows.includes(command.rowId)) throw new Error('Row not found.');
    rows = rows.filter(id => id !== command.rowId);
  } else if (command.kind === 'select') {
    if (command.columns.length !== columns.length || new Set(command.columns).size !== columns.length || command.columns.some(id => !columns.some(col => col.id === id))) throw new Error('Column order must contain every column exactly once.');
    if (command.columns.some((id, i) => id !== columns[i].id)) columns = command.columns.map(id => columns.find(col => col.id === id)!);
  } else if (command.kind === 'filter') {
    const col = columns.find(item => item.id === command.column);
    if (!col) throw new Error('Filter column not found.');
    if (!['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'is-null', 'not-null'].includes(command.operator)) throw new Error('Invalid filter operator.');
    if (command.operator === 'is-null' || command.operator === 'not-null') {
      if (command.value !== undefined) throw new Error('Null checks take no value.');
    } else {
      const expected = col.type === 'money' || col.type === 'ratio' ? 'number' : col.type === 'text' ? 'string' : 'boolean';
      if (typeof command.value !== expected || (typeof command.value === 'number' && !Number.isFinite(command.value))) throw new Error('Filter value does not match the column type.');
      if (col.type === 'boolean' && command.operator !== 'eq' && command.operator !== 'ne') throw new Error('Boolean filters support equality only.');
    }
    return { ...input, dynamicRows: true };
  } else if (command.kind === 'add-column') {
    if (columns.some(c => c.id === command.id)) throw new Error('Column identity already exists.');
    columns = [...columns, column(command.id, command)];
  } else {
    const found = columns.find(c => c.id === command.id);
    if (!found) throw new Error('Column not found.');
    switch (command.kind) {
      case 'rename-column':
        if (found.label !== command.label) columns = columns.map(c => c.id === command.id ? { ...c, label: command.label } : c);
        break;
      case 'remove-column':
        if (command.id === input.keyColumn) throw new Error('The key column cannot be removed.');
        columns = columns.filter(c => c.id !== command.id);
        break;
      case 'change-type':
        if (command.id === input.keyColumn && command.type !== 'text') throw new Error('The key column must remain text.');
        if (found.type !== command.type) {
          columns = columns.map(c => c.id === command.id ? column(c.id, { label: c.label, type: command.type }) : c);
        }
        break;
    }
  }
  if (columns.some(c => !c.label.trim()) || new Set(columns.map(c => c.label)).size !== columns.length) {
    throw new Error('Column names must be nonempty and unique.');
  }
  return columns === input.columns && rows === input.rows ? input : { ...input, columns, rows };
}

export function applyTableCommand(table: InputTable, command: TableCommand): InputTable {
  const input = { columns: table.columns, rows: table.rows.map(row => row.key), keyColumn: table.keyColumn };
  const { columns } = describeTableCommand(input, command);
  let rows = table.rows;
  switch (command.kind) {
    case 'range':
      rows = rows.map((row, ri) => {
        const values = command.values[ri - command.row];
        if (!values) return row;
        const cells = { ...row.cells };
        values.forEach((value, ci) => {
          const col = columns[command.column + ci];
          try {
            cells[col.id] = convert(value, col.type);
          } catch (error) {
            const message = error instanceof Error ? error.message : 'invalid value';
            throw new Error(`Row ${ri + 1}, ${col.label}: ${message}`);
          }
        });
        return { ...row, cells };
      });
      break;
    case 'add-row':
      {
        const cells: Partial<Record<ColumnId, Cell>> = { [table.keyColumn]: command.key };
        for (const col of columns) {
          const raw = command.values?.[col.id];
          if (raw !== undefined) {
            try { cells[col.id] = convert(raw, col.type); }
            catch (error) { throw new Error(`${col.label}: ${error instanceof Error ? error.message : 'invalid value'}`); }
          }
        }
        rows = [...rows, { key: command.rowId, cells }];
      }
      break;
    case 'remove-row':
      rows = rows.filter(row => row.key !== command.rowId);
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
    case 'remove-column':
      rows = rows.map(row => {
        const cells = { ...row.cells };
        delete cells[command.id];
        return { ...row, cells };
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
  const result = { ...table, columns, rows };
  validate(result);
  return result;
}
export function replaceTable(draft: Draft, table: InputTable): Draft {
  return { ...draft, revision: (draft.revision + 1) as Revision, project: { ...draft.project, tables: draft.project.tables.some(t => t.id === table.id) ? draft.project.tables.map(t => t.id === table.id ? table : t) : [...draft.project.tables, table] } };
}

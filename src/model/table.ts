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
  | { kind: 'add-row'; key: string; rowId: RowKey }
  | { kind: 'remove-row'; rowId: RowKey }
  | { kind: 'add-column'; id: ColumnId; label: string; type: ValueType }
  | { kind: 'rename-column'; id: ColumnId; label: string }
  | { kind: 'remove-column'; id: ColumnId }
  | { kind: 'change-type'; id: ColumnId; type: ValueType };
export function applyTableCommand(table: InputTable, command: TableCommand): InputTable {
  let columns = [...table.columns], rows = [...table.rows];
  if (command.kind === 'range') {
    const width = command.values[0]?.length;
    if (!width || command.values.some(row => row.length !== width)) throw new Error('Enter a rectangular range.');
    if (!Number.isInteger(command.row) || !Number.isInteger(command.column) || command.row < 0 || command.column < 0 ||
        command.row + command.values.length > rows.length || command.column + width > columns.length) {
      throw new Error('The range extends beyond the table.');
    }
    rows = rows.map((row, ri) => {
      const values = command.values[ri - command.row]; if (!values) return row;
      const cells = { ...row.cells };
      values.forEach((value, ci) => { const col = columns[command.column + ci]; try { cells[col.id] = convert(value, col.type); } catch (e) { throw new Error(`Row ${ri + 1}, ${col.label}: ${e instanceof Error ? e.message : 'invalid value'}`); } });
      return { ...row, cells };
    });
  } else if (command.kind === 'add-row') {
    if (rows.some(r => r.key === command.rowId)) throw new Error('Row identity already exists.');
    rows.push({ key: command.rowId, cells: { [table.keyColumn]: command.key } });
  } else if (command.kind === 'remove-row') {
    if (!rows.some(r => r.key === command.rowId)) throw new Error('Row not found.');
    rows = rows.filter(r => r.key !== command.rowId);
  } else if (command.kind === 'add-column') {
    if (columns.some(c => c.id === command.id)) throw new Error('Column identity already exists.');
    columns.push(column(command.id, command));
  } else {
    const found = columns.find(c => c.id === command.id); if (!found) throw new Error('Column not found.');
    if (command.kind === 'rename-column') columns = columns.map(c => c.id === command.id ? { ...c, label: command.label } : c);
    if (command.kind === 'remove-column') {
      if (command.id === table.keyColumn) throw new Error('The key column cannot be removed.');
      columns = columns.filter(c => c.id !== command.id);
      rows = rows.map(row => { const cells = { ...row.cells }; delete cells[command.id]; return { ...row, cells }; });
    }
    if (command.kind === 'change-type') {
      if (command.id === table.keyColumn && command.type !== 'text') throw new Error('The key column must remain text.');
      if (found.type === command.type) return table;
      rows = rows.map(row => ({ ...row, cells: { ...row.cells, [command.id]: row.cells[command.id] == null ? null : convert(String(row.cells[command.id]), command.type) } }));
      columns = columns.map(c => c.id === command.id ? column(c.id, { label: c.label, type: command.type }) : c);
    }
  }
  if (columns.some(c => !c.label.trim()) || new Set(columns.map(c => c.label)).size !== columns.length) throw new Error('Column names must be nonempty and unique.');
  const result = { ...table, columns, rows }; validate(result); return result;
}
export function replaceTable(draft: Draft, table: InputTable): Draft {
  return { ...draft, revision: (draft.revision + 1) as Revision, project: { ...draft.project, tables: draft.project.tables.some(t => t.id === table.id) ? draft.project.tables.map(t => t.id === table.id ? table : t) : [...draft.project.tables, table] } };
}

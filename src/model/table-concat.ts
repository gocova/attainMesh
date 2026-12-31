import type { Cell, ColumnId, InputTable, RowKey } from './project.ts';
import { availableName, checkTableSize, materializeColumn, preserveColumnVisibility, preserveTableWarnings, visibleCell, visibleColumns, type ColumnLayout, type ConcatCommand } from './table.ts';

export function appendKeyCandidate(input: ColumnLayout): ColumnId | undefined {
  return visibleColumns(input).find(column => column.id === input.keyColumn && column.type === 'text')?.id;
}

function appendKey(left: InputTable, right: InputTable, mapping: ReadonlyMap<ColumnId, ColumnId>): ColumnId | undefined {
  const key = appendKeyCandidate(left);
  if (key === undefined) return;
  const rightKey = mapping.get(key);
  if (rightKey === undefined && right.rows.length) return;
  const keys = new Set<string>();
  const retain = (row: InputTable['rows'][number], column: ColumnId) => {
    const value = visibleCell(row, column);
    if (typeof value !== 'string' || !value.trim() || keys.has(value)) return false;
    keys.add(value);
    return true;
  };
  if (left.rows.every(row => retain(row, key)) && (rightKey === undefined || right.rows.every(row => retain(row, rightKey)))) return key;
}

export function concatColumns(left: ColumnLayout, right: ColumnLayout, command: ConcatCommand) {
  if (!['append', 'columns'].includes(command.mode) || !Array.isArray(command.mappings) || !Array.isArray(command.columns) || typeof command.includeUnmatched !== 'boolean') throw new Error('Invalid concat settings.');
  const a = new Map(visibleColumns(left).map(column => [column.id, column]));
  const b = new Map(visibleColumns(right).map(column => [column.id, column]));
  const mappedA = new Set<ColumnId>(), mappedB = new Set<ColumnId>();
  if (command.mode === 'append') for (const mapping of command.mappings) {
    const ac = a.get(mapping?.left), bc = b.get(mapping?.right);
    if (!ac || !bc || mappedA.has(mapping.left) || mappedB.has(mapping.right)) throw new Error('Choose distinct available columns for each mapping.');
    if (ac.type !== bc.type || (ac.type === 'money' && bc.type === 'money' && ac.currency !== bc.currency)) throw new Error(`“${ac.label}” and “${bc.label}” must have the same type and currency.`);
    mappedA.add(mapping.left); mappedB.add(mapping.right);
  }
  if (command.mode === 'columns' && (command.mappings.length || command.includeUnmatched)) throw new Error('Side-by-side concat uses only the selected Input B columns.');
  if (command.mode === 'append' && !command.includeUnmatched && (mappedA.size !== a.size || mappedB.size !== b.size)) throw new Error('Map all visible columns or include unmatched columns.');
  const ids = new Set(left.columns.map(column => column.id));
  const labels = new Set(left.columns.map(column => column.label));
  const included = new Set<ColumnId>();
  const appended = command.columns.map(item => {
    const column = b.get(item?.source);
    if (!column || included.has(item.source) || (command.mode === 'append' && mappedB.has(item.source))) throw new Error('Choose distinct unmatched columns from Input B.');
    if (typeof item.output !== 'string' || !item.output.trim() || ids.has(item.output) ||
        typeof item.label !== 'string' || !item.label.trim() || labels.has(item.label.trim())) throw new Error('Output column names and IDs must be unique and nonempty.');
    included.add(item.source); ids.add(item.output); labels.add(item.label.trim());
    const metadata = materializeColumn(preserveColumnVisibility(right, column));
    return { source: item.source, column: { ...metadata, id: item.output, label: item.label.trim(), ...(command.mode === 'append' && metadata.worldVarying && { worldNullable: true as const }) } };
  });
  if (command.mode === 'append' && (command.includeUnmatched ? [...b.keys()].some(id => !mappedB.has(id) && !included.has(id)) : included.size > 0)) throw new Error('Include every unmatched Input B column when the option is selected.');
  const byLeft = new Map(command.mappings.map(mapping => [mapping.left, b.get(mapping.right)!]));
  const columns = left.columns.map(column => {
    const visible = preserveColumnVisibility(left, column);
    if (command.mode !== 'append') return visible;
    const metadata = materializeColumn(visible);
    return { ...metadata, ...(column.worldVarying || byLeft.get(column.id)?.worldVarying ? { worldVarying: true as const, worldNullable: true as const } : {}) };
  });
  return { columns: [...columns, ...appended.map(item => item.column)], appended };
}

export function concatTables(left: InputTable, right: InputTable, command: ConcatCommand, previewRows?: number) {
  const { columns, appended } = concatColumns(left, right, command);
  if (command.mode === 'columns' && left.rows.length !== right.rows.length) throw new Error(`Input A has ${left.rows.length} rows; Input B has ${right.rows.length} rows. Side-by-side concat requires equal row counts.`);
  const count = command.mode === 'append' ? left.rows.length + right.rows.length : left.rows.length;
  checkTableSize(count, columns.length);
  const limit = Math.min(count, previewRows ?? count);
  const ids = new Set(left.rows.map(row => row.key));
  const mapping = new Map(command.mappings.map(item => [item.left, item.right]));
  const appendedSources = new Map(appended.map(item => [item.column.id, item.source]));
  const keyColumn = command.mode === 'append' ? appendKey(left, right, mapping) : left.keyColumn;
  const worldColumns = columns.filter(column => column.worldVarying).map(column => column.id);
  const rows: InputTable['rows'][number][] = [];
  for (let i = 0; i < limit; i++) {
    if (command.mode === 'append' && i < left.rows.length) {
      const row = left.rows[i];
      const cells: Partial<Record<ColumnId, Cell>> = { ...row.cells };
      for (const item of appended) cells[item.column.id] = null;
      for (const id of worldColumns) delete cells[id];
      const generatedCells = row.generatedCells?.filter(id => cells[id] !== undefined);
      rows.push({ key: row.key, cells, ...(generatedCells?.length && { generatedCells }) });
    } else if (command.mode === 'append') {
      const row = right.rows[i - left.rows.length], cells: Partial<Record<ColumnId, Cell>> = {};
      for (const column of columns) {
        if (column.worldVarying) continue;
        const source = mapping.get(column.id) ?? appendedSources.get(column.id);
        cells[column.id] = source === undefined ? null : visibleCell(row, source) ?? null;
      }
      const key = availableName(ids, JSON.stringify(['concat', row.key])) as RowKey; ids.add(key);
      rows.push({ key, cells });
    } else {
      const row = left.rows[i], other = right.rows[i];
      const cells: Partial<Record<ColumnId, Cell>> = { ...row.cells };
      for (const item of appended) {
        if (!item.column.worldVarying) cells[item.column.id] = visibleCell(other, item.source) ?? null;
      }
      for (const id of worldColumns) delete cells[id];
      const generatedCells = row.generatedCells?.filter(id => cells[id] !== undefined);
      rows.push({ ...row, cells, generatedCells });
    }
  }
  const table = { ...left, columns, rows, keyColumn };
  if (command.mode === 'columns') preserveTableWarnings(left, table);
  return { table, rowCount: count };
}

import type { Cell, ColumnId, InputTable, RowKey } from './project.ts';
import { availableName, checkTableSize, preserveColumnVisibility, type ColumnLayout, type JoinCommand } from './table.ts';

export function joinColumns(left: ColumnLayout, right: ColumnLayout, command: JoinCommand) {
  if (!Array.isArray(command.rules) || !command.rules.length) throw new Error('Add at least one match rule.');
  const leftById = new Map(left.columns.map(col => [col.id, col]));
  const rightById = new Map(right.columns.map(col => [col.id, col]));
  for (const rule of command.rules) {
    const a = leftById.get(rule?.left), b = rightById.get(rule?.right);
    if (!a || !b) throw new Error('Choose a column from each table for every match rule.');
    if (a.worldVarying || b.worldVarying) throw new Error('Join match columns must not vary by world. Choose invariant columns.');
    if (a.type !== b.type || (a.type === 'money' && b.type === 'money' && a.currency !== b.currency)) {
      throw new Error(`“${a.label}” and “${b.label}” must have the same type and currency.`);
    }
  }
  if (!Array.isArray(command.columns) || new Set(command.columns).size !== command.columns.length) {
    throw new Error('Choose distinct columns from Table B.');
  }
  const ids = new Set(leftById.keys());
  const labels = new Set(left.columns.map(col => col.label));
  const appended = command.columns.map(source => {
    const column = rightById.get(source);
    if (!column) throw new Error('An included column from Table B is unavailable.');
    const { calculation: _calculation, ...valueColumn } = preserveColumnVisibility(right, column);
    return {
      source, column: {
        ...valueColumn,
        id: availableName(ids, ids.has(source) ? `B:${source}` : source) as ColumnId,
        label: availableName(labels, labels.has(column.label) ? `${column.label} (B)` : column.label),
      },
    };
  });
  return { columns: [...left.columns.map(column => preserveColumnVisibility(left, column)), ...appended.map(item => item.column)], appended };
}

type Row = InputTable['rows'][number];
function matchKey(row: Row, columns: readonly ColumnId[]) {
  const values = columns.map(column => row.cells[column]);
  return values.some(value => value == null || value === '') ? undefined : JSON.stringify(values);
}

/** Count all matches while materializing only the requested number of preview rows. */
export function joinTables(left: InputTable, right: InputTable, command: JoinCommand, previewRows?: number) {
  const { columns, appended } = joinColumns(left, right, command);
  const rightKeys = command.rules.map(rule => rule.right);
  const leftKeys = command.rules.map(rule => rule.left);
  const index = new Map<string, Row[]>();
  for (const row of right.rows) {
    const key = matchKey(row, rightKeys);
    if (key === undefined) continue;
    const matches = index.get(key);
    if (matches) matches.push(row);
    else index.set(key, [row]);
  }
  const matchesByRow = left.rows.map(row => {
    const key = matchKey(row, leftKeys);
    return key === undefined ? undefined : index.get(key);
  });
  let rowCount = 0, unmatched = 0, multiple = 0;
  for (const matches of matchesByRow) {
    rowCount += matches?.length ?? 1;
    if (!matches) unmatched++;
    if (matches && matches.length > 1) multiple++;
  }
  checkTableSize(rowCount, columns.length);
  const rows: Row[] = [];
  const rowSources: { left: number; right?: number }[] = [];
  const rightPositions = new Map(right.rows.map((row, index) => [row, index]));
  const ids = new Set(left.rows.map(row => row.key));
  const limit = previewRows ?? rowCount;
  for (let i = 0; i < left.rows.length && rows.length < limit; i++) {
    const row = left.rows[i];
    const matches = matchesByRow[i] ?? [undefined];
    for (let j = 0; j < matches.length && rows.length < limit; j++) {
      const match = matches[j];
      const values = appended.map(({ source, column }): [ColumnId, Cell] => [column.id, match?.cells[source] ?? null]);
      const key = j === 0 ? row.key : availableName(ids, JSON.stringify([row.key, match!.key])) as RowKey;
      const generatedCells = [...row.generatedCells ?? [], ...appended
        .filter(({ source }) => match?.generatedCells?.includes(source)).map(({ column }) => column.id)];
      rows.push({ key, cells: { ...row.cells, ...Object.fromEntries(values) }, ...(generatedCells.length && { generatedCells }) });
      rowSources.push({ left: i, right: match === undefined ? undefined : rightPositions.get(match) });
    }
  }
  const table: InputTable = { ...left, columns, rows, keyColumn: undefined };
  return { table, rowSources, rowCount, unmatched, multiple, extraRows: rowCount - left.rows.length };
}

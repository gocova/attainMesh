import type { Cell, Column, ColumnId, InputTable, RowKey } from './project.ts';
import { addRepeatedRowWarnings, availableName, checkTableSize, materializeColumn, preserveColumnVisibility, preserveTableWarnings, type ColumnLayout, type JoinCommand, type JoinRule } from './table.ts';

export function copyJoinCommand(command: JoinCommand): JoinCommand {
  return { ...command, rules: command.rules.map(rule => ({ ...rule })), columns: [...command.columns] };
}
export function sameJoinCommand(a: JoinCommand, b: JoinCommand): boolean {
  return Array.isArray(a.rules) && Array.isArray(b.rules) && a.rules.length === b.rules.length &&
    a.rules.every((rule, i) => rule && b.rules[i] && rule.left === b.rules[i].left && rule.right === b.rules[i].right) &&
    Array.isArray(a.columns) && Array.isArray(b.columns) && a.columns.length === b.columns.length &&
    a.columns.every((column, i) => column === b.columns[i]);
}

function validateJoinRules(leftById: ReadonlyMap<ColumnId, Column>, rightById: ReadonlyMap<ColumnId, Column>, rules: readonly JoinRule[]) {
  if (!Array.isArray(rules) || !rules.length) throw new Error('Add at least one match rule.');
  for (const rule of rules) {
    const a = leftById.get(rule?.left), b = rightById.get(rule?.right);
    if (!a || !b) throw new Error('Choose a column from each table for every match rule.');
    if (a.worldVarying || b.worldVarying) throw new Error('Join match columns must not vary by world. Choose invariant columns.');
    if (a.type !== b.type || (a.type === 'money' && b.type === 'money' && a.currency !== b.currency)) {
      throw new Error(`“${a.label}” and “${b.label}” must have the same type and currency.`);
    }
  }
}

function joinLayout(left: ColumnLayout, right: ColumnLayout, rightById: ReadonlyMap<ColumnId, Column>, included: readonly ColumnId[]) {
  if (!Array.isArray(included) || new Set(included).size !== included.length) {
    throw new Error('Choose distinct columns from Table B.');
  }
  const ids = new Set(left.columns.map(col => col.id));
  const labels = new Set(left.columns.map(col => col.label));
  const appended = included.map(source => {
    const column = rightById.get(source);
    if (!column) throw new Error('An included column from Table B is unavailable.');
    const valueColumn = materializeColumn(preserveColumnVisibility(right, column));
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

export function joinColumns(left: ColumnLayout, right: ColumnLayout, command: JoinCommand) {
  const leftById = new Map(left.columns.map(col => [col.id, col]));
  const rightById = new Map(right.columns.map(col => [col.id, col]));
  validateJoinRules(leftById, rightById, command.rules);
  return joinLayout(left, right, rightById, command.columns);
}

type Row = InputTable['rows'][number];
function joinKey(columns: readonly ColumnId[]): (row: Row) => Cell | undefined {
  if (columns.length === 1) {
    const [column] = columns;
    return row => {
      const value = row.cells[column];
      if (value == null || value === '') return undefined;
      // JSON keys encoded all non-finite numbers alike in existing data.
      return typeof value === 'number' && !Number.isFinite(value) ? NaN : value;
    };
  }
  return row => {
    const values = columns.map(column => row.cells[column]);
    return values.some(value => value == null || value === '') ? undefined : JSON.stringify(values);
  };
}

function matchRows(left: InputTable, right: InputTable, rules: readonly JoinRule[], retainedRows: number) {
  const rightKey = joinKey(rules.map(rule => rule.right));
  const leftKey = joinKey(rules.map(rule => rule.left));
  const index = new Map<Cell, number[]>();
  for (let position = 0; position < right.rows.length; position++) {
    const row = right.rows[position];
    const key = rightKey(row);
    if (key === undefined) continue;
    const matches = index.get(key);
    if (matches) matches.push(position);
    else index.set(key, [position]);
  }
  const matchesByRow = new Array<readonly number[] | undefined>(Math.min(left.rows.length, retainedRows));
  let rowCount = 0, unmatched = 0, multiple = 0;
  for (let position = 0; position < left.rows.length; position++) {
    const key = leftKey(left.rows[position]);
    const matches = key === undefined ? undefined : index.get(key);
    if (position < matchesByRow.length) matchesByRow[position] = matches;
    rowCount += matches?.length ?? 1;
    if (!matches) unmatched++;
    if (matches && matches.length > 1) multiple++;
  }
  return { matchesByRow, rowCount, unmatched, multiple, extraRows: rowCount - left.rows.length };
}

function joinRowSources(left: InputTable, right: InputTable, matchesByRow: ReturnType<typeof matchRows>['matchesByRow'], limit: number) {
  const rowSources: { key: RowKey; left: number; right?: number }[] = [];
  let ids: Set<string> | undefined;
  for (let i = 0; i < matchesByRow.length && rowSources.length < limit; i++) {
    const row = left.rows[i];
    const matches = matchesByRow[i];
    rowSources.push({ key: row.key, left: i, right: matches?.[0] });
    for (let j = 1; matches && j < matches.length && rowSources.length < limit; j++) {
      ids ??= new Set(left.rows.map(row => row.key));
      const position = matches[j];
      const key = availableName(ids, JSON.stringify([row.key, right.rows[position].key])) as RowKey;
      rowSources.push({ key, left: i, right: position });
    }
  }
  return rowSources;
}

function materializeJoin(left: InputTable, right: InputTable, layout: ReturnType<typeof joinLayout>, rowSources: ReturnType<typeof joinRowSources>): InputTable {
  const { columns, appended } = layout;
  const rows = rowSources.map(({ key, left: index, right: position }): Row => {
    const row = left.rows[index];
    const match = position === undefined ? undefined : right.rows[position];
    const values = appended.map(({ source, column }): [ColumnId, Cell] => [column.id, match?.cells[source] ?? null]);
    const generatedCells = [...row.generatedCells ?? [], ...appended
      .filter(({ source }) => match?.generatedCells?.includes(source)).map(({ column }) => column.id)];
    return { key, cells: { ...row.cells, ...Object.fromEntries(values) }, ...(generatedCells.length && { generatedCells }) };
  });
  return { ...left, columns, rows, keyColumn: undefined };
}

export function joinTables(left: InputTable, right: InputTable, command: JoinCommand) {
  const layout = joinColumns(left, right, command);
  const { matchesByRow, ...counts } = matchRows(left, right, command.rules, left.rows.length);
  checkTableSize(counts.rowCount, layout.columns.length);
  const rowSources = joinRowSources(left, right, matchesByRow, counts.rowCount);
  const table = materializeJoin(left, right, layout, rowSources);
  if (counts.extraRows) {
    function* repeatedRows() {
      for (let index = 1; index < rowSources.length; index++) {
        const position = rowSources[index].left;
        if (position === rowSources[index - 1].left) yield left.rows[position];
      }
    }
    addRepeatedRowWarnings(left, table, repeatedRows());
  } else preserveTableWarnings(left, table);
  return { table, appended: layout.appended, rowSources, ...counts };
}

/** Prepare the displayed topology once while the selected inputs and match rules stay fixed. */
export function prepareJoinPreview(left: InputTable, right: InputTable, rules: readonly JoinRule[], limit: number) {
  const leftById = new Map(left.columns.map(col => [col.id, col]));
  const rightById = new Map(right.columns.map(col => [col.id, col]));
  validateJoinRules(leftById, rightById, rules);
  const { matchesByRow, ...counts } = matchRows(left, right, rules, limit);
  const sample = joinRowSources(left, right, matchesByRow, limit);
  return (included: readonly ColumnId[]) => {
    const layout = joinLayout(left, right, rightById, included);
    checkTableSize(counts.rowCount, layout.columns.length);
    return { table: materializeJoin(left, right, layout, sample), ...counts };
  };
}

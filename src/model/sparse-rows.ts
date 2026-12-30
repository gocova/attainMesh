import type { Cell, Column, InputTable, RowKey } from './project.ts';

type Row = InputTable['rows'][number];
type KeyChanges = ReadonlyMap<string, RowKey | null>;

interface RowLayout {
  readonly keys: readonly RowKey[];
  readonly keyValues?: readonly (Cell | undefined)[];
}

export interface IndexedRows {
  readonly validationError?: string;
  readonly depth: number;
  readonly length: number;
  readonly base: InputTable['rows'];
  applyPatches(rows: Row[]): void;
  rowAt(index: number): Row;
  findKeyOwners(values: ReadonlySet<string>): ReadonlyMap<string, RowKey>;
}

const layouts = new WeakMap<InputTable, RowLayout>();
const validatedRows = new WeakMap<InputTable['rows'], Column | undefined>();
const recentPositions = new WeakMap<readonly RowKey[], Map<RowKey, number>>();
const indexes = new WeakMap<InputTable, IndexedRows>();
const patches = new WeakMap<InputTable, { parent: InputTable; rows: ReadonlyMap<number, Row> }>();
const maxDepth = 32;

export function registerRowLayout(table: InputTable, keys: readonly RowKey[], keyValues?: readonly (Cell | undefined)[]): void {
  layouts.set(table, { keys, keyValues });
}

export function markRowsValidated(table: InputTable): void {
  validatedRows.set(table.rows, table.columns.find(column => column.id === table.keyColumn));
}

export function canStoreSparseRows(table: InputTable, edits: number): boolean {
  const length = indexes.get(table)?.length ?? table.rows.length;
  return length >= 1024 && edits <= length / 8 && !table.columns.some(column => column.worldVarying);
}

export function tableRowAt(table: InputTable, index: number): Row | undefined {
  const sparse = indexes.get(table);
  return sparse ? sparse.rowAt(index) : table.rows[index];
}

export function changedTableRows(before: InputTable, after: InputTable): ReadonlyMap<number, Row> | undefined {
  const patch = patches.get(after);
  return patch?.parent === before ? patch.rows : undefined;
}

export function findRowPositions(table: InputTable, ids: ReadonlySet<RowKey>): ReadonlyMap<RowKey, number> {
  const keys = layouts.get(table)?.keys;
  const positions = new Map<RowKey, number>();
  const pending = new Set<RowKey>();
  const cache = keys && recentPositions.get(keys);
  for (const id of ids) {
    const position = cache?.get(id);
    if (position === undefined) pending.add(id);
    else if (position >= 0) positions.set(id, position);
  }
  if (!pending.size) return positions;
  if (keys && pending.size <= 4) {
    for (const id of pending) {
      const position = keys.indexOf(id);
      if (position >= 0) positions.set(id, position);
    }
  } else {
    const rows = keys ?? table.rows;
    let remaining = pending.size;
    for (let i = 0; i < rows.length && remaining; i++) {
      const id = keys ? keys[i] : (rows[i] as Row).key;
      if (!pending.has(id)) continue;
      positions.set(id, i);
      if (--remaining === 0) break;
    }
  }
  if (keys && pending.size <= 1024) {
    const recent = cache ?? new Map<RowKey, number>();
    if (recent.size + pending.size > 1024) recent.clear();
    for (const id of pending) recent.set(id, positions.get(id) ?? -1);
    if (!cache) recentPositions.set(keys, recent);
  }
  return positions;
}

function baseKeyOwners(table: InputTable, rows: InputTable['rows'], values: ReadonlySet<string>): ReadonlyMap<string, RowKey> {
  const owners = new Map<string, RowKey>();
  if (!values.size) return owners;
  const key = table.keyColumn!;
  const keyValues = layouts.get(table)?.keyValues;
  if (keyValues && values.size <= 4) {
    for (const value of values) {
      const position = keyValues.indexOf(value);
      if (position >= 0) owners.set(value, rows[position].key);
    }
  } else {
    for (let i = 0; i < rows.length && owners.size < values.size; i++) {
      const value = keyValues ? keyValues[i] : rows[i].cells[key];
      if (typeof value === 'string' && values.has(value)) owners.set(value, rows[i].key);
    }
  }
  return owners;
}

export function indexRows(table: InputTable, validate: (table: InputTable) => void): IndexedRows {
  const cached = indexes.get(table);
  if (cached) return cached;
  const rows = table.rows;
  const keyColumn = table.columns.find(column => column.id === table.keyColumn);
  let validationError: string | undefined;
  if (!validatedRows.has(rows) || validatedRows.get(rows) !== keyColumn || (table.keyColumn !== undefined && !keyColumn)) {
    try { validate(table); }
    catch (error) { if (!(error instanceof Error)) throw error; validationError = error.message; }
  }
  const indexed: IndexedRows = {
    validationError, depth: 0, length: rows.length, base: rows,
    applyPatches() {},
    rowAt: index => rows[index],
    findKeyOwners: values => baseKeyOwners(table, rows, values),
  };
  indexes.set(table, indexed);
  return indexed;
}

/** Keep a bounded chain of patches. The array view is rebuilt on demand and can be collected. */
export function storeSparseRows(table: InputTable, index: IndexedRows, changes: ReadonlyMap<number, Row>,
  keys: KeyChanges): InputTable {
  if (!changes.size) return table;
  const applyPatches = (rows: Row[]) => {
    index.applyPatches(rows);
    for (const [position, row] of changes) rows[position] = row;
  };
  const rowAt = (position: number): Row => changes.get(position) ?? index.rowAt(position);
  const { id, label, columns, keyColumn, grain } = table;
  const fields = { id, label, columns, ...('keyColumn' in table && { keyColumn }), ...('grain' in table && { grain }) };
  const layout = layouts.get(table);
  if (index.depth >= maxDepth) {
    const rows = index.base.slice();
    applyPatches(rows);
    const output = { ...fields, rows };
    markRowsValidated(output);
    if (layout) registerRowLayout(output, layout.keys);
    patches.set(output, { parent: table, rows: changes });
    return output;
  }
  let view: WeakRef<InputTable['rows']> | undefined;
  const output: InputTable = {
    ...fields,
    get rows() {
      let rows = view?.deref();
      if (!rows) {
        const materialized = index.base.slice();
        applyPatches(materialized);
        rows = materialized;
        view = new WeakRef(rows);
      }
      return rows;
    },
  };
  indexes.set(output, {
    length: index.length, depth: index.depth + 1, base: index.base, applyPatches, rowAt,
    findKeyOwners(values) {
      if (!keys.size || !values.size) return index.findKeyOwners(values);
      const pending = new Set(values);
      const owners = new Map<string, RowKey>();
      for (const value of values) {
        const owner = keys.get(value);
        if (owner === undefined) continue;
        pending.delete(value);
        if (owner !== null) owners.set(value, owner);
      }
      for (const [value, owner] of index.findKeyOwners(pending)) owners.set(value, owner);
      return owners;
    },
  });
  // Row identities stay fixed, but the base key column must never be used for this revision directly.
  if (layout) registerRowLayout(output, layout.keys);
  patches.set(output, { parent: table, rows: changes });
  return output;
}

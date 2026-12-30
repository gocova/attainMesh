import type { Column, ColumnId, RowKey, TableId } from './project.ts';

/** Ordered identities define the row set at each axis. */
export interface Axis { readonly id: string; readonly keys: readonly string[] }
export interface ColumnSchema {
  readonly type: 'number'; readonly storage: 'float64'; readonly unit: string;
  readonly entity?: Axis; readonly world?: Axis; readonly nullable: boolean;
}
export interface TableSchema {
  readonly kind: 'table'; readonly tableId: TableId; readonly columns: readonly Column[];
  readonly keyColumn?: ColumnId; readonly optionalKeyColumn?: ColumnId; readonly rows: readonly RowKey[];
  readonly grain?: 'group'; readonly world?: Axis; readonly dynamicRows?: boolean;
  readonly rowSetKind?: 'subset' | 'grouped' | 'joined' | 'permutation';
}

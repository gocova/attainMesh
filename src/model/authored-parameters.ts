import type { ColumnId, NodeId, ProjectVariable } from './project.ts';
import type { Axis, ColumnSchema, TableSchema } from './value-schema.ts';
import type { TableCommand } from './table.ts';

// Persisted parameter values. Runtime-only resolved generators are supplied by the compiler.
export interface AuthoredParameters {
  readonly source?: string;
  readonly schema?: ColumnSchema;
  readonly tableSchema?: TableSchema;
  readonly command?: TableCommand;
  readonly column?: ColumnId;
  readonly generation?: { readonly seed: string; readonly worlds: Axis; readonly variables: readonly ProjectVariable[] };
  readonly relationship?: { readonly target: Axis; readonly links: readonly { readonly source: string; readonly target: string; readonly weight: number }[]; readonly missing: 'null' | 'error' };
  readonly lookup?: { readonly target: Axis; readonly keys: readonly { readonly source: string; readonly target: string }[]; readonly missing: 'null' | 'error' };
  readonly tableLookup?: { readonly leftKey: ColumnId; readonly rightKey: ColumnId; readonly columns: readonly { readonly source: ColumnId; readonly output: ColumnId; readonly label: string }[]; readonly missing: 'null' | 'error' };
  readonly tableRelationship?: { readonly target: Axis; readonly sourceKey: ColumnId; readonly targetKey: ColumnId; readonly weight?: ColumnId; readonly missing: 'null' | 'error' };
  readonly publication?: NodeId;
  readonly publicationName?: string;
  readonly publicationScope?: string;
  readonly constant?: { readonly value: number; readonly unit: string };
}

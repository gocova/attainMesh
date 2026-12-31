import { allocateColumnBuffers, sameColumnSchema, type Axis, type ColumnSchema, type ColumnView, type CoreDiagnostic } from './columnar.ts';
import type { GenerateColumn } from '../model/generated-column.ts';
import type { ResolvedGenerator } from '../model/generator.ts';
import type { Cell, ColumnId, Diagnostic, InputTable, NodeId, ProjectVariable } from '../model/project.ts';
import { sameColumn, type ConcatCommand, type JoinCommand, type TableCommand } from '../model/table.ts';
import type { TableSchema } from '../model/value-schema.ts';

export type UnifiedSchema = { readonly kind: 'column'; readonly column: ColumnSchema } | TableSchema;
export type TableValue = { readonly kind: 'table'; readonly table: InputTable; readonly worldColumns?: ReadonlyMap<ColumnId, ColumnView> };
export type UnifiedValue = { readonly kind: 'column'; readonly column: ColumnView } | TableValue;
export const outputColumns = (value: UnifiedValue): Iterable<ColumnView> =>
  value.kind === 'column' ? [value.column] : value.worldColumns?.values() ?? [];

export interface GeneratorScope { readonly seed: string; readonly worlds: Axis }
export interface GeneratorInput extends GeneratorScope { readonly resolved: ResolvedGenerator }
export interface Relationship {
  readonly target: Axis;
  readonly links: readonly { readonly source: string; readonly target: string; readonly weight: number }[];
  readonly missing: 'null' | 'error';
}
export interface Lookup {
  readonly target: Axis;
  readonly keys: readonly { readonly source: string; readonly target: string }[];
  readonly missing: 'null' | 'error';
}
export interface TableLookup {
  readonly leftKey: ColumnId;
  readonly rightKey: ColumnId;
  readonly columns: readonly { readonly source: ColumnId; readonly output: ColumnId; readonly label: string }[];
  readonly missing: 'null' | 'error';
}
export interface TableRelationship {
  readonly target: Axis;
  readonly sourceKey: ColumnId;
  readonly targetKey: ColumnId;
  readonly weight?: ColumnId;
  readonly missing: 'null' | 'error';
}
export interface PublicationParams {
  readonly publication?: NodeId;
  readonly publicationName?: string;
  readonly publicationScope?: string;
}
export interface GenerationParams extends GeneratorScope {
  readonly variables: readonly ProjectVariable[];
}

type TableCommandParams = {
  [K in Exclude<TableCommand['kind'], 'join' | 'concat' | 'generate-column' | 'calculate-column'> as `table.${K}`]:
    { readonly command: Extract<TableCommand, { readonly kind: K }> };
};

export type OperatorParams = {
  source: { readonly source: string; readonly schema: ColumnSchema };
  add: undefined; subtract: undefined; multiply: undefined; divide: undefined; max: undefined;
  gt: undefined; gte: undefined; lt: undefined; lte: undefined; eq: undefined; select: undefined;
  constant: { readonly constant: { readonly value: number; readonly unit: string } };
  'table.source': { readonly source: string; readonly tableSchema: TableSchema };
  'table.column': { readonly column: ColumnId };
  'generator.draw': { readonly generator: GeneratorInput };
  allocate: { readonly relationship: Relationship };
  'group.sum': { readonly relationship: Relationship };
  'allocate.table': { readonly tableRelationship: TableRelationship };
  'group.sum.table': { readonly tableRelationship: TableRelationship };
  lookup: { readonly lookup: Lookup };
  'table.lookup': { readonly tableLookup: TableLookup };
  'table.view': undefined;
  publish: PublicationParams | undefined;
  consume: PublicationParams | undefined;
  'table.join': { readonly command: JoinCommand };
  'table.concat': { readonly command: ConcatCommand };
  'table.generate-column': { readonly command: GenerateColumn; readonly generation: GenerationParams };
  'table.calculate-column': { readonly command: Extract<TableCommand, { readonly kind: 'calculate-column' }>; readonly variables?: readonly ProjectVariable[] };
} & TableCommandParams;

export type OperatorId = keyof OperatorParams;

type NodeParams<K extends OperatorId> = undefined extends OperatorParams[K]
  ? [Exclude<OperatorParams[K], undefined>] extends [never]
    ? { readonly params?: undefined }
    : { readonly params?: Exclude<OperatorParams[K], undefined> }
  : { readonly params: OperatorParams[K] };

interface NodeIdentity<K extends string> {
  readonly id: NodeId;
  readonly operator: K;
  readonly inputs: readonly NodeId[];
}

export type RuntimeNode<K extends OperatorId> = { [Id in K]: NodeIdentity<Id> & NodeParams<Id> }[K];
export type UnifiedNode = RuntimeNode<OperatorId>;
export interface DynamicUnifiedNode extends NodeIdentity<string> {
  readonly params?: unknown;
}
export type RuntimeNodeInput = DynamicUnifiedNode;
type HandlerNode<K extends string, Params> = NodeIdentity<K> & { readonly params: Params };

export interface OperatorCapabilities<Node extends DynamicUnifiedNode = DynamicUnifiedNode> {
  /** Accepts an input table whose schema carries a world axis. */
  readonly acceptsWorldTable?: boolean;
  /** Predicts output table rows for the simulation limit before execution. */
  readonly tableRowLimit?: (node: Node, inputs: readonly UnifiedValue[]) => number | undefined;
  /** Reports operator-owned warnings from the realized output table. */
  readonly tableWarnings?: (node: Node, table: InputTable) => readonly Diagnostic[];
}

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: string; readonly message: string };

export const parseOk = <T>(value: T): ParseResult<T> => ({ ok: true, value });
export const parseError = (code: string, message: string): ParseResult<never> => ({ ok: false, code, message });
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

interface Definition<K extends string, Params, Node extends DynamicUnifiedNode = HandlerNode<K, Params>> {
  readonly id: K;
  readonly capabilities: OperatorCapabilities<Node>;
  parseParams(raw: unknown): ParseResult<Params>;
  infer(node: Node, inputs: readonly UnifiedSchema[]): UnifiedSchema | undefined;
  validate(node: Node, inputs: readonly UnifiedSchema[]): readonly CoreDiagnostic[];
  prepare?(node: Node, schema: UnifiedSchema, sources: ReadonlyMap<string, UnifiedValue>): UnifiedValue;
  execute(node: Node, inputs: readonly UnifiedValue[], schema: UnifiedSchema, prepared?: UnifiedValue,
    cache?: ExecutionCache, allocate?: typeof allocateColumnBuffers, allocateRowIndices?: (length: number) => Uint32Array): UnifiedValue;
}

export type OperatorDefinition<K extends OperatorId> = Definition<K, OperatorParams[K]>;
export type ExtensionOperatorDefinition = Definition<string, unknown, DynamicUnifiedNode>;
export type BuiltinOperatorDefinition = { [K in OperatorId]: OperatorDefinition<K> }[OperatorId];
export type UnifiedOperator = BuiltinOperatorDefinition | ExtensionOperatorDefinition;
export type OperatorRegistry = ReadonlyMap<string, UnifiedOperator>;

export const defineOperator = <K extends OperatorId>(definition: OperatorDefinition<K>): OperatorDefinition<K> => definition;
export function defineExtensionOperator<Params>(definition: Definition<string, Params>): ExtensionOperatorDefinition {
  // Registry dispatch checks the ID and parses input before invoking a typed handler.
  return definition as ExtensionOperatorDefinition;
}

export function parseNoParams(raw: unknown, code = 'invalid-parameters', message = 'This operator does not accept parameters.'): ParseResult<undefined> {
  if (raw === undefined || (isRecord(raw) && Object.keys(raw).length === 0)) return parseOk(undefined);
  return parseError(code, message);
}

export interface AuthoringDrawColumn {
  readonly world: string;
  readonly rows: InputTable['rows'];
  readonly bindings: ReadonlyMap<ColumnId, ColumnView>;
  readonly column: ColumnView;
}

export interface AuthoringDraws {
  readonly worlds: ReadonlyMap<NodeId, string>;
  readonly columns: Map<NodeId, AuthoringDrawColumn>;
}

export interface ExecutionCache {
  readonly relationships: Map<string, readonly { readonly source: number; readonly target: number; readonly weight: number }[]>;
  readonly tables?: TableBatchCache;
  readonly authoringDraws?: AuthoringDraws;
}
export class TableBatchCache {
  private readonly work = new WeakMap<DynamicUnifiedNode, { inputs: readonly InputTable[]; result: unknown }>();
  private readonly schemas = new WeakMap<InputTable, TableSchema>();
  private samplerSlots = 4096;

  resolve<T>(node: DynamicUnifiedNode, inputs: readonly InputTable[], compute: () => T): T {
    const previous = this.work.get(node);
    // Each operator has one prepared table result per node and immutable input tuple.
    if (previous && previous.inputs.length === inputs.length &&
        inputs.every((input, index) => input === previous.inputs[index])) return previous.result as T;
    const result = compute();
    this.work.set(node, { inputs, result });
    return result;
  }

  schema(table: InputTable): TableSchema {
    let schema = this.schemas.get(table);
    if (!schema) {
      schema = schemaForTable(table);
      this.schemas.set(table, schema);
    }
    return schema;
  }

  reserveSamplers(rows: number): boolean {
    if (rows > this.samplerSlots) return false;
    this.samplerSlots -= rows;
    return true;
  }
}

export function tableWork<T>(cache: ExecutionCache | undefined, node: DynamicUnifiedNode, inputs: readonly InputTable[], compute: () => T): T {
  return cache?.tables ? cache.tables.resolve(node, inputs, compute) : compute();
}

export const schemaForTable = (table: InputTable): TableSchema => ({
  kind: 'table', tableId: table.id, columns: table.columns, keyColumn: table.keyColumn,
  rows: table.rows.map(row => row.key), grain: table.grain,
});
export const error = (node: { readonly id: NodeId }, code: string, message: string): CoreDiagnostic => ({
  severity: 'error', code, message, node: node.id,
});
export const getTable = (schema?: UnifiedSchema): TableSchema | undefined => schema?.kind === 'table' ? schema : undefined;
function sameTableLayout(a: TableSchema, b: Pick<TableSchema, 'tableId' | 'grain' | 'keyColumn' | 'columns' | 'world'>): boolean {
  return a.tableId === b.tableId && a.grain === b.grain &&
    (a.keyColumn === b.keyColumn || (a.optionalKeyColumn !== undefined && a.optionalKeyColumn === b.keyColumn)) &&
    a.columns.length === b.columns.length && a.columns.every((column, index) => sameColumn(column, b.columns[index])) &&
    (a.world === b.world || (a.world?.id === b.world?.id && a.world?.keys.length === b.world?.keys.length &&
      !a.world?.keys.some((key, index) => key !== b.world?.keys[index])));
}

/** Fixed-shape execution can verify row identities directly from the returned table. */
export function matchesFixedTable(expected: TableSchema, { table, worldColumns }: TableValue): boolean {
  const { rows } = table;
  return sameTableLayout(expected, {
    tableId: table.id, grain: table.grain, keyColumn: table.keyColumn, columns: table.columns,
    world: worldColumns?.values().next().value?.schema.world,
  }) && expected.rows.length === rows.length && expected.rows.every((key, index) => rows[index]?.key === key);
}

export function sameSchema(a: UnifiedSchema, b: UnifiedSchema): boolean {
  if (a.kind === 'column' && b.kind === 'column') return sameColumnSchema(a.column, b.column);
  if (a.kind !== 'table' || b.kind !== 'table' || !sameTableLayout(a, b)) return false;
  if (a.rows === b.rows) return true;
  if (a.dynamicRows) {
    if (a.rowSetKind === 'permutation') { const rows = new Set(a.rows); return a.rows.length === b.rows.length && new Set(b.rows).size === b.rows.length && b.rows.every(row => rows.has(row)); }
    if (a.rowSetKind === 'grouped' || a.rowSetKind === 'joined') return new Set(b.rows).size === b.rows.length;
    const indexes = new Map(a.rows.map((row, index) => [row, index]));
    let last = -1;
    for (const row of b.rows) { const next = indexes.get(row); if (next === undefined || next <= last) return false; last = next; }
    return true;
  }
  return a.rows.length === b.rows.length && a.rows.every((row, index) => row === b.rows[index]);
}

export function retainWorldColumns(input: TableValue, table: InputTable, allocateRowIndices: (length: number) => Uint32Array): TableValue {
  if (!input.worldColumns) return { kind: 'table', table };
  const worldColumns = new Map<ColumnId, ColumnView>();
  const sameOrder = table.rows === input.table.rows || (table.rows.length === input.table.rows.length &&
    table.rows.every((row, index) => row.key === input.table.rows[index].key));
  let positions: number[] | undefined;
  let entity: Axis | undefined;
  const layouts = new Map<ColumnView['rows'], NonNullable<ColumnView['rows']>>();
  for (const { id } of table.columns) {
    const column = input.worldColumns.get(id);
    if (!column) continue;
    if (sameOrder) {
      worldColumns.set(id, column);
      continue;
    }
    if (column.schema.world?.keys.length === 0) {
      entity ??= { id: table.id, keys: table.rows.map(row => row.key) };
      worldColumns.set(id, { ...column, schema: { ...column.schema, entity }, rows: undefined, ownership: 'inherited' });
      continue;
    }
    if (!positions) {
      const keys = table.rows.map(row => row.key);
      entity = { id: table.id, keys };
      const inputPositions = new Map(input.table.rows.map((row, index) => [row.key, index]));
      positions = keys.map(key => inputPositions.get(key)!);
    }
    let rows = layouts.get(column.rows);
    if (!rows) {
      const indices = allocateRowIndices(positions.length);
      const previous = column.rows?.indices;
      positions.forEach((position, index) => { indices[index] = previous ? previous[position] : position; });
      rows = { indices, stride: column.rows?.stride ?? input.table.rows.length };
      layouts.set(column.rows, rows);
    }
    worldColumns.set(id, { ...column, schema: { ...column.schema, entity }, rows, ownership: 'inherited' });
  }
  return { kind: 'table', table, worldColumns };
}

export function tableLookupKey(column: { readonly type: string }, value: Cell | undefined): Exclude<Cell, null> {
  const type = column.type === 'money' || column.type === 'ratio' ? 'number'
    : column.type === 'text' ? 'string' : 'boolean';
  if (value == null || typeof value !== type || (typeof value === 'number' && !Number.isFinite(value))) {
    throw new Error('Lookup keys must be present, match their column types, and be finite.');
  }
  return value;
}


import { compileDistribution } from './generators.ts';
import { prepareGeneratedColumn, withParameters } from '../model/generated-column.ts';
import { compileGeneratorSource, type ResolvedGenerator } from '../model/generator.ts';
import type { Cell, Column, ColumnId, InputTable, NodeId, ProjectVariable, RowKey, TableId } from '../model/project.ts';
import { applyTableCommand, checkTableSize, describeTableCommand, divisionWarnings, preserveColumnVisibility, sameColumn, visibleCell, type JoinCommand, type TableCommand } from '../model/table.ts';
import { joinColumns, joinTables } from '../model/table-join.ts';
import { appendKeyCandidate, concatColumns, concatTables } from '../model/table-concat.ts';
import { allocateColumnBuffers, columnOffset, sameColumnSchema, operators as numericOperators, validAxis, type Axis, type ColumnSchema, type ColumnView, type CoreDiagnostic, type DagNode } from './columnar.ts';
import { BatchBuffers } from './batch-buffers.ts';

import type { TableSchema } from '../model/value-schema.ts';
export type { TableSchema } from '../model/value-schema.ts';
export type UnifiedSchema = { readonly kind: 'column'; readonly column: ColumnSchema } | TableSchema;
type TableValue = { readonly kind: 'table'; readonly table: InputTable; readonly worldColumns?: ReadonlyMap<ColumnId, ColumnView> };
export type UnifiedValue = { readonly kind: 'column'; readonly column: ColumnView } | TableValue;
export const outputColumns = (value: UnifiedValue): Iterable<ColumnView> =>
  value.kind === 'column' ? [value.column] : value.worldColumns?.values() ?? [];
const runtimeSchema = (value: UnifiedValue, tables?: TableBatchCache): UnifiedSchema => value.kind === 'column'
  ? { kind: 'column', column: value.column.schema }
  : { ...tables?.schema(value.table) ?? schemaForTable(value.table), world: value.worldColumns?.values().next().value?.schema.world };
export interface GeneratorScope { readonly seed: string; readonly worlds: Axis }
interface GeneratorInput extends GeneratorScope { readonly resolved: ResolvedGenerator }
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
export interface UnifiedNode { readonly id: NodeId; readonly operator: string; readonly inputs: readonly NodeId[]; readonly params?: { readonly source?: string; readonly schema?: ColumnSchema; readonly tableSchema?: TableSchema; readonly command?: TableCommand; readonly column?: ColumnId; readonly generator?: GeneratorInput; readonly generation?: GeneratorScope & { readonly variables: readonly ProjectVariable[] }; readonly relationship?: Relationship; readonly lookup?: Lookup; readonly tableLookup?: TableLookup; readonly tableRelationship?: TableRelationship; readonly publication?: NodeId; readonly publicationName?: string; readonly publicationScope?: string; readonly constant?: { readonly value: number; readonly unit: string } } }
type IndexedLink = { readonly source: number; readonly target: number; readonly weight: number };
export interface ExecutionCache { readonly relationships: Map<string, readonly IndexedLink[]>; readonly tables?: TableBatchCache }
class TableBatchCache {
  private readonly work = new WeakMap<UnifiedNode, { inputs: readonly InputTable[]; result: unknown }>();
  private readonly schemas = new WeakMap<InputTable, TableSchema>();
  private samplerSlots = 4096;

  resolve<T>(node: UnifiedNode, inputs: readonly InputTable[], compute: () => T): T {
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

function tableWork<T>(cache: ExecutionCache | undefined, node: UnifiedNode, inputs: readonly InputTable[], compute: () => T): T {
  return cache?.tables ? cache.tables.resolve(node, inputs, compute) : compute();
}
interface UnifiedOperator {
  infer(node: UnifiedNode, inputs: readonly UnifiedSchema[]): UnifiedSchema | undefined;
  validate(node: UnifiedNode, inputs: readonly UnifiedSchema[]): readonly CoreDiagnostic[];
  prepare?(node: UnifiedNode, schema: UnifiedSchema, sources: ReadonlyMap<string, UnifiedValue>): UnifiedValue;
  execute(node: UnifiedNode, inputs: readonly UnifiedValue[], schema: UnifiedSchema, prepared?: UnifiedValue, cache?: ExecutionCache, allocate?: typeof allocateColumnBuffers, allocateRowIndices?: (length: number) => Uint32Array): UnifiedValue;
}
export interface UnifiedPlan { readonly nodes: readonly UnifiedNode[]; readonly schemas: ReadonlyMap<NodeId, UnifiedSchema>; readonly diagnostics: readonly CoreDiagnostic[]; readonly registry: ReadonlyMap<string, UnifiedOperator> }
const error = (node: UnifiedNode, code: string, message: string): CoreDiagnostic => ({ severity: 'error', code, message, node: node.id });
export const schemaForTable = (table: InputTable): TableSchema => ({ kind: 'table', tableId: table.id, columns: table.columns, keyColumn: table.keyColumn, rows: table.rows.map(row => row.key), grain: table.grain });
function sameSchema(a: UnifiedSchema, b: UnifiedSchema): boolean {
  if (a.kind === 'column' && b.kind === 'column') return sameColumnSchema(a.column, b.column);
  if (a.kind !== 'table' || b.kind !== 'table' || a.tableId !== b.tableId || a.grain !== b.grain ||
      (a.keyColumn !== b.keyColumn && !(a.optionalKeyColumn !== undefined && a.optionalKeyColumn === b.keyColumn)) ||
      a.columns.length !== b.columns.length || !a.columns.every((column, index) => sameColumn(column, b.columns[index]))) return false;
  if (a.world !== b.world && (a.world?.id !== b.world?.id || a.world?.keys.length !== b.world?.keys.length ||
      a.world?.keys.some((key, index) => key !== b.world?.keys[index]))) return false;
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
const getTable = (s?: UnifiedSchema): TableSchema | undefined => s?.kind === 'table' ? s : undefined;
const tableSource: UnifiedOperator = {
  infer(node) { return node.params?.tableSchema; },
  validate(node) { return node.inputs.length || !node.params?.source || !node.params.tableSchema ? [error(node, 'invalid-table-source', 'Table source requires a binding and schema and no inputs.')] : []; },
  prepare(node, schema, sources) {
    if (schema.kind === 'table' && schema.columns.some(column => column.worldVarying)) {
      throw new Error('A generated column must execute from its lineage.');
    }
    const value = sources.get(node.params!.source!);
    if (!value || value.kind !== 'table' || !sameSchema(schema, schemaForTable(value.table))) throw new Error('Table source does not match its schema.');
    return value;
  },
  execute(_node, _inputs, _schema, prepared) {
    if (!prepared) throw new Error('Table source has not been prepared.');
    return prepared;
  },
};
function retainWorldColumns(input: TableValue, table: InputTable, allocateRowIndices: (length: number) => Uint32Array): TableValue {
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

const tableCommand: UnifiedOperator = {
  infer(node, inputs) {
    const input = getTable(inputs[0]), command = node.params?.command;
    if (!input || !command) return;
    // Validation already checked addresses. A cell edit leaves the table shape intact.
    const schema = command.kind === 'edit-cells' ? input : describeTableCommand(input, command);
    return schema.columns.some(column => column.worldVarying) ? schema : { ...schema, world: undefined };
  },
  validate(node, inputs) {
    const command = node.params?.command, input = getTable(inputs[0]);
    if (node.inputs.length !== 1 || !input || !command) return [error(node, 'invalid-table-command', 'A table command needs one table input and parameters.')];
    if (node.operator !== `table.${command.kind}`) return [error(node, 'invalid-table-command', 'Operator and command do not match.')];
    try {
      describeTableCommand(input, command);
      return [];
    } catch (cause) {
      return [error(node, 'invalid-table-command', cause instanceof Error ? cause.message : 'Invalid table command.')];
    }
  },
  execute(node, inputs, _schema, _prepared, cache, _allocate, allocateRowIndices = length => new Uint32Array(length)) {
    const input = inputs[0]; if (input?.kind !== 'table') throw new Error('Expected a table input.');
    const table = tableWork(cache, node, [input.table], () => applyTableCommand(input.table, node.params!.command!));
    return retainWorldColumns(input, table, allocateRowIndices);
  },
};
const generateColumn: UnifiedOperator = {
  infer(node, inputs) {
    const input = getTable(inputs[0]), recipe = node.params?.command, scope = node.params?.generation;
    if (!input || recipe?.kind !== 'generate-column' || !scope) return;
    return { ...describeTableCommand(input, recipe), world: scope.worlds };
  },
  validate(node, inputs) {
    try {
      const input = getTable(inputs[0]), recipe = node.params?.command, scope = node.params?.generation;
      if (inputs.length !== 1 || !input || recipe?.kind !== 'generate-column' || !scope?.seed || !validAxis(scope.worlds)) {
        throw new Error('Generate column needs one input table, a recipe and a simulation scope.');
      }
      if (!validAxis({ id: input.tableId, keys: input.rows })) throw new Error('Generator source row identities must be unique.');
      if (input.world && (input.world.id !== scope.worlds.id || input.world.keys.length !== scope.worlds.keys.length ||
          input.world.keys.some((key, index) => key !== scope.worlds.keys[index]))) throw new Error('Generated inputs must share the requested world axis.');
      describeTableCommand(input, recipe);
      prepareGeneratedColumn(recipe, input.columns, scope.variables);
      return [];
    } catch (cause) {
      return [error(node, 'invalid-generate-column', (cause as Error).message)];
    }
  },
  execute(node, inputs, schema, _prepared, cache, allocate = allocateColumnBuffers) {
    const input = inputs[0], recipe = node.params?.command, scope = node.params?.generation;
    if (input.kind !== 'table' || schema.kind !== 'table' || recipe?.kind !== 'generate-column' || !scope) throw new Error('Invalid generated column.');
    const { base, bindings, table, samplers } = tableWork(cache, node, [input.table], () => {
      const { base, inputs: bindings } = prepareGeneratedColumn(recipe, input.table.columns, scope.variables);
      const usesWorldColumn = bindings.some(binding => input.table.columns.some(column => column.id === binding.column && column.worldVarying));
      const retainSamplers = !usesWorldColumn && cache?.tables?.reserveSamplers(input.table.rows.length);
      return { base, bindings, table: { ...input.table, columns: schema.columns },
        samplers: retainSamplers ? new Array<ReturnType<typeof compileDistribution> | undefined>(input.table.rows.length) : undefined };
    });
    const rowCount = input.table.rows.length;
    const columnSchema: ColumnSchema = {
      type: 'number', storage: 'float64', unit: 'ratio', nullable: false,
      entity: { id: schema.tableId, keys: schema.rows }, world: scope.worlds,
    };
    const { values, validity } = allocate(columnSchema);
    const varies = bindings.some(binding => input.worldColumns?.has(binding.column));
    input.table.rows.forEach((row, index) => {
      let sampler = samplers?.[index];
      for (const [worldIndex, world] of scope.worlds.keys.entries()) {
        const offset = worldIndex * rowCount + index;
        try {
          if (!sampler || varies) {
            const parameters = bindings.length ? new Map<string, Cell>() : undefined;
            for (const binding of bindings) {
              const column = input.worldColumns?.get(binding.column);
              const from = column ? columnOffset(column, worldIndex, index) : 0;
              const value = column ? (column.validity[from] ? column.values[from] : null) : row.cells[binding.column];
              if (value == null || typeof value !== binding.type || (typeof value === 'number' && !Number.isFinite(value))) {
                throw new Error(`Parameter ${binding.key} needs a present ${binding.type} value.`);
              }
              parameters!.set(binding.key, value);
            }
            sampler = compileDistribution(parameters ? withParameters(base, parameters) : base,
              { seed: scope.seed, binding: node.id, stream: 'generate-column', source: row.key });
            if (samplers) samplers[index] = sampler;
          }
          values[offset] = sampler(world, 0);
          validity[offset] = 1;
        } catch (cause) {
          const fields = bindings.length ? ` (input parameters: ${bindings.map(binding => binding.key).join(', ')})` : '';
          throw new Error(`${recipe.label}, row ${row.key}, world ${world}: ${(cause as Error).message}${fields}`);
        }
      }
    });
    const worldColumns = new Map(input.worldColumns);
    worldColumns.set(recipe.id, { schema: columnSchema, values, validity, ownership: 'produced' });
    return { kind: 'table', table, worldColumns };
  },
};

export type JoinRuntimeNode = { readonly id: NodeId; readonly operator: 'table.join'; readonly inputs: readonly NodeId[]; readonly params: { readonly command: JoinCommand } };
function isJoinRuntimeNode(node: UnifiedNode): node is JoinRuntimeNode {
  return node.operator === 'table.join' && node.params?.command?.kind === 'join';
}
const joinOperator = {
  infer(node: JoinRuntimeNode, inputs: readonly UnifiedSchema[]): TableSchema | undefined {
    const left = getTable(inputs[0]), right = getTable(inputs[1]), command = node.params.command;
    if (!left || !right) return;
    const columns = joinColumns(left, right, command).columns;
    const world = columns.some(column => column.worldVarying) ? left.world ?? right.world : undefined;
    return {
      ...left, columns, world,
      keyColumn: undefined, dynamicRows: true, rowSetKind: 'joined',
    };
  },
  validate(node: JoinRuntimeNode, inputs: readonly UnifiedSchema[]) {
    try {
      const left = getTable(inputs[0]), right = getTable(inputs[1]), command = node.params.command;
      if (node.inputs.length !== 2 || !left || !right || !joinOperator.infer(node, inputs)) throw new Error('Join requires two tables and match rules.');
      const leftWorld = left.world, rightWorld = right.world;
      if (left.columns.some(column => column.worldVarying) &&
          command.columns.some(id => right.columns.some(column => column.id === id && column.worldVarying)) &&
          leftWorld && rightWorld && (leftWorld.id !== rightWorld.id || leftWorld.keys.length !== rightWorld.keys.length || leftWorld.keys.some((key, i) => key !== rightWorld.keys[i]))) {
        throw new Error('Join inputs must use the same world identities.');
      }
      return [];
    } catch (cause) {
      return [error(node, 'invalid-table-join', cause instanceof Error ? cause.message : 'Invalid join.')];
    }
  },
  execute(node: JoinRuntimeNode, inputs: readonly UnifiedValue[], schema: UnifiedSchema, _prepared?: UnifiedValue, cache?: ExecutionCache, allocate = allocateColumnBuffers): UnifiedValue {
    const [left, right] = inputs, command = node.params.command;
    if (left?.kind !== 'table' || right?.kind !== 'table') throw new Error('Expected two tables and match rules.');
    if (schema.kind !== 'table') throw new Error('Expected a table schema.');
    const { table, rowSources, appended, entity } = tableWork(cache, node, [left.table, right.table], () => {
      const joined = joinTables(left.table, right.table, command);
      return { ...joined,
        entity: { id: joined.table.id, keys: joined.table.rows.map(row => row.key) } };
    });
    const sources = [...left.table.columns.map(column => ({ output: column.id, source: left.worldColumns?.get(column.id), side: 'left' as const })),
      ...appended.map(({ source, column }) => ({ output: column.id, source: right.worldColumns?.get(source), side: 'right' as const }))];
    const worldColumns = new Map<ColumnId, ColumnView>();
    for (const { output, source, side } of sources) {
      if (!source) continue;
      const columnSchema = { ...source.schema, entity, world: schema.world, nullable: source.schema.nullable || side === 'right' };
      const { values, validity } = allocate(columnSchema);
      for (let world = 0; world < (schema.world?.keys.length ?? 0); world++) {
        rowSources.forEach((row, index) => {
          const position = row[side];
          if (position === undefined) return;
          const from = columnOffset(source, world, position), to = world * rowSources.length + index;
          values[to] = source.values[from]; validity[to] = source.validity[from];
        });
      }
      worldColumns.set(output, { schema: columnSchema, values, validity, ownership: 'produced' });
    }
    return { kind: 'table', table, ...(worldColumns.size && { worldColumns }) };
  },
};
// The dynamic registry is the entry boundary for persisted and extension nodes.
const tableJoin: UnifiedOperator = {
  infer: (node, inputs) => isJoinRuntimeNode(node) ? joinOperator.infer(node, inputs) : undefined,
  validate: (node, inputs) => isJoinRuntimeNode(node) ? joinOperator.validate(node, inputs) : [error(node, 'invalid-table-join', 'Join requires two tables and match rules.')],
  execute(node, inputs, schema, prepared, cache, allocate) {
    if (!isJoinRuntimeNode(node)) throw new Error('Join requires two tables and match rules.');
    return joinOperator.execute(node, inputs, schema, prepared, cache, allocate);
  },
};
const tableConcat: UnifiedOperator = {
  infer(node, inputs) {
    const a = getTable(inputs[0]), b = getTable(inputs[1]), command = node.params?.command;
    if (!a || !b || command?.kind !== 'concat') return;
    const columns = concatColumns(a, b, command).columns;
    const world = columns.some(column => column.worldVarying) ? a.world ?? b.world : undefined;
    if (command.mode === 'columns') return { ...a, columns, world };
    return { ...a, columns, world, keyColumn: undefined, optionalKeyColumn: appendKeyCandidate(a),
      dynamicRows: true, rowSetKind: 'joined' };
  },
  validate(node, inputs) {
    try {
      const a = getTable(inputs[0]), b = getTable(inputs[1]), command = node.params?.command;
      if (node.inputs.length !== 2 || !a || !b || command?.kind !== 'concat') throw new Error('Concat requires two table inputs.');
      const columns = concatColumns(a, b, command).columns;
      if (a.world && b.world && (a.world.id !== b.world.id || a.world.keys.length !== b.world.keys.length || a.world.keys.some((key, i) => key !== b.world!.keys[i]))) throw new Error('Concat inputs must use the same world identities.');
      if (command.mode === 'columns' && !a.dynamicRows && !b.dynamicRows && a.rows.length !== b.rows.length) throw new Error(`Input A has ${a.rows.length} rows; Input B has ${b.rows.length} rows. Side-by-side concat requires equal row counts.`);
      if (!a.dynamicRows && !b.dynamicRows) checkTableSize(command.mode === 'append' ? a.rows.length + b.rows.length : a.rows.length, columns.length);
      return [];
    } catch (cause) { return [error(node, 'invalid-table-concat', cause instanceof Error ? cause.message : 'Invalid concat.')]; }
  },
  execute(node, inputs, schema, _prepared, cache, allocate = allocateColumnBuffers) {
    const [a, b] = inputs, command = node.params?.command;
    if (a?.kind !== 'table' || b?.kind !== 'table' || command?.kind !== 'concat' || schema.kind !== 'table') throw new Error('Concat requires two table inputs.');
    const { table, entity, mapping, appended } = tableWork(cache, node, [a.table, b.table], () => {
      const table = concatTables(a.table, b.table, command).table;
      return { table, entity: { id: table.id, keys: table.rows.map(row => row.key) },
        mapping: new Map(command.mappings.map(item => [item.left, item.right])),
        appended: new Map(command.columns.map(item => [item.output, item.source])) };
    });
    const worldColumns = new Map<ColumnId, ColumnView>();
    for (const column of table.columns) {
      if (!column.worldVarying) continue;
      const left = a.worldColumns?.get(column.id);
      const rightId = appended.get(column.id) ?? mapping.get(column.id);
      const right = rightId ? b.worldColumns?.get(rightId) : undefined;
      if (command.mode === 'columns') {
        const source = left ?? right;
        if (!source) throw new Error('Missing generated concat input.');
        worldColumns.set(column.id, { ...source, schema: { ...source.schema, entity }, ownership: 'inherited' });
        continue;
      }
      const reference = left ?? right;
      if (!reference || !schema.world) throw new Error('Missing generated concat input.');
      const columnSchema = { ...reference.schema, entity, world: schema.world, nullable: true };
      const { values, validity } = allocate(columnSchema);
      for (let world = 0; world < schema.world.keys.length; world++) {
        for (let i = 0; i < table.rows.length; i++) {
          const isA = i < a.table.rows.length, index = isA ? i : i - a.table.rows.length;
          const source = isA ? left : right;
          const sourceId = isA ? (appended.has(column.id) ? undefined : column.id) : rightId;
          const offset = world * table.rows.length + i;
          if (source) {
            const from = columnOffset(source, world, index);
            values[offset] = source.values[from];
            validity[offset] = source.validity[from];
          } else if (sourceId !== undefined) {
            const cell = visibleCell(isA ? a.table.rows[index] : b.table.rows[index], sourceId);
            if (cell == null) continue;
            if (typeof cell !== 'number' || !Number.isFinite(cell)) throw new Error(`“${column.label}” needs a finite numeric value at row ${i + 1}.`);
            values[offset] = cell;
            validity[offset] = 1;
          }
        }
      }
      worldColumns.set(column.id, { schema: columnSchema, values, validity, ownership: 'produced' });
    }
    return { kind: 'table', table, ...(worldColumns.size && { worldColumns }) };
  },
};
const projection: UnifiedOperator = {
  infer(node, inputs) {
    const table = getTable(inputs[0]), column = table?.columns.find(c => c.id === node.params?.column);
    if (!table || !column || (column.type !== 'money' && column.type !== 'ratio')) return;
    return { kind: 'column', column: { type: 'number', storage: 'float64', unit: column.type === 'money' ? column.currency : 'ratio', nullable: !column.worldVarying || !!column.worldNullable, entity: { id: table.tableId, keys: table.rows }, ...(column.worldVarying && { world: table.world }) } };
  },
  validate(node, inputs) { return node.inputs.length === 1 && projection.infer(node, inputs) ? [] : [error(node, 'invalid-projection', 'Select a numeric column from one table input.')]; },
  execute(node, inputs, schema, _prepared, _cache, allocate = allocateColumnBuffers) {
    const input = inputs[0]; if (input?.kind !== 'table' || schema.kind !== 'column') throw new Error('Expected a table and numeric output.');
    if (schema.column.world) {
      const generated = input.worldColumns?.get(node.params!.column!);
      if (!generated) throw new Error('Generated column buffer is unavailable.');
      return { kind: 'column', column: generated };
    }
    const { values, validity } = allocate(schema.column);
    input.table.rows.forEach((row, i) => { const value = row.cells[node.params!.column!]; if (value == null) return; if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Table contains an invalid numeric value.'); values[i] = value; validity[i] = 1; });
    return { kind: 'column', column: { schema: schema.column, values, validity, ownership: 'produced' } };
  },
};
const generatorDraw: UnifiedOperator = {
  infer(node, inputs) {
    const table = getTable(inputs[0]), config = node.params?.generator;
    if (!table || !config) return;
    return {
      kind: 'column',
      column: { type: 'number', storage: 'float64', unit: 'ratio', nullable: false,
        entity: { id: table.tableId, keys: table.rows }, world: config.worlds },
    };
  },
  validate(node, inputs) {
    const config = node.params?.generator;
    const table = getTable(inputs[0]);
    if (node.inputs.length !== 1 || !table || !config?.resolved) {
      return [error(node, 'invalid-generator-binding', 'A generator needs a resolved asset, a world scope and one source table.')];
    }
    const { seed, worlds } = config;
    if (typeof seed !== 'string' || !seed || !validAxis(worlds)) {
      return [error(node, 'invalid-generator-scope', 'Specify a seed and a world axis with unique nonempty keys.')];
    }
    if (!validAxis({ id: table.tableId, keys: table.rows })) {
      return [error(node, 'invalid-generator-source', 'Generator source rows need unique nonempty identities.')];
    }
    return [];
  },
  execute(node, inputs, schema, _prepared, cache, allocate = allocateColumnBuffers) {
    const input = inputs[0];
    if (input?.kind !== 'table' || schema.kind !== 'column') throw new Error('Expected generator source table and numeric output.');
    const config = node.params!.generator!;
    const draws = config.worlds.keys.length === 0 ? [] : tableWork(cache, node, [input.table], () => {
      if (cache?.tables?.reserveSamplers(input.table.rows.length)) {
        return input.table.rows.map(row => compileGeneratorSource(config.resolved, config.seed, row.key));
      }
    }) ?? input.table.rows.map(row => compileGeneratorSource(config.resolved, config.seed, row.key));
    const { values, validity } = allocate(schema.column);
    let offset = 0;
    for (const world of config.worlds.keys) {
      for (const draw of draws) values[offset++] = draw(world, 0);
    }
    validity.fill(1);
    return { kind: 'column', column: { schema: schema.column, values, validity, ownership: 'produced' } };
  },
};
const constant: UnifiedOperator = {
  infer(node) {
    const config = node.params?.constant;
    if (!config) return;
    return { kind: 'column', column: { type: 'number', storage: 'float64', unit: config.unit, nullable: false } };
  },
  validate(node) {
    const config = node.params?.constant;
    return node.inputs.length === 0 && config && Number.isFinite(config.value) && typeof config.unit === 'string' && config.unit.trim()
      ? [] : [error(node, 'invalid-constant', 'A constant requires a finite value and a unit.')];
  },
  execute(node, _inputs, schema, _prepared, _cache, allocate = allocateColumnBuffers) {
    if (schema.kind !== 'column') throw new Error('Expected a numeric constant schema.');
    const { values, validity } = allocate(schema.column);
    values[0] = node.params!.constant!.value;
    validity[0] = 1;
    return { kind: 'column', column: { schema: schema.column, values, validity, ownership: 'produced' } };
  },
};
const tableView: UnifiedOperator = {
  infer(_node, inputs) { return inputs[0]?.kind === 'table' ? inputs[0] : undefined; },
  validate(node, inputs) {
    return node.inputs.length === 1 && inputs[0]?.kind === 'table'
      ? [] : [error(node, 'invalid-table-view', 'A table view requires one table input.')];
  },
  execute(_node, inputs) {
    const input = inputs[0];
    if (input?.kind !== 'table') throw new Error('Expected a table input.');
    return input;
  },
};
function tableLookupKey(column: Column, value: Cell | undefined): Exclude<Cell, null> {
  const type = column.type === 'money' || column.type === 'ratio' ? 'number'
    : column.type === 'text' ? 'string' : 'boolean';
  if (value == null || typeof value !== type || (typeof value === 'number' && !Number.isFinite(value))) {
    throw new Error('Lookup keys must be present, match their column types, and be finite.');
  }
  return value;
}
const tableLookup: UnifiedOperator = {
  infer(node, inputs) {
    const left = getTable(inputs[0]), right = getTable(inputs[1]), config = node.params?.tableLookup;
    if (!left || !right || !config) return;
    const columns = config.columns.map(mapping => {
      const column = right.columns.find(item => item.id === mapping.source);
      return column ? { ...preserveColumnVisibility(right, column), id: mapping.output, label: mapping.label, calculation: undefined } : undefined;
    });
    if (columns.some(column => !column)) return;
    return { ...left, columns: [...left.columns, ...columns as Column[]] };
  },
  validate(node, inputs) {
    const left = getTable(inputs[0]), right = getTable(inputs[1]), config = node.params?.tableLookup;
    if (node.inputs.length !== 2 || !left || !right || !config || !Array.isArray(config.columns) ||
        !['null', 'error'].includes(config.missing)) {
      return [error(node, 'invalid-table-lookup', 'Lookup requires two tables and a column mapping.')];
    }
    const leftKey = left.columns.find(column => column.id === config.leftKey);
    const rightKey = right.columns.find(column => column.id === config.rightKey);
    if (!leftKey || !rightKey || leftKey.type !== rightKey.type ||
        (leftKey.type === 'money' && rightKey.type === 'money' && leftKey.currency !== rightKey.currency) ||
        !config.columns.length || config.columns.some(mapping => !mapping ||
          typeof mapping.output !== 'string' || !mapping.output.trim() || typeof mapping.label !== 'string' || !mapping.label.trim() ||
          left.columns.some(column => column.id === mapping.output) ||
          !right.columns.some(column => column.id === mapping.source)) ||
        new Set(config.columns.map(mapping => mapping.output)).size !== config.columns.length) {
      return [error(node, 'invalid-table-lookup', 'Lookup keys must have compatible types and mapped output columns need unique IDs.')];
    }
    return [];
  },
  execute(node, inputs, schema) {
    const left = inputs[0], right = inputs[1], config = node.params!.tableLookup!;
    if (left?.kind !== 'table' || right?.kind !== 'table' || schema.kind !== 'table') throw new Error('Expected lookup tables.');
    const leftKey = left.table.columns.find(column => column.id === config.leftKey)!;
    const rightKey = right.table.columns.find(column => column.id === config.rightKey)!;
    const index = new Map<Exclude<Cell, null>, InputTable['rows'][number]>();
    for (const row of right.table.rows) {
      const key = tableLookupKey(rightKey, row.cells[rightKey.id]);
      if (index.has(key)) throw new Error('Lookup table contains duplicate keys.');
      index.set(key, row);
    }
    const rows = left.table.rows.map(row => {
      const match = index.get(tableLookupKey(leftKey, row.cells[leftKey.id]));
      if (!match && config.missing === 'error') throw new Error('Lookup key has no match.');
      const cells = { ...row.cells };
      for (const mapping of config.columns) cells[mapping.output] = match?.cells[mapping.source] ?? null;
      const generatedCells = [...row.generatedCells ?? [], ...config.columns
        .filter(mapping => match?.generatedCells?.includes(mapping.source)).map(mapping => mapping.output)];
      return { ...row, cells, ...(generatedCells.length && { generatedCells }) };
    });
    return { kind: 'table', table: { ...left.table, columns: schema.columns, rows } };
  },
};
const publication: UnifiedOperator = {
  infer(_node, inputs) { return inputs[0]?.kind === 'column' ? inputs[0] : undefined; },
  validate(node, inputs) {
    return node.inputs.length === 1 && inputs[0]?.kind === 'column'
      ? [] : [error(node, 'invalid-publication', 'Publication requires one numeric column.')];
  },
  execute(_node, inputs) {
    const input = inputs[0];
    if (input?.kind !== 'column') throw new Error('Publication requires a numeric column.');
    return { kind: 'column', column: { ...input.column, ownership: 'inherited' } };
  },
};
const lookup: UnifiedOperator = {
  infer(node, inputs) {
    const input = inputs[0], lookup = node.params?.lookup;
    if (input?.kind !== 'column' || !input.column.entity || !lookup || !validAxis(lookup.target)) return;
    return { kind: 'column', column: { ...input.column, entity: lookup.target, nullable: true } };
  },
  validate(node, inputs) {
    const input = inputs[0], lookup = node.params?.lookup;
    if (node.inputs.length !== 1 || input?.kind !== 'column' || !input.column.entity || !lookup ||
        !validAxis(lookup.target) || !Array.isArray(lookup.keys) || !['null', 'error'].includes(lookup.missing)) {
      return [error(node, 'invalid-lookup', 'Lookup needs a source entity column and a valid target axis.')];
    }
    const sources = new Set(input.column.entity.keys), targets = new Set(lookup.target.keys), mapped = new Set<string>();
    for (const pair of lookup.keys) {
      if (!pair || typeof pair.source !== 'string' || typeof pair.target !== 'string' ||
          !sources.has(pair.source) || !targets.has(pair.target) || mapped.has(pair.target)) {
        return [error(node, 'invalid-lookup', 'Lookup keys must exist and each target can have only one match.')];
      }
      mapped.add(pair.target);
    }
    if (lookup.missing === 'error' && lookup.target.keys.some(key => !mapped.has(key))) {
      return [error(node, 'missing-lookup', 'Every target must have a lookup match.')];
    }
    return [];
  },
  execute(node, inputs, schema, _prepared, _cache, allocate = allocateColumnBuffers) {
    const input = inputs[0];
    if (input?.kind !== 'column' || schema.kind !== 'column') throw new Error('Expected a lookup column.');
    const lookup = node.params!.lookup!, source = input.column, sourceAxis = source.schema.entity!;
    const sources = new Map(sourceAxis.keys.map((key, index) => [key, index]));
    const targets = new Map(lookup.target.keys.map((key, index) => [key, index]));
    const indices = lookup.keys.map(pair => ({ source: sources.get(pair.source)!, target: targets.get(pair.target)! }));
    const { values, validity } = allocate(schema.column);
    const worlds = schema.column.world?.keys.length ?? 1;
    for (let world = 0; world < worlds; world++) {
      for (const pair of indices) {
        const from = columnOffset(source, world, pair.source);
        const to = world * lookup.target.keys.length + pair.target;
        if (!source.validity[from]) continue;
        values[to] = source.values[from];
        validity[to] = 1;
      }
    }
    return { kind: 'column', column: { schema: schema.column, values, validity, ownership: 'produced' } };
  },
};
const allocation: UnifiedOperator = {
  infer(node, inputs) {
    const input = inputs[0], relationship = node.params?.relationship;
    if (input?.kind !== 'column' || !input.column.entity || !relationship || !validAxis(relationship.target)) return;
    return { kind: 'column', column: { ...input.column, entity: relationship.target, nullable: true } };
  },
  validate(node, inputs) {
    const input = inputs[0], relationship = node.params?.relationship;
    if (node.inputs.length !== 1 || input?.kind !== 'column' || !input.column.entity || !relationship ||
        !validAxis(relationship.target) || !Array.isArray(relationship.links) ||
        !['null', 'error'].includes(relationship.missing)) {
      return [error(node, 'invalid-relationship', 'Allocation requires an entity column and a valid target relationship.')];
    }
    const sourceKeys = new Set(input.column.entity.keys), targetKeys = new Set(relationship.target.keys);
    const pairs = new Set<string>(), totals = new Map<string, number>();
    for (const link of relationship.links) {
      if (!link || typeof link.source !== 'string' || typeof link.target !== 'string') {
        return [error(node, 'invalid-relationship', 'Relationship source and target keys must be strings.')];
      }
      const pair = JSON.stringify([link.source, link.target]);
      if (!sourceKeys.has(link.source) || !targetKeys.has(link.target) || pairs.has(pair) ||
          !Number.isFinite(link.weight) || link.weight < 0) {
        return [error(node, 'invalid-relationship', 'Relationship keys must exist, pairs must be unique, and weights must be finite and nonnegative.')];
      }
      if (node.operator === 'group.sum' && (link.weight !== 1 || totals.has(link.source))) {
        return [error(node, 'invalid-group', 'Each source must map to exactly one group with weight one.')];
      }
      pairs.add(pair);
      totals.set(link.source, (totals.get(link.source) ?? 0) + link.weight);
    }
    if ([...totals.values()].some(total => Math.abs(total - 1) > 1e-12)) {
      return [error(node, 'invalid-weights', 'Weights for each linked source must sum to one.')];
    }
    if (relationship.missing === 'error' && input.column.entity.keys.some(key => !totals.has(key))) {
      return [error(node, 'missing-relationship', 'Every source must have an allocation relationship.')];
    }
    return [];
  },
  execute(node, inputs, schema, _prepared, cache, allocate = allocateColumnBuffers) {
    const input = inputs[0];
    if (input?.kind !== 'column' || schema.kind !== 'column') throw new Error('Expected an allocation column.');
    const relationship = node.params!.relationship!;
    const sourceAxis = input.column.schema.entity!;
    const cacheKey = JSON.stringify([node.id, sourceAxis, relationship]);
    let links = cache?.relationships.get(cacheKey);
    if (!links) {
      const sourceIndex = new Map(sourceAxis.keys.map((key, index) => [key, index]));
      const targetIndex = new Map(relationship.target.keys.map((key, index) => [key, index]));
      links = relationship.links.map(link => ({
        source: sourceIndex.get(link.source)!, target: targetIndex.get(link.target)!, weight: link.weight,
      }));
      if (cache && cache.relationships.size < 64) cache.relationships.set(cacheKey, links);
    }
    const { values, validity } = allocate(schema.column);
    const targetWidth = relationship.target.keys.length;
    const worlds = schema.column.world?.keys.length ?? 1;
    for (let world = 0; world < worlds; world++) {
      for (const link of links) {
        if (link.weight === 0) continue;
        const source = columnOffset(input.column, world, link.source), target = world * targetWidth + link.target;
        if (!input.column.validity[source]) { validity[target] = 2; continue; }
        const value = values[target] + input.column.values[source] * link.weight;
        if (!Number.isFinite(value)) throw new Error('Allocation produced a non-finite value.');
        values[target] = value;
        if (validity[target] !== 2) validity[target] = 1;
      }
    }
    // During reduction 2 means an invalid contribution permanently invalidated this cell.
    for (let index = 0; index < validity.length; index++) if (validity[index] === 2) validity[index] = 0;
    return { kind: 'column', column: { schema: schema.column, values, validity, ownership: 'produced' } };
  },
};
const tableAllocation: UnifiedOperator = {
  infer(node, inputs) {
    const column = inputs[0], table = getTable(inputs[1]), config = node.params?.tableRelationship;
    if (column?.kind !== 'column' || !column.column.entity || !table || !config || !validAxis(config.target)) return;
    return { kind: 'column', column: { ...column.column, entity: config.target, nullable: true } };
  },
  validate(node, inputs) {
    const input = inputs[0], table = getTable(inputs[1]), config = node.params?.tableRelationship;
    if (node.inputs.length !== 2 || input?.kind !== 'column' || !input.column.entity || !table || !config ||
        !validAxis(config.target) || !['null', 'error'].includes(config.missing) ||
        table.columns.find(column => column.id === config.sourceKey)?.type !== 'text' ||
        table.columns.find(column => column.id === config.targetKey)?.type !== 'text' ||
        (node.operator === 'allocate.table' && (!config.weight || table.columns.find(column => column.id === config.weight)?.type !== 'ratio'))) {
      return [error(node, 'invalid-relationship-table', 'Provide a numeric entity column and a relationship table with text keys and ratio weights.')];
    }
    return [];
  },
  execute(node, inputs, schema, _prepared, cache, allocate = allocateColumnBuffers) {
    const input = inputs[0], table = inputs[1], config = node.params!.tableRelationship!;
    if (input?.kind !== 'column' || table?.kind !== 'table') throw new Error('Expected a column and relationship table.');
    const links = table.table.rows.map(row => {
      const source = row.cells[config.sourceKey], target = row.cells[config.targetKey];
      const weight = node.operator === 'group.sum.table' ? 1 : row.cells[config.weight!];
      if (typeof source !== 'string' || typeof target !== 'string' || typeof weight !== 'number') {
        throw new Error('Relationship keys and weights must be present and correctly typed.');
      }
      return { source, target, weight };
    });
    const derived: UnifiedNode = { ...node, operator: node.operator === 'group.sum.table' ? 'group.sum' : 'allocate',
      inputs: [node.inputs[0]], params: { relationship: { target: config.target, missing: config.missing, links } } };
    const failures = allocation.validate(derived, [{ kind: 'column', column: input.column.schema }]);
    if (failures.length) throw new Error(failures.map(failure => failure.message).join(' '));
    return allocation.execute(derived, [input], schema, undefined, cache, allocate);
  },
};
function numericAdapter(name: string): UnifiedOperator {
  const operator = numericOperators.get(name)!;
  const numericNode = (node: UnifiedNode): DagNode => ({ id: node.id, operator: name, inputs: node.inputs, params: { source: node.params?.source, schema: node.params?.schema } });
  const schemas = (inputs: readonly UnifiedSchema[]) => inputs.map(input => input.kind === 'column' ? input.column : undefined);
  return {
    infer(node, inputs) { const schema = operator.infer(numericNode(node), schemas(inputs), inputs.map(() => undefined)).schema; return schema ? { kind: 'column', column: schema } : undefined; },
    validate(node, inputs) { return operator.validate(numericNode(node), schemas(inputs)); },
    prepare: operator.prepare && ((node, schema, sources) => {
      if (schema.kind !== 'column') throw new Error('Expected a numeric schema.');
      const numericSources = new Map<string, ColumnView>();
      for (const [key, value] of sources) if (value.kind === 'column') numericSources.set(key, value.column);
      return { kind: 'column', column: operator.prepare!(numericNode(node), schema.column, numericSources) };
    }),
    execute(node, inputs, schema, prepared, _cache, allocate = allocateColumnBuffers) {
      if (schema.kind !== 'column') throw new Error('Expected a numeric schema.');
      const columns = inputs.map(value => {
        if (value.kind !== 'column') throw new Error('Expected a numeric input.');
        return value.column;
      });
      const column = operator.execute(numericNode(node), columns, schema.column, {
        prepared: prepared?.kind === 'column' ? prepared.column : undefined,
        allocate,
      });
      return { kind: 'column', column };
    },
  };
}
export const unifiedOperators: ReadonlyMap<string, UnifiedOperator> = new Map([
  ...[...numericOperators.keys()].map(name => [name, numericAdapter(name)] as const),
  ['constant', constant], ['table.source', tableSource], ['table.column', projection], ['generator.draw', generatorDraw], ['allocate', allocation], ['group.sum', allocation], ['allocate.table', tableAllocation], ['group.sum.table', tableAllocation], ['lookup', lookup], ['table.lookup', tableLookup], ['table.view', tableView], ['publish', publication], ['consume', publication],
  ['table.join', tableJoin], ['table.concat', tableConcat], ['table.generate-column', generateColumn],
  ...(['range', 'resize', 'edit-cells', 'add-row', 'remove-row', 'select', 'filter', 'sort-rows', 'group-by', 'add-column', 'calculate-column', 'rename-column', 'remove-column', 'change-type'] as const).map(kind => [`table.${kind}`, tableCommand] as const),
]);
export function planUnified(nodes: readonly UnifiedNode[], registry: ReadonlyMap<string, UnifiedOperator> = unifiedOperators): UnifiedPlan {
  const diagnostics: CoreDiagnostic[] = [], byId = new Map<NodeId, UnifiedNode>(), ordered: UnifiedNode[] = [];
  for (const node of nodes) { if (byId.has(node.id)) diagnostics.push(error(node, 'duplicate-node', 'Node IDs must be unique.')); else byId.set(node.id, node); }
  const active = new Set<NodeId>(), visited = new Set<NodeId>();
  function visit(node: UnifiedNode) {
    if (active.has(node.id)) { diagnostics.push(error(node, 'cycle', 'The graph contains a dependency cycle.')); return; }
    if (visited.has(node.id)) return;
    active.add(node.id);
    for (const id of node.inputs) { const input = byId.get(id); if (input) visit(input); else diagnostics.push(error(node, 'missing-node', `Missing input node ${id}.`)); }
    active.delete(node.id); visited.add(node.id); ordered.push(node);
  }
  for (const node of byId.values()) visit(node);
  const schemas = new Map<NodeId, UnifiedSchema>(), resolved = new Map<string, UnifiedOperator>();
  for (const node of ordered) {
    const op = registry.get(node.operator); if (!op) { diagnostics.push(error(node, 'unknown-operator', `Unknown operator ${node.operator}.`)); continue; }
    resolved.set(node.operator, op);
    const inputs = node.inputs.map(id => schemas.get(id)).filter((s): s is UnifiedSchema => s !== undefined);
    if (inputs.length !== node.inputs.length) { diagnostics.push(error(node, 'unresolved-input', 'An input schema is unresolved.')); continue; }
    if (inputs.some(input => input.kind === 'table' && input.world) &&
        op !== tableCommand && op !== tableJoin && op !== tableConcat && op !== generateColumn && op !== tableView && op !== projection && op !== generatorDraw) {
      diagnostics.push(error(node, 'unsupported-world-table', 'This operator cannot consume a table with world-varying columns.'));
      continue;
    }
    const failures = op.validate(node, inputs); diagnostics.push(...failures);
    if (failures.some(d => d.severity === 'error')) continue;
    const schema = op.infer(node, inputs); if (schema) schemas.set(node.id, schema); else diagnostics.push(error(node, 'unresolved-schema', 'Output schema is unresolved.'));
  }
  return { nodes: ordered, schemas, diagnostics, registry: resolved };
}
type ExecutionLimits = { readonly columnBytes: number; readonly tableRows: number };
type OutputObserver = (node: NodeId, value: UnifiedValue, invariant: boolean) => void;
interface BatchState {
  readonly buffers: BatchBuffers;
  readonly consumers: ReadonlyMap<NodeId, number>;
  readonly varying: ReadonlySet<NodeId>;
  readonly shared: ReadonlySet<NodeId>;
  readonly invariant: Map<NodeId, UnifiedValue>;
  readonly dynamic: Set<NodeId>;
  readonly inferred: Map<NodeId, { inputs: readonly (InputTable | ColumnSchema)[]; schema: UnifiedSchema }>;
  first: boolean;
}

export function createUnifiedBatchResources(limits: ExecutionLimits) {
  const cache: ExecutionCache = { relationships: new Map(), tables: new TableBatchCache() };
  return { buffers: new BatchBuffers(limits.columnBytes), cache };
}

/** A plan and its sources belong to one run. Only the shared world axis changes between batches. */
export function createUnifiedBatchExecutor(plan: UnifiedPlan, sources: ReadonlyMap<string, UnifiedValue>, limits: ExecutionLimits,
  resources = createUnifiedBatchResources(limits)) {
  const varying = new Set<NodeId>();
  const shared = new Set<NodeId>();
  const consumers = new Map<NodeId, number>();
  for (const node of plan.nodes) {
    const schema = plan.schemas.get(node.id);
    const world = schema?.kind === 'column' ? schema.column.world : schema?.world;
    if (world || node.inputs.some(id => varying.has(id))) {
      varying.add(node.id);
      for (const id of node.inputs) if (!varying.has(id)) shared.add(id);
    }
    for (const id of node.inputs) consumers.set(id, (consumers.get(id) ?? 0) + 1);
  }
  const batch: BatchState = {
    first: true, buffers: resources.buffers, consumers, varying, shared,
    invariant: new Map(), dynamic: new Set(), inferred: new Map(),
  };
  return {
    clearIdle: () => batch.buffers.clearIdle(),
    execute(observe?: OutputObserver) {
      const { diagnostics } = runUnified(plan, sources, limits, resources.cache, batch, observe);
      batch.first = false;
      return { diagnostics, peakBytes: batch.buffers.peakBytes };
    },
  };
}

export function executeUnified(plan: UnifiedPlan, sources: ReadonlyMap<string, UnifiedValue>, limits?: ExecutionLimits, cache?: ExecutionCache) {
  return runUnified(plan, sources, limits, cache);
}

function runUnified(plan: UnifiedPlan, sources: ReadonlyMap<string, UnifiedValue>, limits?: ExecutionLimits, cache?: ExecutionCache,
  batch?: BatchState, observe?: OutputObserver): { outputs: ReadonlyMap<NodeId, UnifiedValue>; diagnostics: readonly CoreDiagnostic[]; cause?: unknown } {
  if (plan.diagnostics.some(d => d.severity === 'error')) return { outputs: new Map(), diagnostics: plan.diagnostics };
  const outputs = new Map<NodeId, UnifiedValue>();
  const prepared = new Map<NodeId, UnifiedValue>();
  const dynamic = batch?.dynamic ?? new Set<NodeId>();
  const remaining = batch && new Map(batch.consumers);
  const warnings: CoreDiagnostic[] = [];
  let columnBytes = 0;
  function reserveBytes(bytes: number) {
    if (!limits) return;
    columnBytes += bytes;
    if (columnBytes > limits.columnBytes) throw new Error('Batch exceeds the column buffer budget. Reduce batch size.');
  }
  function reserve(schema: ColumnSchema) {
    const length = (schema.entity?.keys.length ?? 1) * (schema.world?.keys.length ?? 1);
    reserveBytes(length * (Float64Array.BYTES_PER_ELEMENT + Uint8Array.BYTES_PER_ELEMENT));
  }
  const allocate: typeof allocateColumnBuffers = schema => {
    reserve(schema);
    return allocateColumnBuffers(schema);
  };
  const allocateRowIndices = (length: number) => {
    reserveBytes(length * Uint32Array.BYTES_PER_ELEMENT);
    return new Uint32Array(length);
  };
  const allocateBatchColumn: typeof allocateColumnBuffers = schema => batch!.buffers.allocate(schema);
  const allocateBatchIndices = (length: number) => batch!.buffers.rowIndices(length);
  const release = (id: NodeId) => {
    const output = outputs.get(id);
    if (output && !batch!.invariant.has(id)) batch!.buffers.release(outputColumns(output));
    outputs.delete(id);
  };
  let current: UnifiedNode | undefined;
  try {
    for (const node of plan.nodes) {
      current = node;
      if (batch && !batch.first && !batch.varying.has(node.id)) continue;
      const op = plan.registry.get(node.operator)!;
      if (op.prepare) prepared.set(node.id, op.prepare(node, plan.schemas.get(node.id)!, sources));
    }
    for (const node of plan.nodes) {
      current = node;
      const invariant = !!batch && !batch.varying.has(node.id);
      if (invariant && !batch.first) {
        const output = batch.invariant.get(node.id);
        if (output) outputs.set(node.id, output);
        continue;
      }
      const operator = plan.registry.get(node.operator)!;
      const inputValues = node.inputs.map(id => outputs.get(id)!);
      let expected = plan.schemas.get(node.id);
      if (node.inputs.some(id => dynamic.has(id))) {
        const shapeInputs = batch && inputValues.map(input => input.kind === 'table' ? input.table : input.column.schema);
        const inferred = batch?.inferred.get(node.id);
        if (inferred && shapeInputs?.every((input, index) => input === inferred.inputs[index])) {
          expected = inferred.schema;
        } else {
          const inputSchemas = inputValues.map(input => runtimeSchema(input, cache?.tables));
          const runtimeErrors = operator.validate(node, inputSchemas).filter(item => item.severity === 'error');
          if (runtimeErrors.length) throw new Error(runtimeErrors.map(item => item.message).join(' '));
          expected = operator.infer(node, inputSchemas);
          if (expected && shapeInputs) batch?.inferred.set(node.id, { inputs: shapeInputs, schema: expected });
        }
        dynamic.add(node.id);
      }
      if (!expected) throw new Error('Runtime output schema is unresolved.');
      if (expected.kind === 'table' && expected.dynamicRows) dynamic.add(node.id);
      if (!batch && expected.kind === 'column' && !(operator === projection && expected.column.world)) reserve(expected.column);
      if (limits && operator === generateColumn && expected.kind === 'table' && expected.rows.length > limits.tableRows) {
        throw new Error(`Simulation tables are limited to ${limits.tableRows} rows.`);
      }
      if (limits && operator === tableConcat) {
        const [a, b] = inputValues, command = node.params?.command;
        if (a.kind === 'table' && b.kind === 'table' && command?.kind === 'concat' &&
            (command.mode === 'append' ? a.table.rows.length + b.table.rows.length : a.table.rows.length) > limits.tableRows) {
          throw new Error(`Simulation tables are limited to ${limits.tableRows} rows.`);
        }
      }
      const allocateValues = batch ? allocateBatchColumn : expected.kind === 'column' ? allocateColumnBuffers : allocate;
      const result = operator.execute(node, inputValues, expected, prepared.get(node.id), cache, allocateValues,
        batch ? allocateBatchIndices : allocateRowIndices);
      prepared.delete(node.id);
      if (limits && result.kind === 'table' && result.table.rows.length > limits.tableRows) {
        throw new Error(`Simulation tables are limited to ${limits.tableRows} rows.`);
      }
      const command = node.params?.command;
      if (result.kind === 'table' && (command?.kind === 'calculate-column' || command?.kind === 'range' || command?.kind === 'edit-cells' || command?.kind === 'add-row')) {
        const diagnostics = divisionWarnings(result.table, command.kind === 'calculate-column' ? command.id : undefined);
        warnings.push(...diagnostics.map(diagnostic => ({ ...diagnostic, node: node.id })));
      }
      const actual = runtimeSchema(result, cache?.tables);
      if (!sameSchema(expected, actual)) throw new Error('Output schema differs from inference.');
      outputs.set(node.id, result);
      if (batch && remaining) {
        batch.buffers.retain(outputColumns(result));
        if (invariant && batch.shared.has(node.id)) batch.invariant.set(node.id, result);
        observe?.(node.id, result, invariant);
        for (const id of node.inputs) {
          const uses = remaining.get(id)! - 1;
          if (uses) remaining.set(id, uses);
          else release(id);
        }
        if (!remaining.has(node.id)) release(node.id);
      }
    }
    return { outputs, diagnostics: [...plan.diagnostics, ...warnings] };
  } catch (cause) { return { outputs: new Map(), diagnostics: [...plan.diagnostics, error(current!, 'execution-failed', cause instanceof Error ? cause.message : 'Execution failed.')], cause }; }
}

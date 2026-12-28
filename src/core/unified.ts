import { compileGeneratorSource, type ResolvedGenerator } from '../model/generator.ts';
import type { Column, ColumnId, InputTable, NodeId, RowKey, TableId } from '../model/project.ts';
import { applyTableCommand, describeTableCommand, divisionWarnings, sameColumn, type TableCommand } from '../model/table.ts';
import { allocateColumnBuffers, sameColumnSchema, operators as numericOperators, validAxis, type Axis, type ColumnSchema, type ColumnView, type CoreDiagnostic, type DagNode } from './columnar.ts';

export interface TableSchema { readonly kind: 'table'; readonly tableId: TableId; readonly columns: readonly Column[]; readonly keyColumn: ColumnId; readonly rows: readonly RowKey[]; readonly grain?: 'group'; readonly dynamicRows?: boolean; readonly rowSetKind?: 'subset' | 'grouped' }
export type UnifiedSchema = { readonly kind: 'column'; readonly column: ColumnSchema } | TableSchema;
export type UnifiedValue = { readonly kind: 'column'; readonly column: ColumnView } | { readonly kind: 'table'; readonly table: InputTable };
export interface GeneratorScope { readonly seed: string; readonly worlds: Axis }
interface GeneratorInput extends GeneratorScope { readonly resolved: ResolvedGenerator }
export interface UnifiedNode { readonly id: NodeId; readonly operator: string; readonly inputs: readonly NodeId[]; readonly params?: { readonly source?: string; readonly schema?: ColumnSchema; readonly tableSchema?: TableSchema; readonly command?: TableCommand; readonly column?: ColumnId; readonly generator?: GeneratorInput } }
interface UnifiedOperator {
  infer(node: UnifiedNode, inputs: readonly UnifiedSchema[]): UnifiedSchema | undefined;
  validate(node: UnifiedNode, inputs: readonly UnifiedSchema[]): readonly CoreDiagnostic[];
  prepare?(node: UnifiedNode, schema: UnifiedSchema, sources: ReadonlyMap<string, UnifiedValue>): UnifiedValue;
  execute(node: UnifiedNode, inputs: readonly UnifiedValue[], schema: UnifiedSchema, prepared?: UnifiedValue): UnifiedValue;
}
export interface UnifiedPlan { readonly nodes: readonly UnifiedNode[]; readonly schemas: ReadonlyMap<NodeId, UnifiedSchema>; readonly diagnostics: readonly CoreDiagnostic[]; readonly registry: ReadonlyMap<string, UnifiedOperator> }
const error = (node: UnifiedNode, code: string, message: string): CoreDiagnostic => ({ severity: 'error', code, message, node: node.id });
export const schemaForTable = (table: InputTable): TableSchema => ({ kind: 'table', tableId: table.id, columns: table.columns, keyColumn: table.keyColumn, rows: table.rows.map(row => row.key), grain: table.grain });
function sameSchema(a: UnifiedSchema, b: UnifiedSchema): boolean {
  if (a.kind === 'column' && b.kind === 'column') return sameColumnSchema(a.column, b.column);
  if (a.kind !== 'table' || b.kind !== 'table' || a.tableId !== b.tableId || a.grain !== b.grain || a.keyColumn !== b.keyColumn ||
      a.columns.length !== b.columns.length || !a.columns.every((column, index) => sameColumn(column, b.columns[index]))) return false;
  if (a.dynamicRows) {
    if (a.rowSetKind === 'grouped') return new Set(b.rows).size === b.rows.length;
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
    const value = sources.get(node.params!.source!);
    if (!value || value.kind !== 'table' || !sameSchema(schema, schemaForTable(value.table))) throw new Error('Table source does not match its schema.');
    return value;
  },
  execute(_node, _inputs, _schema, prepared) {
    if (!prepared) throw new Error('Table source has not been prepared.');
    return prepared;
  },
};
const tableCommand: UnifiedOperator = {
  infer(node, inputs) { const input = getTable(inputs[0]), command = node.params?.command; return input && command ? describeTableCommand(input, command) : undefined; },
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
  execute(node, inputs) {
    const input = inputs[0]; if (input?.kind !== 'table') throw new Error('Expected a table input.');
    return { kind: 'table', table: applyTableCommand(input.table, node.params!.command!) };
  },
};
const projection: UnifiedOperator = {
  infer(node, inputs) {
    const table = getTable(inputs[0]), column = table?.columns.find(c => c.id === node.params?.column);
    if (!table || !column || (column.type !== 'money' && column.type !== 'ratio')) return;
    return { kind: 'column', column: { type: 'number', storage: 'float64', unit: column.type === 'money' ? column.currency : 'ratio', nullable: true, entity: { id: table.tableId, keys: table.rows } } };
  },
  validate(node, inputs) { return node.inputs.length === 1 && projection.infer(node, inputs) ? [] : [error(node, 'invalid-projection', 'Select a numeric column from one table input.')]; },
  execute(node, inputs, schema) {
    const input = inputs[0]; if (input?.kind !== 'table' || schema.kind !== 'column') throw new Error('Expected a table and numeric output.');
    const values = new Float64Array(input.table.rows.length), validity = new Uint8Array(values.length);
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
  execute(node, inputs, schema) {
    const input = inputs[0];
    if (input?.kind !== 'table' || schema.kind !== 'column') throw new Error('Expected generator source table and numeric output.');
    const config = node.params!.generator!;
    const draws = input.table.rows.map(row => compileGeneratorSource(config.resolved, config.seed, row.key));
    const { values, validity } = allocateColumnBuffers(schema.column);
    let offset = 0;
    for (const world of config.worlds.keys) {
      for (const draw of draws) values[offset++] = draw(world, 0);
    }
    validity.fill(1);
    return { kind: 'column', column: { schema: schema.column, values, validity, ownership: 'produced' } };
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
    execute(node, inputs, schema, prepared) {
      if (schema.kind !== 'column') throw new Error('Expected a numeric schema.');
      const columns = inputs.map(value => {
        if (value.kind !== 'column') throw new Error('Expected a numeric input.');
        return value.column;
      });
      const column = operator.execute(numericNode(node), columns, schema.column, {
        prepared: prepared?.kind === 'column' ? prepared.column : undefined,
        allocate: allocateColumnBuffers,
      });
      return { kind: 'column', column };
    },
  };
}
export const unifiedOperators: ReadonlyMap<string, UnifiedOperator> = new Map([
  ...[...numericOperators.keys()].map(name => [name, numericAdapter(name)] as const),
  ['table.source', tableSource], ['table.column', projection], ['generator.draw', generatorDraw],
  ...(['range', 'add-row', 'remove-row', 'select', 'filter', 'group-by', 'add-column', 'calculate-column', 'rename-column', 'remove-column', 'change-type'] as const).map(kind => [`table.${kind}`, tableCommand] as const),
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
    const failures = op.validate(node, inputs); diagnostics.push(...failures);
    if (failures.some(d => d.severity === 'error')) continue;
    const schema = op.infer(node, inputs); if (schema) schemas.set(node.id, schema); else diagnostics.push(error(node, 'unresolved-schema', 'Output schema is unresolved.'));
  }
  return { nodes: ordered, schemas, diagnostics, registry: resolved };
}
export function executeUnified(plan: UnifiedPlan, sources: ReadonlyMap<string, UnifiedValue>, limits?: {
  readonly columnBytes: number; readonly tableRows: number;
}): { outputs: ReadonlyMap<NodeId, UnifiedValue>; diagnostics: readonly CoreDiagnostic[] } {
  if (plan.diagnostics.some(d => d.severity === 'error')) return { outputs: new Map(), diagnostics: plan.diagnostics };
  const outputs = new Map<NodeId, UnifiedValue>();
  const prepared = new Map<NodeId, UnifiedValue>();
  const dynamic = new Set<NodeId>();
  const warnings: CoreDiagnostic[] = [];
  let columnBytes = 0;
  let current: UnifiedNode | undefined;
  try {
    for (const node of plan.nodes) {
      current = node;
      const op = plan.registry.get(node.operator)!;
      if (op.prepare) prepared.set(node.id, op.prepare(node, plan.schemas.get(node.id)!, sources));
    }
    for (const node of plan.nodes) {
      current = node;
      const operator = plan.registry.get(node.operator)!;
      const inputValues = node.inputs.map(id => outputs.get(id)!);
      let expected = plan.schemas.get(node.id);
      if (node.inputs.some(id => dynamic.has(id))) {
        const inputSchemas = inputValues.map(value => value.kind === 'table' ? schemaForTable(value.table) : { kind: 'column' as const, column: value.column.schema });
        const runtimeErrors = operator.validate(node, inputSchemas).filter(item => item.severity === 'error');
        if (runtimeErrors.length) throw new Error(runtimeErrors.map(item => item.message).join(' '));
        expected = operator.infer(node, inputSchemas);
        dynamic.add(node.id);
      }
      if (!expected) throw new Error('Runtime output schema is unresolved.');
      if (expected.kind === 'table' && expected.dynamicRows) dynamic.add(node.id);
      if (limits && expected.kind === 'column') {
        const { entity, world } = expected.column;
        const length = (entity?.keys.length ?? 1) * (world?.keys.length ?? 1);
        columnBytes += length * (Float64Array.BYTES_PER_ELEMENT + Uint8Array.BYTES_PER_ELEMENT);
        if (columnBytes > limits.columnBytes) throw new Error('Batch exceeds the column buffer budget. Reduce batch size.');
      }
      const result = operator.execute(node, inputValues, expected, prepared.get(node.id));
      if (limits && result.kind === 'table' && result.table.rows.length > limits.tableRows) {
        throw new Error(`Simulation tables are limited to ${limits.tableRows} rows.`);
      }
      const command = node.params?.command;
      if (result.kind === 'table' && (command?.kind === 'calculate-column' || command?.kind === 'range' || command?.kind === 'add-row')) {
        const diagnostics = divisionWarnings(result.table, command.kind === 'calculate-column' ? command.id : undefined);
        warnings.push(...diagnostics.map(diagnostic => ({ ...diagnostic, node: node.id })));
      }
      const actual = result.kind === 'table' ? schemaForTable(result.table) : { kind: 'column' as const, column: result.column.schema };
      if (!sameSchema(expected, actual)) throw new Error('Output schema differs from inference.');
      outputs.set(node.id, result);
    }
    return { outputs, diagnostics: [...plan.diagnostics, ...warnings] };
  } catch (cause) { return { outputs: new Map(), diagnostics: [...plan.diagnostics, error(current!, 'execution-failed', cause instanceof Error ? cause.message : 'Execution failed.')] }; }
}

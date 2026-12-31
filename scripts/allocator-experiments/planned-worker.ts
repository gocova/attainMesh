import { readColumnValue, type ColumnSchema } from '../../src/core/columnar.ts';
import { compileDistribution, guaranteesFiniteDraw } from '../../src/core/generators.ts';
import { compileGeneratorSource } from '../../src/model/generator.ts';
import { prepareGeneratedColumn, requireBindingValue, withParameters } from '../../src/model/generated-column.ts';
import { outputColumns, type DynamicUnifiedNode, type UnifiedNode, type UnifiedPlan, type UnifiedValue } from '../../src/core/unified.ts';
import { executeUnified } from '../../src/core/unified.ts';
import { PlannedArena, HybridPlannedArena, RuntimeSlabAllocator, type ArenaStats, type PlannedSlotSpec } from './planned-arena.ts';
import { BatchBuffers } from '../../src/core/batch-buffers.ts';
import type { Cell, Column, ColumnId, InputTable, NodeId } from '../../src/model/project.ts';

type Axis = 'scalar' | 'row' | 'world';
type Getter = (id: NodeId) => number | null;
type Sample = (world: string, index: number) => number;

interface StaticRef {
  readonly kind: 'static';
  readonly axis: Axis;
  readonly scalar?: number | null;
  readonly rowValues?: Float64Array;
  readonly rowValidity?: Uint8Array;
}

interface OperandDef {
  readonly id: NodeId;
  readonly order: number;
  readonly operator: string;
  readonly schema?: ColumnSchema;
  readonly axis: Axis;
  readonly aliasOf?: NodeId;
  scalarValue?: number | null;
  rowValues?: Float64Array;
  rowValidity?: Uint8Array;
  lastUse: number;
  samplers?: Sample[];
  operandIds?: readonly NodeId[];
  operands?: readonly FastOperand[];
  compute?: (rowIndex: number, worldIndex: number, worldKey: string, get: Getter) => number | null;
  fast?: (rowIndex: number, worldIndex: number, worldKey: string, linear: number) => number | null;
  summaryValues?: (number | null)[][];
  denseTargets?: { values: Float64Array; validity: Uint8Array }[];
}

type Operand = OperandDef | StaticRef;
const isDef = (operand: Operand): operand is OperandDef => 'order' in operand;

interface FastOperand {
  readonly kind: 0 | 1 | 2;
  readonly value?: number | null;
  readonly values?: Float64Array;
  readonly validity?: Uint8Array;
  readonly order?: number;
}

interface TableInfo {
  readonly nodeId: NodeId;
  readonly columns: readonly Column[];
  readonly rows: readonly InputTable['rows'][number][];
  readonly baseTable: InputTable;
  readonly generatedOrder: ColumnId[];
  readonly columnSources: Map<ColumnId, NodeId>;
}

const ARITHMETIC = new Set(['add', 'subtract', 'multiply', 'divide', 'max', 'gt', 'gte', 'lt', 'lte', 'eq']);
const ALLOWED_VARYING = new Set([
  'table.generate-column', 'generator.draw', 'table.column', 'constant', 'publish', 'consume',
  'add', 'subtract', 'multiply', 'divide', 'max', 'gt', 'gte', 'lt', 'lte', 'eq', 'select',
]);

export interface PlannedWorkerOptions {
  readonly wanted: ReadonlySet<NodeId>;
  readonly mode?: 'fusion' | 'arena' | 'pool' | 'slabs' | 'hybrid';
  readonly denseOutputs?: ReadonlySet<NodeId>;
  readonly denseWorldKeys?: readonly string[];
  readonly maxTileRows?: number;
}

export interface PlannedWorkerStats {
  readonly mode: string;
  readonly eligible: boolean;
  readonly arena: ArenaStats;
  readonly denseOutputBytes: number;
  readonly summaryBytes: number;
  readonly fallback?: string;
}

function summarizeStaticValue(node: NodeId, value: UnifiedValue) {
  if (value.kind === 'column') {
    const column = value.column;
    const rows = column.schema.entity?.keys.length ?? 1;
    return { node, kind: 'column' as const, rows, values: Array.from({ length: Math.min(rows, 100) }, (_, row) => readColumnValue(column, 0, row)) };
  }
  const column = [...outputColumns(value)].at(-1);
  if (!column) return { node, kind: 'table' as const, rows: value.table.rows.length };
  const rows = column.schema.entity?.keys.length ?? 1;
  return { node, kind: 'column' as const, rows, values: Array.from({ length: Math.min(rows, 100) }, (_, row) => readColumnValue(column, 0, row)) };
}

function staticColumnRef(schema: ColumnSchema, column: { values: Float64Array; validity: Uint8Array }): StaticRef {
  if (schema.entity?.keys.length === 0 || !schema.entity) {
    if (schema.world?.keys.length === 0) return { kind: 'static', axis: 'scalar', scalar: null };
    return { kind: 'static', axis: 'scalar', scalar: column.validity[0] ? column.values[0] : null };
  }
  const rows = schema.entity.keys.length;
  const values = new Float64Array(rows);
  const validity = new Uint8Array(rows);
  for (let row = 0; row < rows; row++) {
    const value = readColumnValue({ schema, values: column.values, validity: column.validity, ownership: 'inherited' }, 0, row);
    if (value === null) continue;
    values[row] = value;
    validity[row] = 1;
  }
  return { kind: 'static', axis: 'row', rowValues: values, rowValidity: validity };
}

function schemaAxis(schema: ColumnSchema | undefined): Axis {
  if (!schema) return 'scalar';
  if (schema.world) return 'world';
  if (schema.entity) return 'row';
  return 'scalar';
}

const readStatic = (ref: StaticRef, rowIndex: number): number | null => {
  if (ref.axis === 'scalar') return ref.scalar ?? null;
  if (!ref.rowValidity || !ref.rowValues) return null;
  return ref.rowValidity[rowIndex] ? ref.rowValues[rowIndex] : null;
};

function compileOperator(operator: string, inputs: readonly NodeId[], read: (id: NodeId, row: number, linear: number) => number | null) {
  if (operator === 'select') {
    const [conditionId, yesId, noId] = inputs;
    return (row: number, linear: number): number | null => {
      const condition = read(conditionId, row, linear);
      if (condition === null) return null;
      if (condition !== 0 && condition !== 1) throw new Error('Select condition must be 0 or 1.');
      return read(condition === 1 ? yesId : noId, row, linear);
    };
  }
  const leftId = inputs[0];
  const rightId = inputs[1];
  const finite = (result: number) => {
    if (!Number.isFinite(result)) throw new Error('Arithmetic produced a non-finite value.');
    return result;
  };
  switch (operator) {
    case 'add': return (row: number, linear: number) => {
      const a = read(leftId, row, linear); if (a === null) return null;
      const b = read(rightId, row, linear); if (b === null) return null;
      return finite(a + b);
    };
    case 'subtract': return (row: number, linear: number) => {
      const a = read(leftId, row, linear); if (a === null) return null;
      const b = read(rightId, row, linear); if (b === null) return null;
      return finite(a - b);
    };
    case 'multiply': return (row: number, linear: number) => {
      const a = read(leftId, row, linear); if (a === null) return null;
      const b = read(rightId, row, linear); if (b === null) return null;
      return finite(a * b);
    };
    case 'divide': return (row: number, linear: number) => {
      const a = read(leftId, row, linear); if (a === null) return null;
      const b = read(rightId, row, linear); if (b === null || b === 0) return null;
      return finite(a / b);
    };
    case 'max': return (row: number, linear: number) => {
      const a = read(leftId, row, linear); if (a === null) return null;
      const b = read(rightId, row, linear); if (b === null) return null;
      return finite(Math.max(a, b));
    };
    case 'gt': return (row: number, linear: number) => {
      const a = read(leftId, row, linear); if (a === null) return null;
      const b = read(rightId, row, linear); if (b === null) return null;
      return finite(Number(a > b));
    };
    case 'gte': return (row: number, linear: number) => {
      const a = read(leftId, row, linear); if (a === null) return null;
      const b = read(rightId, row, linear); if (b === null) return null;
      return finite(Number(a >= b));
    };
    case 'lt': return (row: number, linear: number) => {
      const a = read(leftId, row, linear); if (a === null) return null;
      const b = read(rightId, row, linear); if (b === null) return null;
      return finite(Number(a < b));
    };
    case 'lte': return (row: number, linear: number) => {
      const a = read(leftId, row, linear); if (a === null) return null;
      const b = read(rightId, row, linear); if (b === null) return null;
      return finite(Number(a <= b));
    };
    case 'eq': return (row: number, linear: number) => {
      const a = read(leftId, row, linear); if (a === null) return null;
      const b = read(rightId, row, linear); if (b === null) return null;
      return finite(Number(a === b));
    };
    default: throw new Error('Unknown arithmetic operator.');
  }
}

function readFusionOperand(operand: FastOperand, row: number, fusionValues: Float64Array, fusionValidity: Uint8Array): number | null {
  if (operand.kind === 0) return operand.value ?? null;
  if (operand.kind === 1) {
    const validity = operand.validity!;
    return validity[row] ? operand.values![row] : null;
  }
  const order = operand.order!;
  return fusionValidity[order] ? fusionValues[order] : null;
}

function evaluateFusion(def: OperandDef, row: number, worldKey: string, fusionValues: Float64Array, fusionValidity: Uint8Array): number | null {
  if (def.samplers) return def.samplers[row](worldKey, 0);
  const operands = def.operands!;
  const finite = (result: number) => {
    if (!Number.isFinite(result)) throw new Error('Arithmetic produced a non-finite value.');
    return result;
  };
  if (def.operator === 'select') {
    const condition = readFusionOperand(operands[0], row, fusionValues, fusionValidity);
    if (condition === null) return null;
    if (condition !== 0 && condition !== 1) throw new Error('Select condition must be 0 or 1.');
    return readFusionOperand(operands[condition === 1 ? 1 : 2], row, fusionValues, fusionValidity);
  }
  const a = readFusionOperand(operands[0], row, fusionValues, fusionValidity);
  if (a === null) return null;
  const b = readFusionOperand(operands[1], row, fusionValues, fusionValidity);
  if (b === null) return null;
  switch (def.operator) {
    case 'add': return finite(a + b);
    case 'subtract': return finite(a - b);
    case 'multiply': return finite(a * b);
    case 'divide': return b === 0 ? null : finite(a / b);
    case 'max': return finite(Math.max(a, b));
    case 'gt': return finite(Number(a > b));
    case 'gte': return finite(Number(a >= b));
    case 'lt': return finite(Number(a < b));
    case 'lte': return finite(Number(a <= b));
    case 'eq': return finite(Number(a === b));
    default: throw new Error('Unknown arithmetic operator.');
  }
}


export function createPlannedWorker(
  plan: UnifiedPlan,
  sources: ReadonlyMap<string, UnifiedValue>,
  limits: { readonly columnBytes: number; readonly tableRows: number },
  worlds: string[],
  options: PlannedWorkerOptions,
) {
  const mode = options.mode ?? 'fusion';
  const maxTileRows = options.maxTileRows ?? 128;
  if (plan.diagnostics.some(item => item.severity === 'error')) return undefined;
  const varying = new Set<NodeId>();
  const staticNodes: DynamicUnifiedNode[] = [];
  const varyingNodes: DynamicUnifiedNode[] = [];
  for (const node of plan.nodes) {
    const schema = plan.schemas.get(node.id);
    const world = schema?.kind === 'column' ? schema.column.world : schema?.world;
    const isVarying = !!world || node.inputs.some(id => varying.has(id));
    if (isVarying) {
      varying.add(node.id);
      if (!ALLOWED_VARYING.has(node.operator)) return undefined;
      varyingNodes.push(node);
    } else staticNodes.push(node);
  }
  if (!varyingNodes.length) return undefined;
  if (varyingNodes.some(node => plan.schemas.get(node.id)?.kind === 'table' &&
      !['table.generate-column', 'table.view'].includes(node.operator))) return undefined;

  let staticOutputs: ReadonlyMap<NodeId, UnifiedValue>;
  try {
    const staticPlan: UnifiedPlan = { ...plan, nodes: staticNodes as UnifiedNode[] };
    staticOutputs = executeUnified(staticPlan, sources, limits).outputs;
  } catch { return undefined; }

  const staticValues = new Map<NodeId, StaticRef>();
  const tableInfo = new Map<NodeId, TableInfo>();
  for (const [id, value] of staticOutputs) {
    const schema = plan.schemas.get(id);
    if (value.kind === 'column') staticValues.set(id, staticColumnRef(value.column.schema, value.column));
    if (schema?.kind === 'table' && value.kind === 'table') {
      tableInfo.set(id, {
        nodeId: id, columns: value.table.columns, rows: value.table.rows, baseTable: value.table,
        generatedOrder: [], columnSources: new Map(),
      });
    }
  }

  const defs = new Map<NodeId, OperandDef>();
  const orderedDefs: OperandDef[] = [];
  const summaryTargets = new Map<NodeId, NodeId[]>();

  const rawResolve = (id: NodeId): Operand | undefined => defs.get(id) ?? staticValues.get(id);
  const canonical = (id: NodeId): Operand | undefined => {
    let target = rawResolve(id);
    const seen = new Set<NodeId>();
    while (target && isDef(target) && target.aliasOf) {
      if (seen.has(target.id)) throw new Error('Planned alias cycle.');
      seen.add(target.id);
      target = rawResolve(target.aliasOf);
    }
    return target;
  };

  let baseRows: readonly InputTable['rows'][number][] | undefined;
  let baseTable: InputTable | undefined;
  const ensureBase = (table: TableInfo) => {
    if (!baseRows) { baseRows = table.rows; baseTable = table.baseTable; }
    else if (baseRows.length !== table.rows.length || baseRows.some((row, index) => row.key !== table.rows[index].key)) {
      throw new Error('Planned tables must share row identities.');
    }
    return baseRows;
  };
  const firstWorld = worlds[0] ?? 'world:0';
  const makeDef = (node: DynamicUnifiedNode, fields: Omit<OperandDef, 'order' | 'lastUse' | 'id' | 'operator'>): OperandDef => {
    const unifiedSchema = plan.schemas.get(node.id);
    const schema = unifiedSchema?.kind === 'column' ? unifiedSchema.column : undefined;
    const def: OperandDef = {
      id: node.id, order: orderedDefs.length, operator: node.operator, schema,
      ...fields, lastUse: orderedDefs.length,
    };
    defs.set(node.id, def);
    orderedDefs.push(def);
    return def;
  };
  const emit = (id: NodeId) => {
    const target = canonical(id);
    if (!target || !isDef(target)) return;
    target.lastUse = Math.max(target.lastUse, orderedDefs.length);
  };
  const prepareRead = (id: NodeId, rowIndex: number): number | null => {
    const target = canonical(id);
    if (!target) throw new Error(`Missing planned operand ${id}.`);
    if (!isDef(target)) return readStatic(target, rowIndex);
    if (target.axis === 'scalar') return target.scalarValue ?? null;
    if (target.axis === 'row') return target.rowValidity![rowIndex] ? target.rowValues![rowIndex] : null;
    throw new Error('World value cannot be read during invariant preparation.');
  };

  let eligible = true;
  try {
    for (const node of varyingNodes) {
      if (!eligible) break;
      const params = node.params as any;
      if (node.operator === 'table.generate-column') {
        const inputSchema = plan.schemas.get(node.inputs[0]);
        if (inputSchema?.kind !== 'table') { eligible = false; break; }
        let inputTable = tableInfo.get(node.inputs[0]);
        if (!inputTable) {
          const staticValue = staticOutputs.get(node.inputs[0]);
          if (!staticValue || staticValue.kind !== 'table') { eligible = false; break; }
          inputTable = {
            nodeId: node.inputs[0], columns: staticValue.table.columns, rows: staticValue.table.rows,
            baseTable: staticValue.table, generatedOrder: [], columnSources: new Map(),
          };
          tableInfo.set(node.inputs[0], inputTable);
        }
        const rows = ensureBase(inputTable);
        const recipe = params.command;
        const scope = params.generation;
        const { base, inputs: bindings } = prepareGeneratedColumn(recipe, inputTable.columns, scope.variables);
        if (bindings.some((binding: any) => inputTable!.columnSources.has(binding.column))) { eligible = false; break; }
        const outputSchema = plan.schemas.get(node.id);
        if (!outputSchema || outputSchema.kind !== 'table') { eligible = false; break; }
        const columnSchema: ColumnSchema = {
          type: 'number', storage: 'float64', unit: 'ratio', nullable: false,
          entity: { id: outputSchema.tableId, keys: outputSchema.rows }, world: scope.worlds,
        };
        if (base.kind === 'fixed' && !bindings.length) {
          const value = base.parameters.value;
          if (!Number.isFinite(value)) throw new Error('Generate column fixed value must be finite.');
          makeDef(node, { axis: 'scalar', scalarValue: value, schema: columnSchema });
        } else if (base.kind === 'fixed') {
          const values = new Float64Array(rows.length);
          const validity = new Uint8Array(rows.length);
          rows.forEach((row, rowIndex) => {
            try {
              const parameters = new Map<string, Cell>();
              for (const binding of bindings) parameters.set(binding.key, requireBindingValue(row.cells[binding.column], binding.type, binding.key));
              const distribution = withParameters(base, parameters);
              if (distribution.kind !== 'fixed') throw new Error('Generate column fixed value must be finite.');
              const value = distribution.parameters.value;
              if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Generate column fixed value must be finite.');
              values[rowIndex] = value; validity[rowIndex] = 1;
            } catch (cause) {
              const fields = bindings.length ? ` (input parameters: ${bindings.map(binding => binding.key).join(', ')})` : '';
              const message = cause instanceof Error ? cause.message : 'Generator sampling failed.';
              throw new Error(`${recipe.label}, row ${row.key}, world ${firstWorld}: ${message}${fields}`);
            }
          });
          makeDef(node, { axis: 'row', rowValues: values, rowValidity: validity, schema: columnSchema });
        } else {
          const samplers: Sample[] = [];
          const fieldSuffix = bindings.length ? ` (input parameters: ${bindings.map(binding => binding.key).join(', ')})` : '';
          rows.forEach(row => {
            try {
              const parameters = new Map<string, Cell>();
              for (const binding of bindings) parameters.set(binding.key, requireBindingValue(row.cells[binding.column], binding.type, binding.key));
              const distribution = bindings.length ? withParameters(base, parameters) : base;
              const sampler = compileDistribution(distribution,
                { seed: scope.seed, binding: node.id, stream: 'generate-column', source: row.key });
              samplers.push(guaranteesFiniteDraw(distribution)
                ? sampler
                : (world, index) => {
                  try {
                    return sampler(world, index);
                  } catch (cause) {
                    const message = cause instanceof Error ? cause.message : 'Generator sampling failed.';
                    throw new Error(`${recipe.label}, row ${row.key}, world ${world}: ${message}${fieldSuffix}`);
                  }
                });
            } catch (cause) {
              const fields = bindings.length ? ` (input parameters: ${bindings.map(binding => binding.key).join(', ')})` : '';
              const message = cause instanceof Error ? cause.message : 'Generator sampling failed.';
              throw new Error(`${recipe.label}, row ${row.key}, world ${firstWorld}: ${message}${fields}`);
            }
          });
          makeDef(node, { axis: 'world', samplers, schema: columnSchema });
        }
        const generatedOrder = [...inputTable.generatedOrder, recipe.id as ColumnId];
        const columnSources = new Map(inputTable.columnSources);
        columnSources.set(recipe.id as ColumnId, node.id);
        tableInfo.set(node.id, { ...inputTable, nodeId: node.id, columns: outputSchema.columns, generatedOrder, columnSources });
      } else if (node.operator === 'table.view') {
        const info = tableInfo.get(node.inputs[0]);
        if (!info) { eligible = false; break; }
        tableInfo.set(node.id, { ...info, nodeId: node.id });
      } else if (node.operator === 'table.column') {
        const info = tableInfo.get(node.inputs[0]);
        const schema = plan.schemas.get(node.id);
        if (!info || schema?.kind !== 'column') { eligible = false; break; }
        const columnId = params.column;
        const source = info.columnSources.get(columnId);
        if (source) {
          const target = canonical(source);
          if (!target || !isDef(target)) { eligible = false; break; }
          emit(source);
          makeDef(node, { axis: target.axis, aliasOf: source, schema: schema.column });
        } else {
          const column = info.baseTable.columns.find(item => item.id === columnId);
          if (!column) { eligible = false; break; }
          const rows = ensureBase(info);
          const values = new Float64Array(rows.length);
          const validity = new Uint8Array(rows.length);
          rows.forEach((row, index) => {
            const value = row.cells[columnId];
            if (value == null) return;
            if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Table contains an invalid numeric value.');
            values[index] = value; validity[index] = 1;
          });
          makeDef(node, { axis: 'row', rowValues: values, rowValidity: validity, schema: schema.column });
        }
      } else if (node.operator === 'generator.draw') {
        const inputTableValue = staticOutputs.get(node.inputs[0]);
        const info = tableInfo.get(node.inputs[0]);
        const rows = info?.rows ?? (inputTableValue?.kind === 'table' ? inputTableValue.table.rows : undefined);
        const schema = plan.schemas.get(node.id);
        if (!rows || schema?.kind !== 'column') { eligible = false; break; }
        const inputBase = info ?? {
          nodeId: node.inputs[0], columns: inputTableValue!.kind === 'table' ? inputTableValue!.table.columns : [],
          rows, baseTable: inputTableValue!.kind === 'table' ? inputTableValue!.table : undefined as unknown as InputTable,
          generatedOrder: [], columnSources: new Map(),
        };
        ensureBase(inputBase);
        const config = params.generator;
        const resolved = config.resolved;
        const asset = resolved.asset.distribution;
        const fixedAll = asset.kind === 'fixed' && [...resolved.bySource.values()].every(item => item.kind === 'fixed');
        if (fixedAll && !resolved.bySource.size) {
          const value = asset.parameters.value;
          if (!Number.isFinite(value)) throw new Error('Generator draw is outside the finite numeric range.');
          makeDef(node, { axis: 'scalar', scalarValue: value, schema: schema.column });
        } else if (fixedAll) {
          const values = new Float64Array(rows.length);
          const validity = new Uint8Array(rows.length);
          rows.forEach((row, index) => {
            const dist = resolved.bySource.get(row.key) ?? asset;
            if (dist.kind !== 'fixed') throw new Error('Generator draw is outside the finite numeric range.');
            const value = dist.parameters.value;
            if (!Number.isFinite(value)) throw new Error('Generator draw is outside the finite numeric range.');
            values[index] = value; validity[index] = 1;
          });
          makeDef(node, { axis: 'row', rowValues: values, rowValidity: validity, schema: schema.column });
        } else {
          const samplers: Sample[] = rows.map(row => compileGeneratorSource(resolved, config.seed, row.key));
          makeDef(node, { axis: 'world', samplers, schema: schema.column });
        }
      } else if (ARITHMETIC.has(node.operator) || node.operator === 'select') {
        const schema = plan.schemas.get(node.id);
        if (schema?.kind !== 'column') { eligible = false; break; }
        const operandDefs = node.inputs.map(id => canonical(id));
        if (operandDefs.some(item => !item)) { eligible = false; break; }
        for (const input of node.inputs) emit(input);
        const anyWorld = operandDefs.some(item => item!.axis === 'world');
        const anyRow = operandDefs.some(item => item!.axis === 'row');
        const axis: Axis = anyWorld ? 'world' : anyRow ? 'row' : 'scalar';
        const compute: (rowIndex: number, worldIndex: number, worldKey: string, get: Getter) => number | null = (rowIndex, _worldIndex, _worldKey, get) => {
          if (node.operator === 'select') {
            const condition = get(node.inputs[0]);
            if (condition === null) return null;
            if (condition !== 0 && condition !== 1) throw new Error('Select condition must be 0 or 1.');
            return get(condition === 1 ? node.inputs[1] : node.inputs[2]);
          }
          const a = get(node.inputs[0]);
          const b = get(node.inputs[1]);
          if (a === null || b === null) return null;
          let value: number;
          switch (node.operator) {
            case 'add': value = a + b; break;
            case 'subtract': value = a - b; break;
            case 'multiply': value = a * b; break;
            case 'divide': if (b === 0) return null; value = a / b; break;
            case 'max': value = Math.max(a, b); break;
            case 'gt': value = Number(a > b); break;
            case 'gte': value = Number(a >= b); break;
            case 'lt': value = Number(a < b); break;
            case 'lte': value = Number(a <= b); break;
            case 'eq': value = Number(a === b); break;
            default: throw new Error('Unknown arithmetic operator.');
          }
          if (!Number.isFinite(value)) throw new Error('Arithmetic produced a non-finite value.');
          return value;
        };
        makeDef(node, { axis, compute, operandIds: node.inputs, schema: schema.column });
      } else if (node.operator === 'publish' || node.operator === 'consume') {
        const inputId = node.inputs[0];
        if (!inputId) { eligible = false; break; }
        const schema = plan.schemas.get(node.id);
        if (schema?.kind !== 'column') { eligible = false; break; }
        emit(inputId);
        const target = canonical(inputId);
        if (!target) { eligible = false; break; }
        makeDef(node, { axis: target.axis, aliasOf: inputId, schema: schema.column });
      } else { eligible = false; break; }
    }
  } catch {
    eligible = false;
  }
  if (!eligible || !baseRows || !baseTable) return undefined;

  // Resolve invariant scalar and row values once before tiles.
  for (const def of orderedDefs) {
    if (def.aliasOf) continue;
    if (def.axis === 'scalar') {
      if (def.scalarValue === undefined) {
        def.scalarValue = def.compute!(0, 0, firstWorld, id => prepareRead(id, 0));
      }
    } else if (def.axis === 'row') {
      if (def.rowValues) continue;
      const values = new Float64Array(baseRows.length);
      const validity = new Uint8Array(baseRows.length);
      for (let rowIndex = 0; rowIndex < baseRows.length; rowIndex++) {
        const value = def.compute!(rowIndex, 0, firstWorld, id => prepareRead(id, rowIndex));
        if (value === null) continue;
        values[rowIndex] = value;
        validity[rowIndex] = 1;
      }
      def.rowValues = values;
      def.rowValidity = validity;
    }
  }

  // Build aligned storage slots for intermediates with known shapes and lifetimes.
  const slotSpecs: PlannedSlotSpec[] = [];
  const maxStage = orderedDefs.length + 1;
  const tileRows = Math.max(1, Math.min(maxTileRows, baseRows.length));
  const maxWorlds = Math.max(1, worlds.length);
  const tileCapacity = tileRows * maxWorlds;
  for (const def of orderedDefs) {
    if (def.aliasOf) continue;
    if (def.axis === 'world' && mode !== 'fusion') {
      slotSpecs.push({ id: `${def.id}:values`, kind: 'values', capacity: tileCapacity, first: def.order, last: Math.max(def.order, def.lastUse), alignment: 8 });
      slotSpecs.push({ id: `${def.id}:validity`, kind: 'validity', capacity: tileCapacity, first: def.order, last: Math.max(def.order, def.lastUse), alignment: 1 });
    }
    if (def.axis === 'row' || def.axis === 'scalar') {
      if (mode === 'fusion' || mode === 'arena' || mode === 'hybrid') {
        const capacity = def.axis === 'row' ? baseRows.length : 1;
        slotSpecs.push({ id: `${def.id}:values`, kind: 'values', capacity, first: 0, last: maxStage, alignment: 8, retention: 'retained' });
        slotSpecs.push({ id: `${def.id}:validity`, kind: 'validity', capacity, first: 0, last: maxStage, alignment: 1, retention: 'retained' });
      }
    }
  }

  const fallbackKind = mode === 'hybrid' ? 'slabs' : 'pool';
  let arena: PlannedArena | undefined;
  if (mode === 'fusion' || mode === 'arena' || mode === 'hybrid') {
    try {
      arena = mode === 'hybrid'
        ? new HybridPlannedArena(limits.columnBytes, slotSpecs)
        : new PlannedArena(limits.columnBytes, slotSpecs, fallbackKind);
    } catch (cause) {
      if (cause instanceof Error && cause.message === 'Batch exceeds the column buffer budget. Reduce batch size.') return undefined;
      throw cause;
    }
  }
  const dynamicAllocator = mode === 'pool' ? new BatchBuffers(limits.columnBytes, 'size-class')
    : mode === 'slabs' ? new RuntimeSlabAllocator(limits.columnBytes) : undefined;

  if (arena) {
    for (const def of orderedDefs) {
      if (def.aliasOf || (def.axis !== 'row' && def.axis !== 'scalar')) continue;
      const capacity = def.axis === 'row' ? baseRows.length : 1;
      const values = arena.acquireSlot(`${def.id}:values`, capacity) as Float64Array;
      const validity = arena.acquireSlot(`${def.id}:validity`, capacity) as Uint8Array;
      if (def.axis === 'scalar') {
        values[0] = def.scalarValue ?? 0;
        validity[0] = def.scalarValue == null ? 0 : 1;
      } else if (def.rowValues && def.rowValidity) {
        values.set(def.rowValues);
        validity.set(def.rowValidity);
      }
      def.rowValues = values;
      def.rowValidity = validity;
    }
  } else if (dynamicAllocator) {
    for (const def of orderedDefs) {
      if (def.aliasOf || (def.axis !== 'row' && def.axis !== 'scalar')) continue;
      const axis = def.axis;
      const schema: ColumnSchema = {
        type: 'number', storage: 'float64', unit: 'ratio', nullable: true,
        ...(axis === 'row' ? { entity: { id: baseTable.id, keys: baseRows.map(row => row.key) } } : {}),
      };
      const buffers = dynamicAllocator.allocate(schema);
      if (axis === 'scalar') {
        buffers.values[0] = def.scalarValue ?? 0;
        buffers.validity[0] = def.scalarValue == null ? 0 : 1;
      } else {
        if (def.rowValues) buffers.values.set(def.rowValues);
        if (def.rowValidity) buffers.validity.set(def.rowValidity);
      }
      const lease: UnifiedValue = { kind: 'column', column: { schema, values: buffers.values, validity: buffers.validity, ownership: 'produced' } };
      dynamicAllocator.retain([lease.column]);
      def.rowValues = buffers.values;
      def.rowValidity = buffers.validity;
    }
  }

  // Compile fast per-cell readers over final invariant storage and tile storage.
  const orderCount = orderedDefs.length;
  const fusionValues = new Float64Array(orderCount);
  const fusionValidity = new Uint8Array(orderCount);
  const activeValues: (Float64Array | undefined)[] = new Array(orderCount);
  const activeValidity: (Uint8Array | undefined)[] = new Array(orderCount);
  const activeReleases: ((() => void) | undefined)[] = new Array(orderCount);

  const fastBufferedRead = (operand: Operand): ((row: number, linear: number) => number | null) => {
    if (!isDef(operand)) {
      if (operand.axis === 'scalar') { const value = operand.scalar ?? null; return () => value; }
      const values = operand.rowValues!;
      const validity = operand.rowValidity!;
      return row => (validity[row] ? values[row] : null);
    }
    if (operand.axis === 'scalar') { const value = operand.scalarValue ?? null; return () => value; }
    if (operand.axis === 'row') {
      const values = operand.rowValues!;
      const validity = operand.rowValidity!;
      return row => (validity[row] ? values[row] : null);
    }
    const order = operand.order;
    return (_row, linear) => {
      const validity = activeValidity[order];
      return validity && validity[linear] ? activeValues[order]![linear] : null;
    };
  };

  for (const def of orderedDefs) {
    if (def.aliasOf || def.axis !== 'world') continue;
    const ids = def.operandIds;
    if (mode === 'fusion') {
      if (!ids) continue;
      def.operands = ids.map(id => {
        const operand = canonical(id)!;
        if (!isDef(operand)) {
          if (operand.axis === 'scalar') return { kind: 0 as const, value: operand.scalar ?? null };
          return { kind: 1 as const, values: operand.rowValues!, validity: operand.rowValidity! };
        }
        if (operand.axis === 'scalar') return { kind: 0 as const, value: operand.scalarValue ?? null };
        if (operand.axis === 'row') return { kind: 1 as const, values: operand.rowValues!, validity: operand.rowValidity! };
        return { kind: 2 as const, order: operand.order };
      });
      continue;
    }
    if (def.samplers) {
      const samplers = def.samplers;
      def.fast = (row, _world, worldKey) => samplers[row](worldKey, 0);
      continue;
    }
    if (!ids) continue;
    const readers = new Map(ids.map(id => [id, fastBufferedRead(canonical(id)!)]));
    const fast = compileOperator(def.operator, ids, (id, row, linear) => readers.get(id)!(row, linear));
    def.fast = (row, _world, _key, linear) => fast(row, linear);
  }

  // Summaries metadata: static, invariant, and world-varying keys.
  const summaries = new Map<NodeId, ReturnType<typeof summarizeStaticValue>>();
  const wanted = new Set(options.wanted);
  const addSummary = (nodeId: NodeId, rows: number, kind: 'column' | 'table') => {
    if (!wanted.has(nodeId)) return;
    const summary: ReturnType<typeof summarizeStaticValue> = kind === 'table'
      ? { node: nodeId, kind: 'table', rows }
      : { node: nodeId, kind: 'column', rows, values: Array<number | null>(Math.min(rows, 100)).fill(null) };
    summaries.set(nodeId, summary);
  };
  for (const nodeId of wanted) {
    if (staticOutputs.has(nodeId)) {
      summaries.set(nodeId, summarizeStaticValue(nodeId, staticOutputs.get(nodeId)!));
      continue;
    }
    const def = defs.get(nodeId);
    const schema = plan.schemas.get(nodeId);
    if (!def || !schema) continue;
    if (schema.kind === 'table') {
      const info = tableInfo.get(nodeId);
      if (!info) continue;
      const lastColumn = info.generatedOrder.at(-1);
      const source = lastColumn ? info.columnSources.get(lastColumn) : undefined;
      if (!source) { addSummary(nodeId, baseRows.length, 'table'); continue; }
      const target = canonical(source);
      if (!target || !isDef(target)) continue;
      addSummary(nodeId, baseRows.length, 'column');
      summaryTargets.set(target.id, [...(summaryTargets.get(target.id) ?? []), nodeId]);
    } else {
      const rows = schema.column.entity?.keys.length ?? 1;
      addSummary(nodeId, rows, 'column');
      if (def.aliasOf) {
        const target = canonical(def.id);
        if (target && isDef(target)) summaryTargets.set(target.id, [...(summaryTargets.get(target.id) ?? []), nodeId]);
      } else if (def.axis === 'world') {
        summaryTargets.set(def.id, [...(summaryTargets.get(def.id) ?? []), nodeId]);
      }
    }
  }
  for (const nodeId of summaries.keys()) {
    const summary = summaries.get(nodeId);
    if (!summary || summary.kind !== 'column' || !summary.values) continue;
    const def = canonical(nodeId);
    if (!def || !isDef(def)) continue;
    if (def.axis === 'scalar') {
      const value = def.scalarValue ?? null;
      for (let row = 0; row < summary.values.length; row++) summary.values[row] = value;
    } else if (def.axis === 'row' && def.rowValues) {
      for (let row = 0; row < summary.values.length; row++) {
        summary.values[row] = def.rowValidity![row] ? def.rowValues[row] : null;
      }
    }
  }
  for (const [targetId, summaryIds] of summaryTargets) {
    const target = defs.get(targetId);
    if (!target) continue;
    const lists = summaryIds.map(id => summaries.get(id)).filter((item): item is NonNullable<typeof item> => !!item?.values)
      .map(item => item.values!);
    if (lists.length) target.summaryValues = lists;
  }

  // Dense output control: independent owned buffers over all declared world keys.
  const denseWorldKeys = options.denseWorldKeys ? [...options.denseWorldKeys] : [...worlds];
  const denseWorldIndex = new Map(denseWorldKeys.map((key, index) => [key, index]));
  const denseOutputs = new Map<NodeId, { values: Float64Array; validity: Uint8Array }>();
  const denseByTarget = new Map<NodeId, { values: Float64Array; validity: Uint8Array }[]>();
  let denseOutputBytes = 0;
  for (const nodeId of options.denseOutputs ?? []) {
    const def = canonical(nodeId);
    if (!def || !isDef(def)) continue;
    const capacity = baseRows.length * denseWorldKeys.length;
    const buffers = { values: new Float64Array(capacity), validity: new Uint8Array(capacity) };
    denseOutputs.set(nodeId, buffers);
    denseOutputBytes += capacity * (Float64Array.BYTES_PER_ELEMENT + Uint8Array.BYTES_PER_ELEMENT);
    denseByTarget.set(def.id, [...(denseByTarget.get(def.id) ?? []), buffers]);
    if (def.axis === 'scalar' || def.axis === 'row') {
      for (let worldIndex = 0; worldIndex < denseWorldKeys.length; worldIndex++) {
        for (let row = 0; row < baseRows.length; row++) {
          const value = def.axis === 'scalar' ? (def.scalarValue ?? null)
            : (def.rowValidity![row] ? def.rowValues![row] : null);
          const index = worldIndex * baseRows.length + row;
          if (value !== null) { buffers.values[index] = value; buffers.validity[index] = 1; }
        }
      }
    }
  }
  for (const [targetId, targets] of denseByTarget) {
    const def = defs.get(targetId);
    if (def) def.denseTargets = targets;
  }

  const tiles: { start: number; rows: readonly InputTable['rows'][number][] }[] = [];
  for (let start = 0; start < baseRows.length; start += maxTileRows) {
    tiles.push({ start, rows: baseRows.slice(start, start + maxTileRows) });
  }
  const summaryBytes = [...summaries.values()].reduce((sum, value) => sum + (value.values?.length ?? 0) * Float64Array.BYTES_PER_ELEMENT, 0);
  const outputBytes = summaryBytes + denseOutputBytes;
  const worldDefs = orderedDefs.filter(def => !def.aliasOf && def.axis === 'world');
  const releaseAt: OperandDef[][] = Array.from({ length: orderCount + 1 }, () => []);
  for (const def of worldDefs) releaseAt[Math.min(orderCount, Math.max(def.order, def.lastUse))].push(def);

  const workerStats = (): PlannedWorkerStats => {
    const source = (arena?.stats() ?? dynamicAllocator?.stats() ?? {}) as Partial<ArenaStats>;
    const stats: ArenaStats = {
      ...(source as ArenaStats),
      slabAllocations: source.slabAllocations ?? 0,
      slabBytes: source.slabBytes ?? 0,
      slabsRetained: source.slabsRetained ?? 0,
      arenaBytes: source.arenaBytes ?? 0,
      arenaPeakBytes: source.arenaPeakBytes ?? 0,
      plannedSlots: source.plannedSlots ?? 0,
      plannedLeases: source.plannedLeases ?? 0,
      plannedReuses: source.plannedReuses ?? 0,
      plannedFallbackRequests: source.plannedFallbackRequests ?? 0,
      plannedFallbackBytes: source.plannedFallbackBytes ?? 0,
      copyOutBytes: (source.copyOutBytes ?? 0) + outputBytes,
      utilizations: source.utilizations ?? 0,
      peakBytes: (source.peakBytes ?? 0) + outputBytes,
    };
    return {
      mode, eligible: true, arena: stats, denseOutputBytes, summaryBytes,
      fallback: mode === 'arena' || mode === 'pool' ? 'size-class-pool'
        : mode === 'hybrid' || mode === 'slabs' ? 'runtime-slabs' : undefined,
    };
  };

  let peakBytes = 0;
  const engine = {
    summaries,
    clearIdle: () => {
      arena?.clearIdle();
      dynamicAllocator?.clearIdle();
    },
    stats: workerStats,
    denseOutputs,
    /** Execute one batch of worlds (the shared world array is mutated by the caller) and optionally finalize summaries. */
    execute(finalWorld?: number) {
      const W = worlds.length;
      const finalWorldKey = finalWorld === undefined ? undefined : worlds[finalWorld];
      // Reserve and charge the planned arena (including invariant retained capacity) before the tile loop.
      let peak = workerStats().arena.peakBytes;
      for (const tile of tiles) {
        const R = tile.rows.length;
        const startRow = tile.start;
        if (mode === 'fusion') {
          for (let w = 0; w < W; w++) {
            const worldKey = worlds[w];
            const isFinal = finalWorldKey !== undefined && worldKey === finalWorldKey;
            for (let r = 0; r < R; r++) {
              const rowIndex = startRow + r;
              for (let index = 0; index < worldDefs.length; index++) {
                const def = worldDefs[index];
                const value = evaluateFusion(def, rowIndex, worldKey, fusionValues, fusionValidity);
                if (value === null) {
                  fusionValidity[def.order] = 0;
                  fusionValues[def.order] = 0;
                } else {
                  fusionValues[def.order] = value;
                  fusionValidity[def.order] = 1;
                }
                if (isFinal && def.summaryValues) {
                  for (const list of def.summaryValues) if (rowIndex < list.length) list[rowIndex] = value;
                }
                if (def.denseTargets) {
                  const globalWorld = denseWorldIndex.get(worldKey);
                  if (globalWorld !== undefined) {
                    const outIndex = globalWorld * baseRows!.length + rowIndex;
                    for (const output of def.denseTargets) {
                      if (value === null) { output.validity[outIndex] = 0; output.values[outIndex] = 0; }
                      else { output.values[outIndex] = value; output.validity[outIndex] = 1; }
                    }
                  }
                }
              }
            }
          }
        } else {
          for (const def of orderedDefs) {
            if (def.aliasOf || def.axis !== 'world') continue;
            let values: Float64Array;
            let validity: Uint8Array;
            let release: () => void;
            if (arena) {
              values = arena.acquireSlot(`${def.id}:values`, R * W) as Float64Array;
              validity = arena.acquireSlot(`${def.id}:validity`, R * W) as Uint8Array;
              release = () => { arena.releaseSlot(`${def.id}:values`); arena.releaseSlot(`${def.id}:validity`); };
            } else if (dynamicAllocator) {
              const schema: ColumnSchema = {
                type: 'number', storage: 'float64', unit: 'ratio', nullable: true,
                entity: { id: baseTable!.id, keys: baseRows!.slice(startRow, startRow + R).map((_, i) => String(startRow + i)) },
                world: { id: 'simulation-worlds', keys: worlds.slice(0, W) },
              };
              const buffers = dynamicAllocator.allocate(schema, 'dense', R);
              const column = { schema, values: buffers.values, validity: buffers.validity, ownership: 'produced' as const };
              dynamicAllocator.retain([column]);
              values = buffers.values;
              validity = buffers.validity;
              release = () => dynamicAllocator.release([column]);
            } else throw new Error('Missing allocator.');
            activeValues[def.order] = values;
            activeValidity[def.order] = validity;
            activeReleases[def.order] = release;
            for (let w = 0; w < W; w++) {
              const worldKey = worlds[w];
              const isFinal = finalWorldKey !== undefined && worldKey === finalWorldKey;
              const baseIndex = w * R;
              for (let r = 0; r < R; r++) {
                const rowIndex = startRow + r;
                const linear = baseIndex + r;
                const value = def.fast!(rowIndex, w, worldKey, linear);
                if (value === null) continue;
                values[linear] = value;
                validity[linear] = 1;
                if (isFinal && def.summaryValues) {
                  for (const list of def.summaryValues) if (rowIndex < list.length) list[rowIndex] = value;
                }
                if (def.denseTargets) {
                  const globalWorld = denseWorldIndex.get(worldKey);
                  if (globalWorld !== undefined) {
                    const outIndex = globalWorld * baseRows!.length + rowIndex;
                    for (const output of def.denseTargets) {
                      output.values[outIndex] = value;
                      output.validity[outIndex] = 1;
                    }
                  }
                }
              }
            }
            for (const candidate of releaseAt[def.order]) {
              if (!activeReleases[candidate.order]) continue;
              activeReleases[candidate.order]!();
              activeReleases[candidate.order] = undefined;
              activeValues[candidate.order] = undefined;
              activeValidity[candidate.order] = undefined;
            }
          }
          for (const def of worldDefs) {
            if (!activeReleases[def.order]) continue;
            activeReleases[def.order]!();
            activeReleases[def.order] = undefined;
            activeValues[def.order] = undefined;
            activeValidity[def.order] = undefined;
          }
        }
        peak = Math.max(peak, workerStats().arena.peakBytes);
      }
      peakBytes = Math.max(peakBytes, peak);
      return peakBytes;
    },
  };
  return engine;
}

import type { Diagnostic, NodeId } from '../model/project.ts';
import { arithmeticUnit } from './units.ts';

import type { Axis, ColumnSchema } from '../model/value-schema.ts';
export type { Axis, ColumnSchema } from '../model/value-schema.ts';

export type ColumnLayout = 'dense' | 'constant' | 'row';

interface ColumnBuffers {
  readonly values: Float64Array;
  /** One byte per value. 1 is valid and 0 is null. */
  readonly validity: Uint8Array;
}

export interface ColumnView extends ColumnBuffers {
  readonly schema: ColumnSchema;
  /** Logical rows mapped to offsets within each physical world. */
  readonly rows?: { readonly indices: Uint32Array; readonly stride: number };
  /** Published arrays are borrowed for reading, regardless of their origin. */
  readonly ownership: 'inherited' | 'produced';
  /** Physical storage shape. Omitted views are dense. */
  readonly layout?: ColumnLayout;
}

export interface CoreDiagnostic extends Diagnostic { readonly node: NodeId }

export interface DagNode {
  readonly id: NodeId;
  readonly operator: string;
  readonly inputs: readonly NodeId[];
  readonly params?: { readonly schema?: ColumnSchema; readonly source?: string };
}

type PartialSchema = Partial<ColumnSchema>;

export interface Plan {
  readonly nodes: readonly DagNode[];
  readonly schemas: ReadonlyMap<NodeId, ColumnSchema | undefined>;
  readonly diagnostics: readonly CoreDiagnostic[];
  readonly partialSchemas: ReadonlyMap<NodeId, PartialSchema>;
  readonly registry: ReadonlyMap<string, Operator>;
}

interface ExecutionContext {
  allocate(schema: ColumnSchema): ColumnBuffers;
  readonly prepared?: ColumnView;
}

type SchemaInput = ColumnSchema | undefined;

export interface Operator {
  infer(node: DagNode, inputs: readonly SchemaInput[], partials: readonly (PartialSchema | undefined)[]):
    { schema?: ColumnSchema; partial?: PartialSchema };
  validate(node: DagNode, inputs: readonly SchemaInput[]): readonly CoreDiagnostic[];
  prepare?(node: DagNode, schema: ColumnSchema, sources: ReadonlyMap<string, ColumnView>, worldId?: string): ColumnView;
  execute(node: DagNode, inputs: readonly ColumnView[], schema: ColumnSchema, context: ExecutionContext): ColumnView;
}

const error = (node: DagNode, code: string, message: string): CoreDiagnostic => ({
  severity: 'error', code, message, node: node.id,
});
const hasErrors = (diagnostics: readonly CoreDiagnostic[]) => diagnostics.some(entry => entry.severity === 'error');

function sameAxis(a?: Axis, b?: Axis): boolean {
  if (a === b) return true;
  if (!a || !b) return a === b;
  return a.id === b.id && a.keys.length === b.keys.length && a.keys.every((key, index) => key === b.keys[index]);
}

const width = (schema: ColumnSchema) => schema.entity?.keys.length ?? 1;
const storageWidth = (column: ColumnView) => column.rows?.stride ?? width(column.schema);
export const columnLayout = (column: Pick<ColumnView, 'layout'>): ColumnLayout => column.layout ?? 'dense';
export function columnPhysicalLength(schema: ColumnSchema, layout: ColumnLayout = 'dense', stride = width(schema)): number {
  const worlds = schema.world?.keys.length ?? 1;
  if (layout === 'dense') return stride * worlds;
  // An empty filtered view can still borrow a nonempty physical row layout.
  if (stride === 0 || worlds === 0) return 0;
  return layout === 'constant' ? 1 : stride;
}
export function columnOffset(column: ColumnView, world: number, entity: number): number {
  const layout = columnLayout(column);
  if (layout === 'constant') return 0;
  const row = column.schema.entity ? entity : 0;
  const mapped = column.rows?.indices[row] ?? row;
  return layout === 'row' ? mapped : (column.schema.world ? world * storageWidth(column) : 0) + mapped;
}
export function readColumnValue(column: ColumnView, world: number, entity: number): number | null {
  const offset = columnOffset(column, world, entity);
  return column.validity[offset] === 1 ? column.values[offset] : null;
}
const numeric = { type: 'number', storage: 'float64' } as const;
const hasSourceName = (name: unknown): name is string => typeof name === 'string' && name.trim().length > 0;

export function validAxis(axis: unknown): axis is Axis {
  return !!axis && typeof axis === 'object' && 'id' in axis && typeof axis.id === 'string' && !!axis.id &&
    'keys' in axis && Array.isArray(axis.keys) &&
    new Set(axis.keys).size === axis.keys.length && Array.from(axis.keys).every(key => typeof key === 'string' && !!key);
}

function shapeErrors(node: DagNode, schema: ColumnSchema): CoreDiagnostic[] {
  const errors: CoreDiagnostic[] = [];
  if (schema.type !== numeric.type || schema.storage !== numeric.storage ||
      typeof schema.unit !== 'string' || !schema.unit.trim() || typeof schema.nullable !== 'boolean') {
    errors.push(error(node, 'invalid-schema', 'Specify a numeric Float64 column, unit and nullability.'));
  }
  for (const role of ['entity', 'world'] as const) {
    const axis = schema[role];
    if (axis === undefined) continue;
    if (!validAxis(axis)) {
      errors.push(error(node, 'invalid-axis', `The ${role} axis requires an identity and unique nonempty keys.`));
    }
  }
  return errors;
}

const source: Operator = {
  infer(node) {
    const schema = node.params?.schema;
    if (!schema) return {};
    if (hasSourceName(node.params?.source)) return { schema };
    return shapeErrors(node, schema).length ? {} : { partial: schema };
  },
  validate(node) {
    const diagnostics: CoreDiagnostic[] = [];
    if (node.inputs.length) diagnostics.push(error(node, 'input-count', 'Source takes no inputs.'));
    if (!hasSourceName(node.params?.source) || !node.params?.schema) {
      diagnostics.push(error(node, 'incomplete-source', 'Source requires a name and schema.'));
    }
    if (node.params?.schema) diagnostics.push(...shapeErrors(node, node.params.schema));
    return diagnostics;
  },
  prepare(node, schema, sources, worldId) {
    const input = sources.get(node.params!.source!);
    if (!input) throw new Error(`Missing source ${node.params!.source}.`);
    if (!sameColumnSchema(input.schema, schema)) throw new Error('Source schema does not match its planned schema.');
    checkBufferShape(input);
    const selected = worldId === undefined ? input : worldView(input, worldId);
    checkBufferValues(selected);
    return { ...selected, ownership: 'inherited' };
  },
  execute(_node, _inputs, _schema, context) {
    if (!context.prepared) throw new Error('Source view has not been prepared.');
    return context.prepared;
  },
};

function sharedAxis(a?: Axis, b?: Axis): Axis | undefined {
  if (a && b && !sameAxis(a, b)) return undefined;
  return a ?? b;
}

function arithmetic(kind: 'add' | 'subtract' | 'multiply' | 'divide' | 'max' | 'gt' | 'gte' | 'lt' | 'lte' | 'eq'): Operator {
  const comparison = kind === 'gt' || kind === 'gte' || kind === 'lt' || kind === 'lte' || kind === 'eq';
  const resultUnit = (a: string, b: string) => {
    if (comparison) return a === b ? 'ratio' : undefined;
    return arithmeticUnit(kind === 'max' ? 'add' : kind as 'add' | 'subtract' | 'multiply' | 'divide', a, b);
  };
  return {
    infer(_node, [a, b], [partialA, partialB]) {
      const left = a ?? partialA;
      const right = b ?? partialB;
      const entity = sharedAxis(left?.entity, right?.entity);
      const world = sharedAxis(left?.world, right?.world);
      const unit = left?.unit && right?.unit ? resultUnit(left.unit, right.unit) : undefined;
      if (!a || !b || !unit || (a.entity && b.entity && !entity) || (a.world && b.world && !world)) {
        return { partial: { ...numeric, entity, world, unit } };
      }
      return { schema: { ...numeric, entity, world, unit, nullable: a.nullable || b.nullable || kind === 'divide' } };
    },
    validate(node, [a, b]) {
      if (node.inputs.length !== 2) return [error(node, 'input-count', `${kind} requires two inputs.`)];
      if (!a || !b) return [error(node, 'unresolved-input', `${kind} requires both input schemas.`)];
      const diagnostics = [...shapeErrors(node, a), ...shapeErrors(node, b)];
      if (diagnostics.length) return diagnostics;
      for (const role of ['entity', 'world'] as const) {
        if (a[role] && b[role] && !sameAxis(a[role], b[role])) {
          diagnostics.push(error(node, 'axis-mismatch', `Align the input ${role} identities and key order.`));
        }
      }
      if (!resultUnit(a.unit, b.unit)) {
        diagnostics.push(error(node, 'unit-mismatch', kind === 'multiply' ? 'Multiplication requires at least one ratio input.'
          : kind === 'divide' ? 'Division requires equal units or a ratio denominator.'
          : `${kind} requires matching units.`));
      }
      return diagnostics;
    },
    execute(_node, [a, b], schema, context) {
      const { values, validity } = context.allocate(schema);
      const worlds = schema.world?.keys.length ?? 1;
      const entities = width(schema);
      const aWorldStride = a.schema.world ? storageWidth(a) : 0;
      const bWorldStride = b.schema.world ? storageWidth(b) : 0;
      const aRows = a.rows?.indices, bRows = b.rows?.indices;
      const aLayout = columnLayout(a), bLayout = columnLayout(b);
      for (let w = 0; w < worlds; w++) {
        for (let e = 0; e < entities; e++) {
          const aRow = a.schema.entity ? (aRows ? aRows[e] : e) : 0;
          const bRow = b.schema.entity ? (bRows ? bRows[e] : e) : 0;
          const ai = aLayout === 'constant' ? 0 : aLayout === 'row' ? aRow : w * aWorldStride + aRow;
          const bi = bLayout === 'constant' ? 0 : bLayout === 'row' ? bRow : w * bWorldStride + bRow;
          if (a.validity[ai] !== 1 || b.validity[bi] !== 1) continue;
          if (kind === 'divide' && b.values[bi] === 0) continue;
          let value: number;
          switch (kind) {
            case 'add': value = a.values[ai] + b.values[bi]; break;
            case 'subtract': value = a.values[ai] - b.values[bi]; break;
            case 'multiply': value = a.values[ai] * b.values[bi]; break;
            case 'divide': value = a.values[ai] / b.values[bi]; break;
            case 'max': value = Math.max(a.values[ai], b.values[bi]); break;
            case 'gt': value = Number(a.values[ai] > b.values[bi]); break;
            case 'gte': value = Number(a.values[ai] >= b.values[bi]); break;
            case 'lt': value = Number(a.values[ai] < b.values[bi]); break;
            case 'lte': value = Number(a.values[ai] <= b.values[bi]); break;
            case 'eq': value = Number(a.values[ai] === b.values[bi]); break;
          }
          if (!Number.isFinite(value)) throw new Error('Arithmetic produced a non-finite value.');
          const index = w * entities + e;
          values[index] = value;
          validity[index] = 1;
        }
      }
      return { schema, values, validity, ownership: 'produced' };
    },
  };
}

const select: Operator = {
  infer(_node, [condition, yes, no]) {
    if (!condition || !yes || !no || condition.unit !== 'ratio' || yes.unit !== no.unit) return {};
    let entity = yes.entity, world = yes.world;
    for (const input of [no, condition]) {
      if (entity && input.entity && !sameAxis(entity, input.entity)) return {};
      if (world && input.world && !sameAxis(world, input.world)) return {};
      entity ??= input.entity;
      world ??= input.world;
    }
    return { schema: { ...numeric, entity, world, unit: yes.unit, nullable: condition.nullable || yes.nullable || no.nullable } };
  },
  validate(node, inputs) {
    if (node.inputs.length !== 3 || inputs.some(input => !input)) return [error(node, 'input-count', 'Select requires a condition and two values.')];
    const diagnostics = inputs.flatMap(input => shapeErrors(node, input!));
    if (diagnostics.length) return diagnostics;
    if (!select.infer(node, inputs, []).schema) return [error(node, 'invalid-select', 'Select requires a ratio condition and compatible value units and axes.')];
    return [];
  },
  execute(_node, inputs, schema, context) {
    const { values, validity } = context.allocate(schema);
    const entities = width(schema), worlds = schema.world?.keys.length ?? 1;
    for (let world = 0; world < worlds; world++) {
      for (let entity = 0; entity < entities; entity++) {
        const conditionIndex = columnOffset(inputs[0], world, entity);
        if (!inputs[0].validity[conditionIndex]) continue;
        const condition = inputs[0].values[conditionIndex];
        if (condition !== 0 && condition !== 1) throw new Error('Select condition must be 0 or 1.');
        const branch = inputs[condition === 1 ? 1 : 2];
        const branchIndex = columnOffset(branch, world, entity);
        if (!branch.validity[branchIndex]) continue;
        const outputIndex = world * entities + entity;
        values[outputIndex] = branch.values[branchIndex];
        validity[outputIndex] = 1;
      }
    }
    return { schema, values, validity, ownership: 'produced' };
  },
};

export const operators: ReadonlyMap<string, Operator> = new Map([
  ['source', source], ['add', arithmetic('add')], ['subtract', arithmetic('subtract')], ['multiply', arithmetic('multiply')], ['divide', arithmetic('divide')], ['max', arithmetic('max')], ['gt', arithmetic('gt')], ['gte', arithmetic('gte')],
  ['lt', arithmetic('lt')], ['lte', arithmetic('lte')], ['eq', arithmetic('eq')], ['select', select],
]);

export function planDag(nodes: readonly DagNode[], registry: ReadonlyMap<string, Operator> = operators): Plan {
  const diagnostics: CoreDiagnostic[] = [];
  const byId = new Map<NodeId, DagNode>();
  for (const node of nodes) {
    if (byId.has(node.id)) diagnostics.push(error(node, 'duplicate-node', 'Node IDs must be unique.'));
    else byId.set(node.id, node);
  }

  const active = new Set<NodeId>();
  const visited = new Set<NodeId>();
  const ordered: DagNode[] = [];
  function visit(node: DagNode) {
    if (visited.has(node.id)) return;
    if (active.has(node.id)) {
      diagnostics.push(error(node, 'cycle', 'The graph contains a dependency cycle.'));
      return;
    }
    active.add(node.id);
    for (const id of node.inputs) {
      const dependency = byId.get(id);
      if (dependency) visit(dependency);
      else diagnostics.push(error(node, 'missing-node', `Missing input node ${id}.`));
    }
    active.delete(node.id);
    visited.add(node.id);
    ordered.push(node);
  }
  for (const node of byId.values()) visit(node);

  const schemas = new Map<NodeId, SchemaInput>();
  const partialSchemas = new Map<NodeId, PartialSchema>();
  const resolvedOperators = new Map<string, Operator>();
  for (const node of ordered) {
    const op = registry.get(node.operator);
    if (!op) {
      diagnostics.push(error(node, 'unknown-operator', `Unknown operator ${node.operator}.`));
      continue;
    }
    resolvedOperators.set(node.operator, op);
    const inputs = node.inputs.map(id => schemas.get(id));
    const validation = op.validate(node, inputs);
    diagnostics.push(...validation);
    const inferred = op.infer(node, inputs, node.inputs.map(id => partialSchemas.get(id)));
    if (inferred.partial) partialSchemas.set(node.id, inferred.partial);
    if (!hasErrors(validation)) {
      if (inferred.schema) schemas.set(node.id, inferred.schema);
      else diagnostics.push(error(node, 'unresolved-schema', 'Output schema is unresolved.'));
    }
  }
  return { nodes: ordered, schemas, partialSchemas, diagnostics, registry: resolvedOperators };
}

export function sameColumnSchema(a: ColumnSchema, b: ColumnSchema): boolean {
  return a.type === b.type && a.storage === b.storage && a.unit === b.unit && a.nullable === b.nullable &&
    sameAxis(a.entity, b.entity) && sameAxis(a.world, b.world);
}

function checkBufferShape(input: ColumnView): void {
  const layout = columnLayout(input);
  if (layout !== 'dense' && layout !== 'constant' && layout !== 'row') {
    throw new Error('Unknown column storage layout.');
  }
  const length = columnPhysicalLength(input.schema, layout, storageWidth(input));
  if (!(input.values instanceof Float64Array) || !(input.validity instanceof Uint8Array) ||
      input.values.length !== length || input.validity.length !== length) {
    throw new Error('Buffer length or type does not match the column schema.');
  }
  const rows = input.rows;
  if (rows && (!input.schema.entity || !Number.isSafeInteger(rows.stride) || rows.stride < 0 ||
      !(rows.indices instanceof Uint32Array) || rows.indices.length !== width(input.schema) ||
      rows.indices.some(index => index >= rows.stride) || new Set(rows.indices).size !== rows.indices.length)) {
    throw new Error('Row indices do not match the column schema or backing buffers.');
  }
}

function checkBufferValue(input: ColumnView, index: number): void {
  const valid = input.validity[index];
  if ((valid !== 0 && valid !== 1) || (valid === 0 && !input.schema.nullable) ||
      (valid === 1 && !Number.isFinite(input.values[index]))) {
    throw new Error(`Invalid validity or non-finite value at column offset ${index}.`);
  }
}

function checkBufferValues(input: ColumnView): void {
  const entities = width(input.schema);
  const worlds = input.schema.world?.keys.length ?? 1;
  const layout = columnLayout(input);
  if (layout === 'constant') {
    if (entities && worlds) checkBufferValue(input, 0);
    return;
  }
  const stride = storageWidth(input), indices = input.rows?.indices;
  if (layout === 'row') {
    if (!worlds) return;
    for (let entity = 0; entity < entities; entity++) checkBufferValue(input, indices ? indices[entity] : entity);
    return;
  }
  for (let world = 0; world < worlds; world++) {
    for (let entity = 0; entity < entities; entity++) {
      checkBufferValue(input, world * stride + (indices ? indices[entity] : entity));
    }
  }
}

export function allocateColumnBuffers(schema: ColumnSchema, layout: ColumnLayout = 'dense', stride = width(schema)): ColumnBuffers {
  const length = columnPhysicalLength(schema, layout, stride);
  return { values: new Float64Array(length), validity: new Uint8Array(length) };
}

function selectWorld(schema: ColumnSchema, worldId: string): ColumnSchema {
  const axis = schema.world;
  if (!axis) return schema;
  if (!axis.keys.includes(worldId)) throw new Error(`Unknown world ${worldId} on axis ${axis.id}.`);
  return { ...schema, world: { id: axis.id, keys: [worldId] } };
}

/** The plan and source views remain stable while their metadata and buffers are shared. */
export function executeDag(plan: Plan, sources: ReadonlyMap<string, ColumnView>, worldId?: string):
  { columns: ReadonlyMap<NodeId, ColumnView>; diagnostics: readonly CoreDiagnostic[] } {
  if (hasErrors(plan.diagnostics)) return { columns: new Map(), diagnostics: plan.diagnostics };
  const columns = new Map<NodeId, ColumnView>();
  const prepared = new Map<NodeId, ColumnView>();
  const executionSchemas = new Map<NodeId, ColumnSchema>();
  let current: DagNode | undefined;
  try {
    for (const node of plan.nodes) {
      current = node;
      const schema = plan.schemas.get(node.id)!;
      const op = plan.registry.get(node.operator)!;
      executionSchemas.set(node.id, worldId === undefined ? schema : selectWorld(schema, worldId));
      if (op.prepare) prepared.set(node.id, op.prepare(node, schema, sources, worldId));
    }
    for (const node of plan.nodes) {
      current = node;
      const schema = executionSchemas.get(node.id)!;
      const input = prepared.get(node.id);
      const op = plan.registry.get(node.operator)!;
      const result = op.execute(node, node.inputs.map(id => columns.get(id)!), schema, { allocate: allocateColumnBuffers, prepared: input });
      if (!sameColumnSchema(result.schema, schema)) throw new Error('Output schema differs from inference.');
      if (result !== input) {
        checkBufferShape(result);
        checkBufferValues(result);
      }
      columns.set(node.id, result);
    }
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Execution failed.';
    return { columns: new Map(), diagnostics: [...plan.diagnostics, error(current!, 'execution-failed', message)] };
  }
  return { columns, diagnostics: plan.diagnostics };
}

/** View a single world without copying. Invariant columns retain their original view. */
export function worldView(column: ColumnView, worldId: string): ColumnView {
  const axis = column.schema.world;
  if (!axis) return column;
  const schema = selectWorld(column.schema, worldId);
  if (columnLayout(column) !== 'dense') return { ...column, schema, ownership: 'inherited' };
  const stride = storageWidth(column);
  const start = axis.keys.indexOf(worldId) * stride;
  const end = start + stride;
  return {
    schema, rows: column.rows, values: column.values.subarray(start, end),
    validity: column.validity.subarray(start, end), ownership: 'inherited',
  };
}

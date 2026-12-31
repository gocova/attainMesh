import { allocateColumnBuffers, columnPhysicalLength, type ColumnSchema, type CoreDiagnostic } from './columnar.ts';
import { BatchBuffers, type BatchBufferSizing } from './batch-buffers.ts';
import {
  error, matchesFixedTable, outputColumns, schemaForTable, sameSchema, TableBatchCache,
  type DynamicUnifiedNode, type ExecutionCache, type ExtensionOperatorDefinition, type OperatorRegistry,
  type RuntimeNode, type RuntimeNodeInput, type UnifiedNode, type UnifiedSchema, type UnifiedValue,
} from './operator-contract.ts';
import { unifiedOperators } from './operator-registry.ts';
import type { InputTable, NodeId } from '../model/project.ts';

export type {
  UnifiedSchema, UnifiedValue, UnifiedNode, GeneratorScope, GenerationParams, OperatorCapabilities, OperatorId, OperatorParams,
  UnifiedOperator, RuntimeNode, OperatorDefinition, DynamicUnifiedNode, RuntimeNodeInput,
  Relationship, Lookup, TableLookup, TableRelationship, ExecutionCache,
} from './operator-contract.ts';
export { defineExtensionOperator, outputColumns, schemaForTable } from './operator-contract.ts';
export { unifiedOperators };
export { unifiedOperators as registry, unifiedOperators as operators, unifiedOperators as builtinOperators } from './operator-registry.ts';
export type JoinRuntimeNode = RuntimeNode<'table.join'>;

export interface UnifiedPlan<Node extends DynamicUnifiedNode = UnifiedNode> {
  readonly nodes: readonly Node[];
  readonly schemas: ReadonlyMap<NodeId, UnifiedSchema>;
  readonly diagnostics: readonly CoreDiagnostic[];
  readonly registry: ReadonlyMap<string, ExtensionOperatorDefinition>;
}

const runtimeSchema = (value: UnifiedValue, tables?: TableBatchCache): UnifiedSchema => value.kind === 'column'
  ? { kind: 'column', column: value.column.schema }
  : { ...tables?.schema(value.table) ?? schemaForTable(value.table), world: value.worldColumns?.values().next().value?.schema.world };

// With the built-in registry, only successfully bound built-in nodes enter the plan.
export function planUnified(nodes: readonly RuntimeNodeInput[], registry?: undefined): UnifiedPlan;
export function planUnified(nodes: readonly RuntimeNodeInput[], registry: OperatorRegistry): UnifiedPlan<DynamicUnifiedNode>;
export function planUnified(nodes: readonly RuntimeNodeInput[], registry: OperatorRegistry = unifiedOperators): UnifiedPlan<DynamicUnifiedNode> {
  const diagnostics: CoreDiagnostic[] = [], byId = new Map<NodeId, RuntimeNodeInput>(), ordered: RuntimeNodeInput[] = [];
  for (const node of nodes) {
    if (byId.has(node.id)) diagnostics.push(error(node, 'duplicate-node', 'Node IDs must be unique.'));
    else byId.set(node.id, node);
  }
  const active = new Set<NodeId>(), visited = new Set<NodeId>();
  function visit(node: RuntimeNodeInput) {
    if (active.has(node.id)) { diagnostics.push(error(node, 'cycle', 'The graph contains a dependency cycle.')); return; }
    if (visited.has(node.id)) return;
    active.add(node.id);
    for (const id of node.inputs) {
      const input = byId.get(id);
      if (input) visit(input);
      else diagnostics.push(error(node, 'missing-node', `Missing input node ${id}.`));
    }
    active.delete(node.id); visited.add(node.id); ordered.push(node);
  }
  for (const node of byId.values()) visit(node);

  const schemas = new Map<NodeId, UnifiedSchema>(), resolved = new Map<string, ExtensionOperatorDefinition>();
  const planned: DynamicUnifiedNode[] = [];
  for (const raw of ordered) {
    const definition = registry.get(raw.operator);
    if (!definition || definition.id !== raw.operator) {
      diagnostics.push(error(raw, 'unknown-operator', `Unknown operator ${raw.operator}.`));
      continue;
    }
    // The registry entry, ID, and parsed node stay paired for the lifetime of this plan.
    // Erase the parameter type at this single heterogeneous dispatch boundary.
    const op = definition as ExtensionOperatorDefinition;
    const inputs = raw.inputs.map(id => schemas.get(id)).filter((schema): schema is UnifiedSchema => schema !== undefined);
    if (inputs.length !== raw.inputs.length) {
      diagnostics.push(error(raw, 'unresolved-input', 'An input schema is unresolved.'));
      continue;
    }
    if (inputs.some(input => input.kind === 'table' && input.world) && !op.capabilities.acceptsWorldTable) {
      diagnostics.push(error(raw, 'unsupported-world-table', 'This operator cannot consume a table with world-varying columns.'));
      continue;
    }
    const parsed = op.parseParams(raw.params);
    if (!parsed.ok) {
      diagnostics.push(error(raw, parsed.code, parsed.message));
      continue;
    }
    const node = raw.params === parsed.value
      ? raw
      : { id: raw.id, operator: raw.operator, inputs: raw.inputs, params: parsed.value };
    planned.push(node);
    resolved.set(node.operator, op);
    const failures = op.validate(node, inputs);
    diagnostics.push(...failures);
    if (failures.some(diagnostic => diagnostic.severity === 'error')) continue;
    const schema = op.infer(node, inputs);
    if (schema) schemas.set(node.id, schema);
    else diagnostics.push(error(node, 'unresolved-schema', 'Output schema is unresolved.'));
  }
  return { nodes: planned, schemas, diagnostics, registry: resolved };
}

type ExecutionLimits = { readonly columnBytes: number; readonly tableRows: number };
/** Output storage is borrowed for the duration of the observer callback. */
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

export function createUnifiedBatchResources(limits: ExecutionLimits, sizing?: BatchBufferSizing) {
  const cache: ExecutionCache = { relationships: new Map(), tables: new TableBatchCache() };
  return { buffers: new BatchBuffers(limits.columnBytes, sizing), cache };
}

/** A plan and its sources belong to one run. Only the shared world axis changes between batches. */
export function createUnifiedBatchExecutor(plan: UnifiedPlan<DynamicUnifiedNode>, sources: ReadonlyMap<string, UnifiedValue>, limits: ExecutionLimits,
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
    stats: () => batch.buffers.stats(),
    execute(observe?: OutputObserver) {
      const execution = runUnified(plan, sources, limits, resources.cache, batch, observe);
      if (!execution.diagnostics.some(diagnostic => diagnostic.severity === 'error')) batch.first = false;
      return { diagnostics: execution.diagnostics, peakBytes: batch.buffers.peakBytes };
    },
  };
}

export function executeUnified(plan: UnifiedPlan<DynamicUnifiedNode>, sources: ReadonlyMap<string, UnifiedValue>, limits?: ExecutionLimits, cache?: ExecutionCache) {
  return runUnified(plan, sources, limits, cache);
}

function runUnified(plan: UnifiedPlan<DynamicUnifiedNode>, sources: ReadonlyMap<string, UnifiedValue>, limits?: ExecutionLimits, cache?: ExecutionCache,
  batch?: BatchState, observe?: OutputObserver): { outputs: ReadonlyMap<NodeId, UnifiedValue>; diagnostics: readonly CoreDiagnostic[]; cause?: unknown } {
  if (plan.diagnostics.some(diagnostic => diagnostic.severity === 'error')) return { outputs: new Map(), diagnostics: plan.diagnostics };
  const outputs = new Map<NodeId, UnifiedValue>();
  const prepared = new Map<NodeId, UnifiedValue>();
  const dynamic = batch?.dynamic ?? new Set<NodeId>();
  const remaining = batch && new Map(batch.consumers);
  const warnings: CoreDiagnostic[] = [];
  const charged = !batch && limits ? new WeakSet<ArrayBufferLike>() : undefined;
  const pendingLeases: ArrayBufferLike[] = [];
  let columnBytes = 0;
  function reserveBytes(bytes: number) {
    if (!limits) return;
    columnBytes += bytes;
    if (columnBytes > limits.columnBytes) throw new Error('Batch exceeds the column buffer budget. Reduce batch size.');
  }
  function chargeBuffer(buffer: ArrayBufferLike) {
    if (!charged || charged.has(buffer)) return;
    reserveBytes(buffer.byteLength);
    charged.add(buffer);
  }
  const allocateValues: typeof allocateColumnBuffers = batch
    ? (schema, layout, stride) => {
      const buffers = batch.buffers.allocate(schema, layout, stride);
      pendingLeases.push(buffers.values.buffer, buffers.validity.buffer);
      return buffers;
    }
    : charged ? (schema, layout, stride) => {
      const length = columnPhysicalLength(schema, layout, stride);
      reserveBytes(length * (Float64Array.BYTES_PER_ELEMENT + Uint8Array.BYTES_PER_ELEMENT));
      const pair = allocateColumnBuffers(schema, layout, stride);
      charged.add(pair.values.buffer);
      charged.add(pair.validity.buffer);
      return pair;
    } : allocateColumnBuffers;
  const allocateIndices = (length: number) => {
    if (batch) {
      const indices = batch.buffers.rowIndices(length);
      pendingLeases.push(indices.buffer);
      return indices;
    }
    reserveBytes(length * Uint32Array.BYTES_PER_ELEMENT);
    const indices = new Uint32Array(length);
    charged?.add(indices.buffer);
    return indices;
  };
  const release = (id: NodeId) => {
    const output = outputs.get(id);
    if (batch && output && !batch.invariant.has(id)) batch.buffers.release(outputColumns(output));
    outputs.delete(id);
  };
  let current: DynamicUnifiedNode | undefined;
  try {
    for (const node of plan.nodes) {
      current = node;
      if (batch && !batch.first && !batch.varying.has(node.id)) continue;
      const op = plan.registry.get(node.operator);
      if (!op) throw new Error(`Unknown operator ${node.operator}.`);
      if (!op.prepare) continue;
      const schema = plan.schemas.get(node.id);
      if (!schema) throw new Error('Runtime output schema is unresolved.');
      const value = op.prepare(node, schema, sources);
      if (value !== undefined) prepared.set(node.id, value);
    }
    for (const node of plan.nodes) {
      current = node;
      const invariant = !!batch && !batch.varying.has(node.id);
      if (invariant && !batch.first) {
        const output = batch.invariant.get(node.id);
        if (output) outputs.set(node.id, output);
        continue;
      }
      const operator = plan.registry.get(node.operator);
      if (!operator) throw new Error(`Unknown operator ${node.operator}.`);
      const inputValues = node.inputs.map(id => {
        const value = outputs.get(id);
        if (!value) throw new Error(`Missing output for input ${id}.`);
        return value;
      });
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
      if (limits && operator.capabilities.tableRowLimit) {
        const predicted = operator.capabilities.tableRowLimit(node, inputValues);
        if (predicted !== undefined && predicted > limits.tableRows) {
          throw new Error(`Simulation tables are limited to ${limits.tableRows} rows.`);
        }
      }
      const result = operator.execute(node, inputValues, expected, prepared.get(node.id), cache, allocateValues, allocateIndices);
      prepared.delete(node.id);
      // Sources and extensions can return buffers that bypass the allocation callbacks.
      if (charged) {
        for (const column of outputColumns(result)) {
          chargeBuffer(column.values.buffer);
          chargeBuffer(column.validity.buffer);
          if (column.rows) chargeBuffer(column.rows.indices.buffer);
        }
      }
      if (limits && result.kind === 'table' && result.table.rows.length > limits.tableRows) {
        throw new Error(`Simulation tables are limited to ${limits.tableRows} rows.`);
      }
      if (result.kind === 'table' && operator.capabilities.tableWarnings) {
        warnings.push(...operator.capabilities.tableWarnings(node, result.table).map(diagnostic => ({ ...diagnostic, node: node.id })));
      }
      const matches = !cache?.tables && expected.kind === 'table' && !expected.dynamicRows && result.kind === 'table'
        ? matchesFixedTable(expected, result)
        : sameSchema(expected, runtimeSchema(result, cache?.tables));
      if (!matches) throw new Error('Output schema differs from inference.');
      batch?.buffers.retain(outputColumns(result), pendingLeases);
      outputs.set(node.id, result);
      if (batch && remaining) {
        pendingLeases.length = 0;
        if (invariant && batch.shared.has(node.id)) batch.invariant.set(node.id, result);
        observe?.(node.id, result, invariant);
        for (const id of node.inputs) {
          const uses = (remaining.get(id) ?? 1) - 1;
          if (uses) remaining.set(id, uses);
          else release(id);
        }
        if (!remaining.has(node.id)) release(node.id);
      }
    }
    return { outputs, diagnostics: [...plan.diagnostics, ...warnings] };
  } catch (cause) {
    if (batch) {
      if (pendingLeases.length) batch.buffers.abandon(pendingLeases);
      for (const id of outputs.keys()) release(id);
      // Only the first successful batch can establish the executor's invariant outputs.
      if (batch.first) {
        for (const value of batch.invariant.values()) batch.buffers.release(outputColumns(value));
        batch.invariant.clear();
      }
    }
    return {
      outputs: new Map(),
      diagnostics: [...plan.diagnostics, error(current ?? { id: (plan.nodes[0]?.id ?? '') as NodeId }, 'execution-failed', cause instanceof Error ? cause.message : 'Execution failed.')],
      cause,
    };
  }
}

import { readColumnValue, type ColumnView } from './columnar.ts';
import { compileDistribution } from './generators.ts';
import { executeUnified, outputColumns, unifiedOperators, type UnifiedPlan, type UnifiedValue } from './unified.ts';
import { prepareGeneratedColumn, requireBindingValue, withParameters } from '../model/generated-column.ts';
import { compileGeneratorSource } from '../model/generator.ts';
import type { Column, ColumnId, InputTable, NodeId } from '../model/project.ts';

const arithmetic = new Set(['add', 'subtract', 'multiply', 'divide', 'max', 'gt', 'gte', 'lt', 'lte', 'eq', 'select']);
const rowLocal = new Set(['table.generate-column', 'table.view', 'table.column', 'generator.draw', 'publish', 'consume', ...arithmetic]);

type Value = number | null;
type ReadRow = (row: number) => Value;
type Sample = (world: string, index: number) => number;
type Operand = { kind: 'scalar'; value: Value } | { kind: 'row'; offset: number } |
  { kind: 'column'; column: ColumnView } | Cell;
type Computation = { samplers: Sample[] } | { operator: string; inputs: readonly Operand[] };
interface Cell {
  readonly kind: 'cell';
  readonly index: number;
  readonly computation: Computation;
  readonly summaries: Value[][];
  lastUse: number;
  slot: number;
}
interface Table {
  readonly base: InputTable;
  readonly columns: readonly Column[];
  readonly generated: ReadonlyMap<ColumnId, Operand>;
}
interface Summary {
  readonly node: NodeId;
  readonly kind: 'table' | 'column';
  readonly rows: number;
  readonly values?: Value[];
}

function evaluate(operator: string, inputs: readonly Operand[], row: number,
  read: (operand: Operand, row: number) => Value): Value {
  const a = read(inputs[0], row);
  if (a === null) return null;
  if (operator === 'select') {
    if (a !== 0 && a !== 1) throw new Error('Select condition must be 0 or 1.');
    return read(inputs[a === 1 ? 1 : 2], row);
  }
  const b = read(inputs[1], row);
  if (b === null) return null;
  let result: number;
  switch (operator) {
    case 'add': result = a + b; break;
    case 'subtract': result = a - b; break;
    case 'multiply': result = a * b; break;
    case 'divide': if (b === 0) return null; result = a / b; break;
    case 'max': result = Math.max(a, b); break;
    case 'gt': return Number(a > b);
    case 'gte': return Number(a >= b);
    case 'lt': return Number(a < b);
    case 'lte': return Number(a <= b);
    case 'eq': return Number(a === b);
    default: throw new Error('Unknown arithmetic operator.');
  }
  if (!Number.isFinite(result)) throw new Error('Arithmetic produced a non-finite value.');
  return result;
}

function backingBytes(outputs: Iterable<UnifiedValue>): number {
  const buffers = new Set<ArrayBufferLike>();
  for (const output of outputs) {
    for (const column of outputColumns(output)) {
      buffers.add(column.values.buffer);
      buffers.add(column.validity.buffer);
      if (column.rows) buffers.add(column.rows.indices.buffer);
    }
  }
  return [...buffers].reduce((bytes, buffer) => bytes + buffer.byteLength, 0);
}

/** Prepare a bounded, row-local simulation. Ineligible graphs use the checked executor. */
export function createPlannedWorker(
  plan: UnifiedPlan,
  sources: ReadonlyMap<string, UnifiedValue>,
  limits: { readonly columnBytes: number; readonly tableRows: number; readonly previewRows: number },
  worlds: readonly string[],
  wanted: ReadonlySet<NodeId>,
) {
  if (plan.diagnostics.some(item => item.severity === 'error')) return;
  const varying = new Set<NodeId>();
  const invariantNodes: UnifiedPlan['nodes'][number][] = [];
  for (const node of plan.nodes) {
    const schema = plan.schemas.get(node.id);
    if (!schema || plan.registry.get(node.operator) !== unifiedOperators.get(node.operator)) return;
    if (schema.kind === 'table' && schema.dynamicRows) return;
    const axis = schema.kind === 'column' ? schema.column.world : schema.world;
    if (axis && axis.keys !== worlds) return;
    if (axis || node.inputs.some(id => varying.has(id))) {
      if (!rowLocal.has(node.operator)) return;
      varying.add(node.id);
    } else invariantNodes.push(node);
  }
  if (!varying.size) return;

  const invariant = executeUnified({ ...plan, nodes: invariantNodes }, sources, limits);
  if (invariant.diagnostics.length) return;

  const tables = new Map<NodeId, Table>();
  const operands = new Map<NodeId, Operand>();
  for (const [id, output] of invariant.outputs) {
    if (output.kind === 'table') {
      tables.set(id, { base: output.table, columns: output.table.columns, generated: new Map() });
    } else {
      const column = output.column;
      operands.set(id, column.schema.entity
        ? { kind: 'column', column }
        : { kind: 'scalar', value: readColumnValue(column, 0, 0) });
    }
  }

  let rows: InputTable['rows'] | undefined;
  const useRows = (table: Table) => {
    rows ??= table.base.rows;
    return rows === table.base.rows || (rows.length === table.base.rows.length &&
      rows.every((row, index) => row.key === table.base.rows[index].key));
  };

  const rowInitializers: (() => void)[] = [];
  const cells: Cell[] = [];
  let rowCapacity = 0;
  let values: Float64Array;
  let validity: Uint8Array;
  const readOperand = (operand: Operand, row: number): Value => {
    if (operand.kind === 'scalar') return operand.value;
    if (operand.kind === 'row') {
      const index = operand.offset + row;
      return validity[index] ? values[index] : null;
    }
    if (operand.kind === 'cell') return validity[operand.slot] ? values[operand.slot] : null;
    return readColumnValue(operand.column, 0, row);
  };
  const writeAt = (index: number, value: Value) => {
    validity[index] = value === null ? 0 : 1;
    if (value !== null) values[index] = value;
  };
  const rowVector = (length: number, read: ReadRow): Operand => {
    const start = rowCapacity;
    rowCapacity += length;
    rowInitializers.push(() => {
      for (let row = 0; row < length; row++) writeAt(start + row, read(row));
    });
    return { kind: 'row', offset: start };
  };
  const constant = (value: Value): Operand => ({ kind: 'scalar', value });
  const cell = (computation: Computation): Operand => {
    const index = cells.length;
    const operand: Cell = { kind: 'cell', computation, index, lastUse: index, slot: -1, summaries: [] };
    cells.push(operand);
    return operand;
  };
  const draw = (samplers: Sample[]) => cell({ samplers });

  try {
    for (const node of plan.nodes) {
      if (!varying.has(node.id)) continue;
      const table = tables.get(node.inputs[0]);
      const schema = plan.schemas.get(node.id);
      switch (node.operator) {
        case 'table.generate-column': {
          if (!table || !useRows(table) || schema?.kind !== 'table') return;
          const { command, generation } = node.params;
          const { base, inputs } = prepareGeneratedColumn(command, table.columns, generation.variables);
          if (inputs.some(binding => table.generated.has(binding.column))) return;
          const distribution = (row: InputTable['rows'][number]) => withParameters(base,
            new Map(inputs.map(binding => [binding.key, requireBindingValue(row.cells[binding.column], binding.type, binding.key)])));
          let operand: Operand;
          if (base.kind === 'fixed') {
            const binding = inputs[0];
            operand = binding ? rowVector(table.base.rows.length, row => {
              const value = requireBindingValue(table.base.rows[row].cells[binding.column], binding.type, binding.key);
              if (typeof value !== 'number') throw new Error('Use finite numeric parameters and a boolean zero clamp.');
              return value;
            })
              : constant(base.parameters.value);
          } else {
            operand = draw(table.base.rows.map(row => compileDistribution(inputs.length ? distribution(row) : base,
              { seed: generation.seed, binding: node.id, stream: 'generate-column', source: row.key })));
          }
          tables.set(node.id, {
            base: table.base, columns: schema.columns, generated: new Map(table.generated).set(command.id, operand),
          });
          break;
        }
        case 'table.view':
          if (!table) return;
          tables.set(node.id, table);
          break;
        case 'table.column': {
          if (!table || !useRows(table) || schema?.kind !== 'column') return;
          const { column } = node.params;
          const generated = table.generated.get(column);
          if (schema.column.world && !generated) return;
          operands.set(node.id, generated ?? rowVector(table.base.rows.length, row => {
            const value = table.base.rows[row].cells[column];
            if (value == null) return null;
            if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Table contains an invalid numeric value.');
            return value;
          }));
          break;
        }
        case 'generator.draw': {
          if (!table || !useRows(table)) return;
          const { resolved, seed } = node.params.generator;
          const base = resolved.asset.distribution;
          const fixed = base.kind === 'fixed' &&
            [...resolved.bySource.values()].every(distribution => distribution.kind === 'fixed');
          if (fixed && !resolved.bySource.size) {
            operands.set(node.id, constant(base.parameters.value));
          } else if (fixed) {
            operands.set(node.id, rowVector(table.base.rows.length, row => {
              const override = resolved.bySource.get(table.base.rows[row].key);
              return override?.kind === 'fixed' ? override.parameters.value : base.parameters.value;
            }));
          } else {
            operands.set(node.id, draw(table.base.rows.map(row => compileGeneratorSource(resolved, seed, row.key))));
          }
          break;
        }
        case 'publish':
        case 'consume': {
          const input = operands.get(node.inputs[0]);
          if (!input) return;
          operands.set(node.id, input);
          break;
        }
        default: {
          const inputs = node.inputs.map(id => operands.get(id));
          if (!arithmetic.has(node.operator) || inputs.some(input => input === undefined) || schema?.kind !== 'column') return;
          const bindings = inputs as Operand[];
          const length = schema.column.entity?.keys.length ?? 1;
          const read = (row: number) => evaluate(node.operator, bindings, row, readOperand);
          if (bindings.some(input => input.kind === 'cell')) {
            for (const input of bindings) if (input.kind === 'cell') input.lastUse = cells.length;
            operands.set(node.id, cell({ operator: node.operator, inputs: bindings }));
          } else if (bindings.some(input => input.kind !== 'scalar')) {
            operands.set(node.id, rowVector(length, read));
          } else {
            const operand: Operand = { kind: 'scalar', value: null };
            if (length) rowInitializers.push(() => { operand.value = read(0); });
            operands.set(node.id, operand);
          }
        }
      }
    }
    if (!rows) return;
    const rowCount = rows.length;

    // The fused schedule writes one cell at a time. Aliases share their producer's slot,
    // and summary values are copied before the producing slot can be reused.
    const releases: number[][] = Array.from({ length: cells.length }, () => []);
    const free: number[] = [];
    let capacity = rowCapacity;
    for (const operand of cells) {
      operand.slot = free.pop() ?? capacity++;
      releases[operand.lastUse].push(operand.slot);
      free.push(...releases[operand.index]);
    }

    const targets = new Map<NodeId, { rows: number; operand?: Operand }>();
    let summaryBytes = 0;
    for (const id of wanted) {
      const schema = plan.schemas.get(id);
      if (!schema) return;
      const table = tables.get(id);
      let targetRows: number;
      let operand: Operand | undefined;
      if (table) {
        targetRows = table.base.rows.length;
        operand = [...table.generated.values()].at(-1);
      } else if (schema.kind === 'column') {
        targetRows = schema.column.entity?.keys.length ?? 1;
        operand = operands.get(id);
        if (!operand) return;
      } else return;
      if (operand) summaryBytes += Math.min(targetRows, limits.previewRows) * Float64Array.BYTES_PER_ELEMENT;
      targets.set(id, { rows: targetRows, operand });
    }

    const valueBytes = capacity * Float64Array.BYTES_PER_ELEMENT;
    // Summary slots are a logical eight-byte charge. They escape as ordinary JS arrays.
    const peakBytes = backingBytes(invariant.outputs.values()) + valueBytes + capacity + summaryBytes;
    if (peakBytes > limits.columnBytes) return;
    const scratch = new ArrayBuffer(valueBytes + capacity);
    values = new Float64Array(scratch, 0, capacity);
    validity = new Uint8Array(scratch, valueBytes, capacity);
    for (const initialize of rowInitializers) initialize();

    const summaries = new Map<NodeId, Summary>();
    for (const [node, { rows, operand }] of targets) {
      if (!operand) {
        summaries.set(node, { node, kind: 'table', rows });
        continue;
      }
      const count = Math.min(rows, limits.previewRows);
      const summary = operand.kind === 'cell' ? Array<Value>(count).fill(null)
        : Array.from({ length: count }, (_, row) => readOperand(operand, row));
      if (operand.kind === 'cell') operand.summaries.push(summary);
      summaries.set(node, { node, kind: 'column', rows, values: summary });
    }

    return {
      summaries,
      peakBytes,
      execute(finalWorld?: number) {
        if (!cells.length || !rowCount) return;
        for (let world = 0; world < worlds.length; world++) {
          const worldKey = worlds[world];
          const report = world === finalWorld;
          for (let row = 0; row < rowCount; row++) {
            for (let index = 0; index < cells.length; index++) {
              const operand = cells[index];
              const computation = operand.computation;
              const value = 'samplers' in computation ? computation.samplers[row](worldKey, 0)
                : evaluate(computation.operator, computation.inputs, row, readOperand);
              validity[operand.slot] = value === null ? 0 : 1;
              if (value !== null) values[operand.slot] = value;
              if (report) {
                for (const summary of operand.summaries) if (row < summary.length) summary[row] = value;
              }
            }
          }
        }
      },
    };
  } catch {
    // Checked execution owns validation and the order of diagnostics.
    return;
  }
}

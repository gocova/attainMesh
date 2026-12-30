import {
  allocateColumnBuffers, operators as numericOperators, type ColumnSchema, type ColumnView,
  type DagNode, type Operator as NumericOperator,
} from '../columnar.ts';
import {
  defineOperator, isRecord, parseError, parseNoParams, parseOk,
  type OperatorDefinition, type ParseResult, type UnifiedSchema, type UnifiedValue,
} from '../operator-contract.ts';

const requireKernel = (id: string): NumericOperator => {
  const kernel = numericOperators.get(id);
  if (!kernel) throw new Error(`Missing numeric kernel ${id}.`);
  return kernel;
};

const parseNumericNoParams = (raw: unknown) => parseNoParams(raw);

const numericSchemas = (inputs: readonly UnifiedSchema[]) =>
  inputs.map(input => input.kind === 'column' ? input.column : undefined);

function parseSourceParams(raw: unknown): ParseResult<{ readonly source: string; readonly schema: ColumnSchema }> {
  if (!isRecord(raw) || typeof raw.source !== 'string' || !raw.source.trim() || raw.schema == null || typeof raw.schema !== 'object') {
    return parseError('incomplete-source', 'Source requires a name and schema.');
  }
  return parseOk(raw as { readonly source: string; readonly schema: ColumnSchema });
}

type NumericId =
  'source' | 'add' | 'subtract' | 'multiply' | 'divide' | 'max' | 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'select';

function numericDefinition<K extends NumericId>(id: K,
  parseParams: OperatorDefinition<K>['parseParams']): OperatorDefinition<K> {
  const kernel = requireKernel(id);
  const prepare = kernel.prepare;
  return defineOperator<K>({
    id, capabilities: {}, parseParams,
    infer(node: DagNode, inputs) {
      const schema = kernel.infer(node, numericSchemas(inputs), inputs.map(() => undefined)).schema;
      return schema ? { kind: 'column', column: schema } : undefined;
    },
    validate(node: DagNode, inputs) { return kernel.validate(node, numericSchemas(inputs)); },
    ...(prepare ? {
      prepare(node: DagNode, schema: UnifiedSchema, sources: ReadonlyMap<string, UnifiedValue>) {
        if (schema.kind !== 'column') throw new Error('Expected a numeric schema.');
        const numericSources = new Map<string, ColumnView>();
        for (const [key, value] of sources) if (value.kind === 'column') numericSources.set(key, value.column);
        return { kind: 'column' as const, column: prepare(node, schema.column, numericSources) };
      },
    } : {}),
    execute(node: DagNode, inputs, schema, prepared, _cache, allocate) {
      if (schema.kind !== 'column') throw new Error('Expected a numeric schema.');
      const columns = inputs.map(value => {
        if (value.kind !== 'column') throw new Error('Expected a numeric input.');
        return value.column;
      });
      const column = kernel.execute(node, columns, schema.column, {
        prepared: prepared?.kind === 'column' ? prepared.column : undefined,
        allocate: allocate ?? allocateColumnBuffers,
      });
      return { kind: 'column', column };
    },
  });
}

export const numericOperatorDefinitions = {
  source: numericDefinition('source', parseSourceParams),
  add: numericDefinition('add', parseNumericNoParams),
  subtract: numericDefinition('subtract', parseNumericNoParams),
  multiply: numericDefinition('multiply', parseNumericNoParams),
  divide: numericDefinition('divide', parseNumericNoParams),
  max: numericDefinition('max', parseNumericNoParams),
  gt: numericDefinition('gt', parseNumericNoParams),
  gte: numericDefinition('gte', parseNumericNoParams),
  lt: numericDefinition('lt', parseNumericNoParams),
  lte: numericDefinition('lte', parseNumericNoParams),
  eq: numericDefinition('eq', parseNumericNoParams),
  select: numericDefinition('select', parseNumericNoParams),
};

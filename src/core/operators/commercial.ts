import { allocateColumnBuffers, columnOffset, validAxis } from '../columnar.ts';
import {
  defineOperator, error, getTable, isRecord, parseError, parseOk,
  type ExecutionCache, type Lookup, type OperatorDefinition, type ParseResult, type PublicationParams,
  type Relationship, type TableRelationship, type UnifiedSchema, type UnifiedValue,
} from '../operator-contract.ts';
import type { NodeId } from '../../model/project.ts';

function parseConstantParams(raw: unknown): ParseResult<{ readonly constant: { readonly value: number; readonly unit: string } }> {
  if (!isRecord(raw) || !isRecord(raw.constant)) {
    return parseError('invalid-constant', 'A constant requires a finite value and a unit.');
  }
  return parseOk({ constant: raw.constant as unknown as { readonly value: number; readonly unit: string } });
}

const constantDefinition: OperatorDefinition<'constant'> = defineOperator({
  id: 'constant', capabilities: {}, parseParams: parseConstantParams,
  infer(node) {
    const config = node.params.constant;
    return { kind: 'column', column: { type: 'number', storage: 'float64', unit: config.unit, nullable: false } };
  },
  validate(node) {
    const config = node.params.constant;
    return node.inputs.length === 0 && config && Number.isFinite(config.value) && typeof config.unit === 'string' && config.unit.trim()
      ? [] : [error(node, 'invalid-constant', 'A constant requires a finite value and a unit.')];
  },
  execute(node, _inputs, schema, _prepared, _cache, allocate = allocateColumnBuffers) {
    if (schema.kind !== 'column') throw new Error('Expected a numeric constant schema.');
    const { values, validity } = allocate(schema.column);
    values[0] = node.params.constant.value;
    validity[0] = 1;
    return { kind: 'column', column: { schema: schema.column, values, validity, ownership: 'produced' } };
  },
});

function parseLookupParams(raw: unknown): ParseResult<{ readonly lookup: Lookup }> {
  if (!isRecord(raw) || !isRecord(raw.lookup)) {
    return parseError('invalid-lookup', 'Lookup needs a source entity column and a valid target axis.');
  }
  return parseOk({ lookup: raw.lookup as unknown as Lookup });
}

const lookupDefinition: OperatorDefinition<'lookup'> = defineOperator({
  id: 'lookup', capabilities: {}, parseParams: parseLookupParams,
  infer(node, inputs) {
    const input = inputs[0], lookup = node.params.lookup;
    if (input?.kind !== 'column' || !input.column.entity || !lookup || !validAxis(lookup.target)) return;
    return { kind: 'column', column: { ...input.column, entity: lookup.target, nullable: true } };
  },
  validate(node, inputs) {
    const input = inputs[0], lookup = node.params.lookup;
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
    const lookup = node.params.lookup, source = input.column, sourceAxis = source.schema.entity;
    if (!sourceAxis) throw new Error('Expected a lookup column.');
    const sources = new Map(sourceAxis.keys.map((key, index) => [key, index]));
    const targets = new Map(lookup.target.keys.map((key, index) => [key, index]));
    const indices = lookup.keys.map(pair => {
      const from = sources.get(pair.source), to = targets.get(pair.target);
      if (from === undefined || to === undefined) throw new Error('Lookup keys must exist and each target can have only one match.');
      return { from, to };
    });
    const { values, validity } = allocate(schema.column);
    const worlds = schema.column.world?.keys.length ?? 1;
    for (let world = 0; world < worlds; world++) {
      for (const pair of indices) {
        const from = columnOffset(source, world, pair.from);
        const to = world * lookup.target.keys.length + pair.to;
        if (!source.validity[from]) continue;
        values[to] = source.values[from];
        validity[to] = 1;
      }
    }
    return { kind: 'column', column: { schema: schema.column, values, validity, ownership: 'produced' } };
  },
});

function parseRelationshipParams(raw: unknown): ParseResult<{ readonly relationship: Relationship }> {
  if (!isRecord(raw) || !isRecord(raw.relationship)) {
    return parseError('invalid-relationship', 'Allocation requires an entity column and a valid target relationship.');
  }
  return parseOk({ relationship: raw.relationship as unknown as Relationship });
}

function allocationDiagnostics(node: { readonly id: NodeId }, sourceKeys: readonly string[], relationship: Relationship, grouped: boolean) {
  if (!validAxis(relationship.target) || !Array.isArray(relationship.links) ||
      !['null', 'error'].includes(relationship.missing)) {
    return [error(node, 'invalid-relationship', 'Allocation requires an entity column and a valid target relationship.')];
  }
  const sourceKeysSet = new Set(sourceKeys), targetKeys = new Set(relationship.target.keys);
  const pairs = new Set<string>(), totals = new Map<string, number>();
  for (const link of relationship.links) {
    if (!link || typeof link.source !== 'string' || typeof link.target !== 'string') {
      return [error(node, 'invalid-relationship', 'Relationship source and target keys must be strings.')];
    }
    const pair = JSON.stringify([link.source, link.target]);
    if (!sourceKeysSet.has(link.source) || !targetKeys.has(link.target) || pairs.has(pair) ||
        !Number.isFinite(link.weight) || link.weight < 0) {
      return [error(node, 'invalid-relationship', 'Relationship keys must exist, pairs must be unique, and weights must be finite and nonnegative.')];
    }
    if (grouped && (link.weight !== 1 || totals.has(link.source))) {
      return [error(node, 'invalid-group', 'Each source must map to exactly one group with weight one.')];
    }
    pairs.add(pair);
    totals.set(link.source, (totals.get(link.source) ?? 0) + link.weight);
  }
  if ([...totals.values()].some(total => Math.abs(total - 1) > 1e-12)) {
    return [error(node, 'invalid-weights', 'Weights for each linked source must sum to one.')];
  }
  if (relationship.missing === 'error' && sourceKeys.some(key => !totals.has(key))) {
    return [error(node, 'missing-relationship', 'Every source must have an allocation relationship.')];
  }
  return [];
}

function executeAllocation(node: { readonly id: NodeId }, inputs: readonly UnifiedValue[],
  schema: UnifiedSchema, _prepared: UnifiedValue | undefined,
  cache: ExecutionCache | undefined, allocate: typeof allocateColumnBuffers, relationship: Relationship) {
  const input = inputs[0];
  if (input?.kind !== 'column' || schema.kind !== 'column') throw new Error('Expected an allocation column.');
  const sourceAxis = input.column.schema.entity;
  if (!sourceAxis) throw new Error('Expected an allocation column.');
  const cacheKey = JSON.stringify([node.id, sourceAxis, relationship]);
  let links = cache?.relationships.get(cacheKey);
  if (!links) {
    const sourceIndex = new Map(sourceAxis.keys.map((key, index) => [key, index]));
    const targetIndex = new Map(relationship.target.keys.map((key, index) => [key, index]));
    links = relationship.links.map(link => {
      const source = sourceIndex.get(link.source), target = targetIndex.get(link.target);
      if (source === undefined || target === undefined) throw new Error('Allocation relationship keys are unavailable.');
      return { source, target, weight: link.weight };
    });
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
  return { kind: 'column' as const, column: { schema: schema.column, values, validity, ownership: 'produced' as const } };
}

function allocationDefinition<K extends 'allocate' | 'group.sum'>(id: K): OperatorDefinition<K> {
  const grouped = id === 'group.sum';
  return defineOperator<K>({
    id, capabilities: {}, parseParams: parseRelationshipParams,
    infer(node, inputs) {
      const input = inputs[0], relationship = node.params.relationship;
      if (input?.kind !== 'column' || !input.column.entity || !validAxis(relationship.target)) return;
      return { kind: 'column', column: { ...input.column, entity: relationship.target, nullable: true } };
    },
    validate(node, inputs) {
      const input = inputs[0], relationship = node.params.relationship;
      if (node.inputs.length !== 1 || input?.kind !== 'column' || !input.column.entity || !relationship) {
        return [error(node, 'invalid-relationship', 'Allocation requires an entity column and a valid target relationship.')];
      }
      return allocationDiagnostics(node, input.column.entity.keys, relationship, grouped);
    },
    execute(node, inputs, schema, prepared, cache, allocate = allocateColumnBuffers) {
      return executeAllocation(node, inputs, schema, prepared, cache, allocate, node.params.relationship);
    },
  });
}

function parseTableRelationshipParams(raw: unknown): ParseResult<{ readonly tableRelationship: TableRelationship }> {
  if (!isRecord(raw) || !isRecord(raw.tableRelationship)) {
    return parseError('invalid-relationship-table', 'Provide a numeric entity column and a relationship table with text keys and ratio weights.');
  }
  return parseOk({ tableRelationship: raw.tableRelationship as unknown as TableRelationship });
}

function tableAllocationDefinition<K extends 'allocate.table' | 'group.sum.table'>(id: K): OperatorDefinition<K> {
  const grouped = id === 'group.sum.table';
  return defineOperator<K>({
    id, capabilities: {}, parseParams: parseTableRelationshipParams,
    infer(node, inputs) {
      const column = inputs[0], table = getTable(inputs[1]), config = node.params.tableRelationship;
      if (column?.kind !== 'column' || !column.column.entity || !table || !validAxis(config.target)) return;
      return { kind: 'column', column: { ...column.column, entity: config.target, nullable: true } };
    },
    validate(node, inputs) {
      const input = inputs[0], table = getTable(inputs[1]), config = node.params.tableRelationship;
      if (node.inputs.length !== 2 || input?.kind !== 'column' || !input.column.entity || !table || !config ||
          !validAxis(config.target) || !['null', 'error'].includes(config.missing) ||
          table.columns.find(column => column.id === config.sourceKey)?.type !== 'text' ||
          table.columns.find(column => column.id === config.targetKey)?.type !== 'text' ||
          (id === 'allocate.table' && (!config.weight || table.columns.find(column => column.id === config.weight)?.type !== 'ratio'))) {
        return [error(node, 'invalid-relationship-table', 'Provide a numeric entity column and a relationship table with text keys and ratio weights.')];
      }
      return [];
    },
    execute(node, inputs, schema, prepared, cache, allocate = allocateColumnBuffers) {
      const input = inputs[0], table = inputs[1], config = node.params.tableRelationship;
      if (input?.kind !== 'column' || table?.kind !== 'table') throw new Error('Expected a column and relationship table.');
      const links = table.table.rows.map(row => {
        const source = row.cells[config.sourceKey], target = row.cells[config.targetKey];
        const weight = grouped ? 1 : config.weight ? row.cells[config.weight] : undefined;
        if (typeof source !== 'string' || typeof target !== 'string' || typeof weight !== 'number') {
          throw new Error('Relationship keys and weights must be present and correctly typed.');
        }
        return { source, target, weight };
      });
      const relationship: Relationship = { target: config.target, missing: config.missing, links };
      const failures = allocationDiagnostics(node, input.column.schema.entity?.keys ?? [], relationship, grouped);
      if (failures.length) throw new Error(failures.map(failure => failure.message).join(' '));
      return executeAllocation(node, inputs, schema, prepared, cache, allocate, relationship);
    },
  });
}

function parsePublicationParams(raw: unknown): ParseResult<PublicationParams | undefined> {
  if (raw === undefined) return parseOk(undefined);
  if (!isRecord(raw) || Object.keys(raw).some(key => !['publication', 'publicationName', 'publicationScope'].includes(key)) ||
      (raw.publication !== undefined && typeof raw.publication !== 'string') ||
      (raw.publicationName !== undefined && typeof raw.publicationName !== 'string') ||
      (raw.publicationScope !== undefined && typeof raw.publicationScope !== 'string')) {
    return parseError('invalid-publication', 'Publication requires valid name, scope and reference parameters.');
  }
  return parseOk(raw as PublicationParams);
}

function publicationDefinition<K extends 'publish' | 'consume'>(id: K): OperatorDefinition<K> {
  return defineOperator<K>({
    id, capabilities: {}, parseParams: parsePublicationParams,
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
  });
}

export const commercialDefinitions = {
  constant: constantDefinition,
  lookup: lookupDefinition,
  allocate: allocationDefinition('allocate'),
  'group.sum': allocationDefinition('group.sum'),
  'allocate.table': tableAllocationDefinition('allocate.table'),
  'group.sum.table': tableAllocationDefinition('group.sum.table'),
  publish: publicationDefinition('publish'),
  consume: publicationDefinition('consume'),
};

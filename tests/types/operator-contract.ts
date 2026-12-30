import { defineExtensionOperator, type RuntimeNode, type UnifiedNode } from '../../src/core/unified.ts';
import type { ColumnId, NodeId } from '../../src/model/project.ts';
import type { Relationship, TableRelationship, PublicationParams } from '../../src/core/operator-contract.ts';

declare const id: NodeId;
declare const column: ColumnId;

const validSource: RuntimeNode<'source'> = { id, operator: 'source', inputs: [], params: { source: 's', schema: { type: 'number', storage: 'float64', unit: 'ratio', nullable: false } } };
// @ts-expect-error A numeric source requires its schema and name parameters.
const missingSource: RuntimeNode<'source'> = { id, operator: 'source', inputs: [] };
// @ts-expect-error A source cannot carry another operator's parameters.
const wrongSourceParams: RuntimeNode<'source'> = { id, operator: 'source', inputs: [], params: { constant: { value: 1, unit: 'ratio' } } };

const validParameterless: RuntimeNode<'add'> = { id, operator: 'add', inputs: [] };
const validParameterlessExplicit: RuntimeNode<'multiply'> = { id, operator: 'multiply', inputs: [], params: undefined };
// @ts-expect-error A parameterless operator has an explicit no-parameter contract.
const parameterlessWithParams: RuntimeNode<'add'> = { id, operator: 'add', inputs: [], params: { value: 1 } };

const validFilter: RuntimeNode<'table.filter'> = { id, operator: 'table.filter', inputs: [], params: {
  command: { kind: 'filter', column, operator: 'eq', value: 'x' },
} };
const wrongFilterCommand: RuntimeNode<'table.filter'> = { id, operator: 'table.filter', inputs: [], params: {
  // @ts-expect-error A table command operator only accepts its matching command variant.
  command: { kind: 'range', row: 0, column: 0, values: [] },
} };
const wrongRangeCommand: RuntimeNode<'table.range'> = { id, operator: 'table.range', inputs: [], params: {
  // @ts-expect-error A range command requires a range variant, not a filter.
  command: { kind: 'filter', column, operator: 'eq', value: 'x' },
} };
// @ts-expect-error Generate column needs both its recipe and simulation scope.
const missingGeneration: RuntimeNode<'table.generate-column'> = { id, operator: 'table.generate-column', inputs: [], params: {
  command: { kind: 'generate-column', id: column, label: 'Draw', bindings: [], distribution: { kind: 'fixed', parameters: { value: 1 } } },
} };

const relationship: Relationship = { target: { id: 'target', keys: [] }, links: [], missing: 'null' };
const tableRelationship: TableRelationship = { target: { id: 'target', keys: [] }, sourceKey: column, targetKey: column, missing: 'null' };
const validAliasAllocate: RuntimeNode<'allocate'> = { id, operator: 'allocate', inputs: [], params: { relationship } };
const validAliasGroupSum: RuntimeNode<'group.sum'> = { id, operator: 'group.sum', inputs: [], params: { relationship } };
const validAliasTableAllocate: RuntimeNode<'allocate.table'> = { id, operator: 'allocate.table', inputs: [], params: { tableRelationship } };
const validAliasGroupSumTable: RuntimeNode<'group.sum.table'> = { id, operator: 'group.sum.table', inputs: [], params: { tableRelationship } };
// @ts-expect-error Aliases sharing behavior share their runtime parameter shape.
const wrongAliasShape: RuntimeNode<'group.sum'> = { id, operator: 'group.sum', inputs: [], params: { tableRelationship } };

const publication: PublicationParams = { publicationName: 'revenue', publicationScope: 'source' };
const validPublish: RuntimeNode<'publish'> = { id, operator: 'publish', inputs: [] };
const validConsume: RuntimeNode<'consume'> = { id, operator: 'consume', inputs: [], params: publication };
// @ts-expect-error Publication parameters are an object, not a numeric constant.
const wrongPublication: RuntimeNode<'publish'> = { id, operator: 'publish', inputs: [], params: { constant: { value: 1, unit: 'ratio' } } };

const validTableJoin: RuntimeNode<'table.join'> = { id, operator: 'table.join', inputs: [], params: {
  command: { kind: 'join', rules: [], columns: [] },
} };
const wrongJoinCommand: RuntimeNode<'table.join'> = { id, operator: 'table.join', inputs: [], params: {
  // @ts-expect-error Join cannot use a concat command.
  command: { kind: 'concat', mode: 'append', mappings: [], includeUnmatched: true, columns: [] },
} };

const validUnified: UnifiedNode = { id, operator: 'table.filter', inputs: [], params: {
  command: { kind: 'filter', column, operator: 'eq', value: 'x' },
} };
const validUnifiedParameterless: UnifiedNode = { id, operator: 'select', inputs: [] };
const wrongUnified: UnifiedNode = { id, operator: 'table.filter', inputs: [], params: {
  // @ts-expect-error The UnifiedNode union rejects a mismatched operator/parameter pair.
  command: { kind: 'join', rules: [], columns: [] },
} };

// @ts-expect-error A subset of operator IDs still preserves the ID/params relationship.
const unpaired: RuntimeNode<'source' | 'add'> = { id, operator: 'source', inputs: [] };

defineExtensionOperator<{ readonly value: number }>({
  id: 'example.constant', capabilities: {},
  parseParams(raw) {
    return typeof raw === 'number' ? { ok: true, value: { value: raw } } : { ok: false, code: 'bad-value', message: 'Expected a number.' };
  },
  validate(node) {
    const value: number = node.params.value;
    // @ts-expect-error Extension handlers receive the parsed parameter type.
    const text: string = node.params.value;
    void [value, text];
    return [];
  },
  infer() { return undefined; },
  execute() { throw new Error('This fixture checks the compile-time contract.'); },
});

void [validSource, missingSource, wrongSourceParams, validParameterless, validParameterlessExplicit,
  parameterlessWithParams, validFilter, wrongFilterCommand, wrongRangeCommand, missingGeneration,
  validAliasAllocate, validAliasGroupSum, validAliasTableAllocate, validAliasGroupSumTable,
  wrongAliasShape, validPublish, validConsume, wrongPublication, validTableJoin, wrongJoinCommand,
  validUnified, validUnifiedParameterless, wrongUnified, unpaired];

import type { OperatorDefinition, OperatorId, OperatorRegistry } from './operator-contract.ts';
import { numericOperatorDefinitions } from './operators/numeric.ts';
import { tableSourceDefinitions } from './operators/tables.ts';
import { generationDefinitions } from './operators/generation.ts';
import { relationalDefinitions } from './operators/relational.ts';
import { tableCommandDefinitions } from './operators/table-commands.ts';
import { commercialDefinitions } from './operators/commercial.ts';

const definitions = {
  ...numericOperatorDefinitions,
  ...tableSourceDefinitions,
  ...generationDefinitions,
  ...relationalDefinitions,
  ...tableCommandDefinitions,
  ...commercialDefinitions,
} satisfies { [K in OperatorId]: OperatorDefinition<K> };

export const unifiedOperators: OperatorRegistry = new Map(Object.entries(definitions));

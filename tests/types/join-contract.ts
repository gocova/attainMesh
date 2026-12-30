import type { JoinRuntimeNode } from '../../src/core/unified.ts';
import type { NodeId } from '../../src/model/project.ts';
declare const id: NodeId;
const valid: JoinRuntimeNode = { id, operator: 'table.join', inputs: [], params: { command: { kind: 'join', rules: [], columns: [] } } };
// @ts-expect-error A join cannot carry another command.
const wrongCommand: JoinRuntimeNode = { id, operator: 'table.join', inputs: [], params: { command: { kind: 'filter', column: '', operator: 'is-null' } } };
// @ts-expect-error A join requires parameters.
const missing: JoinRuntimeNode = { id, operator: 'table.join', inputs: [] };
// @ts-expect-error A join node cannot use another operator ID.
const wrongId: JoinRuntimeNode = { ...valid, operator: 'table.concat' };
void [wrongCommand, missing, wrongId];

import type { Draft, NodeId } from '../model/project.ts';
import type { JoinCommand } from '../model/table.ts';
import { updateTableJoin } from '../model/table-graph.ts';

/** Optimistic save: a captured inspector must never overwrite a newer draft. */
export function saveJoin(current: Draft, observed: Draft, node: NodeId, inputA: string, inputB: string, command: JoinCommand) {
  if (current !== observed) return { kind: 'rejected' as const, draft: current, message: 'The project changed; reopen the join editor.' };
  try {
    const next = updateTableJoin(current, node, inputA, inputB, command);
    return next === current ? { kind: 'unchanged' as const, draft: current } : { kind: 'committed' as const, draft: next };
  } catch (cause) {
    return { kind: 'rejected' as const, draft: current, message: cause instanceof Error ? cause.message : 'Unable to update join.' };
  }
}

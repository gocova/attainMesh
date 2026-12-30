import type { Draft, NodeId } from '../model/project.ts';
import type { TableNode, TableRevision } from '../model/table-history.ts';
import type { JoinCommand } from '../model/table.ts';
import { updateTableJoin } from '../model/table-graph.ts';

/**
 * The join editor's observed basis: the join node it opened on and the input revisions its preview used.
 * History appends share revision and node objects, so object identity detects a same-ID in-place
 * refresh without rejecting saves after unrelated draft changes.
 */
export type JoinEditBasis = {
  readonly node: TableNode;
  readonly left: TableRevision;
  readonly right: TableRevision;
};

export type JoinSaveOutcome =
  | { readonly kind: 'unchanged'; readonly draft: Draft }
  | { readonly kind: 'committed'; readonly draft: Draft }
  | { readonly kind: 'rejected'; readonly draft: Draft; readonly message: string };

/** In-place save: an editor must never overwrite a join node or inputs it did not observe. */
export function saveJoin(current: Draft, basis: JoinEditBasis, node: NodeId, inputA: string, inputB: string, command: JoinCommand): JoinSaveOutcome {
  const graph = current.project.tableGraph;
  const latest = graph?.nodes.find(item => item.id === node);
  if (latest !== basis.node || latest.command?.kind !== 'join') {
    return { kind: 'rejected', draft: current, message: 'The join changed; reopen the join editor.' };
  }
  if (graph?.revisions.find(item => item.id === inputA) !== basis.left ||
      graph.revisions.find(item => item.id === inputB) !== basis.right) {
    return { kind: 'rejected', draft: current, message: 'The join inputs changed; reopen the join editor.' };
  }
  try {
    const next = updateTableJoin(current, node, inputA, inputB, command);
    return next === current ? { kind: 'unchanged', draft: current } : { kind: 'committed', draft: next };
  } catch (cause) {
    return { kind: 'rejected', draft: current, message: cause instanceof Error ? cause.message : 'Unable to update join.' };
  }
}

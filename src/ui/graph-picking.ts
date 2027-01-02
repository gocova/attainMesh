import type { Node, NodeId, Port } from '../model/project.ts';
import type { TableRevision } from '../model/table-history.ts';

export interface GraphPickRequest {
  /** Short accessible name of the field that will receive the pick. */
  readonly fieldLabel: string;
  /** Revisions the ordinary field accepts. Omit when the field is not revision-backed. */
  readonly acceptsRevision?: (revision: TableRevision) => boolean;
  /** Compatible output ports for a program node; empty means incompatible or not eligible. */
  readonly compatiblePorts?: (node: Node) => readonly Port[];
  readonly onPickRevision?: (revision: TableRevision) => void;
  readonly onPickNode?: (node: Node, port: Port) => void;
  /** Control to focus after a pick or Escape cancellation. */
  readonly returnFocus?: HTMLElement | null;
}

export interface GraphPickController {
  start(request: GraphPickRequest): () => void;
}

export interface ActiveGraphPick {
  readonly token: number;
  readonly request: GraphPickRequest;
  readonly pickRevision: (revision: TableRevision) => void;
  readonly pickNode: (node: Node, port: Port) => void;
  readonly cancel: () => void;
}

export function compatibleOutput(input: Port, output: Port): boolean {
  return output.direction === 'output' && (input.type === 'table'
    ? output.type === 'table'
    : output.type === 'money' || output.type === 'ratio');
}

/**
 * Collect a node's downstream closure once using an adjacency index. The set
 * answers cycle checks in O(1) instead of rescanning edges per candidate.
 */
export function programDownstreamNodeIds(
  nodes: readonly Node[],
  edges: readonly { readonly from: { readonly node: NodeId }; readonly to: { readonly node: NodeId } }[],
  start: NodeId,
): ReadonlySet<NodeId> {
  if (!nodes.some(node => node.id === start)) return new Set();
  return downstreamIds(start, edges.map(edge => [edge.from.node, edge.to.node] as const));
}

export function downstreamIds<Id extends string>(start: Id, links: Iterable<readonly [Id, Id]>): ReadonlySet<Id> {
  const adjacency = new Map<Id, Id[]>();
  for (const [from, to] of links) {
    const list = adjacency.get(from);
    if (list) list.push(to);
    else adjacency.set(from, [to]);
  }
  const downstream = new Set<Id>();
  const pending = [...(adjacency.get(start) ?? [])];
  while (pending.length) {
    const id = pending.pop()!;
    if (downstream.has(id)) continue;
    downstream.add(id);
    for (const next of adjacency.get(id) ?? []) if (!downstream.has(next)) pending.push(next);
  }
  return downstream;
}

/** Compatible output ports for one program input, excluding self and cyclic candidates. */
export function compatibleProgramPorts(
  node: Node, targetPort: Port, candidates: ReadonlySet<NodeId>,
): readonly Port[] {
  return candidates.has(node.id) ? node.ports.filter(port => compatibleOutput(targetPort, port)) : [];
}

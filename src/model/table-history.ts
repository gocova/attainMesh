import type { Cell, Column, Draft, InputTable, NodeId, RowKey, TableId } from './project.ts';
import type { TableCommand } from './table.ts';
import type { NodeNumbering } from './node-numbers.ts';

export interface RowSet { readonly keys: readonly RowKey[] }
export interface ColumnVersion { readonly id: string; readonly column: Column; readonly values: readonly (Cell | undefined)[] }
export interface TableRevision {
  readonly id: string;
  readonly tableId: TableId;
  readonly nodeId: NodeId;
  readonly parent?: string;
  readonly rowSet: RowSet;
  readonly columns: readonly ColumnVersion[];
  readonly table: InputTable;
}
export interface TableNode {
  readonly id: NodeId;
  readonly label?: string;
  readonly tableId: TableId;
  readonly input?: string;
  readonly inputB?: string;
  readonly output: string;
  readonly operation: 'source' | TableCommand['kind'];
  readonly command?: TableCommand;
}
export interface TableGraph {
  readonly nodes: readonly TableNode[];
  readonly revisions: readonly TableRevision[];
  readonly heads: Readonly<Partial<Record<TableId, string>>>;
  readonly keyVisibilityVersion?: 1;
}
export function isSourceEditLineage(graph: TableGraph, tableId: TableId, revisionId: string): boolean {
  const seen = new Set<string>();
  let revision = graph.revisions.find(item => item.tableId === tableId && item.id === revisionId);
  if (revision?.table.grain === 'group') return false;
  while (revision && !seen.has(revision.id)) {
    seen.add(revision.id);
    const node = graph.nodes.find(item => item.tableId === tableId && item.output === revision!.id);
    if (!node) return false;
    if (!revision.parent) return node.operation === 'source' && !node.input;
    if (!['range', 'resize', 'edit-cells', 'add-row', 'remove-row', 'add-column', 'rename-column', 'remove-column', 'change-type'].includes(node.operation) || node.input !== revision.parent) return false;
    revision = graph.revisions.find(item => item.tableId === tableId && item.id === revision!.parent);
  }
  return false;
}
export function revisionLabels(graph: TableGraph, numbering?: NodeNumbering): ReadonlyMap<string, string> {
  const counts = new Map<TableId, number>();
  const names = new Map(graph.nodes.map(node => [node.id, node.label]));
  return new Map(graph.revisions.map(revision => {
    const revisionNumber = (counts.get(revision.tableId) ?? 0) + 1;
    counts.set(revision.tableId, revisionNumber);
    const name = names.get(revision.nodeId);
    const nodeNumber = numbering?.numbers[revision.nodeId];
    const prefix = typeof nodeNumber === 'number' && Number.isSafeInteger(nodeNumber) && nodeNumber > 0 ? [`#${nodeNumber}`] : [];
    return [revision.id, [...prefix, revision.table.label, name, `Revision ${revisionNumber}`].filter(Boolean).join(' · ')];
  }));
}

export function getTableRevision(draft: Draft, tableId: TableId, selected?: string): TableRevision | undefined {
  const graph = draft.project.tableGraph;
  return graph?.revisions.find(revision => revision.tableId === tableId && revision.id === (selected ?? graph.heads[tableId]));
}

export function tableChildren(graph: TableGraph, id: string): readonly TableRevision[] {
  return graph.revisions.filter(revision => revision.parent === id);
}

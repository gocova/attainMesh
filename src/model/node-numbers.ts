import type { NodeId, Project } from './project.ts';

/**
 * Project-wide display numbering for committed program and table lineage nodes.
 * `next` is a monotonic allocator; `numbers` retains retired node IDs so a
 * deletion, restore, or reload can never reuse a number for another node.
 */
export interface NodeNumbering {
  readonly next: number;
  readonly numbers: Readonly<Record<string, number>>;
}

const validNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/** Look up a node's persisted display number in O(1). */
export function nodeNumber(project: Pick<Project, 'nodeNumbering'>, nodeId: NodeId | string): number | undefined {
  const numbers = project.nodeNumbering?.numbers;
  const value = numbers && Object.hasOwn(numbers, nodeId) ? numbers[nodeId] : undefined;
  return validNumber(value) ? value : undefined;
}

export function nodeNumberLabel(number: number | undefined): string {
  return number === undefined ? '' : `#${number}`;
}

export function nodeLabelWithNumber(
  project: Pick<Project, 'nodeNumbering'>, nodeId: NodeId | string, label: string,
): string {
  const number = nodeNumber(project, nodeId);
  return number === undefined ? label : `#${number} · ${label}`;
}

/**
 * Deterministically collect every committed node identity. Legacy projects
 * are backfilled in this documented order:
 *   1. table lineage nodes in `tableGraph.nodes` order (source nodes and then
 *      committed commands, matching commit/append order), then
 *   2. program nodes in `programs` order and each program's `nodes` order.
 */
function committedNodeIds(project: Pick<Project, 'tableGraph' | 'programs'>): string[] {
  const ids: string[] = [];
  for (const node of project.tableGraph?.nodes ?? []) ids.push(node.id);
  for (const program of project.programs) {
    for (const node of program.nodes) ids.push(node.id);
  }
  return ids;
}

/**
 * Ensure every committed node has a positive integer number and a monotonic
 * allocator. Existing assignments and retired entries are preserved. The
 * input project is returned unchanged when the metadata is already complete.
 */
export function ensureNodeNumbering<T extends Pick<Project, 'tableGraph' | 'programs' | 'nodeNumbering'>>(project: T): T {
  const ids = committedNodeIds(project);
  const existing = project.nodeNumbering;
  if (existing && validNumber(existing.next) && existing.numbers) {
    let complete = true;
    for (const id of ids) {
      if (nodeNumber(project, id) === undefined) { complete = false; break; }
    }
    if (complete) {
      // The allocator must stay ahead of every assigned and retired number.
      const assigned = new Set<number>();
      let ahead = true;
      for (const value of Object.values(existing.numbers)) {
        if (!validNumber(value) || value >= existing.next || assigned.has(value)) { ahead = false; break; }
        assigned.add(value);
      }
      if (ahead) return project;
    }
  }

  const numbers: Record<string, number> = Object.create(null);
  const used = new Set<number>();
  if (existing?.numbers) {
    for (const [id, value] of Object.entries(existing.numbers)) {
      if (!validNumber(value) || used.has(value)) continue;
      numbers[id] = value;
      used.add(value);
    }
  }
  let next = existing && validNumber(existing.next) ? existing.next : 1;
  for (const value of used) if (value >= next) next = value + 1;
  let changed = existing === undefined || existing.next !== next ||
    Object.keys(numbers).length !== Object.keys(existing.numbers ?? {}).length;
  if (!changed && existing) {
    for (const [id, value] of Object.entries(existing.numbers ?? {})) {
      if (numbers[id] !== value) { changed = true; break; }
    }
  }
  for (const id of ids) {
    if (numbers[id] !== undefined) continue;
    while (used.has(next)) next++;
    numbers[id] = next;
    used.add(next);
    next++;
    changed = true;
  }
  if (!changed) return project;
  return { ...project, nodeNumbering: { next, numbers } };
}

/** Allocate the next project-wide number for a newly committed node identity. */
export function allocateNodeNumber<T extends Pick<Project, 'tableGraph' | 'programs' | 'nodeNumbering'>>(
  project: T, nodeId: string,
): T {
  const normalized = ensureNodeNumbering(project);
  const numbering = normalized.nodeNumbering!;
  if (nodeNumber(normalized, nodeId) !== undefined) return normalized;
  const value = numbering.next;
  return {
    ...normalized,
    nodeNumbering: { next: value + 1, numbers: { ...numbering.numbers, [nodeId]: value } },
  };
}

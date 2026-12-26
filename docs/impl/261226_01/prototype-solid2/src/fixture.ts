export type Unit = 'ratio' | 'USD';
export type Point = { x: number; y: number };
export type Vertex = { id: string; position: Point; data: { label: string; unit: Unit } };
export type Edge = { id: string; source: string; target: string };
export type Draft = { nodes: Vertex[]; edges: Edge[] };

export function fixture(size: string | null): Draft {
  const count = size === 'stress' ? 100 : size === 'small' ? 3 : 40;
  const nodes: Vertex[] = Array.from({ length: count }, (_, i) => ({
    id: `source-${i}`,
    position: { x: 40 + (i % 10) * 170, y: 80 + Math.floor(i / 10) * 85 },
    data: { label: `Source ${i} · ${size === 'small' && i === 2 ? 'USD' : 'ratio'}`, unit: size === 'small' && i === 2 ? 'USD' : 'ratio' },
  }));
  const edgeCount = size === 'stress' ? 150 : size === 'small' ? 0 : 39;
  const edges = Array.from({ length: edgeCount }, (_, i) => ({
    id: `edge-${i}`, source: `source-${i % count}`, target: `source-${(i + 1 + Math.floor(i / count)) % count}`,
  }));
  return { nodes, edges };
}

export function valid(draft: Draft, source: string, target: string) {
  const from = draft.nodes.find(n => n.id === source);
  const to = draft.nodes.find(n => n.id === target);
  if (!from || !to || from === to || from.data.unit !== to.data.unit) return false;
  if (draft.edges.some(e => e.source === source && e.target === target)) return false;
  const pending = [target];
  const seen = new Set<string>();
  while (pending.length) {
    const next = pending.pop()!;
    if (next === source) return false;
    if (seen.has(next)) continue;
    seen.add(next);
    for (const edge of draft.edges) if (edge.source === next) pending.push(edge.target);
  }
  return true;
}

export type CanvasProps = {
  draft: Draft;
  connect: (source: string, target: string) => void;
  remove: (nodes: string[], edges: string[]) => void;
  move: (id: string, position: Point) => void;
};

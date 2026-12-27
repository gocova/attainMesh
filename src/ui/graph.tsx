import type { Draft, NodeId } from '../model/project.ts';

export default function Graph(props: { draft: Draft; select: (id: NodeId) => void; selected?: NodeId }) {
  return <section class="graph-surface" aria-label="Graph workspace">
    <p class="eyebrow">COMMERCIAL PROGRAM</p>
    <h2>Model graph</h2>
    <p class="muted">Select a node to inspect its details.</p>
    <div class="node-list">
      {props.draft.project.programs.flatMap(program => program.nodes).map(node =>
        <button class="graph-node" aria-pressed={props.selected === node.id ? "true" : "false"} onClick={() => props.select(node.id)}>
          <span class="eyebrow">{node.operation}</span><strong>{node.label}</strong>
          <small>{node.ports.map(port => port.label).join(', ')}</small>
        </button>
      )}
    </div>
  </section>;
}

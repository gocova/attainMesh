import { SolidFlow, Handle, type NodeProps } from '@dschz/solid-flow';
import { createMemo } from 'solid-js';
import '@dschz/solid-flow/style.css';
import { valid, type CanvasProps, type Vertex } from './fixture';

function TypedNode(props: NodeProps<Vertex['data'], 'typed'>) {
  return <div class="typed-node">
    <Handle type="target" id="in" position="left" aria-label={`${props.data.unit} input`} />
    {props.data.label}
    <Handle type="source" id="out" position="right" aria-label={`${props.data.unit} output`} />
  </div>;
}
const nodeTypes = { typed: TypedNode };

export default function SolidProbe(props: CanvasProps) {
  const nodes = createMemo(() => props.draft.nodes.map(n => ({ ...n, position: { ...n.position }, type: 'typed' as const })));
  const edges = createMemo(() => props.draft.edges.map(e => ({ ...e, sourceHandle: 'out', targetHandle: 'in' })));
  return <div class="canvas">
    <SolidFlow nodes={nodes()} edges={edges()} nodeTypes={nodeTypes}
      deleteKey="Delete"
      isValidConnection={edge => valid(props.draft, edge.source, edge.target)}
      onConnect={edge => props.connect(edge.source, edge.target)}
      onBeforeDelete={async ({ nodes, edges }) => {
        props.remove(nodes.map(n => n.id), edges.map(e => e.id));
        return false;
      }}
      onNodeDragStop={({ targetNode }) => targetNode && props.move(targetNode.id, targetNode.position)}
    />
  </div>;
}

import Drawflow from 'drawflow';
import { createEffect, onCleanup } from 'solid-js';
import 'drawflow/dist/drawflow.min.css';
import { valid, type CanvasProps, type Draft } from './fixture';

export default function DrawProbe(props: CanvasProps) {
  let outer!: HTMLDivElement;
  let host: HTMLDivElement | undefined;
  let editor: Drawflow;
  let replaying = false;
  let projected: Draft | undefined;
  const ids = new Map<string, string | number>();
  const external = new Map<string, string>();
  const edgeId = (from: string, to: string) => props.draft.edges.find(e => e.source === from && e.target === to)?.id;

  createEffect(() => props.draft, draft => {
    if (!host) {
      host = document.createElement('div');
      host.style.height = '100%';
      outer.append(host);
      editor = new Drawflow(host);
      editor.start();
      editor.on('nodeMoved', id => {
        const node = editor.getNodeFromId(Number(id));
        const stable = external.get(String(id));
        if (stable) props.move(stable, { x: node.pos_x, y: node.pos_y });
      });
      editor.on('nodeRemoved', id => {
        const stable = external.get(String(id));
        if (!replaying && stable) props.remove([stable], []);
      });
      editor.on('connectionCreated', event => {
        const from = external.get(String(event.output_id));
        const to = external.get(String(event.input_id));
        if (replaying || !from || !to) return;
        if (!valid(props.draft, from, to)) {
          replaying = true;
          editor.removeSingleConnection(event.output_id, event.input_id, event.output_class, event.input_class);
          replaying = false;
        }
        props.connect(from, to);
      });
      editor.on('connectionRemoved', event => {
        if (replaying) return;
        const id = edgeId(external.get(String(event.output_id)) ?? '', external.get(String(event.input_id)) ?? '');
        if (id) props.remove([], [id]);
      });
    }
    if (projected?.edges === draft.edges && projected.nodes.length === draft.nodes.length &&
        draft.nodes.every(node => {
          const id = ids.get(node.id);
          if (id === undefined) return false;
          const view = editor.getNodeFromId(Number(id));
          return view.pos_x === node.position.x && view.pos_y === node.position.y;
        })) {
      projected = draft;
      return;
    }
    projected = draft;
    replaying = true;
    editor.clear();
    ids.clear();
    external.clear();
    for (const node of draft.nodes) {
      const card = document.createElement('div');
      card.className = 'typed-node';
      card.textContent = node.data.label;
      const id = editor.addNode(node.id, 1, 1, node.position.x, node.position.y, 'typed', {}, card.outerHTML, false);
      ids.set(node.id, id);
      external.set(String(id), node.id);
      const element = host.querySelector(`#node-${id}`) as HTMLElement;
      element.dataset.nodeId = node.id;
      element.tabIndex = 0;
      element.querySelector('.input')?.setAttribute('aria-label', `${node.data.unit} input`);
      element.querySelector('.output')?.setAttribute('aria-label', `${node.data.unit} output`);
    }
    for (const edge of draft.edges) editor.addConnection(ids.get(edge.source)!, ids.get(edge.target)!, 'output_1', 'input_1');
    replaying = false;
  });
  onCleanup(() => host?.remove());
  return <div ref={outer} class="canvas" />;
}

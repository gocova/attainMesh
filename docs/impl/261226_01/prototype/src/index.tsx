import { render } from 'solid-js/web';
import { SolidFlow, SolidFlowProvider, createNodeStore, createEdgeStore } from '@dschz/solid-flow';
import '@dschz/solid-flow/styles';
import Drawflow from 'drawflow';
import 'drawflow/dist/drawflow.min.css';
import { onMount, onCleanup } from 'solid-js';

function SolidProbe() {
  const [nodes] = createNodeStore([
    { id: 'source', position: { x: 40, y: 80 }, data: { label: 'Source · ratio' } },
    { id: 'target', position: { x: 330, y: 80 }, data: { label: 'Target · ratio' } },
  ]);
  const [edges] = createEdgeStore([{ id: 'edge', source: 'source', target: 'target' }]);
  return <SolidFlowProvider><div style={{ height: '500px' }}><SolidFlow nodes={nodes} edges={edges} fitView /></div></SolidFlowProvider>;
}

function DrawProbe() {
  let host!: HTMLDivElement;
  onMount(() => {
    const editor = new Drawflow(host);
    editor.start();
    editor.useuuid = true;
    editor.addNode('source', 0, 1, 40, 80, 'source', {}, 'Source · ratio');
    editor.addNode('target', 1, 0, 330, 80, 'target', {}, 'Target · ratio');
    onCleanup(() => { host.replaceChildren(); });
  });
  return <div ref={host} style={{ height: '500px', width: '100%' }} />;
}

render(() => <><h1>Graph candidate probe</h1><p>Initial rendering only; comparison and measurements are incomplete.</p><h2>Solid Flow</h2><SolidProbe /><h2>Drawflow</h2><DrawProbe /></>, document.getElementById('app')!);

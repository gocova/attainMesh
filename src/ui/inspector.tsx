import { Show } from 'solid-js';
import type { Node } from '../model/project.ts';

export default function Inspector(props: { node?: Node; close: () => void }) {
  return <aside id="inspector" class="side-panel inspector" aria-label="Inspector">
    <div class="panel-title"><strong>Inspector</strong><button aria-label="Close inspector" onClick={props.close}>×</button></div>
    <Show when={props.node} fallback={<p class="muted">Select a graph node to inspect it.</p>}>{node => <>
      <p class="eyebrow">NODE</p><h2>{node().label}</h2><p class="muted">{node().operation}</p>
      <h3>Ports</h3>{node().ports.map(port => <p>{port.label} · {port.type} · {port.direction}</p>)}
    </>}</Show>
  </aside>;
}

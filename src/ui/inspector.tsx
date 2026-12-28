import { For, Show } from 'solid-js';
import type { GeneratorAsset, GeneratorCommand } from '../model/generator.ts';
import type { Node } from '../model/project.ts';
import GeneratorEditor, { type GeneratorSourceOption } from './generator-editor.tsx';

export default function Inspector(props: {
  node?: Node;
  asset?: GeneratorAsset;
  assets: readonly GeneratorAsset[];
  binding?: Node;
  sources: readonly GeneratorSourceOption[];
  commitGenerator: (command: GeneratorCommand) => void;
}) {
  return <aside id="inspector" class={`side-panel inspector${props.asset ? ' generator-inspector' : ''}`} aria-label="Inspector">
    <div class="panel-title"><strong>Inspector</strong></div>
    <Show when={props.asset && JSON.stringify([props.asset.id, props.binding?.id])} keyed fallback={
      <Show when={props.node} fallback={<p class="muted">Select a graph node or generator to inspect it.</p>}>{node => <>
        <p class="eyebrow">NODE</p><h2>{node().label}</h2><p class="muted">{node().operation}</p>
        <h3>Ports</h3><For each={node().ports}>{port => <p>{port.label} · {port.type} · {port.direction}</p>}</For>
      </>}</Show>
    }>
      {_id => <GeneratorEditor asset={props.asset!} assets={props.assets} binding={props.binding}
        sources={props.sources} commit={props.commitGenerator} />}
    </Show>
  </aside>;
}

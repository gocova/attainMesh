import { For, Show } from 'solid-js';
import type { GeneratorAsset, GeneratorCommand } from '../model/generator.ts';
import type { Node } from '../model/project.ts';
import type { ReplayValue, SimulationManifest } from '../services/simulation.ts';
import GeneratorEditor, { type GeneratorSourceOption } from './generator-editor.tsx';

export default function Inspector(props: {
  node?: Node;
  asset?: GeneratorAsset;
  assets: readonly GeneratorAsset[];
  binding?: Node;
  sources: readonly GeneratorSourceOption[];
  commitGenerator: (command: GeneratorCommand) => void;
  simulation?: SimulationManifest;
  world: number;
  setWorld: (world: number) => void;
  replay?: { value: ReplayValue; origin: 'batch' | 'replay' };
  replayError: string;
  replayWorld: () => void;
}) {
  return <aside id="inspector" class={`side-panel inspector${props.asset ? ' generator-inspector' : ''}`} aria-label="Inspector">
    <div class="panel-title"><strong>Inspector</strong></div>
    <Show when={props.simulation}>{run => <section aria-label="World replay">
      <h3>Selected world</h3>
      <label>World index <input type="number" min="0" max={run().count - 1} value={Number.isFinite(props.world) ? props.world : ''} onInput={event => props.setWorld(event.currentTarget.valueAsNumber)} /></label>
      <Show when={props.replay} fallback={<p aria-live="polite">{props.replayError || 'Loading world…'}</p>}>{result => <>
        <p>{result().origin === 'batch' ? 'From completed batch' : 'From world replay'}</p>
        <p>Selected node {result().value.node}: {result().value.values?.map(value => value ?? 'null').join(', ') ?? `${result().value.rows} rows`}</p>
        <Show when={result().value.values && result().value.values!.length < result().value.rows}>
          <p>Showing {result().value.values!.length} of {result().value.rows} rows</p>
        </Show>
        <Show when={result().origin === 'batch'}><button onClick={props.replayWorld}>Replay world</button></Show>
      </>}</Show>
    </section>}</Show>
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

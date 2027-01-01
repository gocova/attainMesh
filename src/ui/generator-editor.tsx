import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import {
  branches, defaultDistribution, gaussianTheory, keyEncodingVersion, maxRoutingDepth, parameterFields,
  previewDistribution, previewSeed, previewWorldCount, resolveDistribution, routingBoundaries, streamVersion, validateDistribution,
  type Branch, type Distribution, type DistributionKind, type DrawIdentity, type ParameterOverride,
} from '../core/generators.ts';
import { compatibleVariable, generatorVariableErrors, parameterAddress, resolveGeneratorVariables, type GeneratorAsset, type GeneratorCommand, type VariableBinding } from '../model/generator.ts';
import type { GeneratorId, Node, ProjectVariable, RowKey } from '../model/project.ts';
import OperatorInspectorHeader from './operator-inspector-header.tsx';

const names: Record<DistributionKind, string> = {
  fixed: 'Fixed', gaussian: 'Gaussian', beta: 'Beta', lognormal: 'Lognormal', uniform: 'Uniform', router: 'Probability router',
};
const fieldLabels = {
  value: 'Value', center: 'Center', sd: 'Standard deviation', clampZero: 'Clamp at zero',
  alpha: 'Alpha shape', beta: 'Beta shape', lower: 'Lower bound', upper: 'Upper bound',
  mean: 'Increment mean', pUnder: 'Under share', pOver: 'Over share',
};
type Field = keyof typeof fieldLabels;
type GeneratorFeedback = { text: string; error?: boolean };
export interface GeneratorSourceOption { readonly id: RowKey; readonly label: string }
const numberText = (value: number) => Number.isFinite(value) ? String(value) : '';
const display = (value: number) => Number.isFinite(value) ? new Intl.NumberFormat('en', { maximumSignificantDigits: 6 }).format(value) : 'Unavailable';
const percent = (value: number) => display(value * 100) + '%';
const readField = (distribution: Distribution, field: Field): unknown => Reflect.get(distribution.parameters, field);

export function NumberField(props: {
  value: number | undefined;
  placeholder?: string;
  edit: (value: number | undefined) => void;
}) {
  let input!: HTMLInputElement;
  createEffect(() => props.value, value => {
    // Leave equivalent browser text intact, including an unfinished sign or exponent.
    if (value === undefined ? input.value === '' && !input.validity.badInput : Object.is(input.valueAsNumber, value)) return;
    input.value = value === undefined ? '' : numberText(value);
  });
  return <input ref={input} type="number" step="any" placeholder={props.placeholder}
    onInput={event => {
      const target = event.currentTarget;
      props.edit(target.validity.badInput || target.value !== '' ? target.valueAsNumber : undefined);
    }} />;
}

function RoutingChart(props: {
  parameters: Extract<Distribution, { kind: 'router' }>['parameters'];
  edit: (field: 'pUnder' | 'pOver', value: number) => void;
}) {
  const limits = createMemo(() => {
    try { return routingBoundaries(props.parameters); } catch { return undefined; }
  });
  let chart!: HTMLDivElement;
  function move(handle: 0 | 1, fraction: number) {
    const current = limits();
    if (!current) return;
    if (handle === 0) props.edit('pUnder', Math.min(current[1], Math.max(0, fraction)));
    else props.edit('pOver', Math.min(1 - current[0], Math.max(0, 1 - fraction)));
  }
  function pointer(handle: 0 | 1, event: PointerEvent) {
    const { left, width } = chart.getBoundingClientRect();
    if (width) move(handle, Math.round((event.clientX - left) / width * 1000) / 1000);
  }
  return <Show when={limits()}>{thresholds => <>
    <div ref={chart} class="routing-chart" role="group" aria-label="Routing probability chart">
      <div class="routing-segments" aria-hidden="true">
        <span class="under" style={{ width: percent(thresholds()[0]) }} />
        <span class="core" style={{ width: percent(thresholds()[1] - thresholds()[0]) }} />
        <span class="over" style={{ width: percent(1 - thresholds()[1]) }} />
      </div>
      <For each={[0, 1] as const}>{handle =>
        <button type="button" class={`routing-handle handle-${handle}`} role="slider"
          aria-label={handle === 0 ? 'Under / core boundary' : 'Core / over boundary'}
          aria-valuemin={handle === 0 ? 0 : thresholds()[0]} aria-valuemax={handle === 0 ? thresholds()[1] : 1}
          aria-valuenow={thresholds()[handle]} style={{ left: `${thresholds()[handle] * 100}%` }}
          onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); pointer(handle, event); }}
          onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) pointer(handle, event); }}
          onKeyDown={event => {
            const key = event.key;
            if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return;
            event.preventDefault();
            const current = thresholds();
            if (key === 'Home') move(handle, handle === 0 ? 0 : current[0]);
            else if (key === 'End') move(handle, handle === 0 ? current[1] : 1);
            else move(handle, Number((current[handle] + (key === 'ArrowRight' || key === 'ArrowUp' ? 0.01 : -0.01)).toPrecision(15)));
          }} />
      }</For>
    </div>
    <p class="route-legend"><span>Under {percent(thresholds()[0])}</span><span>Core {percent(thresholds()[1] - thresholds()[0])}</span><span>Over {percent(1 - thresholds()[1])}</span></p>
  </>}</Show>;
}

function DistributionFields(props: {
  value: Distribution;
  change: (value: Distribution) => void;
  depth: number;
  title: string;
}) {
  function edit(field: Field, value: number | boolean) {
    props.change({ ...props.value, parameters: { ...props.value.parameters, [field]: value } } as Distribution);
  }
  return <fieldset class="distribution-fields"><legend>{props.title}</legend>
    <label>Distribution <select value={props.value.kind} onChange={event => props.change(defaultDistribution(event.currentTarget.value as DistributionKind))}>
      <For each={Object.keys(names) as DistributionKind[]}>{kind =>
        <option value={kind} disabled={kind === 'router' && props.depth >= maxRoutingDepth}>{names[kind]}</option>
      }</For>
    </select></label>
    <Show when={props.value.kind === 'router' ? props.value : undefined}>{router =>
      <RoutingChart parameters={router().parameters} edit={edit} />
    }</Show>
    <div class="generator-fields"><For each={parameterFields[props.value.kind]}>{field =>
      <label>{fieldLabels[field]}{field === 'clampZero'
        ? <input type="checkbox" checked={readField(props.value, field) === true} onChange={event => edit(field, event.currentTarget.checked)} />
        : <NumberField value={readField(props.value, field) as number} edit={value => edit(field, value ?? NaN)} />}
      </label>
    }</For></div>
    <Show when={props.value.kind === 'lognormal'}><p class="muted">Mean and standard deviation apply to the positive increment above the lower bound.</p></Show>
    <Show when={props.value.kind === 'router' ? props.value : undefined}>{router =>
      <For each={branches}>{branch => <DistributionFields title={branch + ' branch'} depth={props.depth + 1}
        value={router().branches[branch]} change={value => props.change({ ...router(), branches: { ...router().branches, [branch]: value } })} />
      }</For>
    }</Show>
  </fieldset>;
}

export function Preview(props: { value: Distribution; identity: DrawIdentity; sourceLabel?: string }) {
  const result = createMemo(() => {
    try { return { preview: previewDistribution(props.value, props.identity) }; }
    catch (cause) { return { error: cause instanceof Error ? cause.message : 'Preview failed.' }; }
  });
  const theory = createMemo(() => props.value.kind === 'gaussian' ? gaussianTheory(props.value.parameters) : undefined);
  return <section class="generator-preview" aria-label="Distribution preview">
    <h3>Distribution preview</h3><p class="muted">Fixed seed · {previewWorldCount.toLocaleString('en')} preview worlds · {props.sourceLabel ?? props.identity.source}</p>
    <Show when={result().preview} fallback={<p class="generator-error">{result().error}</p>}>{preview => <>
      <div class="distribution-histogram" aria-hidden="true"><For each={preview().bins}>{count =>
        <span style={{ height: `${count / Math.max(...preview().bins) * 100}%` }} />
      }</For></div>
      <p>Range {display(preview().min)} to {display(preview().max)}</p>
      <p>Empirical mean {display(preview().mean)} · At or above 1 {percent(preview().atLeastOne)} · At zero {percent(preview().zeroMass)}</p>
      <Show when={theory()}>{stats => <>
        <p>Theoretical mean {display(stats().mean)} · Standard deviation {display(stats().sd)} · At or above 1 {percent(stats().atLeastOne)} · At zero {percent(stats().zeroMass)}</p>
        <p>Theoretical P10 {display(stats().p10)} · Median {display(stats().median)} · P90 {display(stats().p90)} · Support {stats().support}</p>
      </>}</Show>
      <Show when={props.value.kind === 'router'}><p>Routed in preview <For each={branches}>{branch =>
        <span>{branch} {percent(preview().routed[branch] / previewWorldCount)} · </span>
      }</For></p></Show>
      <p class="preview-draws">First draws {preview().first.map(display).join(', ')}</p>
    </>}</Show>
    <details><summary>Preview address</summary><dl>
      <dt>Seed</dt><dd>{props.identity.seed}</dd><dt>Binding</dt><dd>{props.identity.binding}</dd><dt>Source ID</dt><dd>{props.identity.source}</dd>
      <dt>Stream</dt><dd>{props.identity.stream}</dd><dt>Worlds</dt><dd>preview:0 through preview:{previewWorldCount - 1}, draw 0</dd>
      <dt>Versions</dt><dd>{streamVersion} · {keyEncodingVersion}</dd>
    </dl></details>
  </section>;
}

function OverrideFields(props: {
  distribution: Distribution;
  path: readonly Branch[];
  overrides: readonly ParameterOverride[];
  edit: (entry: ParameterOverride) => void;
}) {
  const entry = () => props.overrides.find(item => item.path.join('/') === props.path.join('/') && item.kind === props.distribution.kind);
  function edit(field: Field, value: number | boolean | undefined) {
    const parameters: Partial<Record<Field, number | boolean>> = { ...entry()?.parameters };
    if (value === undefined) delete parameters[field];
    else parameters[field] = value;
    props.edit({ kind: props.distribution.kind, path: props.path, parameters } as ParameterOverride);
  }
  return <fieldset class="distribution-fields"><legend>{props.path.length ? props.path.join(' / ') : names[props.distribution.kind]}</legend>
    <div class="generator-fields"><For each={parameterFields[props.distribution.kind]}>{field => {
      const value = () => entry() ? Reflect.get(entry()!.parameters, field) : undefined;
      const inherited = () => String(readField(props.distribution, field));
      return <label>{fieldLabels[field]} override {field === 'clampZero'
        ? <select value={value() === undefined ? '' : String(value())} onChange={event => edit(field, event.currentTarget.value === '' ? undefined : event.currentTarget.value === 'true')}>
          <option value="">Inherit ({inherited()})</option><option value="true">Yes</option><option value="false">No</option>
        </select>
        : <NumberField placeholder={inherited()} value={value()} edit={number => edit(field, number)} />}
        <small>Asset value {inherited()}</small>
      </label>;
    }}</For></div>
    <Show when={props.distribution.kind === 'router' ? props.distribution : undefined}>{router =>
      <For each={branches}>{branch => <OverrideFields distribution={router().branches[branch]} path={[...props.path, branch]} overrides={props.overrides} edit={props.edit} />}</For>
    }</Show>
  </fieldset>;
}

function SourceEditor(props: {
  asset: GeneratorAsset; variables: readonly ProjectVariable[]; binding: Node; source: RowKey; label: string; commit: (command: GeneratorCommand) => void;
}) {
  const saved = () => props.binding.execution?.generator?.overrides?.find(item => item.source === props.source)?.fields ?? [];
  const [fields, setFields] = createSignal<readonly ParameterOverride[]>(saved());
  const [message, setMessage] = createSignal('');
  function edit(entry: ParameterOverride) {
    setMessage('');
    setFields(current => {
      const rest = current.filter(item => item.path.join('/') !== entry.path.join('/'));
      return Object.keys(entry.parameters).length ? [...rest, entry] : rest;
    });
  }
  const effective = createMemo(() => {
    try { return { value: resolveGeneratorVariables(props.asset.distribution, props.binding.execution?.generator?.variables ?? [], props.variables) }; }
    catch (cause) { return { error: (cause as Error).message }; }
  });
  const resolution = createMemo(() => {
    if (!effective().value) return { error: effective().error };
    try { return { value: resolveDistribution(effective().value!, fields()) }; }
    catch (cause) { return { error: cause instanceof Error ? cause.message : 'Invalid override.' }; }
  });
  const save = () => {
    try {
      props.commit({ kind: 'source-override', node: props.binding.id, override: { source: props.source, fields: fields() } });
      setMessage('Source override saved.');
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Could not save source override.'); }
  };
  return <section class="generator-draft" aria-labelledby="generator-source-title">
    <OperatorInspectorHeader title={`Source override · ${props.label}`} titleId="generator-source-title"
      cancel={() => { setFields(saved()); setMessage(''); }}
      applyLabel="Save source override" apply={save} disabled={!resolution().value} />
    <p class="muted">Blank fields inherit the saved {props.binding.execution?.generator?.variables?.length ? 'node defaults' : 'asset values'}. Overrides apply only to source {props.label}.</p>
    <OverrideFields distribution={effective().value ?? props.asset.distribution} path={[]} overrides={fields()} edit={edit} />
    <p class={resolution().error ? 'generator-error' : 'muted'} aria-live="polite">{resolution().error ?? message()}</p>
    <div class="generator-actions">
      <button type="button" onClick={() => { setFields([]); setMessage(''); }}>Inherit all</button>
    </div>
    <Show when={resolution().value}>{value => <Preview value={value()} sourceLabel={props.label} identity={{
      seed: previewSeed, binding: props.binding.id, stream: props.binding.execution!.generator!.stream, source: props.source,
    }} />}</Show>
  </section>;
}

function variableFields(distribution: Distribution, path: readonly Branch[] = []): { path: readonly Branch[]; field: Field; value: unknown }[] {
  const fields = parameterFields[distribution.kind].map(field => ({ path, field, value: readField(distribution, field) }));
  if (distribution.kind !== 'router') return fields;
  return [...fields, ...branches.flatMap(branch => variableFields(distribution.branches[branch], [...path, branch]))];
}

function VariableBindings(props: {
  asset: GeneratorAsset; node: Node; variables: readonly ProjectVariable[];
  save: (bindings: readonly VariableBinding[]) => void;
}) {
  const saved = () => props.node.execution?.generator?.variables ?? [];
  const [draft, setDraft] = createSignal<readonly VariableBinding[]>();
  const [feedback, setFeedback] = createSignal<GeneratorFeedback>();
  const editBindings = (entries?: readonly VariableBinding[]) => {
    setDraft(entries);
    setFeedback(undefined);
  };
  const bindings = () => draft() ?? saved();
  const address = (entry: Pick<VariableBinding, 'path' | 'field'>) => parameterAddress(entry.path, entry.field);
  const fields = createMemo(() => variableFields(props.asset.distribution));
  const error = () => generatorVariableErrors({ generators: [props.asset], variables: props.variables }, props.node);
  return <section class="generator-draft" aria-labelledby="generator-bindings-title">
    <OperatorInspectorHeader title="Project variable bindings" titleId="generator-bindings-title"
      cancel={() => editBindings()}
      applyLabel="Apply variable bindings" disabled={!draft()}
      apply={() => {
        try {
          props.save(bindings());
          setDraft(undefined);
          setFeedback({ text: 'Variable bindings saved.' });
        } catch (cause) {
          setFeedback({ text: cause instanceof Error ? cause.message : 'Could not save variable bindings.', error: true });
        }
      }} />
    <div class={feedback()?.error ? 'generator-error' : 'muted'} aria-live="polite">{feedback()?.text}</div>
    <For each={error()}>{message => <p role="alert">{message}</p>}</For>
    <For each={fields()}>{entry => {
      const current = () => bindings().find(item => address(item) === address(entry));
      const choices = () => props.variables.filter(variable => compatibleVariable(entry.value, variable.type));
      const valid = () => choices().some(item => item.id === current()?.variable && item.type === current()?.type);
      return <label>{[...entry.path, fieldLabels[entry.field]].join(' / ')} project variable
        <select value={current() ? valid() ? current()!.variable : 'unresolved' : ''} onChange={event => {
          const variable = choices().find(item => item.id === event.currentTarget.value);
          const remaining = bindings().filter(item => address(item) !== address(entry));
          editBindings(variable ? [...remaining, { path: entry.path, field: entry.field, variable: variable.id, type: variable.type }] : remaining);
        }}>
          <option value="">Asset default</option>
          <Show when={current() && !valid()}><option value="unresolved" disabled>Missing or incompatible variable</option></Show>
          <For each={choices()}>{item => <option value={item.id}>{item.name}{item.id === current()?.variable && !valid() ? ' (use new type)' : ''}</option>}</For>
        </select>
      </label>;
    }}</For>
    <For each={bindings().filter(item => !fields().some(field => address(field) === address(item)))}>{item =>
      <button type="button" onClick={() => editBindings(bindings().filter(other => other !== item))}>Remove obsolete {address(item)} binding</button>}
    </For>
  </section>;
}

export default function GeneratorEditor(props: {
  asset: GeneratorAsset;
  assets: readonly GeneratorAsset[];
  variables: readonly ProjectVariable[];
  binding?: Node;
  sources: readonly GeneratorSourceOption[];
  commit: (command: GeneratorCommand) => void;
}) {
  const [name, setName] = createSignal(props.asset.label);
  const [distribution, setDistribution] = createSignal(props.asset.distribution);
  const [source, setSource] = createSignal<RowKey>();
  const [feedback, setFeedback] = createSignal<GeneratorFeedback>();
  const [assignmentFeedback, setAssignmentFeedback] = createSignal<GeneratorFeedback>();
  const validation = createMemo(() => {
    try { validateDistribution(distribution()); return name().trim() ? '' : 'Give the generator a name.'; }
    catch (cause) { return cause instanceof Error ? cause.message : 'Invalid distribution.'; }
  });
  const update = (command: GeneratorCommand, confirmation: string, report: (feedback: GeneratorFeedback) => void) => {
    try { props.commit(command); report({ text: confirmation }); return true; }
    catch (cause) { report({ text: cause instanceof Error ? cause.message : 'Could not save generator.', error: true }); return false; }
  };
  const bound = () => props.binding?.references.some(ref => ref.kind === 'generator' && ref.id === props.asset.id) ? props.binding : undefined;
  const variableBindingNode = () => {
    const node = bound();
    return props.variables.length || node?.execution?.generator?.variables?.length ? node?.id : undefined;
  };
  const activeSource = () => {
    const key = source();
    return props.sources.find(option => option.id === key)?.id;
  };
  return <section class="generator-editor" aria-label="Generator settings">
    <Show when={bound()}>{binding =>
      <label>Asset for {binding().label}<select value={props.asset.id} onChange={event => {
        const select = event.currentTarget;
        if (!update({ kind: 'assign-generator', node: binding().id, asset: select.value as GeneratorId }, 'Asset assigned.', setAssignmentFeedback)) {
          select.value = props.asset.id;
        }
      }}><For each={props.assets}>{item => <option value={item.id}>{item.label}</option>}</For></select></label>
    }</Show>
    <div class={assignmentFeedback()?.error ? 'generator-error' : 'muted'} aria-live="polite">{assignmentFeedback()?.text}</div>
    <Show when={variableBindingNode()} keyed>{id => <VariableBindings asset={props.asset} node={bound()!} variables={props.variables}
      save={bindings => props.commit({ kind: 'variable-bindings', node: id, bindings })} />}</Show>
    <Show when={bound()}><label>Preview source<select value={activeSource() ?? ''} onChange={event => setSource(event.currentTarget.value as RowKey || undefined)}>
      <option value="">Asset defaults</option>
      <For each={props.sources}>{option => <option value={option.id}>{option.label}</option>}</For>
    </select></label></Show>
    <Show when={bound() && activeSource()} keyed fallback={<section class="generator-draft" aria-labelledby="generator-asset-title">
      <OperatorInspectorHeader title={props.asset.label} titleId="generator-asset-title"
        cancel={() => { setDistribution(props.asset.distribution); setName(props.asset.label); setFeedback(undefined); }}
        applyLabel="Save generator" disabled={!!validation()}
        apply={() => {
          const label = name().trim();
          if (update({ kind: 'save-generator', asset: { ...props.asset, label, distribution: distribution() } },
            'Generator saved.', setFeedback)) setName(label);
        }} />
      <div class={feedback()?.error ? 'generator-error' : 'muted'} aria-live="polite">{feedback()?.text}</div>
      <label>Generator name <input value={name()} onInput={event => { setName(event.currentTarget.value); setFeedback(undefined); }} /></label>
      <DistributionFields title="Asset parameters" depth={0} value={distribution()} change={value => { setDistribution(value); setFeedback(undefined); }} />
      <p class={validation() ? 'generator-error' : 'muted'} aria-live="polite">{validation()}</p>
      <Show when={!validation()}><Preview value={distribution()} identity={{
        seed: previewSeed, binding: props.asset.id, source: 'Asset defaults', stream: 'distribution',
      }} /></Show>
    </section>}>{key => <SourceEditor asset={props.asset} variables={props.variables} binding={bound()!} source={key}
      label={props.sources.find(option => option.id === key)?.label ?? key} commit={props.commit} />}</Show>
  </section>;
}

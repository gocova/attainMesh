import { createMemo, createSignal, For, Show } from 'solid-js';
import { branches, defaultDistribution, maxRoutingDepth, parameterFields, previewSeed, type Branch, type Distribution, type DistributionKind } from '../core/generators.ts';
import { compatibleColumn, prepareGeneratedColumn, withParameters, type GenerateColumn, type ParameterBinding } from '../model/generated-column.ts';
import { compatibleVariable, parameterAddress } from '../model/generator.ts';
import type { Column, ColumnId, ProjectVariable } from '../model/project.ts';
import { NumberField, Preview } from './generator-editor.tsx';
import OperatorInspectorHeader from './operator-inspector-header.tsx';
import GraphPickButton, { syncGraphInputSelect } from './graph-pick-button.tsx';
import type { GraphPickController } from './graph-picking.ts';

export interface GenerateSettings {
  readonly key: string;
  readonly id: ColumnId;
  readonly input: string;
  readonly recipe?: GenerateColumn;
  readonly revisions: readonly { id: string; label: string; columns: readonly Column[] }[];
  readonly variables: readonly ProjectVariable[];
  readonly redraw?: () => void;
  readonly drawStatus?: string;
  readonly graphPick?: GraphPickController;
  save(input: string, recipe: GenerateColumn): void;
  cancel(): void;
}

const providers: Record<DistributionKind, string> = {
  fixed: 'Fixed', gaussian: 'Gaussian', beta: 'Beta', lognormal: 'Lognormal', uniform: 'Uniform', router: 'Probability router',
};
const labels: Record<string, string> = {
  value: 'Value', center: 'Center', sd: 'Standard deviation', clampZero: 'Clamp at zero',
  alpha: 'Alpha shape', beta: 'Beta shape', lower: 'Lower bound', upper: 'Upper bound',
  mean: 'Increment mean', pUnder: 'Under share', pOver: 'Over share',
};

export default function GenerateColumnInspector(props: { settings: GenerateSettings }) {
  const [input, setInput] = createSignal(() => props.settings.input);
  const [name, setName] = createSignal(() => props.settings.recipe?.label ?? '');
  const [distribution, setDistribution] = createSignal(() => props.settings.recipe?.distribution ?? defaultDistribution('gaussian'));
  const [bindings, setBindings] = createSignal<readonly ParameterBinding[]>(() => props.settings.recipe?.bindings ?? []);
  const [modes, setModes] = createSignal<Readonly<Record<string, string>>>({});
  const [message, setMessage] = createSignal('');
  const [nameError, setNameError] = createSignal('');
  let nameInput: HTMLInputElement | undefined;
  let errorElement: HTMLParagraphElement | undefined;
  const columns = () => props.settings.revisions.find(revision => revision.id === input())?.columns ?? [];
  const revisionIds = createMemo(() => new Set(props.settings.revisions.map(revision => revision.id)));
  let inputSelect!: HTMLSelectElement;
  syncGraphInputSelect(() => inputSelect, input, () => props.settings.revisions);
  const preview = createMemo(() => {
    try {
      for (const [key, mode] of Object.entries(modes())) {
        if (mode !== 'fixed' && !bindings().some(entry => parameterAddress(entry.path, entry.field) === key)) {
          throw new Error(`Choose a source for ${key} to preview the distribution.`);
        }
      }
      const prepared = prepareGeneratedColumn({ kind: 'generate-column', id: props.settings.id, label: name(), distribution: distribution(), bindings: bindings() }, columns(), props.settings.variables);
      if (prepared.inputs.length) throw new Error('Preview is unavailable for input column parameters because their values depend on the row.');
      return { value: prepared.base };
    } catch (cause) { return { error: (cause as Error).message }; }
  });
  const savedBindingError = createMemo(() => {
    const recipe = props.settings.recipe;
    if (!recipe) return '';
    const source = props.settings.revisions.find(revision => revision.id === props.settings.input);
    try {
      prepareGeneratedColumn(recipe, source?.columns ?? [], props.settings.variables);
      return '';
    } catch (cause) { return (cause as Error).message; }
  });
  const fieldsAt = (path: readonly Branch[]) => path.reduce<Distribution>((value, branch) => {
    if (value.kind !== 'router') return value;
    return value.branches[branch];
  }, distribution());

  function changeProvider(path: readonly Branch[], kind: DistributionKind) {
    function replace(value: Distribution, depth: number): Distribution {
      if (depth === path.length) return defaultDistribution(kind);
      if (value.kind !== 'router') return value;
      const branch = path[depth];
      return { ...value, branches: { ...value.branches, [branch]: replace(value.branches[branch], depth + 1) } };
    }
    const prefix = path.join('.');
    const inBranch = (key: string) => !prefix || key.startsWith(prefix + '.');
    setDistribution(value => replace(value, 0));
    setBindings(entries => entries.filter(entry => !inBranch(parameterAddress(entry.path, entry.field))));
    setModes(current => Object.fromEntries(Object.entries(current).filter(([key]) => !inBranch(key))));
    setMessage('');
  }

  function fields(path: readonly Branch[]) {
    const branchLabel = path.join(' / ');
    const providerLabel = path.length ? `${branchLabel} distribution` : 'Distribution';
    return <fieldset>
      <Show when={path.length}><legend>{branchLabel}</legend></Show>
      <label>{providerLabel}<select aria-label={providerLabel} value={fieldsAt(path).kind} onChange={event => changeProvider(path, event.currentTarget.value as DistributionKind)}>
        <For each={Object.entries(providers).filter(([kind]) => kind !== 'router' || path.length < maxRoutingDepth)}>{([kind, label]) =>
          <option value={kind}>{label}</option>}
        </For>
      </select></label>
      <For each={parameterFields[fieldsAt(path).kind]}>{field => {
        const key = parameterAddress(path, field);
        const label = path.length ? `${branchLabel} / ${labels[field]}` : labels[field];
        const value = () => Reflect.get(fieldsAt(path).parameters, field) as number | boolean;
        const binding = () => bindings().find(entry => parameterAddress(entry.path, entry.field) === key);
        const mode = () => modes()[key] ?? binding()?.kind ?? 'fixed';
        const setBinding = (next?: ParameterBinding) => setBindings(entries => [
          ...entries.filter(entry => parameterAddress(entry.path, entry.field) !== key), ...(next ? [next] : []),
        ]);
        const setFixed = (next: number | boolean) => setDistribution(base => withParameters(base, new Map([[key, next]])));
        const compatibleColumns = () => columns().filter(column => compatibleColumn(value(), column));
        const compatibleVariables = () => props.settings.variables.filter(variable => compatibleVariable(value(), variable.type));
        return <div>
          <label>{label} source<select aria-label={`${label} source`} value={mode()} onChange={event => {
            setModes(current => ({ ...current, [key]: event.currentTarget.value }));
            setBinding();
          }}>
            <option value="fixed">Fixed value</option><option value="column">Input column</option><option value="variable">Project variable</option>
          </select></label>
          <Show when={mode() === 'fixed'}>
            <Show when={typeof value() === 'boolean'} fallback={<label>{label}<NumberField
              value={value() as number} edit={next => setFixed(next ?? NaN)} /></label>}>
              <label><input type="checkbox" aria-label={label} checked={value() === true} onChange={event => setFixed(event.currentTarget.checked)} />{label}</label>
            </Show>
          </Show>
          <Show when={mode() === 'column'}>
            <label>{label} input column<select aria-label={`${label} input column`}
              value={(() => {
                const item = binding();
                return item?.kind === 'column' && compatibleColumns().some(col => col.id === item.column) ? item.column : '';
              })()}
              onChange={event => {
                const column = compatibleColumns().find(item => item.id === event.currentTarget.value);
                setBinding(column && { kind: 'column', path, field, column: column.id });
              }}>
              <option value="">Select a compatible column</option>
              <For each={compatibleColumns()}>{column => <option value={column.id}>{column.label}</option>}</For>
            </select></label>
          </Show>
          <Show when={mode() === 'variable'}>
            <label>{label} project variable<select aria-label={`${label} project variable`}
              value={(() => {
                const item = binding();
                return item?.kind === 'variable' && compatibleVariables().some(variable => variable.id === item.variable && variable.type === item.type)
                  ? item.variable : '';
              })()}
              onChange={event => {
                const variable = compatibleVariables().find(item => item.id === event.currentTarget.value);
                setBinding(variable && { kind: 'variable', path, field, variable: variable.id, type: variable.type });
              }}>
              <option value="">Select a compatible variable</option>
              <For each={compatibleVariables()}>{variable => <option value={variable.id}>{variable.name}</option>}</For>
            </select></label>
          </Show>
        </div>;
      }}</For>
      <Show when={fieldsAt(path).kind === 'router'}><For each={branches}>{branch => fields([...path, branch])}</For></Show>
    </fieldset>;
  }

  return <form class="group-inspector" aria-label="Generate column settings" onSubmit={event => {
    event.preventDefault();
    const label = name().trim();
    if (!label) {
      setMessage('');
      setNameError('Enter an output column name.');
      nameInput?.focus({ preventScroll: true });
      nameInput?.scrollIntoView({ block: 'center' });
      return;
    }
    try {
      const saved = bindings();
      for (const [key, mode] of Object.entries(modes())) {
        if (mode !== 'fixed' && !saved.some(entry => parameterAddress(entry.path, entry.field) === key)) {
          throw new Error(`Choose a source for ${key}.`);
        }
      }
      props.settings.save(input(), { kind: 'generate-column', id: props.settings.id, label, distribution: distribution(), bindings: saved });
      setMessage('');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to apply the generated column.');
      queueMicrotask(() => errorElement?.focus());
    }
  }}>
    <OperatorInspectorHeader title="Generate column" operation="table.generate-column" cancel={props.settings.cancel} submit />
    <Show when={message()}>{error => <p ref={errorElement} class="generator-error" role="alert" tabindex="-1">{error()}</p>}</Show>
    <Show when={props.settings.recipe && props.settings.redraw}>
      <div class="prompt-actions"><button type="button" onClick={() => props.settings.redraw!()}>Generate new draw</button></div>
    </Show>
    <Show when={props.settings.drawStatus}><p role="status">{props.settings.drawStatus}</p></Show>
    <div class="input-with-pick">
      <label>Input A <select ref={inputSelect} aria-label="Input A" onChange={event => setInput(event.currentTarget.value)}>
        <For each={props.settings.revisions}>{revision => <option value={revision.id}>{revision.label}</option>}</For>
      </select></label>
      <GraphPickButton controller={props.settings.graphPick} fieldLabel="Input A"
        acceptsRevision={revision => revisionIds().has(revision.id)}
        onPickRevision={revision => setInput(revision.id)} returnFocus={() => inputSelect} />
    </div>
    <label>Output column name <input ref={nameInput} value={name()}
      aria-invalid={nameError() ? 'true' : undefined} aria-describedby={nameError() ? 'generate-column-name-error' : undefined}
      onInput={event => { setName(event.currentTarget.value); setNameError(''); }} /></label>
    <Show when={nameError()}>{error => <p id="generate-column-name-error" class="generator-error" role="alert">{error()}</p>}</Show>
    {fields([])}
    <Show when={!message() && savedBindingError()}>{error => <p role="alert">{error()}</p>}</Show>
    <Show when={preview().value} fallback={<section class="generator-preview" aria-label="Distribution preview">
      <h3>Distribution preview</h3><p class="generator-error">{preview().error}</p>
    </section>}>{value => <Preview value={value()} sourceLabel="Generate column draft" identity={{
      seed: previewSeed, binding: props.settings.id, source: 'Generate column draft', stream: 'distribution',
    }} />}</Show>
  </form>;
}

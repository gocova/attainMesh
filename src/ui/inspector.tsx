import GenerateColumnInspector, { type GenerateSettings } from './generated-column-inspector.tsx';
import { createMemo, createSignal, For, Show } from 'solid-js';
import type { GeneratorAsset, GeneratorCommand } from '../model/generator.ts';
import type { ColumnId, InputTable, Node, ProjectVariable, Revision, RowKey } from '../model/project.ts';
import type { ReplayValue, SimulationManifest } from '../services/simulation-protocol.ts';
import OperatorInspector from './operator-inspector.tsx';
import type { ComponentProps } from 'solid-js';
import type { JSX } from '@solidjs/web';
import GroupInspector from './group-inspector.tsx';
import FilterInspector from './filter-inspector.tsx';
import { tableCommandEditorMode, type tableCommandDraft } from './operator-catalog.ts';
import type { TableCommand } from '../model/table.ts';
import { isCalculatedColumn, isInternalColumn, orderWithInternalColumns, visibleColumns } from '../model/table.ts';
import GeneratorEditor, { type GeneratorSourceOption } from './generator-editor.tsx';
import TableTransformInspector, { type TableTransformSettings } from './table-transform-inspector.tsx';
import OperatorInspectorHeader from './operator-inspector-header.tsx';
import { operatorDetails } from './operator-catalog.ts';
import CalculatedColumnInspector, { type CalculateColumnSettings } from './calculated-column-inspector.tsx';
import type { GraphPickController } from './graph-picking.ts';
import GraphPickButton, { syncGraphInputSelect } from './graph-pick-button.tsx';
import { nodeNumber, nodeNumberLabel, type NodeNumbering } from '../model/node-numbers.ts';

type RowCommand = (Omit<Extract<TableCommand, { kind: 'add-row' }>, 'rowId'> | { kind: 'remove-row' }) & { rowId: string };

function RowCommandEditor(props: {
  command: RowCommand;
  input: InputTable;
  save: (command: TableCommand) => InputTable | void;
  cancel: () => void;
  inputPicker?: JSX.Element;
}) {
  const [values, setValues] = createSignal<Partial<Record<ColumnId, string | null>>>(() => {
    const command = props.command;
    if (command.kind !== 'add-row') return {};
    const keyColumn = props.input.keyColumn;
    return { ...command.values, ...(keyColumn === undefined ? {} : { [keyColumn]: command.key }) };
  });
  const [rowId, setRowId] = createSignal(() => props.command.rowId);
  const [message, setMessage] = createSignal('');
  const adding = () => props.command.kind === 'add-row';
  return <section class="group-inspector" aria-label="Table operator settings">
    <OperatorInspectorHeader title={adding() ? 'Add row' : 'Remove row'} cancel={props.cancel} applyLabel="Apply table operator"
      disabled={!adding() && !rowId()} apply={() => {
        const command = props.command;
        const keyColumn = props.input.keyColumn;
        try {
          props.save(command.kind === 'remove-row' ? { ...command, rowId: rowId() as RowKey } : {
            ...command,
            rowId: command.rowId as RowKey,
            key: keyColumn === undefined ? undefined : values()[keyColumn] ?? undefined,
            values: Object.fromEntries(Object.entries(values()).filter(([id]) => id !== keyColumn)),
          });
          setMessage('Operator saved.');
        } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Unable to save operator.'); }
      }} />
    {props.inputPicker}
    <Show when={adding()} fallback={<label>Row <select value={rowId()} onChange={event => setRowId(event.currentTarget.value)}>
      <option value="">Choose a row</option>
      <For each={props.input.rows}>{(row, index) => <option value={row.key}>Row {index() + 1}</option>}</For>
    </select></label>}>
      <For each={visibleColumns(props.input).filter(column => !isCalculatedColumn(column))}>{column =>
        <label>{column.label}<input value={values()[column.id] ?? ''} onInput={event => {
          const value = event.currentTarget.value;
          setValues(current => ({ ...current, [column.id]: value === '' && column.type !== 'text' ? null : value }));
        }} /></label>
      }</For>
    </Show>
    <p role="status" aria-label="Table operator configuration">{message()}</p>
  </section>;
}

function TableCommandEditor(props: {
  command: TableCommand | NonNullable<ReturnType<typeof tableCommandDraft>>;
  input: InputTable;
  save: (command: TableCommand) => InputTable | void;
  cancel: () => void;
  inputPicker?: JSX.Element;
}) {
  const internalIds = () => new Set(props.input.columns.filter(column => isInternalColumn(props.input, column)).map(column => column.id));
  const [parameters, setParameters] = createSignal(() => JSON.stringify(props.command.kind === 'select'
    ? { ...props.command, columns: props.command.columns.filter(id => !internalIds().has(id)) }
    : props.command, null, 2));
  const [message, setMessage] = createSignal('');
  return <section class="group-inspector" aria-label="Table operator settings">
    <OperatorInspectorHeader title={operatorDetails(`table.${props.command.kind}`)?.label ?? props.command.kind} cancel={props.cancel}
      applyLabel="Apply table operator" apply={() => {
      try {
        const command: TableCommand = JSON.parse(parameters());
        if (command?.kind !== props.command.kind) throw new Error('Keep the selected operator kind.');
        props.save(command.kind === 'select' && Array.isArray(command.columns)
          ? { ...command, columns: orderWithInternalColumns(props.input, command.columns) } : command);
        setMessage('Operator saved.');
      } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Unable to save operator.'); }
    }} />
    {props.inputPicker}
    <label>Table parameters (JSON)<textarea rows="8" value={parameters()} onInput={event => setParameters(event.currentTarget.value)} /></label>
    <details><summary>Input columns</summary><For each={visibleColumns(props.input)}>{column =>
      <p>{column.label} ({column.id})</p>
    }</For></details>
    <p role="status" aria-label="Table operator configuration">{message()}</p>
  </section>;
}

export default function Inspector(props: {
  node?: Node;
  asset?: GeneratorAsset;
  assets: readonly GeneratorAsset[];
  variables: readonly ProjectVariable[];
  binding?: Node;
  sources: readonly GeneratorSourceOption[];
  commitGenerator: (command: GeneratorCommand) => void;
  simulation?: SimulationManifest;
  draftRevision?: Revision;
  world: number;
  pendingOperator: boolean;
  setWorld: (world: number) => void;
  replay?: { value: ReplayValue; origin: 'batch' | 'replay' };
  replayError: string;
  replayWorld: () => void;
  group?: { key: string; input: InputTable; command?: Extract<TableCommand, { kind: 'group-by' }> };
  cellBatch?: { count: number; open: () => void };
  editingCells: boolean;
  pendingCellBatch: boolean;
  tableOperator?: Omit<ComponentProps<typeof TableCommandEditor>, 'cancel'> & { key: string; inputLabel: string; cancel?: () => void };
  calculation?: CalculateColumnSettings;
  tableTransform?: TableTransformSettings;
  generate?: GenerateSettings;
  tableInputPicker?: { title: string; selected: string; options: readonly { id: string; label: string }[]; change: (id: string) => void; cancel: () => void };
  closeInspector?: () => void;
  nodeNumbering?: NodeNumbering;
  graphPick?: GraphPickController;
  filterHandoff?: (output?: InputTable) => void;
  operator?: Omit<ComponentProps<typeof OperatorInspector>, 'cancel'> & { cancel?: () => void };
  saveGroup: (command: Extract<TableCommand, { kind: 'group-by' }>) => void;
  cancelGroup: () => void;
}) {
  const [reset, setReset] = createSignal(0);
  const discard = () => setReset(value => value + 1);
  const close = () => props.closeInspector?.();
  const pickerIds = createMemo(() => new Set((props.tableInputPicker?.options ?? []).map(option => option.id)));
  const inputPicker = () => <Show when={props.tableInputPicker}>{picker => {
    let select!: HTMLSelectElement;
    syncGraphInputSelect(() => select, () => picker().selected, () => picker().options);
    return <div class="input-with-pick">
      <label>Input revision <select ref={select} onChange={event => picker().change(event.currentTarget.value)}>
        <option value="">Select a table revision</option>
        <For each={picker().options}>{revision => <option value={revision.id}>{revision.label}</option>}</For>
      </select></label>
      <GraphPickButton controller={props.graphPick} fieldLabel="Input revision"
        acceptsRevision={revision => pickerIds().has(revision.id)}
        onPickRevision={revision => picker().change(revision.id)}
        returnFocus={() => select} />
    </div>;
  }}</Show>;
  const filterCommand = () => {
    const command = props.tableOperator?.command;
    return command && tableCommandEditorMode(command.kind) === 'filter' ? command as Extract<TableCommand, { kind: 'filter' }> : undefined;
  };
  const rowCommand = () => {
    const command = props.tableOperator?.command;
    return command && tableCommandEditorMode(command.kind) === 'row' && 'rowId' in command ? command : undefined;
  };
  const worldReplay = () => <Show when={props.simulation}>{run => <section aria-label="World replay">
      <h3>Selected world</h3>
      <Show when={run().projectRevision !== props.draftRevision}><p>Previous run · replays captured settings</p></Show>
      <label>World index <input type="number" min="0" max={run().count - 1} value={Number.isFinite(props.world) ? props.world : ''} onInput={event => props.setWorld(event.currentTarget.valueAsNumber)} /></label>
      <Show when={!props.pendingOperator && props.replay} fallback={<p aria-live="polite">{
        props.pendingOperator ? 'Apply the operator to make its output available for a new run.' : props.replayError || 'Loading world…'
      }</p>}>{result => <>
        <p>{result().origin === 'batch' ? 'From completed batch' : 'From world replay'}</p>
        <p>Selected node {result().value.node}: {result().value.values?.map(value => value ?? 'null').join(', ') ?? `${result().value.rows} rows`}</p>
        <Show when={result().value.values && result().value.values!.length < result().value.rows}>
          <p>Showing {result().value.values!.length} of {result().value.rows} rows</p>
        </Show>
        <Show when={result().origin === 'batch'}><button onClick={() => props.replayWorld()}>Replay world</button></Show>
      </>}</Show>
    </section>}</Show>;
  const configuring = () => props.generate || props.tableTransform || props.operator || props.group || props.tableOperator || props.calculation || props.tableInputPicker || props.asset;
  return <aside id="inspector" class={`side-panel inspector${configuring() ? ' table-transform-panel' : ''}`} aria-label="Inspector">
    <Show when={!props.tableTransform}>
    {worldReplay()}
    <Show when={props.generate?.key} keyed>{_key => <GenerateColumnInspector settings={props.generate!} />}</Show>
    <Show when={!props.tableOperator && !props.group && !props.calculation && props.tableInputPicker}>{picker =>
      <section class="group-inspector" aria-label="Table operator settings">
        <OperatorInspectorHeader title={picker().title} cancel={picker().cancel} disabled />
        {inputPicker()}
      </section>
    }</Show>
    <Show when={props.pendingCellBatch}>
      <section class="group-inspector" aria-label="Table operator settings">
        <OperatorInspectorHeader title="Edit cells" close={close} />
        <p>Make your changes and apply them in the table editor.</p>
      </section>
    </Show>
    <Show when={props.pendingCellBatch ? undefined : props.cellBatch}>{batch =>
      <section class="group-inspector" aria-label="Edit cells operator">
        <OperatorInspectorHeader title="Edit cells" close={close} />
        <p>{batch().count} cell {batch().count === 1 ? 'edit' : 'edits'}</p>
        <button disabled={props.editingCells} onClick={() => batch().open()}>Edit batch</button>
      </section>
    }</Show>
    <Show when={!props.editingCells && props.calculation && JSON.stringify([props.calculation.key, reset()])} keyed>{_key =>
      <CalculatedColumnInspector settings={props.calculation!} cancel={props.calculation?.cancel ?? discard}
        inputPicker={props.tableInputPicker ? inputPicker() : undefined} />
    }</Show>
    <Show when={!props.editingCells && props.tableOperator && JSON.stringify([props.tableOperator.key, reset()])} keyed>{_key =>
      <Show when={filterCommand()} fallback={
        <Show when={rowCommand()} fallback={<TableCommandEditor {...props.tableOperator!}
          cancel={props.tableOperator?.cancel ?? discard} inputPicker={props.tableInputPicker ? inputPicker() : undefined} />}>{command =>
          <RowCommandEditor {...props.tableOperator!} command={command()} cancel={props.tableOperator?.cancel ?? discard}
            inputPicker={props.tableInputPicker ? inputPicker() : undefined} />
        }</Show>
      }>{command =>
        <FilterInspector {...props.tableOperator!} command={command()} handoff={props.filterHandoff}
          inputPicker={props.tableInputPicker ? inputPicker() : undefined} />
      }</Show>
    }</Show>
    <Show when={props.operator && JSON.stringify([props.operator.id, !!props.operator.node, reset()])} keyed>{_id =>
      <OperatorInspector {...props.operator!} cancel={props.operator?.cancel ?? discard} graphPick={props.graphPick} />
    }</Show>
    <Show when={!props.editingCells && props.group && JSON.stringify([props.group.key, reset()])} keyed>{_key => <GroupInspector input={props.group!.input}
      command={props.group!.command} save={props.saveGroup} cancel={props.group!.command ? discard : props.cancelGroup}
      inputPicker={props.tableInputPicker ? inputPicker() : undefined} />}</Show>
    <Show when={props.asset && JSON.stringify([props.asset.id, props.binding?.id])} keyed fallback={
      <Show when={props.node} fallback={<Show when={!props.generate && !props.group && !props.operator && !props.tableOperator && !props.calculation && !props.tableInputPicker && !props.cellBatch && !props.editingCells}><p class="muted">Select a graph node or generator to inspect it.</p></Show>}>{node => <>
        <section class="group-inspector" aria-label="Node details">
          <OperatorInspectorHeader title={node().label} operation={node().operation} close={close} />
          <p class="muted">{nodeNumberLabel(nodeNumber({ nodeNumbering: props.nodeNumbering }, node().id)) ? `${nodeNumberLabel(nodeNumber({ nodeNumbering: props.nodeNumbering }, node().id))} · ` : ''}{node().operation}</p>
          <h3>Ports</h3><For each={node().ports}>{port => <p>{port.label} · {port.type} · {port.direction}</p>}</For>
        </section>
      </>}</Show>
    }>
      {_id => <GeneratorEditor asset={props.asset!} assets={props.assets} variables={props.variables} binding={props.binding}
        sources={props.sources} commit={props.commitGenerator} />}
    </Show>
    </Show>
    <Show when={props.tableTransform?.key} keyed>{_key =>
      <TableTransformInspector settings={props.tableTransform!} closeInspector={props.closeInspector} graphPick={props.graphPick}>{worldReplay()}</TableTransformInspector>
    }</Show>
  </aside>;
}

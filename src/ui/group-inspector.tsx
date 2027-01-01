import { createMemo, createSignal, For, Show } from 'solid-js';
import type { ColumnId, InputTable } from '../model/project.ts';
import { applyTableCommand, groupKeyLabel, visibleCell, visibleColumns, type GroupByAggregate, type GroupByCommand } from '../model/table.ts';
import type { JSX } from '@solidjs/web';
import OperatorInspectorHeader from './operator-inspector-header.tsx';
import { groupByMeasureColumns, groupByOperationOptions } from './group-by-options.ts';

type Group = GroupByCommand;
type Aggregate = GroupByAggregate;
export default function GroupInspector(props: {
  input: InputTable;
  command?: Group;
  save: (command: Group) => void;
  cancel: () => void;
  inputPicker?: JSX.Element;
}) {
  const configuredCommand = createMemo(() => props.command);
  const [keys, setKeys] = createSignal<readonly ColumnId[]>(() => configuredCommand()?.keys ?? []);
  const keyColumn = createMemo(() => configuredCommand()?.keyColumn ?? crypto.randomUUID() as ColumnId);
  const [aggregates, setAggregates] = createSignal<readonly Aggregate[]>(() => configuredCommand()?.aggregates ?? [
    { id: crypto.randomUUID() as ColumnId, label: 'Count', operation: 'count' },
  ]);
  const [message, setMessage] = createSignal('');
  const groupingColumns = () => visibleColumns(props.input, configuredCommand()?.keys);
  const numeric = () => groupByMeasureColumns(props.input);
  const preview = createMemo(() => {
    const keyLabel = groupKeyLabel(props.input, keys(), aggregates(), configuredCommand()?.keyLabel);
    const command: Group = { kind: 'group-by', keys: keys(), keyColumn: keyColumn(), keyLabel, aggregates: aggregates() };
    try { return { command, table: applyTableCommand(props.input, command) }; }
    catch (cause) { return { error: cause instanceof Error ? cause.message : 'Invalid grouping.' }; }
  });
  const previewText = () => {
    const { table, error } = preview();
    if (!table) return error;
    const columns = visibleColumns(table);
    const rows = table.rows.slice(0, 5).map(row =>
      `[${columns.map(column => JSON.stringify(visibleCell(row, column.id) ?? null)).join(', ')}]`);
    return `${table.rows.length} group(s). First five rows: ${rows.join(' ') || 'none'}`;
  };
  function update(id: ColumnId, change: Partial<Aggregate>) {
    setAggregates(current => current.map(item => item.id === id ? { ...item, ...change } : item));
  }
  return <section class="group-inspector" aria-label="Group by settings">
    <OperatorInspectorHeader title="Group by" cancel={props.cancel} applyLabel="Apply grouping" disabled={!preview().table} apply={() => {
      const command = preview().command;
      if (!command) return;
      try { props.save(command); setMessage('Grouping saved.'); }
      catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Unable to save grouping.'); }
    }} />
    {props.inputPicker}
    <fieldset><legend>Grouping columns</legend><For each={groupingColumns()}>{column =>
      <label><input type="checkbox" checked={keys().includes(column.id)} onChange={event =>
        setKeys(current => event.currentTarget.checked ? [...current, column.id] : current.filter(id => id !== column.id))} /> {column.label}</label>
    }</For></fieldset>
    <For each={aggregates().map(aggregate => aggregate.id)}>{(id, index) => {
      const aggregate = () => aggregates().find(item => item.id === id)!;
      return <div class="group-inspector-aggregate">
      <label>Aggregation name <input aria-label={`Aggregation name ${index() + 1}`} value={aggregate().label}
        onInput={event => update(id, { label: event.currentTarget.value })} /></label>
      <label>Function <select aria-label={`Aggregation function ${index() + 1}`} value={aggregate().operation}
        onChange={event => {
          const operation = event.currentTarget.value as Aggregate['operation'];
          update(id, { operation, column: operation === 'count' ? undefined : aggregate().column ?? numeric()[0]?.id });
        }}><For each={groupByOperationOptions}>{option => <option value={option.value}>{option.label}</option>}</For></select></label>
      <Show when={aggregate().operation !== 'count'}><label>Input <select aria-label={`Aggregation input ${index() + 1}`} value={aggregate().column ?? ''}
        onChange={event => update(id, { column: event.currentTarget.value as ColumnId })}>
        <option value="">Select a column</option><For each={numeric()}>{column => <option value={column.id}>{column.label}</option>}</For>
      </select></label></Show>
      <button aria-label={`Remove aggregation ${index() + 1}`} onClick={() => setAggregates(current => current.filter(item => item.id !== id))}>Remove</button>
    </div>; }}</For>
    <button onClick={() => setAggregates(current => [...current, { id: crypto.randomUUID() as ColumnId, label: '', operation: 'count' }])}>Add aggregation</button>
    <p role="status" aria-label="Inspector grouping preview">{previewText()}</p>
    <p aria-live="polite">{message()}</p>
  </section>;
}

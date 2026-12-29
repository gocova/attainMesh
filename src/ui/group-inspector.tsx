import { createMemo, createSignal, For, Show } from 'solid-js';
import type { ColumnId, InputTable } from '../model/project.ts';
import { applyTableCommand, type TableCommand } from '../model/table.ts';
import { OperatorIcon } from './operator-icons.tsx';

type Group = Extract<TableCommand, { kind: 'group-by' }>;
type Aggregate = Group['aggregates'][number];
export default function GroupInspector(props: {
  input: InputTable;
  command?: Group;
  save: (command: Group) => void;
  cancel?: () => void;
}) {
  const configuredCommand = createMemo(() => props.command);
  const [keys, setKeys] = createSignal<readonly ColumnId[]>(() => configuredCommand()?.keys ?? []);
  const keyColumn = createMemo(() => configuredCommand()?.keyColumn ?? crypto.randomUUID() as ColumnId);
  const [keyLabel, setKeyLabel] = createSignal(() => {
    let label = configuredCommand()?.keyLabel ?? 'Group key';
    while (!configuredCommand() && props.input.columns.some(column => column.label === label)) label += ' (group)';
    return label;
  });
  const [aggregates, setAggregates] = createSignal<readonly Aggregate[]>(() => configuredCommand()?.aggregates ?? [
    { id: crypto.randomUUID() as ColumnId, label: 'Count', operation: 'count' },
  ]);
  const [message, setMessage] = createSignal('');
  const numeric = () => props.input.columns.filter(column => column.type === 'ratio' || column.type === 'money');
  const preview = createMemo(() => {
    const command: Group = { kind: 'group-by', keys: keys(), keyColumn: keyColumn(), keyLabel: keyLabel(), aggregates: aggregates() };
    try { return { command, table: applyTableCommand(props.input, command) }; }
    catch (cause) { return { error: cause instanceof Error ? cause.message : 'Invalid grouping.' }; }
  });
  const previewText = () => {
    const { table, error } = preview();
    if (!table) return error;
    const columns = table.columns.slice(1);
    const rows = table.rows.slice(0, 5).map(row =>
      `[${columns.map(column => JSON.stringify(row.cells[column.id] ?? null)).join(', ')}]`);
    return `${table.rows.length} group(s). First five rows: ${rows.join(' ') || 'none'}`;
  };
  function update(id: ColumnId, change: Partial<Aggregate>) {
    setAggregates(current => current.map(item => item.id === id ? { ...item, ...change } : item));
  }
  return <section class="group-inspector" aria-label="Group by settings">
    <h2 class="operator-label"><OperatorIcon operation="table.group-by" />Group by</h2>
    <label>Group key name <input value={keyLabel()} onInput={event => setKeyLabel(event.currentTarget.value)} /></label>
    <fieldset><legend>Grouping columns</legend><For each={props.input.columns}>{column =>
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
        }}><option value="count">Row count</option><option value="sum">Sum</option><option value="average">Average</option></select></label>
      <Show when={aggregate().operation !== 'count'}><label>Input <select aria-label={`Aggregation input ${index() + 1}`} value={aggregate().column ?? ''}
        onChange={event => update(id, { column: event.currentTarget.value as ColumnId })}>
        <option value="">Select a column</option><For each={numeric()}>{column => <option value={column.id}>{column.label}</option>}</For>
      </select></label></Show>
      <button aria-label={`Remove aggregation ${index() + 1}`} onClick={() => setAggregates(current => current.filter(item => item.id !== id))}>Remove</button>
    </div>; }}</For>
    <button onClick={() => setAggregates(current => [...current, { id: crypto.randomUUID() as ColumnId, label: '', operation: 'count' }])}>Add aggregation</button>
    <p role="status" aria-label="Inspector grouping preview">{previewText()}</p>
    <p aria-live="polite">{message()}</p>
    <button data-action="apply" disabled={!preview().table} onClick={() => {
      const command = preview().command;
      if (!command) return;
      try { props.save(command); setMessage('Grouping saved.'); }
      catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Unable to save grouping.'); }
    }}>Apply grouping</button>
    <Show when={props.cancel}><button data-action="cancel" onClick={() => props.cancel?.()}>Cancel</button></Show>
  </section>;
}

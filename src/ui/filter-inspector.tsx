import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import type { InputTable } from '../model/project.ts';
import { applyTableCommand, parseTypedValue, type TableCommand } from '../model/table.ts';
import { OperatorIcon } from './operator-icons.tsx';

type FilterCommand = Extract<TableCommand, { kind: 'filter' }>;

export default function FilterInspector(props: {
  command: Omit<FilterCommand, 'column'> & { column: string };
  input: InputTable;
  inputLabel: string;
  save: (command: FilterCommand) => InputTable | void;
  cancel?: () => void;
  handoff?: (output?: InputTable) => void;
}) {
  const initialValue = () => String(props.command.value ?? '');
  const [columnId, setColumnId] = createSignal(() => props.command.column);
  const [operator, setOperator] = createSignal(() => props.command.operator);
  const [value, setValue] = createSignal(initialValue);
  const [error, setError] = createSignal('');
  const column = () => props.input.columns.find(item => item.id === columnId());
  const needsValue = () => operator() !== 'is-null' && operator() !== 'not-null';
  let comparison!: HTMLSelectElement;

  createEffect(() => props.handoff, handoff => {
    if (!handoff) return;
    const frame = requestAnimationFrame(() => comparison.focus());
    return () => cancelAnimationFrame(frame);
  });

  const preview = createMemo(() => {
    const selected = column();
    if (!selected) return { error: 'Choose a column.' };
    try {
      const command: FilterCommand = {
        kind: 'filter', column: selected.id, operator: operator(),
        value: needsValue() ? parseTypedValue(value(), selected.type) : undefined,
      };
      return { command, matches: applyTableCommand(props.input, command).rows.length };
    } catch (cause) {
      return { error: cause instanceof Error ? cause.message : 'Invalid filter.' };
    }
  });
  function apply(event: SubmitEvent) {
    event.preventDefault();
    const command = preview().command, finish = props.handoff;
    if (!command) return;
    try {
      const output = props.save(command);
      setError('');
      finish?.(output ?? undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to apply the filter.');
    }
  }
  function cancel() {
    const finish = props.handoff;
    if (props.cancel) props.cancel();
    else {
      setColumnId(props.command.column);
      setOperator(props.command.operator);
      setValue(initialValue());
      setError('');
    }
    finish?.();
  }

  return <section class="group-inspector filter-inspector" aria-labelledby="filter-settings">
    <h2 id="filter-settings" class="operator-label"><OperatorIcon operation="table.filter" />Filter settings</h2>
    <dl><dt>Input</dt><dd>{props.inputLabel}</dd></dl>
    <form onSubmit={apply} onInput={() => setError('')} onKeyDown={event => { if (event.key === 'Escape') cancel(); }}>
      <label>Column <select value={columnId()} onChange={event => {
        setColumnId(event.currentTarget.value);
        setOperator('eq');
        setValue('');
      }}>
        <option value="">Select a column</option>
        <For each={props.input.columns}>{item => <option value={item.id}>{item.label}</option>}</For>
      </select></label>
      <label>Comparison <select ref={comparison} value={operator()} onChange={event => setOperator(event.currentTarget.value as FilterCommand['operator'])}>
        <option value="eq">Equals</option>
        <option value="ne">Does not equal</option>
        <Show when={column()?.type !== 'boolean'}>
          <option value="lt">Less than</option><option value="lte">At most</option>
          <option value="gt">Greater than</option><option value="gte">At least</option>
        </Show>
        <option value="is-null">Is null</option><option value="not-null">Is not null</option>
      </select></label>
      <Show when={column() && needsValue()}>
        <label>Value <Show when={column()?.type === 'boolean'} fallback={
          <input value={value()} onInput={event => setValue(event.currentTarget.value)} />
        }>
          <select value={value()} onChange={event => setValue(event.currentTarget.value)}>
            <option value="">Select a value</option><option value="true">True</option><option value="false">False</option>
          </select>
        </Show></label>
      </Show>
      <p role="status" aria-label="Filter preview">{preview().command
        ? `${preview().matches} of ${props.input.rows.length} ${props.cancel ? 'input' : 'original input'} rows match.`
        : preview().error}</p>
      <Show when={error()}><p role="alert">{error()}</p></Show>
      <div class="filter-inspector-actions">
        <button data-action="apply" type="submit" disabled={!preview().command}>Apply filter</button>
        <button data-action="cancel" type="button" onClick={cancel}>Cancel</button>
      </div>
    </form>
  </section>;
}

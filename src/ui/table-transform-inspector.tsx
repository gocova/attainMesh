import { createMemo, createSignal, For, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import type { ColumnId } from '../model/project.ts';
import type { TableRevision } from '../model/table-graph.ts';
import { joinTables } from '../model/table-join.ts';
import { validateResizeSize, type JoinCommand, type JoinRule, type ResizeCommand } from '../model/table.ts';
import { OperatorIcon } from './operator-icons.tsx';
import OperatorInspectorHeader from './operator-inspector-header.tsx';

type Command = ResizeCommand | JoinCommand;
export type TableTransformSettings = {
  key: string;
  kind: Command['kind'];
  options: readonly { revision: TableRevision; label: string }[];
  inputA: string;
  inputB?: string;
  command?: Command;
  save: (command: Command, inputA: string, inputB: string, branch?: boolean) => void;
  cancel: () => void;
};

const title = (kind: Command['kind']) => kind === 'resize' ? 'Resize Table' : 'Join Tables';
const blankRule = { left: '' as ColumnId, right: '' as ColumnId };
const labelFor = (props: TableTransformSettings, id?: string) => props.options.find(item => item.revision.id === id)?.label;
const count = (size: number, singular: string, plural = `${singular}s`) => `${size} ${size === 1 ? singular : plural}`;

function TransformEditor(props: TableTransformSettings & { close: () => void }) {
  const joining = () => props.kind === 'join';
  const [inputA, setInputA] = createSignal(() => props.inputA);
  const [inputB, setInputB] = createSignal(() => props.inputB ?? '');
  const tableAt = (id: string) => props.options.find(item => item.revision.id === id)?.revision.table;
  const left = () => tableAt(inputA());
  const right = () => tableAt(inputB());
  const editingJoin = () => props.command?.kind === 'join';
  const leftOptions = () => editingJoin()
    ? props.options.filter(item => item.revision.tableId === tableAt(props.inputA)?.id) : props.options;
  const [rows, setRows] = createSignal(() => String(props.command?.kind === 'resize' ? props.command.rows : left()?.rows.length ?? ''));
  const [columns, setColumns] = createSignal(() => String(props.command?.kind === 'resize' ? props.command.columns : left()?.columns.length ?? ''));
  const [rules, setRules] = createSignal<readonly JoinRule[]>(() => props.command?.kind === 'join' ? props.command.rules : [blankRule]);
  const [included, setIncluded] = createSignal<readonly ColumnId[]>(() => props.command?.kind === 'join' ? props.command.columns : []);
  const [message, setMessage] = createSignal('');
  const resizeId = props.command?.kind === 'resize' ? props.command.id : props.key;
  const configuration = createMemo(() => {
    const a = left(), b = right();
    if (!a) return {};
    try {
      if (joining()) {
        if (!b || rules().some(rule => !rule.left || !rule.right)) return {};
        const command: JoinCommand = { kind: 'join', rules: rules(), columns: b.columns.filter(col => included().includes(col.id)).map(col => col.id) };
        return { command, preview: joinTables(a, b, command, 5) };
      }
      if (!rows() || !columns()) return {};
      const command: ResizeCommand = { kind: 'resize', rows: Number(rows()), columns: Number(columns()), id: resizeId };
      validateResizeSize(command);
      return { command };
    } catch (cause) {
      return { error: cause instanceof Error ? cause.message : 'Invalid settings.' };
    }
  });
  const shrink = createMemo(() => {
    const table = left(), command = configuration().command;
    if (!table || command?.kind !== 'resize') return;
    const removedRows = Math.max(0, table.rows.length - command.rows);
    const removedColumns = table.columns.slice(command.columns);
    if (!removedRows && !removedColumns.length) return;
    const affected = [removedRows && count(removedRows, 'row'), removedColumns.length && count(removedColumns.length, 'column')].filter(Boolean);
    const populated = table.rows.some((row, index) => (index >= command.rows ? table.columns : removedColumns)
      .some(col => row.cells[col.id] != null && row.cells[col.id] !== ''));
    const removedIds = new Set(removedColumns.map(col => col.id));
    const keyRemoved = table.keyColumn !== undefined && removedIds.has(table.keyColumn);
    const frozen = table.columns.slice(0, command.columns).filter(col =>
      col.calculation && (removedIds.has(col.calculation.left) || removedIds.has(col.calculation.right)));
    return { affected, populated, keyRemoved, frozen };
  });
  function updateRule(index: number, side: keyof JoinRule, value: string) {
    setRules(current => current.map((rule, position) => position === index ? { ...rule, [side]: value as ColumnId } : rule));
  }

  function apply(branch: boolean) {
    const command = configuration().command;
    if (!command) return;
    try {
      props.save(command, inputA(), inputB(), branch);
      if (props.command) props.close();
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Unable to apply settings.'); }
  }
  return <section class="transform-inspector" aria-label="Table operator settings">
    <form onSubmit={event => { event.preventDefault(); apply(false); }} onInput={() => setMessage('')}>
      <OperatorInspectorHeader title={title(props.kind)} cancel={props.close} submit disabled={!configuration().command} />
      <div class="group-inspector transform-fields">
        <Show when={message()}><p class="transform-warning" role="alert">{message()}</p></Show>
        <Show when={editingJoin()}>
          <p class="muted">Apply updates this join and refreshes the steps that use it. Apply as branch creates a separate join and keeps the existing steps connected here.</p>
          <button type="button" disabled={!configuration().command} onClick={() => apply(true)}>Apply as branch</button>
        </Show>
        <label>{joining() ? 'Table A' : 'Input revision'}
          <select value={inputA()} onChange={event => {
            const id = event.currentTarget.value;
            setInputA(id);
            if (joining()) setRules(current => current.map(rule => ({ ...rule, left: blankRule.left })));
            else {
              setRows(String(tableAt(id)?.rows.length ?? ''));
              setColumns(String(tableAt(id)?.columns.length ?? ''));
            }
          }}>
            <option value="">Select a table revision</option>
            <For each={leftOptions()}>{option => <option value={option.revision.id}>{option.label}</option>}</For>
          </select>
        </label>
        <Show when={joining()} fallback={
          <Show when={left()}>{table => <>
            <p>Current size: {count(table().rows.length, 'row')} × {count(table().columns.length, 'column')}</p>
            <div class="transform-pair">
              <label>Rows <input type="number" min="0" step="1" value={rows()} onInput={event => setRows(event.currentTarget.value)} /></label>
              <label>Columns <input type="number" min="1" step="1" value={columns()} onInput={event => setColumns(event.currentTarget.value)} /></label>
            </div>
            <Show when={shrink()}>{warning => <p class="transform-warning" role="alert">
              This removes {warning().affected.join(' and ')} from the end of the table.
              {warning().populated ? ' The removed area contains data.' : ''}
              {warning().keyRemoved ? ' The key column will be removed.' : ''}
              {warning().frozen.length ? ` These calculated columns will keep their current values: ${warning().frozen.map(col => col.label).join(', ')}.` : ''}
            </p>}</Show>
            <Show when={Number(rows()) > table().rows.length && table().columns.slice(0, Number(columns())).some(col => col.id === table().keyColumn)}>
              <p class="muted">New rows get unique values in the key column.</p>
            </Show>
          </>}</Show>
        }>
          <label>Table B <select value={inputB()} onChange={event => {
            setInputB(event.currentTarget.value);
            setRules(current => current.map(rule => ({ ...rule, right: blankRule.right })));
            setIncluded([]);
          }}>
            <option value="">Select a table revision</option>
            <For each={props.options}>{option => <option value={option.revision.id}>{option.label}</option>}</For>
          </select></label>
          <Show when={left() && right()}>
            <fieldset class="transform-rules">
              <legend>Match rules</legend>
              <p class="muted">All rules must match. Empty cells never match.</p>
              <For each={rules().map((_, index) => index)}>{index =>
                <div class="transform-rule">
                  <div class="transform-pair">
                    <label>Column A {index + 1}<select value={rules()[index]?.left ?? ''} onChange={event => updateRule(index, 'left', event.currentTarget.value)}>
                      <option value="">Choose a column</option>
                      <For each={left()?.columns}>{col => <option value={col.id}>{col.label}</option>}</For>
                    </select></label>
                    <label>Column B {index + 1}<select value={rules()[index]?.right ?? ''} onChange={event => updateRule(index, 'right', event.currentTarget.value)}>
                      <option value="">Choose a column</option>
                      <For each={right()?.columns}>{col => <option value={col.id}>{col.label}</option>}</For>
                    </select></label>
                  </div>
                  <Show when={rules().length > 1}><button type="button" onClick={() => setRules(current => current.filter((_, position) => position !== index))}>Remove rule {index + 1}</button></Show>
                </div>
              }</For>
              <button type="button" onClick={() => setRules(current => [...current, blankRule])}>Add match rule</button>
            </fieldset>
            <fieldset>
              <legend>Include columns from Table B</legend>
              <For each={right()?.columns}>{col =>
                <label><input type="checkbox" checked={included().includes(col.id)} onChange={event => {
                  const checked = event.currentTarget.checked;
                  setIncluded(current => checked ? [...current, col.id] : current.filter(id => id !== col.id));
                }} /> {col.label}</label>
              }</For>
            </fieldset>
          </Show>
          <Show when={configuration().preview}>{preview =>
            <section class="transform-preview" aria-label="Join preview">
              <h3>Join preview</h3>
              <p role="status">{count(preview().rowCount, 'output row')} · {count(preview().table.columns.length, 'column')}. {count(preview().unmatched, 'unmatched row')} from Table A will have blank values from Table B.</p>
              <Show when={preview().multiple > 0}>
                <p class="transform-warning" role="alert">Multiple matches for {count(preview().multiple, 'row')} from Table A will add {count(preview().extraRows, 'extra row')}.</p>
              </Show>
              <Show when={left()?.keyColumn}><p class="muted">Table A’s key values are kept as a regular column.</p></Show>
              <Show when={preview().table.rows.length > 0}>
                <div class="table-scroll" tabindex="0" role="region" aria-label="Sample output rows">
                  <table>
                    <caption>First {count(preview().table.rows.length, 'row')}</caption>
                    <thead><tr><For each={preview().table.columns}>{col => <th scope="col">{col.label}</th>}</For></tr></thead>
                    <tbody><For each={preview().table.rows}>{row =>
                      <tr><For each={preview().table.columns}>{col => <td>{row.cells[col.id] == null ? '' : String(row.cells[col.id])}</td>}</For></tr>
                    }</For></tbody>
                  </table>
                </div>
              </Show>
            </section>
          }</Show>
        </Show>
        <Show when={configuration().error}><p role="alert">{configuration().error}</p></Show>
      </div>
    </form>
  </section>;
}

export default function TableTransformInspector(props: TableTransformSettings & { children?: JSX.Element }) {
  const [editing, setEditing] = createSignal(() => !props.command);
  const resize = () => props.command?.kind === 'resize' ? props.command : undefined;
  return <Show when={editing()} fallback={<>
    <div class="panel-title"><strong>Inspector</strong></div>
    {props.children}
    <section class="group-inspector" aria-label="Table operator settings">
      <h2 class="operator-label"><OperatorIcon operation={`table.${props.kind}`} />{title(props.kind)}</h2>
      <p>{props.kind === 'join' ? 'Table A' : 'Input'}: {labelFor(props, props.inputA)}</p>
      <Show when={props.kind === 'join'}><p>Table B: {labelFor(props, props.inputB)}</p></Show>
      <Show when={resize()}>{command => <p>{count(command().rows, 'row')} × {count(command().columns, 'column')}</p>}</Show>
      <button type="button" onClick={() => setEditing(true)}>Edit settings</button>
    </section>
  </>}>
    <TransformEditor {...props} close={() => props.command ? setEditing(false) : props.cancel()} />
  </Show>;
}

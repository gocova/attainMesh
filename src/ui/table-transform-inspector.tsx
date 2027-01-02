import { createMemo, createSignal, For, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import type { ColumnId, InputTable } from '../model/project.ts';
import type { TableRevision } from '../model/table-history.ts';
import { createJoinPreflight } from '../application/join-preflight.ts';
import { calculationDependencies, isCalculatedColumn, isInternalColumn, resizeColumnSelection, validateResizeSize, validateSortKeys, visibleCell, visibleColumns, type ConcatCommand, type JoinCommand, type JoinRule, type ResizeCommand, type TableCommand } from '../model/table.ts';
import ConcatInspector from './concat-inspector.tsx';
import OperatorInspectorHeader from './operator-inspector-header.tsx';
import GraphPickButton, { syncGraphInputSelect } from './graph-pick-button.tsx';
import type { GraphPickController } from './graph-picking.ts';

type SortCommand = Extract<TableCommand, { kind: 'sort-rows' }>;
type Command = ResizeCommand | JoinCommand | SortCommand | ConcatCommand;
export type TableTransformSettings = {
  key: string;
  kind: Command['kind'];
  options: readonly { revision: TableRevision; label: string }[];
  inputA: string;
  inputB?: string;
  command?: Command;
  save: (command: Command, inputA: string, inputB: string, branch?: boolean) => void;
  cancel: () => void;
  graphPick?: GraphPickController;
  graphPickExcluded?: () => ReadonlySet<string>;
};

const title = (kind: Command['kind']) => kind === 'resize' ? 'Resize Table' : kind === 'join' ? 'Join Tables' : kind === 'concat' ? 'Concat' : 'Sort rows';
const blankRule = { left: '' as ColumnId, right: '' as ColumnId };
const labelFor = (props: TableTransformSettings, id?: string) => props.options.find(item => item.revision.id === id)?.label;
const count = (size: number, singular: string, plural = `${singular}s`) => `${size} ${size === 1 ? singular : plural}`;

function resizeWidth(input: InputTable | undefined, command: ResizeCommand): number {
  if (!input || command.visibleOnly) return command.columns;
  return command.columns - resizeColumnSelection(input, command).filter(column => isInternalColumn(input, column)).length;
}

function SortEditor(props: TableTransformSettings & { close: () => void }) {
  const [input, setInput] = createSignal(() => props.inputA);
  const [keys, setKeys] = createSignal<SortCommand['keys']>(() => props.command?.kind === 'sort-rows' ? props.command.keys : [{ column: '' as ColumnId, direction: 'ascending' as const }]);
  const [message, setMessage] = createSignal('');
  const table = () => props.options.find(option => option.revision.id === input())?.revision.table;
  const issue = createMemo(() => {
    const source = table();
    if (!source) return 'Select Input A.';
    try { validateSortKeys(source, keys()); return ''; }
    catch (cause) { return cause instanceof Error ? cause.message : 'Invalid sort keys.'; }
  });
  const change = (index: number, update: Partial<SortCommand['keys'][number]>) => setKeys(current => current.map((key, i) => i === index ? { ...key, ...update } : key));
  const optionIds = createMemo(() => new Set(props.options.map(option => option.revision.id)));
  let inputSelect!: HTMLSelectElement;
  syncGraphInputSelect(() => inputSelect, input, () => props.options);
  return <section class="transform-inspector" aria-label="Table operator settings"><form onSubmit={event => {
    event.preventDefault();
    if (issue()) return;
    try { props.save({ kind: 'sort-rows', keys: keys() }, input(), ''); if (props.command) props.close(); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Unable to apply sort.'); }
  }}>
    <OperatorInspectorHeader title="Sort rows" cancel={props.close} submit disabled={!!issue()} />
    <div class="group-inspector transform-fields">
      <div class="input-with-pick">
        <label>Input A <select ref={inputSelect} onChange={event => setInput(event.currentTarget.value)}><option value="">Select a table revision</option><For each={props.options}>{option => <option value={option.revision.id}>{option.label}</option>}</For></select></label>
        <GraphPickButton controller={props.graphPick} fieldLabel="Input A"
          acceptsRevision={revision => optionIds().has(revision.id)}
          onPickRevision={revision => setInput(revision.id)} returnFocus={() => inputSelect} />
      </div>
      <fieldset><legend>Sort keys</legend><For each={keys().map((_, index) => index)}>{index => <div class="transform-rule">
        <label>Sort key {index + 1}<select value={keys()[index].column} onChange={event => change(index, { column: event.currentTarget.value as ColumnId })}><option value="">Choose a column</option><For each={table() ? visibleColumns(table()!) : []}>{column => <option value={column.id}>{column.label}</option>}</For></select></label>
        <label>Direction {index + 1}<select value={keys()[index].direction} onChange={event => change(index, { direction: event.currentTarget.value as 'ascending' | 'descending' })}><option value="ascending">Ascending</option><option value="descending">Descending</option></select></label>
        <Show when={keys().length > 1}><button type="button" onClick={() => setKeys(current => current.filter((_, i) => i !== index))}>Remove sort key {index + 1}</button></Show>
      </div>}</For><button type="button" onClick={() => setKeys(current => [...current, { column: '' as ColumnId, direction: 'ascending' }])}>Add sort key</button></fieldset>
      <Show when={issue()}><p role="alert">{issue()}</p></Show><Show when={message()}><p role="alert">{message()}</p></Show>
    </div></form></section>;
}

function TransformEditor(props: TableTransformSettings & { close: () => void }) {
  const joining = () => props.kind === 'join';
  const preflightJoin = createJoinPreflight();
  const [inputA, setInputA] = createSignal(() => props.inputA);
  const [inputB, setInputB] = createSignal(() => props.inputB ?? '');
  const tableAt = (id: string) => props.options.find(item => item.revision.id === id)?.revision.table;
  const left = () => tableAt(inputA());
  const right = () => tableAt(inputB());
  const editingJoin = () => props.command?.kind === 'join';
  const originalJoin = () => props.command?.kind === 'join' ? props.command : undefined;
  const originalResize = () => props.command?.kind === 'resize' ? props.command : undefined;
  const leftOptions = createMemo(() => {
    if (!editingJoin()) return props.options;
    const tableId = tableAt(props.inputA)?.id;
    return props.options.filter(item => item.revision.tableId === tableId);
  });
  const [rows, setRows] = createSignal(() => String(props.command?.kind === 'resize' ? props.command.rows : left()?.rows.length ?? ''));
  const [columns, setColumns] = createSignal(() => {
    const table = left(), command = originalResize();
    return String(command ? resizeWidth(table, command) : table ? visibleColumns(table).length : '');
  });
  const [rules, setRules] = createSignal<readonly JoinRule[]>(() => props.command?.kind === 'join' ? props.command.rules : [blankRule]);
  const [included, setIncluded] = createSignal<readonly ColumnId[]>(() => props.command?.kind === 'join' ? props.command.columns : []);
  const [message, setMessage] = createSignal('');
  const resizeId = props.command?.kind === 'resize' ? props.command.id : props.key;
  const matchColumns = (side: 'left' | 'right', index: number) => {
    const table = side === 'left' ? left() : right();
    const sameInput = side === 'left' ? inputA() === props.inputA : inputB() === props.inputB;
    const saved = sameInput ? originalJoin()?.rules[index]?.[side] : undefined;
    return table ? visibleColumns(table, saved ? [saved] : []) : [];
  };
  const includedColumns = () => {
    const table = right();
    return table ? visibleColumns(table, inputB() === props.inputB ? originalJoin()?.columns : undefined) : [];
  };
  const configuration = createMemo(() => {
    const a = left(), b = right();
    if (!a) return {};
    try {
      if (joining()) {
        if (!b || rules().some(rule => !rule.left || !rule.right)) return {};
        const selected = new Set(included());
        const available = new Set(includedColumns().map(col => col.id));
        const original = inputB() === props.inputB ? originalJoin()?.columns : undefined;
        const columns = original?.length === selected.size && original.every(id => selected.has(id) && available.has(id))
          ? original : [...available].filter(id => selected.has(id));
        const command: JoinCommand = { kind: 'join', rules: rules(), columns };
        const preview = preflightJoin(a, b, command);
        return preview.kind === 'ready' ? { command, preview } : { error: preview.diagnostics[0].message };
      }
      if (!rows() || !columns()) return {};
      const original = originalResize(), width = Number(columns());
      const sameWidth = original && inputA() === props.inputA && width === resizeWidth(a, original);
      const command: ResizeCommand = sameWidth ? { ...original, rows: Number(rows()) } : {
        kind: 'resize', rows: Number(rows()), columns: width, id: resizeId,
        ...(a.columns.some(column => isInternalColumn(a, column)) && { visibleOnly: true }),
      };
      if (command.rows > (sameWidth ? original.rows : a.rows.length) && visibleColumns(a).some(col => col.id === a.keyColumn)) {
        command.blankKeys = true;
      }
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
    const kept = resizeColumnSelection(table, command);
    const keptIds = new Set(kept.map(col => col.id));
    const shown = visibleColumns(table);
    const removedColumns = shown.filter(col => !keptIds.has(col.id));
    if (!removedRows && !removedColumns.length) return;
    const affected = [removedRows && count(removedRows, 'row'), removedColumns.length && count(removedColumns.length, 'column')].filter(Boolean);
    const populated = table.rows.some((row, index) => (index >= command.rows ? shown : removedColumns)
      .some(col => visibleCell(row, col.id) != null && visibleCell(row, col.id) !== ''));
    const keyRemoved = removedColumns.some(col => col.id === table.keyColumn);
    const frozen = kept.filter(col =>
      isCalculatedColumn(col) && calculationDependencies(col).some(id => !keptIds.has(id)));
    return { affected, populated, keyRemoved, frozen };
  });
  function updateRule(index: number, side: keyof JoinRule, value: string) {
    setRules(current => current.map((rule, position) => position === index ? { ...rule, [side]: value as ColumnId } : rule));
  }
  const inputAIds = createMemo(() => new Set(leftOptions().map(option => option.revision.id)));
  const inputBIds = createMemo(() => new Set(props.options.map(option => option.revision.id)));
  const graphPickExcluded = createMemo(() => props.graphPickExcluded?.());
  const acceptsGraphInput = (id: string, options: ReadonlySet<string>) =>
    options.has(id) && !graphPickExcluded()?.has(id);
  function chooseInputA(id: string) {
    if (id === inputA()) return;
    setInputA(id);
    if (joining()) setRules(current => current.map(rule => ({ ...rule, left: blankRule.left })));
    else {
      setRows(String(tableAt(id)?.rows.length ?? ''));
      const table = tableAt(id);
      setColumns(String(table ? visibleColumns(table).length : ''));
    }
  }
  function chooseInputB(id: string) {
    if (id === inputB()) return;
    setInputB(id);
    setRules(current => current.map(rule => ({ ...rule, right: blankRule.right })));
    setIncluded([]);
  }
  let inputASelect!: HTMLSelectElement;
  let inputBSelect!: HTMLSelectElement;
  syncGraphInputSelect(() => inputASelect, inputA, leftOptions);
  syncGraphInputSelect(() => inputBSelect, inputB, () => props.options);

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
        <div class="input-with-pick">
          <label>{joining() ? 'Table A' : 'Input revision'}
            <select ref={inputASelect} onChange={event => chooseInputA(event.currentTarget.value)}>
              <option value="">Select a table revision</option>
              <For each={leftOptions()}>{option => <option value={option.revision.id}>{option.label}</option>}</For>
            </select>
          </label>
          <GraphPickButton controller={props.graphPick} fieldLabel={joining() ? 'Table A' : 'Input revision'}
            acceptsRevision={revision => acceptsGraphInput(revision.id, inputAIds())}
            onPickRevision={revision => chooseInputA(revision.id)} returnFocus={() => inputASelect} />
        </div>
        <Show when={joining()} fallback={
          <Show when={left()}>{table => <>
            <p>Current size: {count(table().rows.length, 'row')} × {count(visibleColumns(table()).length, 'column')}</p>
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
          </>}</Show>
        }>
          <div class="input-with-pick">
            <label>Table B <select ref={inputBSelect} onChange={event => chooseInputB(event.currentTarget.value)}>
              <option value="">Select a table revision</option>
              <For each={props.options}>{option => <option value={option.revision.id}>{option.label}</option>}</For>
            </select></label>
            <GraphPickButton controller={props.graphPick} fieldLabel="Table B"
              acceptsRevision={revision => acceptsGraphInput(revision.id, inputBIds())}
              onPickRevision={revision => chooseInputB(revision.id)} returnFocus={() => inputBSelect} />
          </div>
          <Show when={left() && right()}>
            <fieldset class="transform-rules">
              <legend>Match rules</legend>
              <p class="muted">All rules must match. Empty cells never match.</p>
              <For each={rules().map((_, index) => index)}>{index =>
                <div class="transform-rule">
                  <div class="transform-pair">
                    <label>Column A {index + 1}<select value={rules()[index]?.left ?? ''} onChange={event => updateRule(index, 'left', event.currentTarget.value)}>
                      <option value="">Choose a column</option>
                      <For each={matchColumns('left', index)}>{col => <option value={col.id}>{col.label}</option>}</For>
                    </select></label>
                    <label>Column B {index + 1}<select value={rules()[index]?.right ?? ''} onChange={event => updateRule(index, 'right', event.currentTarget.value)}>
                      <option value="">Choose a column</option>
                      <For each={matchColumns('right', index)}>{col => <option value={col.id}>{col.label}</option>}</For>
                    </select></label>
                  </div>
                  <Show when={rules().length > 1}><button type="button" onClick={() => setRules(current => current.filter((_, position) => position !== index))}>Remove rule {index + 1}</button></Show>
                </div>
              }</For>
              <button type="button" onClick={() => setRules(current => [...current, blankRule])}>Add match rule</button>
            </fieldset>
            <fieldset>
              <legend>Include columns from Table B</legend>
              <For each={includedColumns()}>{col =>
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
              <p role="status">{count(preview().rowCount, 'output row')} · {count(visibleColumns(preview().table).length, 'column')}. {count(preview().unmatched, 'unmatched row')} from Table A will have blank values from Table B.</p>
              <Show when={preview().multiple > 0}>
                <p class="transform-warning" role="alert">Multiple matches for {count(preview().multiple, 'row')} from Table A will add {count(preview().extraRows, 'extra row')}.</p>
              </Show>
              <Show when={left() && visibleColumns(left()!).some(col => col.id === left()!.keyColumn)}><p class="muted">Table A’s key values are kept as a regular column.</p></Show>
              <Show when={preview().table.rows.length > 0}>
                <div class="table-scroll" tabindex="0" role="region" aria-label="Sample output rows">
                  <table>
                    <caption>First {count(preview().table.rows.length, 'row')}</caption>
                    <thead><tr><For each={visibleColumns(preview().table)}>{col => <th scope="col">{col.label}</th>}</For></tr></thead>
                    <tbody><For each={preview().table.rows}>{row =>
                      <tr><For each={visibleColumns(preview().table)}>{col => <td>{String(visibleCell(row, col.id) ?? '')}</td>}</For></tr>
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

export default function TableTransformInspector(props: {
  settings: TableTransformSettings; children?: JSX.Element; closeInspector?: () => void; graphPick?: GraphPickController;
}) {
  const settings = (): TableTransformSettings => ({ ...props.settings, graphPick: props.settings.graphPick ?? props.graphPick });
  const closeView = () => props.closeInspector?.();
  const [editing, setEditing] = createSignal(!settings().command);
  const [openedJoin, setOpenedJoin] = createSignal<TableTransformSettings>();
  const editorSettings = () => openedJoin() ?? settings();
  const resize = () => {
    const command = settings().command;
    return command?.kind === 'resize' ? command : undefined;
  };
  function open() {
    const current = settings();
    if (current.command?.kind === 'join') {
      // Keep this configuration and save basis for the lifetime of the open form.
      setOpenedJoin({ ...current, save: (command, left, right, branch) => (branch ? settings() : current).save(command, left, right, branch) });
    }
    setEditing(true);
  }
  function close() {
    if (!settings().command) { settings().cancel(); return; }
    setEditing(false);
    setOpenedJoin(undefined);
  }
  return <Show when={editing()} fallback={<>
    {props.children}
    <section class="group-inspector" aria-label="Table operator settings">
      <OperatorInspectorHeader title={title(settings().kind)} operation={`table.${settings().kind}`} close={closeView} />
      <p>{settings().kind === 'join' ? 'Table A' : 'Input'}: {labelFor(settings(), settings().inputA)}</p>
      <Show when={settings().kind === 'join' || settings().kind === 'concat'}><p>Table B: {labelFor(settings(), settings().inputB)}</p></Show>
      <Show when={resize()}>{command => <p>{count(command().rows, 'row')} × {count(resizeWidth(settings().options.find(item => item.revision.id === settings().inputA)?.revision.table, command()), 'column')}</p>}</Show>
      <button type="button" onClick={open}>Edit settings</button>
    </section>
  </>}>
    <Show when={settings().kind === 'concat'} fallback={<Show when={settings().kind === 'sort-rows'} fallback={<TransformEditor {...editorSettings()} close={close} />}>
      <SortEditor {...settings()} close={close} /></Show>}>
      <ConcatInspector {...settings()} close={close} />
    </Show>
  </Show>;
}

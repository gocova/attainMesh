import { createEffect, createMemo, createSignal, For, lazy, onCleanup, Show, Loading } from 'solid-js';
import type { ColumnId, Draft, InputTable, NodeId, ProjectId, Revision, RowKey, TableId, ValueType } from '../model/project.ts';
import { executeUnified, planUnified, schemaForTable } from '../core/unified.ts';
import {
  applyTableCommand, exportCsv, importCsv, parseCsv, parseTypedValue, replaceTable,
  type CsvPreview, type Mapping, type TableCommand,
} from '../model/table.ts';
import { isSourceEditLineage, tableChildren, type TableRevision } from '../model/table-graph.ts';

type Props = { activeTable?: TableId; outputUnavailable: boolean; draft: Draft | undefined; commit: (draft: Draft) => void; revision?: TableRevision; selectRevision: (table: TableId, revision: string) => void; editTable: (table: TableId, action: TableCommand, revisedOutput?: string) => InputTable; registerImport: (open: (trigger: HTMLElement) => void) => void; registerEditFilter: (open: () => void) => void; registerEditCalculation: (open: () => void) => void; registerGroup: (open: () => void) => void; registerEditGroup: (open: () => void) => void; focusTable: () => boolean };
type GroupCommand = Extract<TableCommand, { kind: 'group-by' }>;
type Aggregation = GroupCommand['aggregates'][number];
type GroupDraft = Omit<GroupCommand, 'kind'> & { revision: string; editing: boolean };
const Spreadsheet = lazy(() => import('./spreadsheet.tsx'));
const id = () => crypto.randomUUID();
const types: readonly ValueType[] = ['text', 'money', 'ratio', 'boolean'];
const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

export function download(table: InputTable) {
  const url = URL.createObjectURL(new Blob([exportCsv(table)], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${table.label}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function EditableTable(props: {
  table: InputTable;
  revision: string;
  edit: (action: TableCommand, revisedOutput?: string) => InputTable | undefined;
  report: (message: string) => void;
  message: string;
  sourceEditable: boolean;
  filter?: Extract<TableCommand, { kind: 'filter' }>;
  appliedFilters: readonly Extract<TableCommand, { kind: 'filter' }>[];
  filterInput?: TableRevision;
  registerEditFilter: (open: () => void) => void;
  calculation?: Extract<TableCommand, { kind: 'calculate-column' }>;
  calculationInput?: TableRevision;
  registerEditCalculation: (open: () => void) => void;
  group?: GroupCommand;
  groupInput?: TableRevision;
  registerGroup: (open: () => void) => void;
  registerEditGroup: (open: () => void) => void;
}) {
  const [sort, setSort] = createSignal<{ column: ColumnId; direction: 'ascending' | 'descending' }>();
  const [draftRow, setDraftRow] = createSignal<Partial<Record<ColumnId, string>> | undefined>();
  const [addMenu, setAddMenu] = createSignal(false);
  const [columnDraft, setColumnDraft] = createSignal<{ kind: 'blank' | 'calculated'; id: ColumnId; label: string; type: ValueType; currency: string; left: ColumnId | ''; right: ColumnId | ''; operation: 'add' | 'subtract' | 'multiply' | 'divide'; revision: string; editing: boolean }>();
  const [menu, setMenu] = createSignal<ColumnId>();
  const [filterDraft, setFilterDraft] = createSignal<{ column: ColumnId; operator: Extract<TableCommand, { kind: 'filter' }>['operator']; value: string; revision: string; editing: boolean }>();
  const [groupDraft, setGroupDraft] = createSignal<GroupDraft>();
  let editor: HTMLElement | undefined;
  let menuGroup: HTMLDivElement | undefined;
  let filterGroup: HTMLDivElement | undefined;
  let groupArea: HTMLDivElement | undefined;
  let groupOpener: HTMLElement | undefined;
  let addOptions: HTMLDivElement | undefined;
  let columnName: HTMLInputElement | undefined;
  let columnOpener: HTMLElement | undefined;
  let rowKeyInput: HTMLInputElement | undefined;
  let newRowButton: HTMLButtonElement | undefined;
  let previousRevision: string | undefined;
  let lastEdit: InputTable | undefined;
  const columns = createMemo(() => new Map(props.table.columns.map(column => [column.id, column])));
  const rows = createMemo(() => new Map(props.table.rows.map(row => [row.key, row])));
  const columnIds = () => props.table.columns.map(column => column.id);
  createEffect(() => ({ current: sort(), columns: columns() }), state => { if (state.current && !state.columns.has(state.current.column)) setSort(undefined); });
  const rowIds = createMemo(() => {
    const ids = props.table.rows.map(row => row.key);
    const selected = sort();
    if (!selected) return ids;
    return ids.sort((a, b) => {
      const left = rows().get(a)?.cells[selected.column], right = rows().get(b)?.cells[selected.column];
      if (left == null || right == null) return left == null ? (right == null ? 0 : 1) : -1;
      const result = left < right ? -1 : left > right ? 1 : 0;
      return selected.direction === 'ascending' ? result : -result;
    });
  });
  createEffect(() => ({ revision: props.revision, table: props.table }), current => {
    if (previousRevision !== undefined && previousRevision !== current.revision) {
      if (lastEdit !== current.table) setSort(undefined);
      setDraftRow(undefined); setFilterDraft(undefined); setColumnDraft(undefined); setGroupDraft(undefined); setAddMenu(false); setMenu(undefined);
    }
    previousRevision = current.revision;
    lastEdit = undefined;
  });
  function edit(action: TableCommand) { const result = props.edit(action); if (result && result !== props.table) lastEdit = result; return result; }
  function sortColumn(column: ColumnId) {
    const current = sort();
    setSort(!current || current.column !== column ? { column, direction: 'ascending' } : current.direction === 'ascending' ? { column, direction: 'descending' } : undefined);
  }
  function focusColumn(column: ColumnId) {
    editor?.querySelector<HTMLButtonElement>(`[data-column-actions="${CSS.escape(column)}"]`)?.focus();
  }
  function openMenu(column: ColumnId) {
    setAddMenu(false);
    setColumnDraft(undefined);
    setMenu(column);
    queueMicrotask(() => menuGroup?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus());
  }
  function moveColumn(column: ColumnId, target: number) {
    const ids = props.table.columns.map(item => item.id), index = ids.indexOf(column);
    if (index < 0 || target < 0 || target >= ids.length || index === target) return;
    ids.splice(target, 0, ids.splice(index, 1)[0]);
    if (edit({ kind: 'select', columns: ids })) requestAnimationFrame(() => focusColumn(column));
    setMenu(undefined);
  }
  function openFilter(column: ColumnId, editing = false) {
    const existing = editing ? props.filter : undefined;
    setFilterDraft({ column, operator: existing?.operator ?? 'eq', value: existing?.value === undefined ? '' : String(existing.value), revision: props.revision, editing });
    setMenu(undefined);
    queueMicrotask(() => filterGroup?.querySelector('select')?.focus());
  }
  const filterPreview = createMemo(() => {
    const draft = filterDraft();
    if (!draft) return undefined;
    try {
      if (draft.revision !== props.revision) throw new Error('The selected revision changed; reopen the filter.');
      const input = draft.editing ? props.filterInput?.table : props.table;
      const column = input?.columns.find(item => item.id === draft.column);
      if (!input || !column) throw new Error('Filter input column is unavailable.');
      const value = draft.operator === 'is-null' || draft.operator === 'not-null' ? undefined : parseTypedValue(draft.value, column.type);
      const command = { kind: 'filter', column: column.id, operator: draft.operator, value } as const;
      return { command, matches: applyTableCommand(input, command).rows.length, total: input.rows.length };
    } catch (error) {
      return { error: errorMessage(error, 'Invalid filter.') };
    }
  });
  props.registerEditFilter(() => { if (props.filter) openFilter(props.filter.column, true); });
  function openAddMenu() {
    columnOpener = editor?.querySelector<HTMLButtonElement>('.add-column') ?? undefined;
    setMenu(undefined);
    setFilterDraft(undefined);
    setColumnDraft(undefined);
    setAddMenu(true);
    queueMicrotask(() => addOptions?.querySelector('button')?.focus());
  }
  function cancelColumn() {
    setAddMenu(false);
    setColumnDraft(undefined);
    columnOpener?.focus();
  }
  function openColumn(kind: 'blank' | 'calculated', editing = false) {
    const previous = editing ? props.calculation : undefined;
    const input = editing ? props.calculationInput?.table : props.table;
    const numeric = input?.columns.filter(col => col.type === 'money' || col.type === 'ratio') ?? [];
    setColumnDraft({ kind, id: previous?.id ?? id() as ColumnId, label: previous?.label ?? '', type: 'text', currency: 'USD', left: previous?.left ?? numeric[0]?.id ?? '', right: previous?.right ?? numeric[1]?.id ?? numeric[0]?.id ?? '', operation: previous?.operation ?? 'add', revision: props.revision, editing });
    setAddMenu(false);
    setMenu(undefined);
    setFilterDraft(undefined);
    queueMicrotask(() => columnName?.focus());
  }
  props.registerEditCalculation(() => {
    if (!props.calculation) return;
    columnOpener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    openColumn('calculated', true);
  });
  function openGrouping(editing = false) {
    const existing = editing ? props.group : undefined;
    const input = editing ? props.groupInput?.table : props.table;
    if (!input) return;
    groupOpener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    let keyLabel = 'Group key';
    while (input.columns.some(column => column.label === keyLabel)) keyLabel += ' (group)';
    setGroupDraft({ keys: existing ? [...existing.keys] : [], keyColumn: existing?.keyColumn ?? id() as ColumnId, keyLabel: existing?.keyLabel ?? keyLabel, aggregates: existing ? existing.aggregates.map(item => ({ ...item })) : [{ id: id() as ColumnId, label: 'Count', operation: 'count' }], revision: props.revision, editing });
    setMenu(undefined); setFilterDraft(undefined); setColumnDraft(undefined); setAddMenu(false);
    queueMicrotask(() => groupArea?.querySelector<HTMLInputElement>('input[type=checkbox]')?.focus());
  }
  props.registerGroup(() => openGrouping());
  props.registerEditGroup(() => { if (props.group) openGrouping(true); });
  const groupingInput = () => groupDraft()?.editing ? props.groupInput?.table : props.table;
  const groupingMeasures = createMemo(() => groupingInput()?.columns.filter(col => col.type === 'money' || col.type === 'ratio') ?? []);
  function closeGrouping() {
    setGroupDraft(undefined);
    groupOpener?.focus();
  }
  const groupPreview = createMemo(() => {
    const draft = groupDraft(); if (!draft) return undefined;
    try {
      if (draft.revision !== props.revision) throw new Error('The selected revision changed; reopen grouping.');
      const input = groupingInput();
      if (!input) throw new Error('The grouping input is unavailable.');
      const command: GroupCommand = { kind: 'group-by', keys: draft.keys, keyColumn: draft.keyColumn, keyLabel: draft.keyLabel, aggregates: draft.aggregates };
      const sourceId = 'group-preview-source' as NodeId, outputId = 'group-preview-output' as NodeId;
      const plan = planUnified([{ id: sourceId, operator: 'table.source', inputs: [], params: { source: sourceId, tableSchema: schemaForTable(input) } }, { id: outputId, operator: 'table.group-by', inputs: [sourceId], params: { command } }]);
      const result = executeUnified(plan, new Map([[sourceId, { kind: 'table', table: input }]]));
      const failure = result.diagnostics.find(item => item.severity === 'error'); if (failure) throw new Error(failure.message);
      const output = result.outputs.get(outputId); if (output?.kind !== 'table') throw new Error('Grouping preview is unavailable.');
      return { command, table: output.table };
    } catch (error) { return { error: errorMessage(error, 'Invalid grouping.') }; }
  });
  const columnPreview = createMemo(() => {
    const draft = columnDraft(); if (!draft) return undefined;
    try {
      if (draft.revision !== props.revision) throw new Error('The selected revision changed; reopen the column assistant.');
      const input = draft.editing ? props.calculationInput?.table : props.table;
      if (!input) throw new Error('The calculation input is unavailable.');
      const command: TableCommand = draft.kind === 'blank'
        ? { kind: 'add-column', id: draft.id, label: draft.label, type: draft.type, currency: draft.currency, initializeNulls: true }
        : { kind: 'calculate-column', id: draft.id, label: draft.label, left: draft.left as ColumnId, right: draft.right as ColumnId, operation: draft.operation };
      const sourceId = 'column-preview-source' as NodeId, outputId = 'column-preview-output' as NodeId;
      const plan = planUnified([{ id: sourceId, operator: 'table.source', inputs: [], params: { source: sourceId, tableSchema: schemaForTable(input) } }, { id: outputId, operator: `table.${command.kind}`, inputs: [sourceId], params: { command } }]);
      const result = executeUnified(plan, new Map([[sourceId, { kind: 'table', table: input }]]));
      const failure = result.diagnostics.find(item => item.severity === 'error'); if (failure) throw new Error(failure.message);
      const output = result.outputs.get(outputId); if (output?.kind !== 'table') throw new Error('Preview is unavailable.');
      const col = output.table.columns.find(item => item.id === draft.id)!;
      return { command, column: col, values: output.table.rows.slice(0, 5).map(row => row.cells[col.id]), warning: result.diagnostics.find(item => item.severity === 'warning')?.message };
    } catch (error) { return { error: errorMessage(error, 'Invalid column.') }; }
  });

  function beforeGrid() {
    return editor?.querySelector<HTMLElement>('[data-column-actions]') ?? undefined;
  }

  return <section class="editable-table" ref={editor} aria-label={props.table.label}>
    <div class="table-toolbar"><h2>{props.table.label}</h2></div>
    <p class="muted">Key: {columns().get(props.table.keyColumn)?.label}.{props.table.grain === 'group' ? ' Grouped views are read-only.' : ' Paste a rectangular tab-separated range into a cell.'}</p>
    <Loading fallback={<p role="status">Loading spreadsheet…</p>}>
      <Spreadsheet table={props.table} revision={props.revision} rows={rowIds()} sort={sort()} sortColumn={sortColumn} openMenu={openMenu} openAdd={openAddMenu} moveColumn={moveColumn} filters={props.appliedFilters} sourceEditable={props.sourceEditable} removeRow={rowId => edit({ kind: 'remove-row', rowId })} edit={edit} report={props.report} before={beforeGrid} after={() => newRowButton} />
    </Loading>
    <p role="status" aria-label="Table updates">{props.message}</p>
    <Show when={groupDraft()}>{draft => <div ref={groupArea} class="group-draft" role="group" aria-label="Group by configuration">
      <fieldset><legend>Grouping columns</legend><For each={groupingInput()?.columns ?? []}>{column =>
        <label><input type="checkbox" checked={draft().keys.includes(column.id)} onChange={event => setGroupDraft({ ...draft(), keys: event.currentTarget.checked ? [...draft().keys, column.id] : draft().keys.filter(item => item !== column.id) })} />{column.label}</label>
      }</For></fieldset>
      <For each={draft().aggregates.map(aggregate => aggregate.id)}>{(aggregateId, index) => {
        const aggregate = () => draft().aggregates.find(item => item.id === aggregateId)!;
        const update = (change: Partial<Aggregation>) => setGroupDraft({ ...draft(), aggregates: draft().aggregates.map(item => item.id === aggregateId ? { ...item, ...change } : item) });
        function changeOperation(operation: Aggregation['operation']) {
          const column = operation === 'count' ? undefined : aggregate().column || groupingMeasures()[0]?.id;
          update({ operation, column });
        }
        return <div class="group-aggregate">
          <label>Aggregation name <input aria-label={`Aggregation name ${index() + 1}`} value={aggregate().label} onInput={event => update({ label: event.currentTarget.value })} /></label>
          <label>Function <select aria-label={`Aggregation function ${index() + 1}`} value={aggregate().operation} onChange={event => changeOperation(event.currentTarget.value as Aggregation['operation'])}><option value="count">Row count</option><option value="sum">Sum</option><option value="average">Average</option></select></label>
          <Show when={aggregate().operation !== 'count'}><label>Input <select aria-label={`Aggregation input ${index() + 1}`} value={aggregate().column ?? ''} onChange={event => update({ column: event.currentTarget.value as ColumnId })}><option value="">Select a column</option><For each={groupingMeasures()}>{column => <option value={column.id}>{column.label}</option>}</For></select></label></Show>
          <button aria-label={`Remove aggregation ${index() + 1}`} onClick={() => setGroupDraft({ ...draft(), aggregates: draft().aggregates.filter(item => item.id !== aggregateId) })}>Remove</button>
        </div>;
      }}</For>
      <button onClick={() => setGroupDraft({ ...draft(), aggregates: [...draft().aggregates, { id: id() as ColumnId, label: '', operation: 'count' }] })}>Add aggregation</button>
      <p role="status" aria-label="Grouping preview">{(() => { const preview = groupPreview(); return preview?.table ? `${preview.table.rows.length} group(s). ${preview.table.columns.map(column => `${column.label}: ${column.type}${column.type === 'money' ? ` ${column.currency}` : ''}`).join(', ')}. First five rows: ${preview.table.rows.slice(0, 5).map(row => `[${preview.table!.columns.slice(1).map(col => JSON.stringify(row.cells[col.id] ?? null)).join(', ')}]`).join(' ') || 'none'}` : preview?.error; })()}</p>
      <button disabled={!groupPreview()?.command} onClick={() => { const command = groupPreview()?.command; if (!command) return; const result = props.edit(command, draft().editing ? draft().revision : undefined); if (result) { if (result !== props.table) lastEdit = result; closeGrouping(); } }}>Apply grouping</button>
      <button onClick={closeGrouping}>Cancel grouping</button>
    </div>}</Show>
    <Show when={menu()}>{columnId => <div ref={menuGroup} class="column-menu" role="group" aria-label={`Actions for ${columns().get(columnId())?.label}`}>
      <button disabled={columnIds().indexOf(columnId()) === 0} onClick={() => moveColumn(columnId(), columnIds().indexOf(columnId()) - 1)}>Move left</button>
      <button disabled={columnIds().indexOf(columnId()) === columnIds().length - 1} onClick={() => moveColumn(columnId(), columnIds().indexOf(columnId()) + 1)}>Move right</button>
      <button onClick={() => openFilter(columnId())}>Filter column</button>
      <label>Column name <input aria-label={`Rename ${columns().get(columnId())?.label}`} value={columns().get(columnId())?.label} onChange={event => { const result = edit({ kind: 'rename-column', id: columnId(), label: event.currentTarget.value }); event.currentTarget.value = result?.columns.find(item => item.id === columnId())?.label ?? columns().get(columnId())!.label; }} /></label>
      <label>Type <select aria-label={`Change type ${columns().get(columnId())?.label}`} value={columns().get(columnId())?.type} disabled={columnId() === props.table.keyColumn || !!columns().get(columnId())?.calculation} onChange={event => { const result = edit({ kind: 'change-type', id: columnId(), type: event.currentTarget.value as ValueType }); event.currentTarget.value = result?.columns.find(item => item.id === columnId())?.type ?? columns().get(columnId())!.type; }}>{types.map(type => <option value={type}>{type}</option>)}</select></label>
      <Show when={columns().get(columnId())?.type === 'money'}><span>{(columns().get(columnId()) as { currency: string }).currency}</span></Show>
      <Show when={columnId() !== props.table.keyColumn}><button aria-label={`Remove column ${columns().get(columnId())?.label}`} onClick={() => { if (edit({ kind: 'remove-column', id: columnId() })) setMenu(undefined); }}>Remove column</button></Show>
      <Show when={props.filter?.column === columnId()}><button onClick={() => openFilter(columnId(), true)}>Edit filter</button></Show>
      <button onClick={() => { const column = columnId(); setMenu(undefined); focusColumn(column); }}>Close menu</button>
    </div>}</Show>
    <Show when={addMenu()}><div ref={addOptions} class="column-menu" role="group" aria-label="Add column options"><button onClick={() => openColumn('blank')}>Blank column</button><button onClick={() => openColumn('calculated')}>Calculated column</button><button onClick={cancelColumn}>Cancel</button></div></Show>
    <Show when={columnDraft()}>{draft => <div class="column-draft" role="group" aria-label={draft().kind === 'blank' ? 'Blank column' : 'Calculated column'}>
      <label>Column name <input ref={columnName} aria-label="New column name" value={draft().label} onInput={event => setColumnDraft({ ...draft(), label: event.currentTarget.value })} /></label>
      <Show when={draft().kind === 'blank'} fallback={<>
        <label>Left input <select value={draft().left} onChange={event => setColumnDraft({ ...draft(), left: event.currentTarget.value as ColumnId })}><option value="">Select a column</option><For each={(draft().editing ? props.calculationInput?.table : props.table)?.columns.filter(col => col.type === 'money' || col.type === 'ratio') ?? []}>{col => <option value={col.id}>{col.label}</option>}</For></select></label>
        <label>Operation <select value={draft().operation} onChange={event => setColumnDraft({ ...draft(), operation: event.currentTarget.value as 'add' | 'subtract' | 'multiply' | 'divide' })}><option value="add">Add</option><option value="subtract">Subtract</option><option value="multiply">Multiply</option><option value="divide">Divide</option></select></label>
        <label>Right input <select value={draft().right} onChange={event => setColumnDraft({ ...draft(), right: event.currentTarget.value as ColumnId })}><option value="">Select a column</option><For each={(draft().editing ? props.calculationInput?.table : props.table)?.columns.filter(col => col.type === 'money' || col.type === 'ratio') ?? []}>{col => <option value={col.id}>{col.label}</option>}</For></select></label>
      </>}><label>Type <select aria-label="New column type" value={draft().type} onChange={event => setColumnDraft({ ...draft(), type: event.currentTarget.value as ValueType })}>{types.map(type => <option value={type}>{type}</option>)}</select></label><Show when={draft().type === 'money'}><label>Currency <input aria-label="New column currency" value={draft().currency} onInput={event => setColumnDraft({ ...draft(), currency: event.currentTarget.value })} /></label></Show></Show>
      <p role="status" aria-label="Column preview">{(() => { const preview = columnPreview(); if (!preview?.command || !preview.column) return preview?.error; return `First five rows — ${preview.column.type}${preview.column.type === 'money' ? ` (${preview.column.currency})` : ''}: ${preview.values.map(value => value == null ? 'null' : String(value)).join(', ') || 'no rows'}${preview.warning ? `. ${preview.warning}` : ''}`; })()}</p>
      <button disabled={!columnPreview()?.command} onClick={() => { const command = columnPreview()?.command; if (!command) return; const result = props.edit(command, draft().editing ? draft().revision : undefined); if (result) { if (result !== props.table) lastEdit = result; setColumnDraft(undefined); } }}>Add column</button>
      <button onClick={cancelColumn}>Cancel column</button>
    </div>}</Show>
    <Show when={filterDraft()}>{draft => <div ref={filterGroup} class="filter-draft" role="group" aria-label="Filter condition">
      <strong>Filter {columns().get(draft().column)?.label}</strong>
      <label>Comparison <select value={draft().operator} onChange={event => setFilterDraft({ ...draft(), operator: event.currentTarget.value as Extract<TableCommand, { kind: 'filter' }>['operator'] })}>
        <option value="eq">Equals</option><option value="ne">Does not equal</option>
        <Show when={columns().get(draft().column)?.type !== 'boolean'}><option value="lt">Less than</option><option value="lte">At most</option><option value="gt">Greater than</option><option value="gte">At least</option></Show>
        <option value="is-null">Is null</option><option value="not-null">Is not null</option>
      </select></label>
      <Show when={draft().operator !== 'is-null' && draft().operator !== 'not-null'}><label>Value <input value={draft().value} onInput={event => setFilterDraft({ ...draft(), value: event.currentTarget.value })} /></label></Show>
      <p role="status" aria-label="Filter preview">{(() => {
        const preview = filterPreview();
        return preview?.command ? `${preview.matches} of ${preview.total} ${draft().editing ? 'original input' : 'input'} rows match.` : preview?.error;
      })()}</p>
      <button disabled={!filterPreview()?.command} onClick={() => {
        const command = filterPreview()?.command;
        if (!command) return;
        const result = props.edit(command, draft().editing ? draft().revision : undefined);
        if (result) {
          if (result !== props.table) lastEdit = result;
          setFilterDraft(undefined);
          requestAnimationFrame(() => focusColumn(command.column));
        }
      }}>Apply filter</button><button onClick={() => { const column = draft().column; setFilterDraft(undefined); focusColumn(column); }}>Cancel filter</button>
    </div>}</Show>
    <Show when={props.sourceEditable} fallback={<Show when={props.table.grain !== 'group'}><p class="muted">Edit rows in the source lineage.</p></Show>}>
      <button ref={newRowButton} onClick={() => { setDraftRow({}); queueMicrotask(() => rowKeyInput?.focus()); }}>+ New row</button>
      <Show when={draftRow()}>{draft => <div class="new-row-draft" aria-label="New row draft">
        <For each={[...props.table.columns.filter(c => c.id === props.table.keyColumn), ...props.table.columns.filter(c => c.id !== props.table.keyColumn)]}>{col =>
          <label>{col.label}<input ref={input => { if (col.id === props.table.keyColumn) rowKeyInput = input; }} aria-label={`New row ${col.label}`} value={draft()[col.id] ?? ''} onInput={event => setDraftRow({ ...draft(), [col.id]: event.currentTarget.value })} /></label>
        }</For>
        <button onClick={() => {
          const values = Object.fromEntries(Object.entries(draft()).filter(([key]) => key !== props.table.keyColumn)
            .map(([key, value]) => [key, value === '' && columns().get(key as ColumnId)?.type !== 'text' ? null : value]));
          if (edit({ kind: 'add-row', key: draft()[props.table.keyColumn] ?? '', rowId: id() as RowKey, values })) setDraftRow(undefined);
        }}>Save row</button><button onClick={() => { setDraftRow(undefined); newRowButton?.focus(); }}>Cancel row</button>
      </div>}</Show>
    </Show>
  </section>;
}

export default function TableEditor(props: Props) {
  const [preview, setPreview] = createSignal<{ csv: CsvPreview; label: string }>();
  const [mapping, setMapping] = createSignal<Mapping[]>([]);
  const [keyIndex, setKeyIndex] = createSignal(0);
  const [message, setMessage] = createSignal('');
  const [editMessage, setEditMessage] = createSignal('');
  let readVersion = 0;
  let dialog: HTMLDialogElement | undefined;
  let trigger: HTMLElement | undefined;
  function openImport(element: HTMLElement) { trigger = element; setMessage(''); dialog?.showModal(); }
  function closeImport(imported = false) {
    const opener = trigger;
    trigger = undefined;
    readVersion++;
    setPreview(undefined);
    setMessage('');
    dialog?.close();
    queueMicrotask(() => {
      if (imported && props.focusTable()) return;
      opener?.focus();
    });
  }
  props.registerImport(openImport);
  onCleanup(() => { readVersion++; });

  async function readFile(file: File) {
    const version = ++readVersion;
    setPreview(undefined);
    setMessage('Reading CSV…');
    try {
      const text = await file.text();
      if (version !== readVersion) return;
      const csv = parseCsv(text);
      setMapping(csv.headers.map(label => ({ label, type: 'text' })));
      setKeyIndex(0);
      setPreview({ csv, label: file.name.replace(/\.csv$/i, '') || 'Imported roster' });
      setMessage('Review column types and choose a key before importing.');
    } catch (error) {
      if (version === readVersion) setMessage(errorMessage(error, 'Could not read CSV.'));
    }
  }

  function updateMapping(index: number, change: Partial<Mapping>) {
    setMapping(previous => previous.map((item, i) => i === index ? { ...item, ...change } : item));
  }

  function importTable() {
    const parsed = preview();
    if (!parsed) return;
    try {
      const table = importCsv(parsed.csv, mapping(), keyIndex(), id() as TableId, parsed.csv.headers.map(() => id() as ColumnId));
      const current = props.draft ?? {
        revision: 0 as Revision, diagnostics: [],
        project: { id: id() as ProjectId, label: 'Local project', tables: [], programs: [], scenarios: [], policies: [] },
      };
      props.commit(replaceTable(current, { ...table, label: parsed.label }));
      closeImport(true);
      setEditMessage(`Imported ${table.rows.length} rows.`);
    } catch (error) {
      setMessage(errorMessage(error, 'Import failed.'));
    }
  }

  function edit(tableId: TableId, action: TableCommand, revisedOutput?: string) {
    const draft = props.draft;
    const table = draft?.project.tables.find(item => item.id === tableId);
    if (!draft || !table) return;
    try {
      const updated = props.editTable(tableId, action, revisedOutput);
      setEditMessage('Table updated.');
      return updated;
    } catch (error) {
      setEditMessage(errorMessage(error, 'Edit failed.'));
    }
  }

  return <section class="card table-editor"><p class="eyebrow">INPUT DATA</p><h1>Tables</h1>
    <p class="muted">Import a CSV, map its types, and edit values locally. Empty fields are null. Quoted empty text stays empty.</p>
    <dialog ref={dialog} aria-labelledby="import-title" onCancel={event => { event.preventDefault(); closeImport(); }} onKeyDown={event => {
      if (event.key !== 'Tab' || !dialog) return;
      const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])')].filter(element => element.getClientRects().length);
      if (!controls.length) return;
      if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus(); }
    }}>
    <h2 id="import-title">Import CSV</h2><p>Choose a local CSV and review its mapping before importing.</p>
    <label class="file-label">Choose CSV <input type="file" accept=".csv,text/csv" onChange={event => {
      const file = event.currentTarget.files?.[0];
      if (file) {
        event.currentTarget.value = '';
        void readFile(file);
      }
    }} /></label>
    <p role="status">{message()}</p>
    <Show when={preview()} keyed>{parsed => <div class="mapping">
      <h2>CSV preview and mapping</h2><p>{parsed.csv.rows.length} rows. Select a text column with unique keys.</p>
      <div class="table-scroll"><table><thead><tr><th>Column</th><th>Type</th><th>Key</th><th>First value</th></tr></thead><tbody>
        {parsed.csv.headers.map((header, i) => <tr><th scope="row">{header}</th>
          <td><select aria-label={`Type for ${header}`} value={mapping()[i].type} onChange={event => updateMapping(i, { type: event.currentTarget.value as ValueType })}>
            {types.map(type => <option value={type}>{type}</option>)}
          </select>
          <Show when={mapping()[i].type === 'money'}>
            <label>Currency <input aria-label={`Currency for ${header}`} value={mapping()[i].currency ?? 'USD'}
              onInput={event => updateMapping(i, { currency: event.currentTarget.value })} /></label>
          </Show></td>
          <td><input type="radio" name="csv-key" aria-label={`Key ${header}`} checked={keyIndex() === i} onChange={() => setKeyIndex(i)} /></td>
          <td>{parsed.csv.rows[0]?.[i]?.text ?? '—'}</td>
        </tr>)}
      </tbody></table></div>
      <button class="primary" onClick={importTable}>Import table</button>
    </div>}</Show>
    <button onClick={() => closeImport()}>Cancel</button></dialog>
    <For each={props.draft?.project.tables.filter(table => table.id === props.activeTable).map(table => table.id)} fallback={
      <Show when={!props.outputUnavailable}><div><p class="muted">No tables yet. Import a CSV or load the sample in Quick.</p><button onClick={event => openImport(event.currentTarget)}>Import CSV</button></div></Show>
    }>
      {tableId => {
        const selectedRevision = () => props.revision?.tableId === tableId ? props.revision : undefined;
        const selectedTable = () => selectedRevision()?.table ?? props.draft!.project.tables.find(table => table.id === tableId)!;
        const children = () => selectedRevision() && props.draft?.project.tableGraph ? tableChildren(props.draft.project.tableGraph, selectedRevision()!.id) : [];
        const appliedFilters = () => {
          const graph = props.draft?.project.tableGraph;
          const filters: Extract<TableCommand, { kind: 'filter' }>[] = [];
          const seen = new Set<string>();
          let revision = selectedRevision();
          while (graph && revision && !seen.has(revision.id)) {
            seen.add(revision.id);
            const command = graph.nodes.find(node => node.output === revision!.id)?.command;
            if (command?.kind === 'filter') filters.unshift(command);
            revision = revision.parent ? graph.revisions.find(item => item.id === revision!.parent) : undefined;
          }
          return filters;
        };
        return <>
          <div class="table-toolbar" aria-label="Revision navigation">
            <button disabled={!selectedRevision()?.parent} onClick={() => props.selectRevision(tableId, selectedRevision()!.parent!)}>Undo revision</button>
            <button disabled={children().length !== 1} onClick={() => props.selectRevision(tableId, children()[0].id)}>Redo revision</button>
            <Show when={selectedRevision()?.id !== props.draft?.project.tableGraph?.heads[tableId]}>
              <span>Historical preview. Current results use the latest committed revision.</span>
            </Show>
          </div>
          <EditableTable registerGroup={props.registerGroup} registerEditGroup={props.registerEditGroup} registerEditFilter={props.registerEditFilter} registerEditCalculation={props.registerEditCalculation} table={selectedTable()} revision={selectedRevision()?.id ?? ''} sourceEditable={!!props.draft?.project.tableGraph && !!selectedRevision() && isSourceEditLineage(props.draft.project.tableGraph, tableId, selectedRevision()!.id)} group={(() => { const command = props.draft?.project.tableGraph?.nodes.find(node => node.output === selectedRevision()?.id)?.command; return command?.kind === 'group-by' ? command : undefined; })()} groupInput={props.draft?.project.tableGraph?.revisions.find(item => item.tableId === tableId && item.id === selectedRevision()?.parent)} filter={(() => { const command = props.draft?.project.tableGraph?.nodes.find(node => node.output === selectedRevision()?.id)?.command; return command?.kind === 'filter' ? command : undefined; })()} calculation={(() => { const command = props.draft?.project.tableGraph?.nodes.find(node => node.output === selectedRevision()?.id)?.command; return command?.kind === 'calculate-column' ? command : undefined; })()} calculationInput={props.draft?.project.tableGraph?.revisions.find(item => item.tableId === tableId && item.id === selectedRevision()?.parent)} appliedFilters={appliedFilters()} filterInput={props.draft?.project.tableGraph?.revisions.find(item => item.tableId === tableId && item.id === selectedRevision()?.parent)} edit={(action, input) => edit(tableId, action, input)} report={setEditMessage} message={editMessage()} />
        </>;
      }}
    </For>
  </section>;
}

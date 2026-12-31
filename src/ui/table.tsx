import { createEffect, createMemo, createSignal, For, lazy, Show, Loading } from 'solid-js';
import type { ColumnId, Draft, InputTable, NodeId, RowKey, TableId, ValueType } from '../model/project.ts';
import { executeUnified, planUnified, schemaForTable } from '../core/unified.ts';
import {
  compareCells, exportCsv, groupKeyLabel, isCalculatedColumn, orderWithInternalColumns, visibleCell, visibleColumns, type CellEdit, type TableCommand,
} from '../model/table.ts';
import { OperatorIcon } from './operator-icons.tsx';
import { isSourceEditLineage, type TableRevision } from '../model/table-history.ts';

import type { CellBatch } from '../application/cell-batch.ts';
import type { CellEditDiagnostic } from '../model/table.ts';
export type CellBatchControls = {
  current?: CellBatch;
  start: (table: TableId, revision: string) => void;
  stage: (edits: readonly CellEdit[]) => void;
  apply: () => boolean;
  cancel: () => void;
  changed: boolean;
  branches: boolean;
  applyLabel: string;
  error: string;
  diagnostics: readonly CellEditDiagnostic[];
};

type Props = { openGenerateColumn: () => void; batch: CellBatchControls; activeTable?: TableId; outputUnavailable: boolean; draft: Draft | undefined; revision?: TableRevision; editTable: (table: TableId, action: TableCommand, revisedOutput?: TableRevision) => InputTable; openColumnFilter: (column: ColumnId, finish: (output?: InputTable) => void) => void; registerEditCalculation: (open: () => void) => void; registerEditGroup: (open: () => void) => void; };
type GroupCommand = Extract<TableCommand, { kind: 'group-by' }>;
type Aggregation = GroupCommand['aggregates'][number];
type GroupDraft = GroupCommand & { revision: TableRevision };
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
  openGenerateColumn: () => void;
  table: InputTable;
  batch: CellBatchControls;
  revision?: TableRevision;
  rowKeys?: readonly RowKey[];
  edit: (action: TableCommand, revisedOutput?: TableRevision) => InputTable | undefined;
  report: (message: string) => void;
  message: string;
  sourceEditable: boolean;
  appliedFilters: readonly Extract<TableCommand, { kind: 'filter' }>[];
  openColumnFilter: (column: ColumnId, finish: (output?: InputTable) => void) => void;
  calculation?: Extract<TableCommand, { kind: 'calculate-column' }>;
  calculationInput?: TableRevision;
  registerEditCalculation: (open: () => void) => void;
  group?: GroupCommand;
  groupInput?: TableRevision;
  registerEditGroup: (open: () => void) => void;
}) {
  const [sort, setSort] = createSignal<{ column: ColumnId; direction: 'ascending' | 'descending' }>();
  const [draftRow, setDraftRow] = createSignal<Partial<Record<ColumnId, string>> | undefined>();
  const [addMenu, setAddMenu] = createSignal(false);
  const [columnDraft, setColumnDraft] = createSignal<{ kind: 'blank' | 'calculated'; id: ColumnId; label: string; type: ValueType; currency: string; left: ColumnId | ''; right: ColumnId | ''; operation: 'add' | 'subtract' | 'multiply' | 'divide'; revision: TableRevision | undefined; editing: boolean }>();
  const [menu, setMenu] = createSignal<ColumnId>();
  const [groupDraft, setGroupDraft] = createSignal<GroupDraft>();
  let editor: HTMLElement | undefined;
  let menuGroup: HTMLDivElement | undefined;
  let groupArea: HTMLDivElement | undefined;
  let groupOpener: HTMLElement | undefined;
  let addOptions: HTMLDivElement | undefined;
  let columnName: HTMLInputElement | undefined;
  let columnOpener: HTMLElement | undefined;
  let rowForm: HTMLDivElement | undefined;
  let newRowButton: HTMLButtonElement | undefined;
  let gridHelp: HTMLElement | undefined;
  let previousRevision: string | undefined;
  let lastEdit: InputTable | undefined;
  const columns = createMemo(() => new Map(props.table.columns.map(column => [column.id, column])));
  const rowColumns = () => visibleColumns(props.table).filter(col => !isCalculatedColumn(col) && !col.worldVarying);
  const columnIds = () => visibleColumns(props.table).map(column => column.id);
  createEffect(() => ({ current: sort(), columns: columns() }), state => { if (state.current && !state.columns.has(state.current.column)) setSort(undefined); });
  const rowIds = createMemo(() => {
    const selected = sort();
    if (!selected) return props.rowKeys ?? props.table.rows.map(row => row.key);
    return props.table.rows.slice().sort((a, b) => compareCells(visibleCell(a, selected.column),
      visibleCell(b, selected.column), selected.direction)).map(row => row.key);
  });
  createEffect(() => ({ revision: props.revision?.id, table: props.table }), current => {
    if (previousRevision !== undefined && previousRevision !== current.revision) {
      if (lastEdit !== current.table) setSort(undefined);
      setDraftRow(undefined); setColumnDraft(undefined); setGroupDraft(undefined); setAddMenu(false); setMenu(undefined);
    }
    previousRevision = current.revision;
    lastEdit = undefined;
  });
  createEffect(() => !!props.batch.current, active => {
    if (!active) return;
    setDraftRow(undefined); setColumnDraft(undefined); setGroupDraft(undefined); setAddMenu(false); setMenu(undefined);
  });
  function edit(action: TableCommand) { const result = props.edit(action); if (result && result !== props.table) lastEdit = result; return result; }
  function sortColumn(column: ColumnId) {
    const current = sort();
    setSort(!current || current.column !== column ? { column, direction: 'ascending' } : current.direction === 'ascending' ? { column, direction: 'descending' } : undefined);
  }
  function focusColumn(column: ColumnId, filter = false) {
    const attribute = filter ? 'data-column-filter' : 'data-column-actions';
    editor?.querySelector<HTMLButtonElement>(`[${attribute}="${CSS.escape(column)}"]`)?.focus();
  }
  function openMenu(column: ColumnId) {
    setAddMenu(false);
    setColumnDraft(undefined);
    setMenu(column);
    queueMicrotask(() => menuGroup?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus());
  }
  function moveColumn(column: ColumnId, target: number) {
    const ids = columnIds(), index = ids.indexOf(column);
    if (index < 0 || target < 0 || target >= ids.length || index === target) return;
    ids.splice(target, 0, ids.splice(index, 1)[0]);
    if (edit({ kind: 'select', columns: orderWithInternalColumns(props.table, ids) })) requestAnimationFrame(() => focusColumn(column));
    setMenu(undefined);
  }
  function openFilter(column: ColumnId) {
    setMenu(undefined);
    props.openColumnFilter(column, output => {
      if (output && output !== props.table) lastEdit = output;
      requestAnimationFrame(() => focusColumn(column, true));
    });
  }
  function openAddMenu(opener: HTMLButtonElement) {
    columnOpener = opener;
    setMenu(undefined);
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
    const legacy = previous && 'left' in previous ? previous : undefined;
    const input = editing ? props.calculationInput?.table : props.table;
    const numeric = input?.columns.filter(col => col.type === 'money' || col.type === 'ratio') ?? [];
    setColumnDraft({ kind, id: previous?.id ?? id() as ColumnId, label: previous?.label ?? '', type: 'text', currency: 'USD', left: legacy?.left ?? numeric[0]?.id ?? '', right: legacy?.right ?? numeric[1]?.id ?? numeric[0]?.id ?? '', operation: legacy?.operation ?? 'add', revision: props.revision, editing });
    setAddMenu(false);
    setMenu(undefined);
    queueMicrotask(() => columnName?.focus());
  }
  props.registerEditCalculation(() => {
    if (props.calculation?.operation === undefined) return;
    columnOpener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    openColumn('calculated', true);
  });
  function openGrouping() {
    const existing = props.group;
    if (!existing || !props.groupInput || !props.revision) return;
    groupOpener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    setGroupDraft({ ...existing, keys: [...existing.keys], aggregates: existing.aggregates.map(item => ({ ...item })), revision: props.revision });
    setMenu(undefined); setColumnDraft(undefined); setAddMenu(false);
    queueMicrotask(() => groupArea?.querySelector<HTMLInputElement>('input[type=checkbox]')?.focus());
  }
  props.registerEditGroup(openGrouping);
  const groupingInput = () => props.groupInput?.table;
  const groupingColumns = () => {
    const input = groupingInput();
    return input ? visibleColumns(input, props.group?.keys) : [];
  };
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
      const keyLabel = groupKeyLabel(input, draft.keys, draft.aggregates, draft.keyLabel);
      const command: GroupCommand = { kind: 'group-by', keys: draft.keys, keyColumn: draft.keyColumn, keyLabel, aggregates: draft.aggregates };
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

  function openNewRow() {
    setDraftRow({});
    queueMicrotask(() => rowForm?.querySelector('input')?.focus());
  }

  return <section class="editable-table" ref={editor} aria-label={props.table.label}>
    <Show when={props.batch.current}>{batch =>
      <div class="cell-batch" role="group" aria-label="Edit cells batch">
        <div class="batch-actions">
          <span role="status">{batch().edits.length} cell {batch().edits.length === 1 ? 'edit' : 'edits'}</span>
          <button type="button" data-action="apply" disabled={!props.batch.changed} onClick={() => props.batch.apply()}>{props.batch.applyLabel}</button>
          <button type="button" data-action="cancel" onClick={() => props.batch.cancel()}>Cancel</button>
        </div>
        <Show when={props.batch.branches}><p>Later steps continue to use the original batch.</p></Show>
        <Show when={props.batch.error}><p role="alert">{props.batch.error}</p></Show>
      </div>
    }</Show>
    <Loading fallback={<p role="status">Loading spreadsheet…</p>}>
      <Spreadsheet table={props.table} revision={props.revision?.id ?? ''} rows={rowIds()} inTableOrder={!sort()} sort={sort()} sortColumn={sortColumn} openMenu={openMenu} openFilter={openFilter} moveColumn={moveColumn} filters={props.appliedFilters} sourceEditable={props.sourceEditable && !props.batch.current} batch={props.batch} edit={edit} report={props.report} before={beforeGrid} after={() => gridHelp}
        tableActions={<Show when={!props.batch.current}>
          <Show when={props.table.grain !== 'group'}>
            <button type="button" disabled={!rowIds().length || !rowColumns().length} onClick={() => { props.report(''); if (props.revision) props.batch.start(props.table.id, props.revision.id); }}><OperatorIcon operation="table.edit-cells" />Edit cells</button>
          </Show>
          <Show when={props.sourceEditable}>
            <button type="button" ref={newRowButton} onClick={openNewRow}><OperatorIcon operation="table.add-row" />Add row</button>
          </Show>
          <button type="button" onClick={event => openAddMenu(event.currentTarget)}><OperatorIcon operation="table.add-column" />Add column</button>
        </Show>} />
    </Loading>
    <p role="status" aria-label="Table updates">{props.message}</p>
    <Show when={groupDraft()}>{draft => <div ref={groupArea} class="group-draft" role="group" aria-label="Group by configuration">
      <fieldset><legend>Grouping columns</legend><For each={groupingColumns()}>{column =>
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
      <p role="status" aria-label="Grouping preview">{(() => {
        const preview = groupPreview();
        if (!preview?.table) return preview?.error;
        const columns = visibleColumns(preview.table);
        const schema = columns.map(column => `${column.label}: ${column.type}${column.type === 'money' ? ` ${column.currency}` : ''}`).join(', ');
        const sample = preview.table.rows.slice(0, 5).map(row => `[${columns.map(col => JSON.stringify(visibleCell(row, col.id) ?? null)).join(', ')}]`).join(' ');
        return `${preview.table.rows.length} group(s). ${schema}. First five rows: ${sample || 'none'}`;
      })()}</p>
      <button data-action="apply" disabled={!groupPreview()?.command} onClick={() => { const command = groupPreview()?.command; if (!command) return; const result = props.edit(command, draft().revision); if (result) { if (result !== props.table) lastEdit = result; closeGrouping(); } }}><OperatorIcon operation="table.group-by" />Apply grouping</button>
      <button data-action="cancel" onClick={closeGrouping}>Cancel grouping</button>
    </div>}</Show>
    <Show when={menu()}>{columnId => <div ref={menuGroup} class="column-menu" role="group" aria-label={`Actions for ${columns().get(columnId())?.label}`}>
      <button disabled={columnIds().indexOf(columnId()) === 0} onClick={() => moveColumn(columnId(), columnIds().indexOf(columnId()) - 1)}><OperatorIcon operation="table.select" />Move left</button>
      <button disabled={columnIds().indexOf(columnId()) === columnIds().length - 1} onClick={() => moveColumn(columnId(), columnIds().indexOf(columnId()) + 1)}><OperatorIcon operation="table.select" />Move right</button>
      <label><span><OperatorIcon operation="table.rename-column" />Column name</span> <input aria-label={`Rename ${columns().get(columnId())?.label}`} value={columns().get(columnId())?.label} onChange={event => { const result = edit({ kind: 'rename-column', id: columnId(), label: event.currentTarget.value }); event.currentTarget.value = result?.columns.find(item => item.id === columnId())?.label ?? columns().get(columnId())!.label; }} /></label>
      <label><span><OperatorIcon operation="table.change-type" />Type</span> <select aria-label={`Change type ${columns().get(columnId())?.label}`} value={columns().get(columnId())?.type} disabled={columnId() === props.table.keyColumn || (!!columns().get(columnId()) && isCalculatedColumn(columns().get(columnId())!)) || !!columns().get(columnId())?.worldVarying} onChange={event => { const result = edit({ kind: 'change-type', id: columnId(), type: event.currentTarget.value as ValueType }); event.currentTarget.value = result?.columns.find(item => item.id === columnId())?.type ?? columns().get(columnId())!.type; }}>{types.map(type => <option value={type}>{type}</option>)}</select></label>
      <Show when={columns().get(columnId())?.type === 'money'}><span>{(columns().get(columnId()) as { currency: string }).currency}</span></Show>
      <Show when={columnId() !== props.table.keyColumn && columnIds().length > 1}><button aria-label={`Remove column ${columns().get(columnId())?.label}`} onClick={() => { if (edit({ kind: 'remove-column', id: columnId() })) setMenu(undefined); }}><OperatorIcon operation="table.remove-column" />Remove column</button></Show>
      <button onClick={() => { const column = columnId(); setMenu(undefined); focusColumn(column); }}>Close menu</button>
    </div>}</Show>
    <Show when={addMenu()}><div ref={addOptions} class="column-menu" role="group" aria-label="Add column options"><button onClick={() => openColumn('blank')}><OperatorIcon operation="table.add-column" />Blank column</button><button onClick={() => openColumn('calculated')}><OperatorIcon operation="table.calculate-column" />Calculated column</button><button onClick={() => { cancelColumn(); props.openGenerateColumn(); }}><OperatorIcon operation="table.generate-column" />Generate column</button><button data-action="cancel" onClick={cancelColumn}>Cancel</button></div></Show>
    <Show when={columnDraft()}>{draft => <div class="column-draft" role="group" aria-label={draft().kind === 'blank' ? 'Blank column' : 'Calculated column'}>
      <label>Column name <input ref={columnName} aria-label="New column name" value={draft().label} onInput={event => setColumnDraft({ ...draft(), label: event.currentTarget.value })} /></label>
      <Show when={draft().kind === 'blank'} fallback={<>
        <label>Left input <select value={draft().left} onChange={event => setColumnDraft({ ...draft(), left: event.currentTarget.value as ColumnId })}><option value="">Select a column</option><For each={(draft().editing ? props.calculationInput?.table : props.table)?.columns.filter(col => col.type === 'money' || col.type === 'ratio') ?? []}>{col => <option value={col.id}>{col.label}</option>}</For></select></label>
        <label>Operation <select value={draft().operation} onChange={event => setColumnDraft({ ...draft(), operation: event.currentTarget.value as 'add' | 'subtract' | 'multiply' | 'divide' })}><option value="add">Add</option><option value="subtract">Subtract</option><option value="multiply">Multiply</option><option value="divide">Divide</option></select></label>
        <label>Right input <select value={draft().right} onChange={event => setColumnDraft({ ...draft(), right: event.currentTarget.value as ColumnId })}><option value="">Select a column</option><For each={(draft().editing ? props.calculationInput?.table : props.table)?.columns.filter(col => col.type === 'money' || col.type === 'ratio') ?? []}>{col => <option value={col.id}>{col.label}</option>}</For></select></label>
      </>}><label>Type <select aria-label="New column type" value={draft().type} onChange={event => setColumnDraft({ ...draft(), type: event.currentTarget.value as ValueType })}>{types.map(type => <option value={type}>{type}</option>)}</select></label><Show when={draft().type === 'money'}><label>Currency <input aria-label="New column currency" value={draft().currency} onInput={event => setColumnDraft({ ...draft(), currency: event.currentTarget.value })} /></label></Show></Show>
      <p role="status" aria-label="Column preview">{(() => { const preview = columnPreview(); if (!preview?.command || !preview.column) return preview?.error; return `First five rows — ${preview.column.type}${preview.column.type === 'money' ? ` (${preview.column.currency})` : ''}: ${preview.values.map(value => value == null ? 'null' : String(value)).join(', ') || 'no rows'}${preview.warning ? `. ${preview.warning}` : ''}`; })()}</p>
      <button data-action="apply" disabled={!columnPreview()?.command} onClick={() => { const command = columnPreview()?.command; if (!command) return; const result = props.edit(command, draft().editing ? draft().revision : undefined); if (result) { if (result !== props.table) lastEdit = result; setColumnDraft(undefined); } }}>Add column</button>
      <button data-action="cancel" onClick={cancelColumn}>Cancel column</button>
    </div>}</Show>
    <Show when={props.table.grain !== 'group'}>
      <details class="grid-help"><summary ref={gridHelp}>Grid help</summary>
        <p>Press Enter to finish editing a cell. Paste a rectangular tab-separated range into a cell.</p>
        <Show when={props.sourceEditable}>
          <p>Select row numbers, then use Delete rows or press Delete. Use Shift for a range, or Ctrl, Command, or Select multiple to add or remove individual rows.</p>
          <p>To undo a deletion, go back one node in the current path.</p>
        </Show>
      </details>
    </Show>
    <Show when={props.sourceEditable}>
      <Show when={draftRow()}>{draft => <div ref={rowForm} class="new-row-draft" aria-label="New row draft">
        <For each={rowColumns()}>{col =>
          <label>{col.label}<input aria-label={`New row ${col.label}`} value={draft()[col.id] ?? ''} onInput={event => setDraftRow({ ...draft(), [col.id]: event.currentTarget.value })} /></label>
        }</For>
        <button data-action="apply" onClick={() => {
          const values = Object.fromEntries(Object.entries(draft()).filter(([key]) => key !== props.table.keyColumn)
            .map(([key, value]) => [key, value === '' && columns().get(key as ColumnId)?.type !== 'text' ? null : value]));
          const keyColumn = props.table.keyColumn;
          const key = keyColumn === undefined ? undefined : draft()[keyColumn];
          if (edit({ kind: 'add-row', key, rowId: id() as RowKey, values })) setDraftRow(undefined);
        }}>Save row</button><button data-action="cancel" onClick={() => { setDraftRow(undefined); newRowButton?.focus(); }}>Cancel row</button>
      </div>}</Show>
    </Show>
  </section>;
}

export default function TableEditor(props: Props) {
  const [editMessage, setEditMessage] = createSignal('');

  function edit(tableId: TableId, action: TableCommand, revisedOutput?: TableRevision) {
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

  return <section class="card table-editor">
    <For each={props.draft?.project.tables.filter(table => table.id === props.activeTable).map(table => table.id)} fallback={
      <Show when={!props.outputUnavailable}><p class="muted">No tables yet. Create a table or import a CSV to get started.</p></Show>
    }>
      {tableId => {
        const selectedRevision = () => props.revision?.tableId === tableId ? props.revision : undefined;
        const batchInput = () => props.batch.current?.input.tableId === tableId ? props.batch.current?.input : undefined;
        const selectedTable = () => batchInput()?.table ?? selectedRevision()?.table ?? props.draft!.project.tables.find(table => table.id === tableId)!;
        const appliedFilters = () => {
          const graph = props.draft?.project.tableGraph;
          const filters: Extract<TableCommand, { kind: 'filter' }>[] = [];
          const seen = new Set<string>();
          let revision = batchInput() ?? selectedRevision();
          while (graph && revision && !seen.has(revision.id)) {
            seen.add(revision.id);
            const command = graph.nodes.find(node => node.output === revision!.id)?.command;
            if (command?.kind === 'filter') filters.unshift(command);
            revision = revision.parent ? graph.revisions.find(item => item.id === revision!.parent) : undefined;
          }
          return filters;
        };
        return <>
          <Show when={selectedRevision()?.id !== props.draft?.project.tableGraph?.heads[tableId]}>
            <div class="table-toolbar">Historical preview. Current results use the latest committed revision.</div>
          </Show>
          <EditableTable openGenerateColumn={props.openGenerateColumn} batch={props.batch} registerEditGroup={props.registerEditGroup} openColumnFilter={props.openColumnFilter} registerEditCalculation={props.registerEditCalculation} table={selectedTable()} rowKeys={(batchInput() ?? selectedRevision())?.rowSet.keys} revision={batchInput() ?? selectedRevision()} sourceEditable={!!props.draft?.project.tableGraph && !!selectedRevision() && isSourceEditLineage(props.draft.project.tableGraph, tableId, selectedRevision()!.id)} group={(() => { const command = props.draft?.project.tableGraph?.nodes.find(node => node.output === selectedRevision()?.id)?.command; return command?.kind === 'group-by' ? command : undefined; })()} groupInput={props.draft?.project.tableGraph?.revisions.find(item => item.tableId === tableId && item.id === selectedRevision()?.parent)} calculation={(() => { const command = props.draft?.project.tableGraph?.nodes.find(node => node.output === selectedRevision()?.id)?.command; return command?.kind === 'calculate-column' ? command : undefined; })()} calculationInput={props.draft?.project.tableGraph?.revisions.find(item => item.tableId === tableId && item.id === selectedRevision()?.parent)} appliedFilters={appliedFilters()} edit={(action, input) => edit(tableId, action, input)} report={setEditMessage} message={editMessage()} />
        </>;
      }}
    </For>
  </section>;
}

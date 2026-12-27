import { createEffect, createMemo, createSignal, For, lazy, onCleanup, Show, Loading } from 'solid-js';
import type { ColumnId, Draft, InputTable, ProjectId, Revision, RowKey, TableId, ValueType } from '../model/project.ts';
import {
  applyTableCommand, exportCsv, importCsv, parseCsv, parseTypedValue, replaceTable,
  type CsvPreview, type Mapping, type TableCommand,
} from '../model/table.ts';
import { isSourceEditLineage, tableChildren, type TableRevision } from '../model/table-graph.ts';

type Props = { activeTable?: TableId; outputUnavailable: boolean; draft: Draft | undefined; commit: (draft: Draft) => void; revision?: TableRevision; selectRevision: (table: TableId, revision: string) => void; editTable: (table: TableId, action: TableCommand, filterRevision?: string) => InputTable; registerImport: (open: (trigger: HTMLElement) => void) => void; registerEditFilter: (open: () => void) => void; focusTable: () => boolean };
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
  edit: (action: TableCommand, filterRevision?: string) => InputTable | undefined;
  report: (message: string) => void;
  message: string;
  sourceEditable: boolean;
  filter?: Extract<TableCommand, { kind: 'filter' }>;
  appliedFilters: readonly Extract<TableCommand, { kind: 'filter' }>[];
  filterInput?: TableRevision;
  registerEditFilter: (open: () => void) => void;
}) {
  const [sort, setSort] = createSignal<{ column: ColumnId; direction: 'ascending' | 'descending' }>();
  const [draftRow, setDraftRow] = createSignal<Partial<Record<ColumnId, string>> | undefined>();
  const [newColumn, setNewColumn] = createSignal('');
  const [menu, setMenu] = createSignal<ColumnId>();
  const [filterDraft, setFilterDraft] = createSignal<{ column: ColumnId; operator: Extract<TableCommand, { kind: 'filter' }>['operator']; value: string; revision: string; editing: boolean }>();
  let editor: HTMLElement | undefined;
  let menuGroup: HTMLDivElement | undefined;
  let filterGroup: HTMLDivElement | undefined;
  let rowKeyInput: HTMLInputElement | undefined;
  let columnManagement: HTMLDetailsElement | undefined;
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
      setDraftRow(undefined); setFilterDraft(undefined); setMenu(undefined);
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

  function beforeGrid() {
    if (columnManagement?.open) {
      const controls = columnManagement.querySelectorAll<HTMLElement>('input:not(:disabled), select:not(:disabled), button:not(:disabled)');
      if (controls.length) return controls[controls.length - 1];
    }
    return columnManagement?.querySelector('summary') ?? undefined;
  }

  return <section class="editable-table" ref={editor} aria-label={props.table.label}>
    <div class="table-toolbar"><h2>{props.table.label}</h2></div>
    <p class="muted">Key: {columns().get(props.table.keyColumn)?.label}. Paste a rectangular tab-separated range into a cell.</p>
    <details class="column-management" ref={columnManagement}><summary>Manage columns</summary><div class="column-controls"><For each={columnIds()}>{columnId => {
      const column = () => columns().get(columnId)!;
      const currency = () => { const current = column(); return current.type === 'money' ? current.currency : undefined; };
      return <div class="column-control">
        <label>Column name <input aria-label={`Rename ${column().label}`} value={column().label} onChange={event => {
          const result = edit({ kind: 'rename-column', id: columnId, label: event.currentTarget.value });
          event.currentTarget.value = result?.columns.find(item => item.id === columnId)?.label ?? column().label;
        }} /></label>
        <label>Type <select aria-label={`Change type ${column().label}`} value={column().type} disabled={columnId === props.table.keyColumn} onChange={event => {
          const result = edit({ kind: 'change-type', id: columnId, type: event.currentTarget.value as ValueType });
          event.currentTarget.value = result?.columns.find(item => item.id === columnId)?.type ?? column().type;
        }}>{types.map(type => <option value={type}>{type}</option>)}</select></label>
        <Show when={currency()}><span>{currency()}</span></Show>
        <Show when={columnId !== props.table.keyColumn}><button aria-label={`Remove column ${column().label}`} onClick={() => edit({ kind: 'remove-column', id: columnId })}>Remove column</button></Show>
      </div>;
    }}</For></div></details>
    <Loading fallback={<p role="status">Loading spreadsheet…</p>}>
      <Spreadsheet table={props.table} revision={props.revision} rows={rowIds()} sort={sort()} sortColumn={sortColumn} openMenu={openMenu} moveColumn={moveColumn} filters={props.appliedFilters} sourceEditable={props.sourceEditable} removeRow={rowId => edit({ kind: 'remove-row', rowId })} edit={edit} report={props.report} before={beforeGrid} after={() => newRowButton} />
    </Loading>
    <p role="status" aria-label="Table updates">{props.message}</p>
    <Show when={menu()}>{columnId => <div ref={menuGroup} class="column-menu" role="group" aria-label={`Actions for ${columns().get(columnId())?.label}`}>
      <button disabled={columnIds().indexOf(columnId()) === 0} onClick={() => moveColumn(columnId(), columnIds().indexOf(columnId()) - 1)}>Move left</button>
      <button disabled={columnIds().indexOf(columnId()) === columnIds().length - 1} onClick={() => moveColumn(columnId(), columnIds().indexOf(columnId()) + 1)}>Move right</button>
      <button onClick={() => openFilter(columnId())}>Filter column</button>
      <Show when={props.filter?.column === columnId()}><button onClick={() => openFilter(columnId(), true)}>Edit filter</button></Show>
      <button onClick={() => { const column = columnId(); setMenu(undefined); focusColumn(column); }}>Close menu</button>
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
    <Show when={props.sourceEditable} fallback={<p class="muted">Edit rows in the source lineage.</p>}>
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
    <div class="table-toolbar">
      <label>New column name <input value={newColumn()} onInput={event => setNewColumn(event.currentTarget.value)} /></label>
      <button onClick={() => { if (edit({ kind: 'add-column', id: id() as ColumnId, label: newColumn(), type: 'text' })) setNewColumn(''); }}>Add column</button>
    </div>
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

  function edit(tableId: TableId, action: TableCommand, filterRevision?: string) {
    const draft = props.draft;
    const table = draft?.project.tables.find(item => item.id === tableId);
    if (!draft || !table) return;
    try {
      const updated = props.editTable(tableId, action, filterRevision);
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
          <EditableTable registerEditFilter={props.registerEditFilter} table={selectedTable()} revision={selectedRevision()?.id ?? ''} sourceEditable={!!props.draft?.project.tableGraph && !!selectedRevision() && isSourceEditLineage(props.draft.project.tableGraph, tableId, selectedRevision()!.id)} filter={(() => { const command = props.draft?.project.tableGraph?.nodes.find(node => node.output === selectedRevision()?.id)?.command; return command?.kind === 'filter' ? command : undefined; })()} appliedFilters={appliedFilters()} filterInput={props.draft?.project.tableGraph?.revisions.find(item => item.tableId === tableId && item.id === selectedRevision()?.parent)} edit={(action, input) => edit(tableId, action, input)} report={setEditMessage} message={editMessage()} />
        </>;
      }}
    </For>
  </section>;
}

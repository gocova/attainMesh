import { createMemo, createSignal, For, lazy, onCleanup, Show, Loading } from 'solid-js';
import type { ColumnId, Draft, InputTable, ProjectId, Revision, RowKey, TableId, ValueType } from '../model/project.ts';
import {
  exportCsv, importCsv, parseCsv, replaceTable,
  type CsvPreview, type Mapping, type TableCommand,
} from '../model/table.ts';
import { tableChildren, type TableRevision } from '../model/table-graph.ts';

type Props = { activeTable?: TableId; outputUnavailable: boolean; draft: Draft | undefined; commit: (draft: Draft) => void; revision?: TableRevision; selectRevision: (table: TableId, revision: string) => void; editTable: (table: TableId, action: TableCommand) => InputTable; registerImport: (open: (trigger: HTMLElement) => void) => void; focusTable: () => boolean };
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
  edit: (action: TableCommand) => InputTable | undefined;
  report: (message: string) => void;
  message: string;
}) {
  const [sortKeys, setSortKeys] = createSignal(false);
  const [newKey, setNewKey] = createSignal('');
  const [newColumn, setNewColumn] = createSignal('');
  const [removeRow, setRemoveRow] = createSignal('');
  let columnManagement: HTMLDetailsElement | undefined;
  let newRowInput: HTMLInputElement | undefined;
  const columns = createMemo(() => new Map(props.table.columns.map(column => [column.id, column])));
  const rows = createMemo(() => new Map(props.table.rows.map(row => [row.key, row])));
  const columnIds = () => props.table.columns.map(column => column.id);
  const rowIds = createMemo(() => {
    const ids = props.table.rows.map(row => row.key);
    const keyText = (id: RowKey) => String(rows().get(id)?.cells[props.table.keyColumn] ?? '');
    return sortKeys() ? ids.sort((a, b) => keyText(a).localeCompare(keyText(b))) : ids;
  });
  const selectedRow = () => rows().has(removeRow() as RowKey) ? removeRow() as RowKey : undefined;

  function beforeGrid() {
    if (columnManagement?.open) {
      const controls = columnManagement.querySelectorAll<HTMLElement>('input:not(:disabled), select:not(:disabled), button:not(:disabled)');
      if (controls.length) return controls[controls.length - 1];
    }
    return columnManagement?.querySelector('summary') ?? undefined;
  }

  return <section class="editable-table" aria-label={props.table.label}>
    <div class="table-toolbar"><h2>{props.table.label}</h2></div>
    <p class="muted">Key: {columns().get(props.table.keyColumn)?.label}. Paste a rectangular tab-separated range into a cell.</p>
    <button aria-pressed={sortKeys() ? 'true' : 'false'} onClick={() => setSortKeys(!sortKeys())}>Sort by key</button>
    <details class="column-management" ref={columnManagement}><summary>Manage columns</summary><div class="column-controls"><For each={columnIds()}>{columnId => {
      const column = () => columns().get(columnId)!;
      const currency = () => { const current = column(); return current.type === 'money' ? current.currency : undefined; };
      return <div class="column-control">
        <label>Column name <input aria-label={`Rename ${column().label}`} value={column().label} onChange={event => {
          const result = props.edit({ kind: 'rename-column', id: columnId, label: event.currentTarget.value });
          event.currentTarget.value = result?.columns.find(item => item.id === columnId)?.label ?? column().label;
        }} /></label>
        <label>Type <select aria-label={`Change type ${column().label}`} value={column().type} disabled={columnId === props.table.keyColumn} onChange={event => {
          const result = props.edit({ kind: 'change-type', id: columnId, type: event.currentTarget.value as ValueType });
          event.currentTarget.value = result?.columns.find(item => item.id === columnId)?.type ?? column().type;
        }}>{types.map(type => <option value={type}>{type}</option>)}</select></label>
        <Show when={currency()}><span>{currency()}</span></Show>
        <Show when={columnId !== props.table.keyColumn}><button aria-label={`Remove column ${column().label}`} onClick={() => props.edit({ kind: 'remove-column', id: columnId })}>Remove column</button></Show>
      </div>;
    }}</For></div></details>
    <p role="status" aria-label="Table updates">{props.message}</p>
    <Loading fallback={<p role="status">Loading spreadsheet…</p>}>
      <Spreadsheet table={props.table} revision={props.revision} rows={rowIds()} sorted={sortKeys()} edit={props.edit} report={props.report} before={beforeGrid} after={() => newRowInput} />
    </Loading>
    <div class="table-toolbar">
      <label>New row key <input ref={newRowInput} value={newKey()} onInput={event => setNewKey(event.currentTarget.value)} /></label>
      <button onClick={() => { if (props.edit({ kind: 'add-row', key: newKey(), rowId: id() as RowKey })) setNewKey(''); }}>Add row</button>
      <label>Remove row <select aria-label="Row to remove" value={selectedRow() ?? ''} onChange={event => setRemoveRow(event.currentTarget.value)}><option value="">Select a row</option><For each={props.table.rows}>{row => <option value={row.key}>{String(row.cells[props.table.keyColumn] ?? row.key)}</option>}</For></select></label>
      <button disabled={!selectedRow()} onClick={() => {
        const rowId = selectedRow();
        if (rowId && props.edit({ kind: 'remove-row', rowId })) setRemoveRow('');
      }}>Remove selected row</button>
      <label>New column name <input value={newColumn()} onInput={event => setNewColumn(event.currentTarget.value)} /></label>
      <button onClick={() => { if (props.edit({ kind: 'add-column', id: id() as ColumnId, label: newColumn(), type: 'text' })) setNewColumn(''); }}>Add column</button>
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

  function edit(tableId: TableId, action: TableCommand) {
    const draft = props.draft;
    const table = draft?.project.tables.find(item => item.id === tableId);
    if (!draft || !table) return;
    try {
      const updated = props.editTable(tableId, action);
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
        return <>
          <div class="table-toolbar" aria-label="Revision navigation">
            <button disabled={!selectedRevision()?.parent} onClick={() => props.selectRevision(tableId, selectedRevision()!.parent!)}>Undo revision</button>
            <button disabled={children().length !== 1} onClick={() => props.selectRevision(tableId, children()[0].id)}>Redo revision</button>
            <Show when={selectedRevision()?.id !== props.draft?.project.tableGraph?.heads[tableId]}>
              <span>Historical preview. Current results use the latest committed revision.</span>
            </Show>
          </div>
          <EditableTable table={selectedTable()} revision={selectedRevision()?.id ?? ''} edit={action => edit(tableId, action)} report={setEditMessage} message={editMessage()} />
        </>;
      }}
    </For>
  </section>;
}

import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import type { ColumnId, Draft, InputTable, ProjectId, Revision, RowKey, TableId, ValueType } from '../model/project.ts';
import {
  exportCsv, importCsv, parseClipboardRange, parseCsv, replaceTable,
  type CsvPreview, type Mapping, type TableCommand,
} from '../model/table.ts';
import { getTableRevision, tableChildren } from '../model/table-graph.ts';

type Props = { activeTable?: TableId; outputUnavailable: boolean; draft: Draft | undefined; commit: (draft: Draft) => void; selected: Readonly<Partial<Record<TableId, string>>>; selectRevision: (table: TableId, revision: string) => void; editTable: (table: TableId, action: TableCommand) => InputTable };
const id = () => crypto.randomUUID();
const types: readonly ValueType[] = ['text', 'money', 'ratio', 'boolean'];
const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

function download(table: InputTable) {
  const url = URL.createObjectURL(new Blob([exportCsv(table)], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${table.label}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function EditableTable(props: {
  table: InputTable;
  edit: (action: TableCommand) => InputTable | undefined;
  report: (message: string) => void;
}) {
  const [sortKeys, setSortKeys] = createSignal(false);
  const [newKey, setNewKey] = createSignal('');
  const [newColumn, setNewColumn] = createSignal('');
  const columns = createMemo(() => new Map(props.table.columns.map(column => [column.id, column])));
  const rows = createMemo(() => new Map(props.table.rows.map(row => [row.key, row])));
  const columnIds = () => props.table.columns.map(column => column.id);
  const rowIndices = createMemo(() => new Map(props.table.rows.map((row, index) => [row.key, index])));
  const rowIds = () => {
    const ids = props.table.rows.map(row => row.key);
    const keyText = (id: RowKey) => String(rows().get(id)?.cells[props.table.keyColumn] ?? '');
    return sortKeys() ? ids.sort((a, b) => keyText(a).localeCompare(keyText(b))) : ids;
  };

  function paste(event: ClipboardEvent, row: number, column: number) {
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    try {
      const values = parseClipboardRange(text);
      if (sortKeys() && values.length > 1) throw new Error('Turn off sorting before pasting multiple rows.');
      props.edit({ kind: 'range', row, column, values });
    } catch (error) {
      props.report(errorMessage(error, 'Could not read the pasted range.'));
    }
  }

  return <section class="editable-table" aria-label={props.table.label}>
    <div class="table-toolbar"><h2>{props.table.label}</h2><button onClick={() => download(props.table)}>Export CSV</button></div>
    <p class="muted">Key: {columns().get(props.table.keyColumn)?.label}. Paste a rectangular tab-separated range into a cell.</p>
    <button aria-pressed={sortKeys() ? 'true' : 'false'} onClick={() => setSortKeys(!sortKeys())}>Sort by key</button>
    <div class="table-scroll"><table>
      <caption>{props.table.label}</caption>
      <thead><tr><For each={columnIds()}>{columnId => {
        const column = () => columns().get(columnId)!;
        const currency = () => {
          const current = column();
          return current.type === 'money' ? current.currency : undefined;
        };
        const isKey = () => columnId === props.table.keyColumn;
        return <th scope="col">
          <label>Column name <input aria-label={`Rename ${column().label}`} value={column().label} onChange={event => {
            const result = props.edit({ kind: 'rename-column', id: columnId, label: event.currentTarget.value });
            event.currentTarget.value = result?.columns.find(item => item.id === columnId)?.label ?? column().label;
          }} /></label>
          <label>Type <select aria-label={`Change type ${column().label}`} value={column().type} disabled={isKey()} onChange={event => {
            const result = props.edit({ kind: 'change-type', id: columnId, type: event.currentTarget.value as ValueType });
            event.currentTarget.value = result?.columns.find(item => item.id === columnId)?.type ?? column().type;
          }}>{types.map(type => <option value={type}>{type}</option>)}</select></label>
          <Show when={currency()}><span>{currency()}</span></Show>
          <Show when={!isKey()}><button aria-label={`Remove column ${column().label}`} onClick={() => props.edit({ kind: 'remove-column', id: columnId })}>Remove column</button></Show>
        </th>;
      }}</For><th scope="col">Row</th></tr></thead>
      <tbody><For each={rowIds()}>{(rowId, rowIndex) => <tr>
        <For each={columnIds()}>{(columnId, columnIndex) => {
          const value = () => String(rows().get(rowId)?.cells[columnId] ?? '');
          return <td><textarea rows={1} aria-label={`${columns().get(columnId)?.label} row ${rowIndex() + 1}`}
            value={value()} onChange={event => {
              const raw = event.currentTarget.value;
              const row = rowIndices().get(rowId);
              if (row === undefined) return;
              const result = props.edit({ kind: 'range', row, column: columnIndex(), values: [[raw === '' ? null : raw]] });
              event.currentTarget.value = result ? String(result.rows.find(row => row.key === rowId)?.cells[columnId] ?? '') : value();
            }} onPaste={event => {
              const row = rowIndices().get(rowId);
              if (row !== undefined) paste(event, row, columnIndex());
            }} /></td>;
        }}</For>
        <td><button aria-label={`Remove row ${rowIndex() + 1}`} onClick={() => props.edit({ kind: 'remove-row', rowId })}>Remove</button></td>
      </tr>}</For></tbody>
    </table></div>
    <div class="table-toolbar">
      <label>New row key <input value={newKey()} onInput={event => setNewKey(event.currentTarget.value)} /></label>
      <button onClick={() => { if (props.edit({ kind: 'add-row', key: newKey(), rowId: id() as RowKey })) setNewKey(''); }}>Add row</button>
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
  let readVersion = 0;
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
      setPreview(undefined);
      setMessage(`Imported ${table.rows.length} rows.`);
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
      setMessage('Table updated.');
      return updated;
    } catch (error) {
      setMessage(errorMessage(error, 'Edit failed.'));
    }
  }

  return <section class="card table-editor"><p class="eyebrow">INPUT DATA</p><h1>Tables</h1>
    <p class="muted">Import a CSV, map its types, and edit values locally. Empty fields are null. Quoted empty text stays empty.</p>
    <label class="file-label">Import CSV <input type="file" accept=".csv,text/csv" onChange={event => {
      const file = event.currentTarget.files?.[0];
      if (file) {
        event.currentTarget.value = '';
        void readFile(file);
      }
    }} /></label>
    <p role="status" aria-label="Table updates">{message()}</p>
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
      <button class="primary" onClick={importTable}>Import mapped table</button>
    </div>}</Show>
    <For each={props.draft?.project.tables.filter(table => table.id === props.activeTable).map(table => table.id)} fallback={
      <Show when={!props.outputUnavailable}><p class="muted">No tables yet. Import a CSV or load the sample in Quick.</p></Show>
    }>
      {tableId => {
        const selectedRevision = () => getTableRevision(props.draft!, tableId, props.selected[tableId]);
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
          <EditableTable table={selectedTable()} edit={action => edit(tableId, action)} report={setMessage} />
        </>;
      }}
    </For>
  </section>;
}

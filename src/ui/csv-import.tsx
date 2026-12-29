import { createSignal, onCleanup, Show } from 'solid-js';
import type { ColumnId, InputTable, RowKey, TableId, ValueType } from '../model/project.ts';
import { importCsv, parseCsv, type CsvPreview, type Mapping } from '../model/table.ts';

const id = () => crypto.randomUUID();
const types: readonly ValueType[] = ['text', 'money', 'ratio', 'boolean'];

export default function CsvImport(props: {
  registerImport: (open: (trigger: HTMLElement) => void) => void;
  importTable: (table: InputTable) => void;
  suggestName: (base: string) => string;
}) {
  const [preview, setPreview] = createSignal<CsvPreview>();
  const [name, setName] = createSignal('');
  const [mapping, setMapping] = createSignal<Mapping[]>([]);
  const [message, setMessage] = createSignal('');
  let readVersion = 0;
  let dialog: HTMLDialogElement | undefined;
  let trigger: HTMLElement | undefined;
  function openImport(element: HTMLElement) { trigger = element; setMessage(''); dialog?.showModal(); }
  function closeImport(imported = false) {
    const opener = trigger;
    trigger = undefined;
    readVersion++;
    setPreview(undefined);
    setName('');
    setMessage('');
    dialog?.close();
    if (!imported) queueMicrotask(() => opener?.focus());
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
      setName(props.suggestName(file.name.replace(/\.csv$/i, '').trim() || 'Imported roster'));
      setPreview(csv);
      setMessage('Review column types before importing.');
    } catch (error) {
      if (version === readVersion) setMessage(error instanceof Error ? error.message : 'Could not read CSV.');
    }
  }

  function updateMapping(index: number, change: Partial<Mapping>) {
    setMapping(previous => previous.map((item, i) => i === index ? { ...item, ...change } : item));
  }

  function importTable() {
    const parsed = preview();
    if (!parsed || !name().trim()) return;
    try {
      const table = importCsv(parsed, mapping(), () => id() as RowKey, id() as TableId, parsed.headers.map(() => id() as ColumnId));
      props.importTable({ ...table, label: name() });
      closeImport(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Import failed.');
    }
  }

  return <dialog class="csv-import" ref={dialog} aria-labelledby="import-title" onCancel={event => { event.preventDefault(); closeImport(); }} onKeyDown={event => {
      if (event.key !== 'Tab' || !dialog) return;
      const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])')].filter(element => element.getClientRects().length);
      if (!controls.length) return;
      if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus(); }
    }}>
    <h2 id="import-title">Import CSV</h2><p>Choose a local CSV and review its mapping before importing. Empty fields are null. Quoted empty text stays empty.</p>
    <label class="file-label">Choose CSV <input type="file" accept=".csv,text/csv" onChange={event => {
      const file = event.currentTarget.files?.[0];
      if (file) {
        event.currentTarget.value = '';
        void readFile(file);
      }
    }} /></label>
    <p role="status">{message()}</p>
    <Show when={preview()} keyed>{parsed => <div class="mapping">
      <label class="table-name-field">Table name <input value={name()} required onInput={event => {
        setName(event.currentTarget.value);
        setMessage('');
      }} /></label>
      <h2>CSV preview and mapping</h2><p>{parsed.rows.length} rows.</p>
      <div class="table-scroll"><table><thead><tr><th>Column</th><th>Type</th><th>First value</th></tr></thead><tbody>
        {parsed.headers.map((header, i) => <tr><th scope="row">{header}</th>
          <td><select aria-label={`Type for ${header}`} value={mapping()[i].type} onChange={event => updateMapping(i, { type: event.currentTarget.value as ValueType })}>
            {types.map(type => <option value={type}>{type}</option>)}
          </select>
          <Show when={mapping()[i].type === 'money'}>
            <label>Currency <input aria-label={`Currency for ${header}`} value={mapping()[i].currency ?? 'USD'}
              onInput={event => updateMapping(i, { currency: event.currentTarget.value })} /></label>
          </Show></td>
          <td>{parsed.rows[0]?.[i]?.text ?? '—'}</td>
        </tr>)}
      </tbody></table></div>
      <button data-action="apply" disabled={!name().trim()} onClick={importTable}>Import table</button>
    </div>}</Show>
    <button data-action="cancel" onClick={() => closeImport()}>Cancel</button></dialog>;
}

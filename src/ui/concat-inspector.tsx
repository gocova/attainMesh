import { createMemo, createSignal, For, Show } from 'solid-js';
import type { ColumnId, InputTable } from '../model/project.ts';
import { concatTables } from '../model/table-concat.ts';
import { availableName, visibleCell, visibleColumns, type ConcatCommand } from '../model/table.ts';
import type { TableTransformSettings } from './table-transform-inspector.tsx';
import OperatorInspectorHeader from './operator-inspector-header.tsx';
import GraphPickButton, { syncGraphInputSelect } from './graph-pick-button.tsx';

function addOutputColumns(a: InputTable, current: ConcatCommand['columns'], sources: readonly InputTable['columns'][number][]) {
  const ids = new Set([...a.columns.map(column => column.id), ...current.map(item => item.output)]);
  const labels = new Set([...a.columns.map(column => column.label), ...current.map(item => item.label)]);
  const reservedIds = new Set([...ids, ...sources.map(column => column.id)]);
  const reservedLabels = new Set([...labels, ...sources.map(column => column.label)]);
  const added = sources.map(column => {
    const output = (ids.has(column.id) ? availableName(reservedIds, `B:${column.id}`) : column.id) as ColumnId;
    const label = labels.has(column.label) ? availableName(reservedLabels, `${column.label} (B)`) : column.label;
    reservedIds.add(output);
    reservedLabels.add(label);
    return { source: column.id, output, label };
  });
  return [...current, ...added];
}

export default function ConcatInspector(props: TableTransformSettings & { close: () => void }) {
  const original = props.command?.kind === 'concat' ? props.command : undefined;
  const [inputA, setA] = createSignal(props.inputA), [inputB, setB] = createSignal(props.inputB ?? '');
  const [mode, setMode] = createSignal<'append' | 'columns'>(original?.mode ?? 'append');
  const [mappings, setMappings] = createSignal<ConcatCommand['mappings']>(original?.mappings ?? []);
  const [unmatched, setUnmatched] = createSignal(original?.includeUnmatched ?? false);
  const table = (id: string) => props.options.find(item => item.revision.id === id)?.revision.table;
  const left = () => table(inputA()), right = () => table(inputB());
  const [selected, setSelected] = createSignal<ConcatCommand['columns']>(() => original?.mode === 'columns'
    ? original.columns : left() && right() ? addOutputColumns(left()!, [], visibleColumns(right()!)) : []);
  const optionIds = createMemo(() => new Set(props.options.map(option => option.revision.id)));
  let inputASelect!: HTMLSelectElement;
  let inputBSelect!: HTMLSelectElement;
  syncGraphInputSelect(() => inputASelect, inputA, () => props.options);
  syncGraphInputSelect(() => inputBSelect, inputB, () => props.options);
  const [unmatchedNames, setUnmatchedNames] = createSignal<ConcatCommand['columns']>(original?.mode === 'append' ? original.columns : []);
  const [message, setMessage] = createSignal('');
  function defaults(a?: InputTable, b?: InputTable) {
    setMessage('');
    setUnmatchedNames([]);
    if (!a || !b) { setMappings([]); setSelected([]); return; }
    const rightColumns = visibleColumns(b);
    const available = new Map(rightColumns.map(column => [column.label, column]));
    const matches: ConcatCommand['mappings'][number][] = [];
    for (const column of visibleColumns(a)) {
      const match = available.get(column.label);
      if (match && match.type === column.type && (match.type !== 'money' || (column.type === 'money' && match.currency === column.currency))) {
        matches.push({ left: column.id, right: match.id });
        available.delete(match.label);
      }
    }
    setMappings(matches);
    setSelected(addOutputColumns(a, [], rightColumns));
  }
  const recipe = createMemo((): ConcatCommand => {
    if (mode() === 'columns') return { kind: 'concat', mode: 'columns', mappings: [], includeUnmatched: false, columns: selected() };
    const a = left(), b = right();
    let columns: ConcatCommand['columns'] = [];
    if (unmatched() && a && b) {
      const mapped = new Set(mappings().map(mapping => mapping.right));
      columns = unmatchedNames().filter(item => !mapped.has(item.source));
      const included = new Set([...columns.map(item => item.source), ...mappings().map(item => item.right)]);
      columns = addOutputColumns(a, columns, visibleColumns(b).filter(item => !included.has(item.id)));
    }
    return { kind: 'concat', mode: 'append', mappings: mappings(), includeUnmatched: unmatched(), columns };
  });
  const preview = createMemo(() => {
    if (!left() || !right()) return { error: 'Select both input revisions.' };
    try { return { result: concatTables(left()!, right()!, recipe(), 5) }; }
    catch (cause) { return { error: cause instanceof Error ? cause.message : 'Invalid concat.' }; }
  });
  const updateMapping = (id: ColumnId, value: string) => setMappings(current => [...current.filter(item => item.left !== id), ...(value ? [{ left: id, right: value as ColumnId }] : [])]);
  function toggle(column: InputTable['columns'][number], checked: boolean) {
    if (!checked) { setSelected(current => current.filter(item => item.source !== column.id)); return; }
    const a = left();
    if (a) setSelected(current => addOutputColumns(a, current, [column]));
  }
  return <section class="transform-inspector" aria-label="Table operator settings"><form onSubmit={event => {
    event.preventDefault(); if (preview().error) return;
    try { props.save(recipe(), inputA(), inputB()); if (original) props.close(); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Unable to apply concat.'); }
  }}>
    <OperatorInspectorHeader title="Concat" cancel={props.close} submit disabled={!!preview().error} />
    <div class="group-inspector transform-fields">
      <div class="input-with-pick">
        <label>Input A<select ref={inputASelect} onChange={event => { const id = event.currentTarget.value; setA(id); defaults(table(id), right()); }}><option value="">Select a table revision</option><For each={props.options}>{option => <option value={option.revision.id}>{option.label}</option>}</For></select></label>
        <GraphPickButton controller={props.graphPick} fieldLabel="Input A"
          acceptsRevision={revision => optionIds().has(revision.id)}
          onPickRevision={revision => { setA(revision.id); defaults(table(revision.id), right()); }}
          returnFocus={() => inputASelect} />
      </div>
      <div class="input-with-pick">
        <label>Input B<select ref={inputBSelect} onChange={event => { const id = event.currentTarget.value; setB(id); defaults(left(), table(id)); }}><option value="">Select a table revision</option><For each={props.options}>{option => <option value={option.revision.id}>{option.label}</option>}</For></select></label>
        <GraphPickButton controller={props.graphPick} fieldLabel="Input B"
          acceptsRevision={revision => optionIds().has(revision.id)}
          onPickRevision={revision => { setB(revision.id); defaults(left(), table(revision.id)); }}
          returnFocus={() => inputBSelect} />
      </div>
      <label>Mode<select value={mode()} onChange={event => { setMode(event.currentTarget.value as 'append' | 'columns'); setMessage(''); }}><option value="append">Append rows</option><option value="columns">Add columns side by side</option></select></label>
      <Show when={left() && right()}><Show when={mode() === 'append'} fallback={<fieldset><legend>Input B columns</legend><p>Rows pair by committed position. Use Join Tables to match a business key.</p><For each={visibleColumns(right()!)}>{column => <div>
        <label><input type="checkbox" checked={selected().some(item => item.source === column.id)} onChange={event => toggle(column, event.currentTarget.checked)} /> Include {column.label}</label>
        <Show when={selected().find(item => item.source === column.id)}>{item => <label>Output name for {column.label}<input value={item().label} onInput={event => { const value = event.currentTarget.value; setSelected(current => current.map(entry => entry.source === column.id ? { ...entry, label: value } : entry)); }} /></label>}</Show>
      </div>}</For></fieldset>}>
        <fieldset><legend>Column mapping</legend><For each={visibleColumns(left()!)}>{column => <label>{column.label} from Input B<select value={mappings().find(item => item.left === column.id)?.right ?? ''} onChange={event => updateMapping(column.id, event.currentTarget.value)}><option value="">Unmapped</option><For each={visibleColumns(right()!)}>{other => <option value={other.id}>{other.label}</option>}</For></select></label>}</For></fieldset>
        <label><input type="checkbox" checked={unmatched()} onChange={event => setUnmatched(event.currentTarget.checked)} /> Include unmatched columns</label>
      </Show></Show>
      <Show when={preview().error}><p role="alert">{preview().error}</p></Show><Show when={message()}><p role="alert">{message()}</p></Show>
      <Show when={preview().result}>{result => <section aria-label="Concat preview"><h3>Concat preview</h3><p role="status">{result().rowCount} rows × {visibleColumns(result().table).length} columns · first {result().table.rows.length} rows</p><Show when={result().table.columns.some(column => column.worldVarying)}><p>The table shows the active draw after Apply.</p></Show><div class="table-scroll"><table><thead><tr><For each={visibleColumns(result().table)}>{column => <th>{column.label}</th>}</For></tr></thead><tbody><For each={result().table.rows}>{row => <tr><For each={visibleColumns(result().table)}>{column => <td>{String(visibleCell(row, column.id) ?? '')}</td>}</For></tr>}</For></tbody></table></div></section>}</Show>
    </div></form></section>;
}

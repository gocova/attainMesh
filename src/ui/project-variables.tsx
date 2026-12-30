import { createMemo, createSignal, For, Show } from 'solid-js';
import type { ColumnId, Draft, InputTable, RowKey, TableId, VariableId } from '../model/project.ts';
import type { VariableChange } from '../application/workspace.ts';
import type { VariableEdit } from '../model/variables.ts';
import { variableTypes } from '../model/variables.ts';
import Spreadsheet from './spreadsheet.tsx';

const columns = ['variable_name', 'variable_type', 'variable_value'].map(label =>
  ({ id: label as ColumnId, label, type: 'text' as const }));
const typeLabel = (type: string) => type.charAt(0).toUpperCase() + type.slice(1);

export default function ProjectVariables(props: {
  draft: Draft;
  /** Prepare an edit through the workspace boundary; validation errors throw for the sheet's error report. */
  prepare: (edits: readonly VariableEdit[], remove: readonly VariableId[]) => VariableChange | undefined;
  /** Apply a prepared edit while its observed draft is still current. */
  commit: (change: VariableChange) => { kind: 'unchanged' | 'committed' } | { kind: 'rejected'; message: string };
}) {
  const [adding, setAdding] = createSignal(false);
  const [error, setError] = createSignal('');
  const [pending, setPending] = createSignal<VariableChange>();
  let dialog!: HTMLDialogElement;
  let addButton!: HTMLButtonElement;
  let nameInput!: HTMLInputElement;
  const table = createMemo<InputTable>(() => ({
    id: 'project-variable-sheet' as TableId,
    label: 'Project variables',
    columns,
    rows: (props.draft.project.variables ?? []).map(variable => ({
      key: variable.id as string as RowKey,
      cells: {
        [columns[0].id]: variable.name,
        [columns[1].id]: typeLabel(variable.type),
        [columns[2].id]: String(variable.value),
      },
    })),
  }));
  const rows = createMemo(() => table().rows.map(row => row.key));

  function apply(change: VariableChange | undefined) {
    if (!change) { setError(''); return true; }
    setError('');
    if (change.impacts.length) {
      setPending(change);
      dialog.showModal();
      return false;
    }
    return commit(change);
  }

  function commit(change: VariableChange) {
    const outcome = props.commit(change);
    if (outcome.kind === 'rejected') { setError(outcome.message); return false; }
    return true;
  }

  function edit(command: import('../model/table.ts').TableCommand) {
    const before = props.draft;
    const variables = before.project.variables ?? [];
    if (command.kind === 'remove-row') {
      const ids = 'rowIds' in command ? command.rowIds : [command.rowId];
      return apply(props.prepare([], ids.map(id => id as string as VariableId))) ? table() : undefined;
    }
    if (command.kind !== 'range') {
      throw new Error('This sheet has fixed columns.');
    }
    const { row, column, values } = command;
    const width = values[0]?.length;
    if (!width || values.some(line => line.length !== width) || row + values.length > variables.length || column + width > columns.length) {
      throw new Error('The range extends beyond the sheet or is not rectangular.');
    }
    const edited: readonly VariableEdit[] = values.map((line, offset) => {
      const variable = variables[row + offset];
      const cells = [variable.name, variable.type, String(variable.value)];
      cells.splice(column, line.length, ...line.map(value => value ?? ''));
      const [name, typeText, raw] = cells;
      return { id: variable.id, name, type: typeText.trim().toLowerCase(), raw };
    });
    return apply(props.prepare(edited, [])) ? table() : undefined;
  }

  function openAdd() {
    if (!adding()) {
      setError('');
      setAdding(true);
    }
    queueMicrotask(() => nameInput.focus());
  }

  function closeAdd() {
    setAdding(false);
    setError('');
    addButton.focus();
  }

  return <section class="card project-variable-sheet" aria-label="Project variables sheet">
    <h1>Project variables</h1>
    <dialog ref={dialog} aria-labelledby="variable-impact-title" onClose={() => setPending(undefined)}>
      <h2 id="variable-impact-title">Affected node bindings</h2>
      <ul><For each={pending()?.impacts}>{impact => <li>{impact}</li>}</For></ul>
      <div class="prompt-actions">
        <button autofocus onClick={() => dialog.close()}>Cancel</button>
        <button onClick={() => {
          const change = pending();
          dialog.close();
          if (change) commit(change);
        }}>Apply settings change</button>
      </div>
    </dialog>
    <Spreadsheet table={table()} revision={String(props.draft.project.settingsRevision ?? 0)} rows={rows()}
      fixedColumns sourceEditable filters={[]} edit={edit} report={setError}
      before={() => addButton} after={() => adding() ? nameInput : addButton}
      tableActions={<button ref={addButton} type="button" onClick={openAdd}>Add variable</button>} />
    <Show when={adding()}>
      <form aria-label="New variable" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        try {
          apply(props.prepare([{
            id: crypto.randomUUID() as VariableId,
            name: String(data.get('name')),
            type: String(data.get('type')),
            raw: String(data.get('value')),
          }], []));
          closeAdd();
        } catch (cause) { setError((cause as Error).message); }
      }}>
        <label>Variable name <input ref={nameInput} name="name" /></label>
        <label>Variable type <select name="type"><For each={variableTypes}>{type =>
          <option value={type}>{typeLabel(type)}</option>}</For></select></label>
        <label>Variable value <input name="value" /></label>
        <button type="submit">Save row</button>
        <button type="button" onClick={closeAdd}>Cancel new row</button>
      </form>
    </Show>
    <Show when={error()}><p role="alert">{error()}</p></Show>
  </section>;
}

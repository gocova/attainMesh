import { defineCustomElements } from '@revolist/revogrid/loader';
import { render } from '@solidjs/web';
import { createEffect, createSignal, For, onCleanup } from 'solid-js';
import type { Cell, ColumnId, RowKey } from '../../../../src/model/project.ts';
import { applyTableCommand, parseClipboardRange, type TableCommand } from '../../../../src/model/table.ts';
import { commitTableCommand, getTableRevision, seedTableGraph } from '../../../../src/model/table-graph.ts';
import { createSampleDraft } from '../../../../src/services/fixture.ts';

await defineCustomElements();

const makeId = () => crypto.randomUUID();
const sample = createSampleDraft();
const notes = 'notes' as ColumnId;
const compactTable = applyTableCommand(sample.project.tables[0], {
  kind: 'add-column', id: notes, label: 'Notes', type: 'text',
});
const table = {
  ...compactTable,
  rows: [...compactTable.rows, ...Array.from({ length: 28 }, (_, i) => {
    const key = String(i + 3).padStart(3, '0') as RowKey;
    return { key, cells: { 'source-id': key, quota: (i + 3) * 10, notes: null } };
  })],
};
const initial = seedTableGraph({ ...sample, project: { ...sample.project, tables: [table] } }, makeId);

function encodeClipboardCell(cell: Cell | undefined): string {
  if (cell == null) return '';
  if (typeof cell !== 'string') return String(cell);
  return cell === '' || /[\t\r\n"]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

function App() {
  const [draft, setDraft] = createSignal(initial);
  const [selection, setSelection] = createSignal<string>();
  const [message, setMessage] = createSignal('Select a cell to begin.');
  const revision = () => getTableRevision(draft(), table.id, selection())!;
  const path = () => {
    const revisions = [];
    let step = getTableRevision(draft(), table.id);
    while (step) {
      revisions.unshift(step);
      step = step.parent ? getTableRevision(draft(), table.id, step.parent) : undefined;
    }
    return revisions;
  };
  const grid = document.createElement('revo-grid');
  let beforeGrid!: HTMLButtonElement;
  let afterGrid!: HTMLButtonElement;

  function commit(command: TableCommand, notice: string) {
    const input = draft();
    const next = commitTableCommand(input, table.id, revision().id, command, makeId);
    if (next !== input) {
      setDraft(next);
      setSelection(undefined);
    }
    setMessage(next === input ? 'No values changed.' : notice);
  }

  async function selectRevision(id: string) {
    await grid.clearFocus();
    setSelection(id);
    setMessage('Revision selected.');
  }

  function mount(host: HTMLDivElement) {
    grid.style.height = '220px';
    grid.range = true;
    grid.useClipboard = true;
    grid.rowHeaders = { prop: '__row_number__', cellProperties: () => ({ role: 'rowheader' }) };
    grid.setAttribute('aria-label', 'Materialized table');
    grid.columns = table.columns.map(column => ({ prop: column.id, name: column.label, size: 140 }));

    async function paste(event: CustomEvent<{ dataText: string; event: ClipboardEvent }>) {
      // Intercept the raw matrix before RevoGrid can trim it to the grid bounds or write any cells.
      event.preventDefault();
      event.detail.event.preventDefault();
      const input = draft();
      const selected = revision();
      try {
        const focused = await grid.getFocused();
        if (!focused || draft() !== input || revision() !== selected) {
          throw new Error('Select a cell on the current revision.');
        }
        const values = parseClipboardRange(event.detail.dataText);
        commit({
          kind: 'range', row: focused.cell.y, column: focused.cell.x, values,
        }, 'Range committed.');
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Paste failed.');
      }
    }

    function edit(event: CustomEvent<{ rowIndex: number; prop: string; val: string }>) {
      event.preventDefault();
      const { rowIndex, prop, val } = event.detail;
      const column = revision().table.columns.findIndex(candidate => candidate.id === prop);
      try {
        commit({ kind: 'range', row: rowIndex, column, values: [[val === '' ? null : val]] }, 'Cell committed.');
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Edit failed.');
      }
    }

    function copy(event: CustomEvent<{ event: DataTransfer; data?: Cell[][] }>) {
      if (!event.detail.data) return;
      event.preventDefault();
      event.detail.event.setData('text/plain', event.detail.data.map(row => row.map(encodeClipboardCell).join('\t')).join('\n'));
    }

    function keyboard(event: CustomEvent<{ original: KeyboardEvent; focus?: { x: number; y: number }; edit?: unknown }>) {
      const { original, focus, edit } = event.detail;
      if (!focus || edit) return;
      if (original.key === 'F2') {
        event.preventDefault();
        original.preventDefault();
        void grid.setCellEdit(focus.y, revision().table.columns[focus.x].id);
      }
      if (original.key === 'Tab') {
        event.preventDefault();
        original.preventDefault();
        const { columns, rows } = revision().table;
        const index = focus.y * columns.length + focus.x + (original.shiftKey ? -1 : 1);
        if (index < 0 || index >= rows.length * columns.length) {
          void grid.clearFocus();
          (index < 0 ? beforeGrid : afterGrid).focus();
          return;
        }
        const target = { x: index % columns.length, y: Math.floor(index / columns.length) };
        void grid.setCellsFocus(target, target);
      }
    }

    grid.addEventListener('beforepaste', event => void paste(event as Parameters<typeof paste>[0]));
    grid.addEventListener('beforeedit', edit as EventListener);
    grid.addEventListener('beforecopyapply', copy as EventListener);
    grid.addEventListener('beforekeydown', keyboard as EventListener);
    grid.addEventListener('beforerangeedit', event => event.preventDefault());
    grid.addEventListener('focus', () => {
      const start = { x: 0, y: 0 };
      void grid.setCellsFocus(start, start);
    });
    host.append(grid);
  }
  createEffect(revision, selected => {
    grid.source = selected.table.rows.map(row => ({ ...row.cells }));
  });
  onCleanup(() => grid.remove());

  return <>
    <h1>RevoGrid spreadsheet probe</h1>
    <nav aria-label="Revision path">
      <For each={path()}>{(step, index) => <button
        aria-current={step.id === revision().id ? 'step' : undefined}
        onClick={() => void selectRevision(step.id)}
      >{index() === 0 ? 'Source' : `Edit ${index()}`}</button>}</For>
    </nav>
    <button ref={beforeGrid} type="button">Before grid</button>
    <div ref={mount} style={{ 'max-width': '620px' }} />
    <button ref={afterGrid} type="button">After grid</button>
    <p role="status">{message()}</p>
    <details>
      <summary>Graph state</summary>
      <pre data-testid="graph-state">{JSON.stringify({
        revision: draft().revision,
        graph: draft().project.tableGraph,
      })}</pre>
    </details>
  </>;
}

render(() => <App />, document.getElementById('app')!);

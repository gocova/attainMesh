import { defineCustomElements } from '@revolist/revogrid/loader';
import type { EditorBase, EditorCtrCallable, HyperFunc, VNode } from '@revolist/revogrid';
import { createEffect, onCleanup } from 'solid-js';
import type { Cell, ColumnId, InputTable, RowKey } from '../model/project.ts';
import { parseClipboardRange, type TableCommand } from '../model/table.ts';
import { operatorDetails } from './operator-catalog.ts';
import { operatorSymbol } from './operator-icons.tsx';

await defineCustomElements();

type Grid = HTMLElementTagNameMap['revo-grid'];

function gridOperatorIcon(h: HyperFunc<VNode>, operation: string) {
  return h('svg', { class: 'operator-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false',
    style: { color: operatorDetails(operation)?.color } }, h('use', { href: operatorSymbol(operation) }));
}
type Props = {
  table: InputTable; revision: string; rows: readonly RowKey[];
  sort?: { column: ColumnId; direction: 'ascending' | 'descending' };
  sortColumn: (column: ColumnId) => void;
  openMenu: (column: ColumnId) => void;
  openFilter: (column: ColumnId) => void;
  openAdd: () => void;
  moveColumn: (column: ColumnId, target: number) => void;
  filters: readonly Extract<TableCommand, { kind: 'filter' }>[];
  sourceEditable: boolean; removeRow: (row: RowKey) => void;
  edit: (command: TableCommand) => InputTable | undefined; report: (message: string) => void;
  before: () => HTMLElement | undefined; after: () => HTMLElement | undefined;
};
function encode(cell: Cell | undefined): string {
  if (cell == null) return '';
  if (typeof cell !== 'string') return String(cell);
  return cell === '' || /[\t\r\n"]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

function cellEditor(multiline: boolean): EditorCtrCallable {
  return (_column, save, close) => {
    let input: HTMLInputElement | HTMLTextAreaElement | undefined;
    let original = '';
    const editor: EditorBase = {
      render(h) {
        original = String(editor.editCell?.val ?? '');
        return h(multiline ? 'textarea' : 'input', {
          class: 'spreadsheet-cell-edit',
          'aria-label': 'Edit cell',
          value: original,
          ref: (element: HTMLInputElement | HTMLTextAreaElement) => { input = element; },
          onKeyDown(event: KeyboardEvent) {
            if (event.isComposing) return;
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              close();
            } else if (event.key === 'Enter' && (!multiline || !event.shiftKey)) {
              event.preventDefault();
              event.stopPropagation();
              const text = input!.value;
              save(text === original.replace(/\r\n?/g, '\n') ? original : text, true);
              close();
            }
          },
        });
      },
      componentDidRender() { input?.focus({ preventScroll: true }); },
      beforeDisconnect() { input?.blur(); },
      appendPendingInput(value) {
        if (!input) return false;
        input.value += value;
        return true;
      },
    };
    return editor;
  };
}

export default function Spreadsheet(props: Props) {
  const grid: Grid = document.createElement('revo-grid');
  let displayedRows: readonly RowKey[] = [];
  let rowKeys = new Map<RowKey, Cell | undefined>();
  grid.range = true; grid.useClipboard = true;
  grid.filter = false; // The project owns filter revisions and the rows projected into the grid.
  grid.editors = { multiline: cellEditor(true), typed: cellEditor(false) };
  grid.rowHeaders = { prop: '__row_number__', size: 90, cellProperties: () => ({ role: 'rowheader' }), cellTemplate: (h, cell) => {
    const row = displayedRows[cell.rowIndex];
    const key = rowKeys.get(row);
    return h('span', {}, [h('span', {}, String(cell.rowIndex + 1)), props.sourceEditable && row ? h('button', {
      'aria-label': `Remove row ${key ?? cell.rowIndex + 1}`, onClick: (event: Event) => { event.stopPropagation(); props.removeRow(row); },
    }, gridOperatorIcon(h, 'table.remove-row')) : null]);
  } };
  grid.setAttribute('aria-label', 'Materialized table');
  let version = 0, previousRevision: string | undefined, previousRows: readonly RowKey[] | undefined, disposed = false;
  let restoreCell: { row: RowKey; column: ColumnId; x: number; y: number } | undefined;
  let editing: { version: number; revision: string; table: InputTable; row: RowKey; column: ColumnId; index: number; model: unknown } | undefined;
  let pendingClear: Promise<void> | undefined;
  let dragged: { column: ColumnId; revision: string } | undefined;
  let panelToggle = false;
  let resetPanelToggle: ReturnType<typeof setTimeout> | undefined;
  // RevoGrid clears selection on mouseup and touchend outside the grid.
  // Keep the range when the release is on a rail button, while allowing DOM focus to move.
  function preservePanelSelection(event: Event) {
    panelToggle = event.target instanceof Element && !!event.target.closest('.panel-rail button');
    clearTimeout(resetPanelToggle);
    if (panelToggle) resetPanelToggle = setTimeout(() => { panelToggle = false; }, 0);
  }
  document.addEventListener('mouseup', preservePanelSelection, true);
  document.addEventListener('touchend', preservePanelSelection, true);
  grid.addEventListener('beforefocuslost', event => { if (panelToggle) event.preventDefault(); });
  function fail(error: unknown) { props.report(error instanceof Error ? error.message : 'Edit failed.'); }
  function commit(rowId: RowKey, columnId: ColumnId, values: (string | null)[][], initialVersion: number) {
    if (disposed || initialVersion !== version) throw new Error('The selected revision changed; try again.');
    const row = props.table.rows.findIndex(item => item.key === rowId);
    const column = props.table.columns.findIndex(item => item.id === columnId);
    if (row < 0 || column < 0) throw new Error('The selected cell is no longer available.');
    if (props.sort && values.length > 1) throw new Error('Turn off sorting before pasting multiple rows.');
    const old = props.table;
    restoreCell = { row: rowId, column: columnId, x: column, y: props.rows.indexOf(rowId) };
    const result = props.edit({ kind: 'range', row, column, values });
    if (!result || result === old) restoreCell = undefined;
    return result;
  }
  async function paste(event: CustomEvent<{ dataText: string; event: ClipboardEvent }>) {
    event.preventDefault(); event.detail.event.preventDefault();
    if (props.table.grain === 'group') { props.report('Grouped views are read-only.'); return; }
    const initialVersion = version, tableId = props.table.id, revision = props.revision;
    const rows = props.rows, columns = props.table.columns.map(column => column.id);
    try {
      const focused = await grid.getFocused();
      if (!focused || disposed || initialVersion !== version || tableId !== props.table.id || revision !== props.revision || rows !== props.rows) {
        throw new Error('Select a cell on the current revision.');
      }
      const row = rows[focused.cell.y], column = columns[focused.cell.x];
      if (!row || !column) throw new Error('Select a cell on the current revision.');
      commit(row, column, parseClipboardRange(event.detail.dataText), initialVersion);
    } catch (error) { fail(error); }
  }
  function clearRejected() {
    const pending = grid.clearFocus();
    pendingClear = pending;
    void pending.finally(() => { if (pendingClear === pending) pendingClear = undefined; });
  }
  function start(event: CustomEvent<{ rowIndex: number; prop: string; model: unknown }>) {
    if (props.table.grain === 'group') { event.preventDefault(); props.report('Grouped views are read-only.'); return; }
    if (props.table.columns.find(column => column.id === event.detail.prop)?.calculation) { event.preventDefault(); props.report('Calculated columns are read-only.'); return; }
    if (pendingClear) {
      event.preventDefault();
      const pending = pendingClear, expectedVersion = version, rowIndex = event.detail.rowIndex, prop = event.detail.prop;
      void pending.then(async () => {
        if (disposed || version !== expectedVersion) return;
        const column = props.table.columns.findIndex(item => item.id === prop);
        if (column < 0 || !props.rows[rowIndex]) return;
        const target = { x: column, y: rowIndex };
        await grid.setCellsFocus(target, target);
        if (!disposed && version === expectedVersion) await grid.setCellEdit(rowIndex, prop);
      });
      return;
    }
    const row = props.rows[event.detail.rowIndex], column = props.table.columns.find(item => item.id === event.detail.prop)?.id;
    editing = row && column ? { version, revision: props.revision, table: props.table, row, column, index: event.detail.rowIndex, model: event.detail.model } : undefined;
  }
  function edit(event: CustomEvent<{ rowIndex: number; prop: string; val: string; model: unknown }>) {
    event.preventDefault();
    const context = editing;
    if (!context || context.version !== version || context.revision !== props.revision || context.table !== props.table ||
        context.column !== event.detail.prop || context.index !== event.detail.rowIndex || context.model !== event.detail.model) return;
    editing = undefined;
    try {
      const current = context.table.rows.find(row => row.key === context.row)?.cells[context.column];
      const value = event.detail.val === '' && current !== '' ? null : event.detail.val;
      const result = value === null && current == null
        ? context.table : commit(context.row, context.column, [[value]], context.version);
      if (!result) clearRejected();
      else if (result === context.table) {
        const point = { x: props.table.columns.findIndex(column => column.id === context.column), y: context.index };
        void grid.setCellsFocus(point, point);
      }
    } catch (error) {
      fail(error);
      if (context.version === version && context.revision === props.revision && context.table === props.table) clearRejected();
    }
  }
  function copy(event: CustomEvent<{ event: DataTransfer; data?: Cell[][] }>) {
    if (!event.detail.data) return;
    const lines = event.detail.data.map(row => row.map(encode).join('\t'));
    // A final empty one-cell record needs a line ending to distinguish it from no record.
    const text = lines.join('\n') + (lines.at(-1) === '' ? '\n' : '');
    event.preventDefault();
    event.detail.event.setData('text/plain', text);
  }
  function keyboard(event: CustomEvent<{ original: KeyboardEvent; focus?: { x: number; y: number }; edit?: unknown }>) {
    const { original, focus, edit } = event.detail;
    if (!focus || edit) return;
    if (original.key === 'Delete' || original.key === 'Backspace') {
      event.preventDefault(); original.preventDefault();
    } else if (original.key === 'F2') {
      event.preventDefault(); original.preventDefault();
      const column = props.table.columns[focus.x];
      if (props.table.grain === 'group') props.report('Grouped views are read-only.');
      else if (column?.calculation) props.report('Calculated columns are read-only.');
      else if (column) void grid.setCellEdit(focus.y, column.id);
    } else if (original.key === 'Tab') {
      event.preventDefault(); original.preventDefault();
      const count = props.table.columns.length, index = focus.y * count + focus.x + (original.shiftKey ? -1 : 1);
      if (index < 0 || index >= props.rows.length * count) {
        void grid.clearFocus(); (index < 0 ? props.before() : props.after())?.focus(); return;
      }
      const target = { x: index % count, y: Math.floor(index / count) }; void grid.setCellsFocus(target, target); void grid.scrollToRow(target.y); void grid.scrollToColumnIndex(target.x);
    }
  }
  grid.addEventListener('beforepaste', event => void paste(event as Parameters<typeof paste>[0]));
  grid.addEventListener('beforeeditstart', start as EventListener);
  grid.addEventListener('beforeedit', edit as EventListener);
  grid.addEventListener('beforecopyapply', copy as EventListener);
  grid.addEventListener('beforekeydown', keyboard as EventListener);
  for (const event of ['beforerangeedit', 'beforecut', 'clearregion', 'beforeautofill']) grid.addEventListener(event, e => e.preventDefault());
  grid.addEventListener('focus', () => { if (!props.rows.length || !props.table.columns.length) return; const start = { x: 0, y: 0 }; void grid.setCellsFocus(start, start); void grid.scrollToRow(0); void grid.scrollToColumnIndex(0); });
  createEffect(() => ({ table: props.table, revision: props.revision, rows: props.rows, sort: props.sort, filters: props.filters }), state => {
    const changed = previousRevision !== undefined && (state.revision !== previousRevision || state.rows !== previousRows);
    const target = changed ? restoreCell : undefined;
    if (changed) {
      version++;
      editing = undefined;
      restoreCell = undefined;
      if (!target) void grid.clearFocus();
    }
    previousRevision = state.revision;
    previousRows = state.rows;
    grid.columns = state.table.columns.map((column, index) => {
      const conditions = state.filters.filter(filter => filter.column === column.id)
        .map(filter => `${filter.operator}${filter.value === undefined ? '' : ` ${JSON.stringify(filter.value)}`}`);
      const description = conditions.length ? conditions.map(condition => `Filter ${condition}`).join('; ') : undefined;
      return {
        prop: column.id, name: column.label, size: index === state.table.columns.length - 1 ? 250 : 150, readonly: state.table.grain === 'group' || !!column.calculation, editor: column.type === 'text' ? 'multiline' : 'typed',
        columnProperties: () => ({ 'aria-sort': state.sort?.column === column.id ? state.sort.direction : 'none' }),
        columnTemplate: h => h('span', { class: 'grid-column-header', onDragOver: (event: DragEvent) => { if (dragged) { event.preventDefault(); (event.currentTarget as HTMLElement).classList.add('drop-target'); } }, onDragLeave: (event: DragEvent) => (event.currentTarget as HTMLElement).classList.remove('drop-target'), onDrop: (event: DragEvent) => { event.preventDefault(); (event.currentTarget as HTMLElement).classList.remove('drop-target'); if (dragged?.revision === props.revision) props.moveColumn(dragged.column, index); else if (dragged) props.report('The selected revision changed; try again.'); dragged = undefined; } }, [
          h('span', { draggable: true, class: 'column-drag', 'aria-label': `Drag ${column.label}`, onDragStart: (event: DragEvent) => { dragged = { column: column.id, revision: props.revision }; event.dataTransfer?.setData('text/plain', column.id); }, onDragEnd: () => { dragged = undefined; grid.querySelectorAll('.drop-target').forEach(element => element.classList.remove('drop-target')); } }, '⠿'),
          h('button', { class: 'column-sort', 'aria-label': `Sort ${column.label}`, 'aria-description': description, onClick: (event: Event) => { event.stopPropagation(); props.sortColumn(column.id); } }, `${column.label} ${state.sort?.column === column.id ? state.sort.direction === 'ascending' ? '↑' : '↓' : '↕'}${conditions.map(condition => ` • ${condition}`).join('')}`),
          h('button', {
            class: 'column-filter', 'aria-label': `Filter ${column.label}`, 'aria-controls': 'inspector',
            title: 'Configure filter in Inspector',
            'aria-description': description, 'data-column-filter': column.id, 'data-filtered': conditions.length ? 'true' : undefined,
            onClick: (event: Event) => {
              event.stopPropagation();
              props.openFilter(column.id);
            },
          }, gridOperatorIcon(h, 'table.filter')),
          h('button', { 'aria-label': `Actions ${column.label}`, 'data-column-actions': column.id, onClick: (event: Event) => { event.stopPropagation(); props.openMenu(column.id); } }, '⋮'),
          index === state.table.columns.length - 1 ? h('button', { class: 'add-column', 'aria-label': 'Add column', onClick: (event: Event) => { event.stopPropagation(); props.openAdd(); } }, [
            gridOperatorIcon(h, 'table.add-column'), h('span', {}, 'Add column'),
          ]) : null,
        ]),
      };
    });
    const byId = new Map(state.table.rows.map(row => [row.key, row]));
    displayedRows = state.rows;
    const keyColumn = state.table.keyColumn;
    rowKeys = keyColumn === undefined ? new Map() : new Map(state.table.rows.map(row => [row.key, row.cells[keyColumn]]));
    grid.source = state.rows.map(id => ({ ...byId.get(id)?.cells }));
    if (target) {
      const y = state.rows.indexOf(target.row), x = state.table.columns.findIndex(column => column.id === target.column);
      if (x < 0 || y < 0) void grid.clearFocus();
      else {
        void grid.setCellsFocus({ x, y }, { x, y });
        if (x !== target.x || y !== target.y) void grid.scrollToCoordinate({ x, y });
      }
    }
  });
  onCleanup(() => {
    disposed = true;
    version++;
    document.removeEventListener('mouseup', preservePanelSelection, true);
    document.removeEventListener('touchend', preservePanelSelection, true);
    clearTimeout(resetPanelToggle);
    grid.remove();
  });
  return <div class="spreadsheet-grid" ref={host => host.append(grid)} />;
}

import { defineCustomElements } from '@revolist/revogrid/loader';
import type { EditorBase, EditorCtrCallable, HyperFunc, VNode } from '@revolist/revogrid';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal, onCleanup, Show } from 'solid-js';
import type { Cell, ColumnId, InputTable, RowKey } from '../model/project.ts';
import { changedTableRows, findRowPositions, tableRowAt } from '../model/sparse-rows.ts';
import { isCalculatedColumn, parseClipboardRange, cellEditAddress, sameColumn, visibleCell, visibleColumns, type CellEdit, type TableCommand } from '../model/table.ts';
import { operatorDetails } from './operator-catalog.ts';
import { OperatorIcon, operatorSymbol } from './operator-icons.tsx';

import type { CellBatchControls } from './table.tsx';

await defineCustomElements();

type Grid = HTMLElementTagNameMap['revo-grid'];
const previewRowVersion = Symbol('preview row version');

function gridOperatorIcon(h: HyperFunc<VNode>, operation: string) {
  return h('svg', { class: 'operator-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false',
    style: { color: operatorDetails(operation)?.color } }, h('use', { href: operatorSymbol(operation) }));
}
type Props = {
  authoredTable?: InputTable;
  table: InputTable; revision: string; rows: readonly RowKey[];
  inTableOrder?: boolean;
  fixedColumns?: boolean;
  readOnly?: boolean;
  viewHidden?: boolean;
  rowOffset?: number;
  sort?: { column: ColumnId; direction: 'ascending' | 'descending' };
  sortColumn?: (column: ColumnId) => void;
  openMenu?: (column: ColumnId) => void;
  openFilter?: (column: ColumnId) => void;
  moveColumn?: (column: ColumnId, target: number) => void;
  filters: readonly Extract<TableCommand, { kind: 'filter' }>[];
  sourceEditable: boolean;
  selectPreviewRow?: (revision: string, row: RowKey | undefined) => void;
  batch?: Pick<CellBatchControls, 'current' | 'stage' | 'diagnostics'>;
  tableActions: JSX.Element;
  edit?: (command: TableCommand) => InputTable | undefined; report?: (message: string) => void;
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
  const preview = () => !!(props.fixedColumns && props.readOnly);
  const [renderedTable, setRenderedTable] = createSignal<InputTable>();
  const viewHidden = () => props.viewHidden || (preview() && renderedTable() !== props.table);
  const editInput = () => props.authoredTable ?? props.table;
  const columns = createMemo(() => visibleColumns(editInput()));
  const [selectedRows, setSelectedRows] = createSignal<ReadonlySet<RowKey>>(new Set());
  const [selectMultiple, setSelectMultiple] = createSignal(false);
  const staged = createMemo(() => {
    const rows = new Map<RowKey, Map<ColumnId, string | null>>();
    for (const edit of props.batch?.current?.edits ?? []) {
      const cells = rows.get(edit.rowId) ?? new Map<ColumnId, string | null>();
      cells.set(edit.columnId, edit.value);
      rows.set(edit.rowId, cells);
    }
    return rows;
  });
  const invalid = createMemo(() => new Set((props.batch?.diagnostics ?? []).map(cellEditAddress)));
  let displayedRows: readonly RowKey[] = [];
  let anchor: RowKey | undefined;
  function clearRowSelection() {
    if (selectedRows().size) {
      setSelectedRows(new Set<RowKey>());
      props.selectPreviewRow?.(props.revision, undefined);
    }
    setSelectMultiple(false);
    anchor = undefined;
  }
  function selectRow(row: RowKey, event: MouseEvent) {
    event.stopPropagation();
    (event.currentTarget as HTMLButtonElement).focus({ preventScroll: true });
    void grid.clearFocus();
    const toggle = event.ctrlKey || event.metaKey || selectMultiple();
    const start = anchor === undefined ? -1 : displayedRows.indexOf(anchor);
    let next: Set<RowKey>;
    if (event.shiftKey && start >= 0) {
      const end = displayedRows.indexOf(row);
      const range = displayedRows.slice(Math.min(start, end), Math.max(start, end) + 1);
      next = new Set(toggle ? [...selectedRows(), ...range] : range);
    } else {
      next = new Set(toggle ? selectedRows() : []);
      if (next.has(row)) next.delete(row);
      else next.add(row);
      anchor = row;
    }
    setSelectedRows(next);
    props.selectPreviewRow?.(props.revision, next.has(row) ? row : next.values().next().value);
  }
  function deleteRows() {
    if (!props.sourceEditable || previousRevision !== props.revision) return;
    const rowIds = [...selectedRows()];
    if (!rowIds.length) return;
    const command: TableCommand = rowIds.length === 1
      ? { kind: 'remove-row', rowId: rowIds[0] }
      : { kind: 'remove-row', rowIds };
    try { if (props.edit?.(command)) clearRowSelection(); }
    catch (error) { fail(error); }
  }
  grid.range = true; grid.useClipboard = true;
  grid.filter = false; // The project owns filter revisions and the rows projected into the grid.
  grid.editors = { multiline: cellEditor(true), typed: cellEditor(false) };
  const rowHeaders: Exclude<Grid['rowHeaders'], boolean> = { prop: '__row_number__', size: 56, cellProperties: () => ({ role: 'rowheader' }), cellTemplate: (h, cell) => {
    const row = displayedRows[cell.rowIndex];
    const number = String((props.rowOffset ?? 0) + cell.rowIndex + 1);
    if (!props.sourceEditable || row === undefined) return h('span', {}, number);
    return h('button', {
      class: 'grid-row-selector',
      'aria-label': `Row ${number}`,
      'aria-pressed': String(selectedRows().has(row)),
      onClick: (event: MouseEvent) => selectRow(row, event),
      onKeyDown: (event: KeyboardEvent) => {
        if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) deleteRows();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          clearRowSelection();
        }
      },
    }, number);
  } };
  grid.rowHeaders = rowHeaders;
  createEffect(selectedRows, rows => {
    grid.rowHeaders = { ...rowHeaders };
    grid.additionalData = rows;
  });
  grid.addEventListener('beforecellfocus', clearRowSelection);
  grid.addEventListener('pointerdown', event => {
    if (event.target instanceof Element && event.target.closest('.rgCell') && !event.target.closest('revogr-row-headers')) clearRowSelection();
  });
  grid.setAttribute('aria-label', props.fixedColumns ? props.table.label : 'Materialized table');
  if (props.readOnly) grid.setAttribute('aria-readonly', 'true');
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
  function fail(error: unknown) { props.report?.(error instanceof Error ? error.message : 'Edit failed.'); }
  function commit(rowId: RowKey, columnId: ColumnId, values: (string | null)[][], initialVersion: number) {
    if (disposed || initialVersion !== version) throw new Error('The selected revision changed; try again.');
    const displayedColumns = columns();
    const column = displayedColumns.findIndex(item => item.id === columnId);
    if (column < 0) throw new Error('The selected cell is no longer available.');
    if (props.batch?.current) {
      const start = props.rows.indexOf(rowId), width = values[0]?.length;
      if (!width || values.some(line => line.length !== width)) throw new Error('Enter a rectangular range.');
      if (start < 0 || start + values.length > props.rows.length || column + width > displayedColumns.length) throw new Error('The range extends beyond the table.');
      const targets = displayedColumns.slice(column, column + width);
      if (targets.some(target => isCalculatedColumn(target))) throw new Error('Calculated columns are read-only.');
      if (targets.some(target => target.worldVarying)) throw new Error('Generated columns are read-only.');
      const edits: CellEdit[] = values.flatMap((line, y) => line.map((value, x) => ({
        rowId: props.rows[start + y], columnId: targets[x].id, value,
      })));
      restoreCell = { row: rowId, column: columnId, x: column, y: start };
      props.batch.stage(edits);
      return editInput();
    }
    const old = editInput();
    const row = findRowPositions(old, new Set([rowId])).get(rowId);
    if (row === undefined) throw new Error('The selected cell is no longer available.');
    if (props.sort && values.length > 1) throw new Error('Turn off sorting before pasting multiple rows.');
    restoreCell = { row: rowId, column: columnId, x: column, y: props.rows.indexOf(rowId) };
    const result = props.edit?.({
      kind: 'range', row, column, values,
      ...(displayedColumns.length !== props.table.columns.length && { visibleOnly: true }),
    });
    if (!result || result === old) restoreCell = undefined;
    return result;
  }
  async function paste(event: CustomEvent<{ dataText: string; event: ClipboardEvent }>) {
    event.preventDefault(); event.detail.event.preventDefault();
    if (props.readOnly) return;
    if (props.table.grain === 'group') { props.report?.('Grouped views are read-only.'); return; }
    const initialVersion = version, tableId = props.table.id, revision = props.revision;
    const rows = props.rows, columnIds = columns().map(column => column.id);
    try {
      const focused = await grid.getFocused();
      if (!focused || disposed || initialVersion !== version || tableId !== props.table.id || revision !== props.revision || rows !== props.rows) {
        throw new Error('Select a cell on the current revision.');
      }
      const row = rows[focused.cell.y], column = columnIds[focused.cell.x];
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
    if (props.readOnly) { event.preventDefault(); return; }
    if (props.table.grain === 'group') { event.preventDefault(); props.report?.('Grouped views are read-only.'); return; }
    const column = columns().find(item => item.id === event.detail.prop);
    if (column && (isCalculatedColumn(column) || column.worldVarying)) {
      event.preventDefault();
      props.report?.(isCalculatedColumn(column) ? 'Calculated columns are read-only.' : 'Generated columns are read-only.');
      return;
    }
    if (pendingClear) {
      event.preventDefault();
      const pending = pendingClear, expectedVersion = version, rowIndex = event.detail.rowIndex, prop = event.detail.prop;
      void pending.then(async () => {
        if (disposed || version !== expectedVersion) return;
        const column = columns().findIndex(item => item.id === prop);
        if (column < 0 || !props.rows[rowIndex]) return;
        const target = { x: column, y: rowIndex };
        await grid.setCellsFocus(target, target);
        if (!disposed && version === expectedVersion) await grid.setCellEdit(rowIndex, prop);
      });
      return;
    }
    const row = props.rows[event.detail.rowIndex];
    editing = row && column ? { version, revision: props.revision, table: editInput(), row, column: column.id, index: event.detail.rowIndex, model: event.detail.model } : undefined;
  }
  function edit(event: CustomEvent<{ rowIndex: number; prop: string; val: string; model: unknown }>) {
    event.preventDefault();
    const context = editing;
    if (!context || context.version !== version || context.revision !== props.revision || context.table !== editInput() ||
        context.column !== event.detail.prop || context.index !== event.detail.rowIndex || context.model !== event.detail.model) return;
    editing = undefined;
    try {
      const pending = staged().get(context.row);
      const position = props.inTableOrder ? context.index : findRowPositions(context.table, new Set([context.row])).get(context.row);
      const row = position === undefined ? undefined : tableRowAt(context.table, position);
      const current = pending?.has(context.column)
        ? pending.get(context.column) : row && visibleCell(row, context.column);
      const value = event.detail.val === '' && current !== '' ? null : event.detail.val;
      const result = value === null && current == null
        ? context.table : commit(context.row, context.column, [[value]], context.version);
      if (!result) clearRejected();
      else if (result === context.table) {
        const point = { x: columns().findIndex(column => column.id === context.column), y: context.index };
        void grid.setCellsFocus(point, point);
      }
    } catch (error) {
      fail(error);
      if (context.version === version && context.revision === props.revision && context.table === editInput()) clearRejected();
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
      const column = columns()[focus.x];
      if (props.readOnly) return;
      if (props.table.grain === 'group') props.report?.('Grouped views are read-only.');
      else if (column && isCalculatedColumn(column)) props.report?.('Calculated columns are read-only.');
      else if (column?.worldVarying) props.report?.('Generated columns are read-only.');
      else if (column) void grid.setCellEdit(focus.y, column.id);
    } else if (original.key === 'Tab') {
      event.preventDefault(); original.preventDefault();
      const count = columns().length, index = focus.y * count + focus.x + (original.shiftKey ? -1 : 1);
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
  grid.addEventListener('focus', () => { if (!props.rows.length || !columns().length) return; const start = { x: 0, y: 0 }; void grid.setCellsFocus(start, start); void grid.scrollToRow(0); void grid.scrollToColumnIndex(0); });
  grid.addEventListener('afterrender', () => {
    if (!preview() || renderedTable() === props.table) return;
    const cells = grid.querySelectorAll('.rgCol [data-rgcol][data-rgrow]');
    if ((cells.length || !props.rows.length || !columns().length) &&
        Array.from(cells).every(cell => cell.getAttribute('data-preview-version') === String(version))) {
      setRenderedTable(props.table);
    }
  });
  let batchActive = false;
  let fixedHeaders: ReturnType<typeof visibleColumns> | undefined;
  let previousTable: InputTable | undefined;
  let previousStaged: ReturnType<typeof staged> | undefined;
  let models: Record<string | symbol, Cell | undefined>[];
  function gridRow(row: InputTable['rows'][number] | undefined, draft: ReadonlyMap<ColumnId, string | null> | undefined, isPreview: boolean) {
    const cells: Record<string | symbol, Cell | undefined> = { ...row?.cells };
    for (const column of row?.generatedCells ?? []) cells[column] = null;
    for (const [column, value] of draft ?? []) cells[column] = value;
    if (isPreview) cells[previewRowVersion] = version;
    return cells;
  }
  function refreshSource(model: Record<string | symbol, Cell | undefined>, row: InputTable['rows'][number] | undefined,
    draft: ReadonlyMap<ColumnId, string | null> | undefined) {
    const cells = gridRow(row, draft, false);
    for (const key of Object.keys(model)) if (!Object.hasOwn(cells, key)) delete model[key];
    Object.assign(model, cells);
  }
  createEffect(() => ({ table: props.table, columns: columns(), revision: props.revision, rows: props.rows, sort: props.sort, filters: props.filters,
    active: !!props.batch?.current, staged: staged(), invalid: invalid() }), state => {
    const changed = previousRevision !== undefined && (state.revision !== previousRevision || state.rows !== previousRows || batchActive !== state.active);
    const target = changed || state.active ? restoreCell : undefined;
    batchActive = state.active;
    restoreCell = undefined;
    if (changed) {
      if (state.revision !== previousRevision) clearRowSelection();
      version++;
      editing = undefined;
      restoreCell = undefined;
      if (!target) void grid.clearFocus();
    }
    const sameOrder = state.rows === previousRows;
    previousRevision = state.revision;
    previousRows = state.rows;
    const isPreview = preview();
    if (isPreview && grid.getAttribute('aria-label') !== state.table.label) grid.setAttribute('aria-label', state.table.label);
    if (!isPreview || !fixedHeaders || fixedHeaders.length !== state.columns.length ||
        !fixedHeaders.every((column, index) => sameColumn(column, state.columns[index]))) grid.columns = state.columns.map((column, index) => {
      const conditions = state.filters.filter(filter => filter.column === column.id)
        .map(filter => `${filter.operator}${filter.value === undefined ? '' : ` ${JSON.stringify(filter.value)}`}`);
      const description = conditions.length ? conditions.map(condition => `Filter ${condition}`).join('; ') : undefined;
      return {
        prop: column.id, name: column.label, size: index === state.columns.length - 1 ? 250 : 150, readonly: props.readOnly || state.table.grain === 'group' || isCalculatedColumn(column) || !!column.worldVarying, editor: column.type === 'text' ? 'multiline' : 'typed',
        columnProperties: () => ({ 'aria-sort': state.sort?.column === column.id ? state.sort.direction : 'none' }),
        cellProperties: isPreview ? ({ model }) => ({ 'data-preview-version': Reflect.get(model, previewRowVersion) }) : ({ rowIndex }) => {
          const row = state.rows[rowIndex];
          const invalid = state.invalid.has(JSON.stringify([row, column.id]));
          return { 'aria-invalid': invalid ? 'true' : undefined, class: {
            'grid-row-selected': !state.active && selectedRows().has(row),
            'grid-cell-staged': !!state.staged.get(row)?.has(column.id),
            'grid-cell-invalid': invalid,
          } };
        },
        columnTemplate: h => props.fixedColumns ? h('span', {}, column.label) : h('span', { class: 'grid-column-header', onDragOver: (event: DragEvent) => { if (dragged) { event.preventDefault(); (event.currentTarget as HTMLElement).classList.add('drop-target'); } }, onDragLeave: (event: DragEvent) => (event.currentTarget as HTMLElement).classList.remove('drop-target'), onDrop: (event: DragEvent) => { event.preventDefault(); (event.currentTarget as HTMLElement).classList.remove('drop-target'); if (!state.active && dragged?.revision === props.revision) props.moveColumn?.(dragged.column, index); else if (dragged) props.report?.('The selected revision changed; try again.'); dragged = undefined; } }, [
          h('span', { draggable: !state.active, class: 'column-drag', 'aria-label': `Drag ${column.label}`, onDragStart: (event: DragEvent) => { dragged = { column: column.id, revision: props.revision }; event.dataTransfer?.setData('text/plain', column.id); }, onDragEnd: () => { dragged = undefined; grid.querySelectorAll('.drop-target').forEach(element => element.classList.remove('drop-target')); } }, '⠿'),
          column.worldVarying ? h('span', { title: 'Generated values vary by world' }, column.label)
            : h('button', { class: 'column-sort', 'aria-label': `Sort ${column.label}`, 'aria-description': description, onClick: (event: Event) => { event.stopPropagation(); props.sortColumn?.(column.id); } }, `${column.label} ${state.sort?.column === column.id ? state.sort.direction === 'ascending' ? '↑' : '↓' : '↕'}${conditions.map(condition => ` • ${condition}`).join('')}`),
          column.worldVarying ? null : h('button', {
            class: 'column-filter', disabled: state.active, 'aria-label': `Filter ${column.label}`, 'aria-controls': 'inspector',
            title: 'Configure filter in Inspector',
            'aria-description': description, 'data-column-filter': column.id, 'data-filtered': conditions.length ? 'true' : undefined,
            onClick: (event: Event) => {
              event.stopPropagation();
              props.openFilter?.(column.id);
            },
          }, gridOperatorIcon(h, 'table.filter')),
          h('button', { disabled: state.active, 'aria-label': `Actions ${column.label}`, 'data-column-actions': column.id, onClick: (event: Event) => { event.stopPropagation(); props.openMenu?.(column.id); } }, '⋮'),
        ]),
      };
    });
    fixedHeaders = isPreview ? state.columns : undefined;
    const patch = previousTable && changedTableRows(previousTable, state.table);
    displayedRows = state.rows;
    if (!isPreview && models && sameOrder && (previousTable === state.table || (patch && props.inTableOrder))) {
      const affected = new Set([...previousStaged?.keys() ?? [], ...state.staged.keys()]);
      if (patch) for (const row of patch.values()) affected.add(row.key);
      const positions = findRowPositions(state.table, affected);
      if (props.inTableOrder) {
        for (const [id, position] of positions) refreshSource(models[position], tableRowAt(state.table, position), state.staged.get(id));
      } else {
        // The order may be sorted locally. Resolve only the edited rows in that order.
        for (let i = 0; i < state.rows.length && affected.size; i++) {
          const id = state.rows[i];
          if (!affected.delete(id)) continue;
          const position = positions.get(id);
          if (position !== undefined) refreshSource(models[i], tableRowAt(state.table, position), state.staged.get(id));
        }
      }
      // RevoGrid keeps the source objects when it copies the source array.
      // Refresh the viewport so content and staged/invalid cell properties are read together.
      void grid.refresh('rgRow');
    } else {
      const byId = props.inTableOrder ? undefined : new Map(state.table.rows.map(row => [row.key, row]));
      const rows = props.inTableOrder ? state.table.rows : undefined;
      models = state.rows.map((id, index) => gridRow(rows ? rows[index] : byId?.get(id), state.staged.get(id), isPreview));
      grid.source = models;
    }
    previousTable = state.table;
    previousStaged = state.staged;
    if (target) {
      const y = state.rows.indexOf(target.row), x = state.columns.findIndex(column => column.id === target.column);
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
  return <>
    <div class="table-actions" role="group" aria-label="Table actions">
      <Show when={props.sourceEditable}>
        <button type="button" aria-pressed={selectMultiple() ? 'true' : 'false'} disabled={!props.rows.length}
          onClick={() => setSelectMultiple(active => !active)}>Select multiple</button>
        <span role="status" aria-label="Selected rows">{selectedRows().size} selected</span>
        <button type="button" disabled={!selectedRows().size} onClick={deleteRows}>
          <OperatorIcon operation="table.remove-row" />Delete rows
        </button>
      </Show>
      {props.tableActions}
    </div>
    <div class="spreadsheet-grid" aria-hidden={viewHidden() ? 'true' : undefined} inert={viewHidden()}
      style={{ visibility: viewHidden() ? 'hidden' : undefined }} ref={host => host.append(grid)} />
  </>;
}

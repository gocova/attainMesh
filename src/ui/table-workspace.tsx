import TableWorldPreview, { type TablePreviewSettings } from './table-world-preview.tsx';
import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import type { ActiveDrawState } from '../application/active-draw.ts';
import type { ColumnId, Draft, InputTable, NodeId, RowKey, TableId } from '../model/project.ts';
import { visibleColumns, type TableCommand } from '../model/table.ts';
import { getTableRevision, revisionLabels, type TableRevision } from '../model/table-history.ts';
import { operatorDetails } from './operator-catalog.ts';
import { OperatorIcon, WorkspaceIcon } from './operator-icons.tsx';
import TableEditor, { download, type CellBatchControls } from './table.tsx';

export type WorkspaceLayout = 'both' | 'node' | 'table';

type Point = { x: number; y: number };
const revisionSpacing = 220;
const tableSpacing = 130;
const origin: Point = { x: 0, y: 0 };

function scrollDelta(start: number, end: number, viewportStart: number, viewportSize: number) {
  if (start < viewportStart || end - start > viewportSize) return Math.floor(start - viewportStart);
  return Math.max(0, Math.ceil(end - viewportStart - viewportSize));
}

type Props = {
  draft?: Draft;
  preview: TablePreviewSettings;
  activeDraw?: ActiveDrawState;
  retryDraw: () => void;
  batch: CellBatchControls;
  newTable: (trigger: HTMLButtonElement) => void;
  openImport: (trigger: HTMLElement) => void;
  importedTable?: TableId;
  clearImportedTable: () => void;
  selected?: NodeId;
  selectProgram: (id: NodeId) => void;
  pendingOperator?: { id: NodeId; operation: string };
  activeTable?: TableId;
  selectTable: (id: TableId) => void;
  renameTable: (id: TableId, name: string) => void;
  renameNode: (id: NodeId, name: string) => void;
  tableSelection: Readonly<Partial<Record<TableId, string>>>;
  pathTips: Readonly<Partial<Record<TableId, string>>>;
  openGenerateColumn: () => void;
  selectPreviewRow: (revision: string, row: RowKey | undefined) => void;
  openCalculatedColumn: () => void;
  openCalculation: (revision: string) => void;
  selectRevision: (table: TableId, revision: string) => void;
  editTable: (table: TableId, action: TableCommand, revisedOutput?: TableRevision) => InputTable;
  openColumnFilter: (column: ColumnId, finish: (output?: InputTable) => void) => void;
  layout: WorkspaceLayout;
  setLayout: (layout: WorkspaceLayout) => void;
};

export default function TableWorkspace(props: Props) {
  let editGroup: (() => void) | undefined;
  let tableSelector: HTMLSelectElement | undefined;
  let previewTrigger: HTMLButtonElement | undefined;
  const graph = () => props.draft?.project.tableGraph;
  const inputLabels = createMemo(() => { const current = graph(); return current && revisionLabels(current); });
  const tableNodes = createMemo(() => graph()?.nodes ?? []);
  const lineageLayout = createMemo(() => {
    const tables = props.draft?.project.tables ?? [];
    const lanes = new Map(tables.map((table, row) => [table.id, { row, label: table.label, count: 0 }]));
    const placements = new Map<string, { row: number; column: number; label: string }>();
    let columns = 0;
    for (const node of tableNodes()) {
      const lane = lanes.get(node.tableId);
      if (!lane) continue;
      placements.set(node.output, { row: lane.row, column: lane.count, label: lane.label });
      lane.count++;
      columns = Math.max(columns, lane.count);
    }
    return { placements, width: Math.max(420, columns * revisionSpacing + 40), height: tables.length * tableSpacing };
  });
  const programs = createMemo(() => props.draft?.project.programs.flatMap(program => program.nodes) ?? []);
  const selectedProgram = () => programs().find(node => node.id === props.selected);
  const pendingLabel = () => props.pendingOperator && operatorDetails(props.pendingOperator.operation)?.label;
  const head = () => props.activeTable ? graph()?.heads[props.activeTable] : undefined;
  const materialized = createMemo(() => props.draft && props.activeTable
    ? getTableRevision(props.draft, props.activeTable, props.tableSelection[props.activeTable]) ?? getTableRevision(props.draft, props.activeTable)
    : undefined);
  const visibleTable = () => selectedProgram() ? undefined : materialized()?.table;
  const visibleKey = () => {
    const table = visibleTable();
    return table && visibleColumns(table).find(column => column.id === table.keyColumn)?.label;
  };
  const selectedRevision = () => materialized()?.id;
  const selectedTableNode = () => tableNodes().find(node => node.output === selectedRevision());
  const path = createMemo(() => {
    const revisions = new Map(graph()?.revisions.filter(revision => revision.tableId === props.activeTable).map(revision => [revision.id, revision]));
    const tip = props.activeTable ? props.pathTips[props.activeTable] ?? head() : undefined;
    const ancestry = [];
    const seen = new Set<string>();
    let revision = tip ? revisions.get(tip) : undefined;
    while (revision && !seen.has(revision.id)) {
      seen.add(revision.id);
      ancestry.push(revision.id);
      revision = revision.parent ? revisions.get(revision.parent) : undefined;
    }
    return ancestry.reverse();
  });

  const label = (operation: string) => operation === 'source' ? 'Source' : operation === 'edit-cells' ? 'Edit cells'
    : operation === 'resize' || operation === 'join' || operation === 'concat' ? operatorDetails(`table.${operation}`)!.label : `Edit: ${operation}`;
  const [renameTarget, setRenameTarget] = createSignal<{ kind: 'table'; id: TableId } | { kind: 'node'; id: NodeId }>();
  const [name, setName] = createSignal('');
  const [renameError, setRenameError] = createSignal('');
  let renameDialog!: HTMLDialogElement;
  let nameInput!: HTMLInputElement;
  let renameTrigger: HTMLButtonElement | undefined;
  function openRename(event: MouseEvent & { currentTarget: HTMLButtonElement }, target: NonNullable<ReturnType<typeof renameTarget>>, initial: string) {
    renameTrigger = event.currentTarget;
    setRenameTarget(target);
    setName(initial);
    setRenameError('');
    renameDialog.showModal();
    nameInput.select();
  }
  function saveName(event: SubmitEvent) {
    event.preventDefault();
    const target = renameTarget();
    if (!target || !name().trim()) return;
    try {
      if (target.kind === 'table') props.renameTable(target.id, name());
      else props.renameNode(target.id, name());
      renameDialog.close();
    } catch (cause) {
      setRenameError(cause instanceof Error ? cause.message : 'Unable to rename.');
    }
  }
  const columnLabel = (revision: string | undefined, column: ColumnId) => graph()?.revisions.find(item => item.id === revision)?.table.columns.find(item => item.id === column)?.label ?? column;
  const select = (revision: string) => {
    if (props.activeTable) props.selectRevision(props.activeTable, revision);
  };
  const nodeVisible = () => props.layout !== 'table';
  const tableVisible = () => props.layout !== 'node';
  function openTableEditor(open: () => void) {
    if (!tableVisible()) props.setLayout('both');
    if (!props.preview.open) { open(); return; }
    const revision = selectedRevision();
    props.preview.setOpen(false);
    requestAnimationFrame(() => {
      if (!props.preview.open && revision === selectedRevision()) open();
    });
  }
  const [offsets, setOffsets] = createSignal(new Map<string, Point>());
  const [pan, setPan] = createSignal(origin);
  const [dragging, setDragging] = createSignal(false);
  const [split, setSplit] = createSignal(38);
  let stack!: HTMLDivElement;
  function resizeSplit(clientY: number) {
    const bounds = stack.getBoundingClientRect();
    setSplit(Math.max(15, Math.min(85, (clientY - bounds.top) / bounds.height * 100)));
  }
  let viewport!: HTMLDivElement;
  let gesture: {
    pointer: number; target: HTMLElement; node?: string; start: Point; offset: Point; scroll: Point;
  } | undefined;
  let suppressNodeClick = false;

  const programKey = (id: NodeId) => `program:${id}`;
  const revisionKey = (revision: string) => `revision:${revision}`;
  const offset = (key: string) => offsets().get(key) ?? origin;
  const translate = ({ x, y }: Point) => `${x}px ${y}px`;
  function revisionPosition(revision: string) {
    const placement = lineageLayout().placements.get(revision)!;
    const { x, y } = offset(revisionKey(revision));
    return { x: 20 + placement.column * revisionSpacing + x, y: 28 + placement.row * tableSpacing + y };
  }
  function startDrag(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || gesture || !(event.target instanceof Element)) return;
    if (event.clientX >= viewport.getBoundingClientRect().left + viewport.clientWidth ||
        event.clientY >= viewport.getBoundingClientRect().top + viewport.clientHeight) return;
    const button = event.target.closest<HTMLElement>('[data-drag-node]');
    const node = button?.dataset.dragNode;
    suppressNodeClick = false;
    gesture = {
      pointer: event.pointerId, target: button ?? viewport, node,
      start: { x: event.clientX, y: event.clientY }, offset: node ? offset(node) : pan(),
      scroll: { x: viewport.scrollLeft, y: viewport.scrollTop },
    };
    gesture.target.setPointerCapture(event.pointerId);
  }
  function moveDrag(event: PointerEvent) {
    if (!gesture || gesture.pointer !== event.pointerId) return;
    const { start, offset, node, scroll } = gesture;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (!dragging() && Math.hypot(dx, dy) < 5) return;
    setDragging(true);
    const next = { x: offset.x + dx + viewport.scrollLeft - scroll.x, y: offset.y + dy + viewport.scrollTop - scroll.y };
    if (node) {
      suppressNodeClick = true;
      setOffsets(previous => new Map(previous).set(node, next));
    } else setPan(next);
  }
  function endDrag(event: PointerEvent) {
    if (gesture?.pointer !== event.pointerId) return;
    gesture = undefined;
    setDragging(false);
  }
  function clickNode(event: MouseEvent, selectNode: () => void) {
    if (event.detail === 0 || !suppressNodeClick) selectNode();
  }
  function resetCanvas() {
    setOffsets(new Map());
    setPan(origin);
    viewport.scrollTo(0, 0);
  }

  function revealRevision(revision: string) {
    const node = viewport.querySelector(`[data-drag-node="${CSS.escape(revisionKey(revision))}"]`);
    if (!node || gesture || !viewport.clientHeight || !viewport.clientWidth) return;
    const view = viewport.getBoundingClientRect();
    const bounds = node.getBoundingClientRect();
    const x = scrollDelta(bounds.left, bounds.right, view.left, viewport.clientWidth);
    const y = scrollDelta(bounds.top, bounds.bottom, view.top, viewport.clientHeight);
    if (!x && !y) return;

    const previousLeft = viewport.scrollLeft, previousTop = viewport.scrollTop;
    viewport.scrollBy(x, y);
    // Panned or dragged nodes can extend beyond the native scroll range.
    const remainingX = x - (viewport.scrollLeft - previousLeft);
    const remainingY = y - (viewport.scrollTop - previousTop);
    if (remainingX || remainingY) setPan(current => ({ x: current.x - remainingX, y: current.y - remainingY }));
  }
  createEffect(() => nodeVisible() && !selectedProgram() && !props.pendingOperator ? selectedRevision() : undefined, revision => {
    if (!revision) return;
    const frame = requestAnimationFrame(() => revealRevision(revision));
    return () => cancelAnimationFrame(frame);
  });

  createEffect(() => props.importedTable, importedTable => {
    if (!importedTable) return;
    queueMicrotask(() => {
      if (tableSelector?.isConnected && props.activeTable === importedTable) tableSelector.focus();
      props.clearImportedTable();
    });
  });

  return <section class="table-workspace" aria-label="Table workspace">
    <dialog ref={renameDialog} aria-labelledby="rename-title" onClose={() => renameTrigger?.focus()}>
      <form class="name-form" onSubmit={saveName}>
        <h2 id="rename-title">Rename {renameTarget()?.kind}</h2>
        <label>{renameTarget()?.kind === 'table' ? 'Table name' : 'Node name'}
          <input ref={nameInput} autofocus required value={name()} onInput={event => {
            setName(event.currentTarget.value);
            setRenameError('');
          }} />
        </label>
        <Show when={renameError()}><p role="alert">{renameError()}</p></Show>
        <div class="prompt-actions">
          <button type="button" onClick={() => renameDialog.close()}>Cancel</button>
          <button type="submit" disabled={!name().trim()}>Save name</button>
        </div>
      </form>
    </dialog>
    <nav class="workspace-path" aria-label="Current path">
      <span>Workspace</span><span aria-hidden="true">/</span><span>{props.draft?.project.label ?? 'No project'}</span><span aria-hidden="true">/</span>
      <Show when={props.draft?.project.tables.length} fallback={<span>Tables</span>}>
        <label>Table <select ref={tableSelector} aria-label="Active table" value={props.activeTable ?? ''} onChange={event => {
          const requested = event.currentTarget.value as TableId;
          event.currentTarget.value = props.activeTable ?? '';
          props.selectTable(requested);
        }}>
          <For each={props.draft?.project.tables ?? []}>{table => <option value={table.id}>{table.label}</option>}</For>
        </select></label>
      </Show>
      <Show when={selectedProgram()?.label ?? pendingLabel()} fallback={<For each={path()}>{revision => {
        const node = () => tableNodes().find(node => node.output === revision);
        const operation = () => node()?.operation ?? 'unknown';
        return <><span aria-hidden="true">/</span><button aria-current={selectedRevision() === revision ? 'step' : undefined}
          onClick={() => select(revision)}><OperatorIcon operation={`table.${operation()}`} />{node()?.label ?? label(operation())}</button></>;
      }}</For>}>{label => <><span aria-hidden="true">/</span><span aria-current="step" class="operator-label"><OperatorIcon operation={selectedProgram()?.operation ?? props.pendingOperator?.operation ?? ''} />{label()}</span></>}</Show>
    </nav>
    <div ref={stack} style={{ "--node-share": `${split()}fr`, "--table-share": `${100 - split()}fr` }} class={`editor-stack ${props.layout === 'node' ? 'node-max' : props.layout === 'table' ? 'table-max' : ''}`}>
      <section class="workspace-pane node-pane" aria-label="Node editor">
        <header class="workspace-pane-header"><div class="pane-heading"><div class="window-controls">
          <button class="window-control minimize" aria-label={nodeVisible() ? 'Minimize node editor' : 'Restore node editor'} aria-controls="workspace-node-body" aria-expanded={nodeVisible() ? "true" : "false"} onClick={() => props.setLayout(nodeVisible() ? 'table' : 'both')}><span aria-hidden="true">−</span></button>
          <button class="window-control maximize" aria-label={props.layout === 'node' ? 'Restore node editor' : 'Maximize node editor'} disabled={!nodeVisible()} onClick={() => props.setLayout(props.layout === 'node' ? 'both' : 'node')}><svg aria-hidden="true" viewBox="0 0 10 10" class="window-expand-icon"><path d="M1 4V1h3L1 4Zm8 2v3H6l3-3Z" /></svg></button>
        </div><h2>Node editor</h2></div><div class="pane-actions">
          <Show when={nodeVisible() && !props.pendingOperator && !props.batch.current && (selectedProgram() ?? selectedTableNode())}>{node =>
            <button onClick={event => openRename(event, { kind: 'node', id: node().id }, node().label ?? label(node().operation))}>Rename node</button>
          }</Show>
          <Show when={nodeVisible()}><button disabled={!offsets().size && pan() === origin} onClick={resetCanvas}>Reset layout</button></Show>
        </div></header>
        <div id="workspace-node-body" class="node-editor-body" hidden={!nodeVisible()}>
          <Show when={!selectedProgram() && !props.batch.current && selectedTableNode()?.command?.kind === 'calculate-column'}>
            <button onClick={() => { const revision = selectedRevision(); if (revision) props.openCalculation(revision); }}><OperatorIcon operation="table.calculate-column" />Edit selected calculation</button>
          </Show>
          <Show when={!selectedProgram() && !props.batch.current && selectedTableNode()?.command?.kind === 'group-by'}>
            <button onClick={() => openTableEditor(() => editGroup?.())}><OperatorIcon operation="table.group-by" />Edit selected grouping</button>
          </Show>
          <div class={dragging() ? 'node-viewport dragging' : 'node-viewport'} ref={viewport} style={{ 'background-position': translate(pan()) }}
            onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag}
            onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
            <div class="node-canvas" style={{ translate: translate(pan()) }}>
              <div class="program-nodes"><Show when={props.pendingOperator}>{pending =>
                <button class="graph-node" aria-pressed="true" data-drag-node={programKey(pending().id)}
                  style={{ translate: translate(offset(programKey(pending().id))) }}
                  onClick={event => clickNode(event, () => { if (pending().operation !== 'table.edit-cells') props.selectProgram(pending().id); })}>
                  <strong class="operator-label"><OperatorIcon operation={pending().operation} />{pendingLabel()}</strong><small>{pending().operation === 'table.edit-cells' ? 'Edit in table' : 'Configure in Inspector'}</small>
                </button>
              }</Show><For each={programs()}>{node =>
                <button class="graph-node" aria-pressed={props.selected === node.id ? "true" : "false"}
                  data-drag-node={programKey(node.id)} style={{ translate: translate(offset(programKey(node.id))) }}
                  onClick={event => clickNode(event, () => props.selectProgram(node.id))}>
                  <span class="eyebrow operator-label"><OperatorIcon operation={node.operation} />{node.operation}</span><strong>{node.label}</strong><small>{node.ports.map(port => port.label).join(', ')}</small>
                </button>
              }</For></div>
              <Show when={tableNodes().length} fallback={<p class="muted">Create a table or import a CSV to see its lineage.</p>}>
                <div class="lineage-canvas" style={{ width: `${lineageLayout().width}px`, height: `${lineageLayout().height}px` }}>
                  <svg aria-hidden="true" width="100%" height="100%">
                    <For each={tableNodes()}>{node => {
                      const edge = (input: string) => {
                        const from = revisionPosition(input);
                        const to = revisionPosition(node.output);
                        const curve = Math.min(from.y, to.y) - 30;
                        return `M ${from.x + 180} ${from.y + 45} C ${from.x + 190} ${curve}, ${to.x - 10} ${curve}, ${to.x} ${to.y + 45}`;
                      };
                      return <>
                        <Show when={node.input}>{input =>
                          <path d={edge(input())} fill="none" stroke="#126d72" stroke-width="2" />
                        }</Show>
                        <Show when={node.inputB && node.inputB !== node.input && lineageLayout().placements.has(node.inputB) && node.inputB}>{input =>
                          <path d={edge(input())} fill="none" stroke="#126d72" stroke-width="2" stroke-dasharray="4 3" />
                        }</Show>
                      </>;
                    }}</For>
                  </svg>
                  <For each={tableNodes()}>{node => {
                    const placement = () => lineageLayout().placements.get(node.output)!;
                    const parent = () => node.input ? lineageLayout().placements.get(node.input) : undefined;
                    const position = () => revisionPosition(node.output);
                    return <button class="graph-node lineage-node" data-drag-node={revisionKey(node.output)}
                      style={{ left: `${position().x}px`, top: `${position().y}px` }}
                      aria-pressed={!props.pendingOperator && !selectedProgram() && selectedRevision() === node.output ? "true" : "false"}
                      onClick={event => clickNode(event, () => props.selectRevision(node.tableId, node.output))}>
                      <strong class="operator-label"><OperatorIcon operation={`table.${node.operation}`} />{node.label ?? label(node.operation)} revision {placement().column + 1}</strong>
                      <Show when={node.label}><small>{label(node.operation)}</small></Show>
                      <small>{node.input ? `${node.inputB ? 'Table A' : 'Input'}: revision ${parent()!.column + 1}` : 'Table source'}</small>
                      <Show when={node.inputB && inputLabels()?.get(node.inputB)}>{right =>
                        <small>Table B: {right()}</small>
                      }</Show>
                      <small class="lineage-table-name" title={placement().label}>{placement().label}</small>
                      {node.command?.kind === 'calculate-column' && <small>{node.command.label}: {'left' in node.command && node.command.left !== undefined && node.command.right !== undefined && node.command.operation !== undefined ? <>{columnLabel(node.input, node.command.left)} {node.command.operation} {columnLabel(node.input, node.command.right)}</> : 'Formula'}</small>}
                      {node.command?.kind === 'edit-cells' && <small>{node.command.edits.length} cell {node.command.edits.length === 1 ? 'edit' : 'edits'}</small>}
                      {node.command?.kind === 'group-by' && <small>Group by {node.command.keys.map(id => columnLabel(node.input, id)).join(', ')} · {node.command.aggregates.length} aggregation(s)</small>}
                    </button>;
                  }}</For>
                </div>
              </Show>
            </div>
          </div>
        </div>
      </section>
      <div class="editor-divider" role="separator" aria-label="Resize editors" aria-orientation="horizontal" aria-valuemin="15" aria-valuemax="85" aria-valuenow={Math.round(split())} tabindex={props.layout === 'both' ? 0 : -1}
        onPointerDown={event => { if (props.layout !== 'both' || event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); resizeSplit(event.clientY); }}
        onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) resizeSplit(event.clientY); }}
        onKeyDown={event => { if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); setSplit(value => Math.max(15, Math.min(85, value + (event.key === 'ArrowUp' ? -2 : 2)))); } }} />
      <section class="workspace-pane sheet-pane" aria-label="Table editor">
        <header class="workspace-pane-header"><div class="pane-heading"><div class="window-controls">
          <button class="window-control minimize" aria-label={tableVisible() ? 'Minimize table editor' : 'Restore table editor'} aria-controls="workspace-table-body" aria-expanded={tableVisible() ? "true" : "false"} onClick={() => props.setLayout(tableVisible() ? 'node' : 'both')}><span aria-hidden="true">−</span></button>
          <button class="window-control maximize" aria-label={props.layout === 'table' ? 'Restore table editor' : 'Maximize table editor'} disabled={!tableVisible()} onClick={() => props.setLayout(props.layout === 'table' ? 'both' : 'table')}><svg aria-hidden="true" viewBox="0 0 10 10" class="window-expand-icon"><path d="M1 4V1h3L1 4Zm8 2v3H6l3-3Z" /></svg></button>
        </div><h2>{visibleTable()?.label ?? 'Table editor'}</h2>
          <Show when={visibleTable()?.grain === 'group'}><small class="muted">Read-only</small></Show>
          <Show when={visibleKey()}>{key => <small class="table-key muted"><WorkspaceIcon name="key" /><span class="sr-only">Key </span>{key()}</small>}</Show>
        </div><div class="pane-actions">
          <Show when={!props.batch.current && visibleTable()}>{table =>
            <button onClick={event => openRename(event, { kind: 'table', id: table().id }, table().label)}>Rename table</button>
          }</Show>
          <button onClick={event => props.newTable(event.currentTarget)}><WorkspaceIcon name="new-table" />New table</button>
          <button onClick={event => {
            if (!tableVisible()) props.setLayout('both');
            props.openImport(event.currentTarget);
          }}><WorkspaceIcon name="import-csv" />Import CSV</button>
          <Show when={visibleTable() && !props.preview.open}><button ref={previewTrigger} onClick={() => {
            if (!tableVisible()) props.setLayout('both');
            props.preview.setOpen(true);
          }}>Preview world</button></Show>
          <button disabled={!visibleTable() || props.preview.open} onClick={() => {
            const table = visibleTable();
            if (table) download(table);
          }}><WorkspaceIcon name="export-csv" />Export CSV</button>
        </div></header>
        <div id="workspace-table-body" class="table-editor-body" hidden={!tableVisible()}>
          <Show when={selectedProgram()}>
            <p class="unavailable-output" role="status">No materialized table output is available for this program node. Select a table node to edit its output.</p>
          </Show>
          <Show when={!props.preview.open && !selectedProgram() && props.activeDraw?.error}>{error =>
            <div class="prompt-actions"><p role="alert">{error()}</p><button type="button" onClick={props.retryDraw}>Retry draw</button></div>
          }</Show>
          <Show when={tableVisible() && props.preview.open && !selectedProgram() && !props.batch.current && materialized()} fallback={
          <TableEditor selectPreviewRow={props.selectPreviewRow} openGenerateColumn={props.openGenerateColumn} openCalculatedColumn={props.openCalculatedColumn} openCalculation={props.openCalculation} batch={props.batch} registerEditGroup={open => { editGroup = open; }}
            openColumnFilter={props.openColumnFilter} activeTable={selectedProgram() ? undefined : props.activeTable} draft={props.draft}
            displayTable={props.activeDraw?.table}
            revision={materialized()} editTable={props.editTable} outputUnavailable={!!selectedProgram()} />
          }>{revision => <TableWorldPreview draft={props.draft!} revision={revision()} settings={props.preview} returnToTable={() => {
            props.preview.setOpen(false);
            queueMicrotask(() => previewTrigger?.focus());
          }} />}</Show>
        </div>
      </section>
    </div>
  </section>;
}

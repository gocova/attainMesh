import { createMemo, For, Show } from 'solid-js';
import type { ColumnId, Draft, InputTable, NodeId, TableId } from '../model/project.ts';
import type { TableCommand } from '../model/table.ts';
import { getTableRevision } from '../model/table-graph.ts';
import { operatorCatalog } from './operator-catalog.ts';
import TableEditor, { download } from './table.tsx';

export type WorkspaceLayout = 'both' | 'node' | 'table';

type Props = {
  draft?: Draft;
  commit: (draft: Draft) => void;
  selected?: NodeId;
  selectProgram: (id: NodeId) => void;
  createOperator: (operation: string) => void;
  pendingOperator?: { id: NodeId; operation: string };
  activeTable?: TableId;
  selectTable: (id: TableId) => void;
  tableSelection: Readonly<Partial<Record<TableId, string>>>;
  pathTips: Readonly<Partial<Record<TableId, string>>>;
  selectRevision: (table: TableId, revision: string) => void;
  editTable: (table: TableId, action: TableCommand, revisedOutput?: string) => InputTable;
  layout: WorkspaceLayout;
  setLayout: (layout: WorkspaceLayout) => void;
};

export default function TableWorkspace(props: Props) {
  let openImport: ((trigger: HTMLElement) => void) | undefined;
  let editFilter: (() => void) | undefined;
  let editCalculation: (() => void) | undefined;
  let openGroup: (() => void) | undefined;
  let editGroup: (() => void) | undefined;
  let tableSelector: HTMLSelectElement | undefined;
  const graph = () => props.draft?.project.tableGraph;
  const tableNodes = createMemo(() => graph()?.nodes.filter(node => node.tableId === props.activeTable) ?? []);
  const nodeOffsets = createMemo(() => new Map(tableNodes().map((node, index) => [node.output, index])));
  const programs = createMemo(() => props.draft?.project.programs.flatMap(program => program.nodes) ?? []);
  const selectedProgram = () => programs().find(node => node.id === props.selected);
  const pendingLabel = () => operatorCatalog.find(item => item.operation === props.pendingOperator?.operation)?.label;
  const head = () => props.activeTable ? graph()?.heads[props.activeTable] : undefined;
  const materialized = createMemo(() => props.draft && props.activeTable
    ? getTableRevision(props.draft, props.activeTable, props.tableSelection[props.activeTable]) ?? getTableRevision(props.draft, props.activeTable)
    : undefined);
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

  const label = (operation: string) => operation === 'source' ? 'Source' : `Edit: ${operation}`;
  const columnLabel = (revision: string | undefined, column: ColumnId) => graph()?.revisions.find(item => item.id === revision)?.table.columns.find(item => item.id === column)?.label ?? column;
  const select = (revision: string) => {
    if (props.activeTable) props.selectRevision(props.activeTable, revision);
  };
  const nodeVisible = () => props.layout !== 'table';
  const tableVisible = () => props.layout !== 'node';
  const width = () => Math.max(420, tableNodes().length * 220 + 40);

  return <section class="table-workspace" aria-label="Table workspace">
    <nav class="workspace-path" aria-label="Current path">
      <span>Workspace</span><span aria-hidden="true">/</span><span>{props.draft?.project.label ?? 'No project'}</span><span aria-hidden="true">/</span>
      <Show when={props.draft?.project.tables.length} fallback={<span>Tables</span>}>
        <label>Table <select ref={tableSelector} aria-label="Active table" value={props.activeTable ?? ''} onChange={event => props.selectTable(event.currentTarget.value as TableId)}>
          <For each={props.draft?.project.tables ?? []}>{table => <option value={table.id}>{table.label}</option>}</For>
        </select></label>
      </Show>
      <Show when={selectedProgram()?.label ?? pendingLabel()} fallback={<For each={path()}>{revision => {
        const operation = () => tableNodes()[nodeOffsets().get(revision) ?? -1]?.operation ?? 'unknown';
        return <><span aria-hidden="true">/</span><button aria-current={selectedRevision() === revision ? 'step' : undefined}
          onClick={() => select(revision)}>{label(operation())}</button></>;
      }}</For>}>{label => <><span aria-hidden="true">/</span><span aria-current="step">{label()}</span></>}</Show>
    </nav>
    <div class={`editor-stack ${props.layout === 'node' ? 'node-max' : props.layout === 'table' ? 'table-max' : ''}`}>
      <section class="workspace-pane node-pane" aria-label="Node editor">
        <header class="workspace-pane-header"><h2>Node editor</h2><div class="pane-actions">
          <button aria-controls="workspace-node-body" aria-expanded={nodeVisible() ? "true" : "false"} onClick={() => props.setLayout(nodeVisible() ? 'table' : 'both')}>
            {nodeVisible() ? 'Minimize node editor' : 'Restore node editor'}
          </button>
          <Show when={nodeVisible()}>
            <button onClick={() => props.setLayout(props.layout === 'node' ? 'both' : 'node')}>
              {props.layout === 'node' ? 'Restore node editor' : 'Maximize node editor'}
            </button>
          </Show>
        </div></header>
        <div id="workspace-node-body" class="node-editor-body" hidden={!nodeVisible()}>
          <div class="operator-toolbar" role="toolbar" aria-label="Operators">
            <For each={operatorCatalog}>{item =>
              <button aria-label={`Add ${item.label.toLowerCase()}`} title={item.label} disabled={!materialized()}
                onClick={() => props.createOperator(item.operation)}>{item.icon}</button>
            }</For>
          </div>
          <div class="program-nodes"><Show when={props.pendingOperator}>{pending =>
            <button class="graph-node" aria-pressed="true" onClick={() => props.selectProgram(pending().id)}>
              <strong>{pendingLabel()}</strong><small>Configure in Inspector</small>
            </button>
          }</Show><For each={programs()}>{node =>
            <button class="graph-node" aria-pressed={props.selected === node.id ? "true" : "false"} onClick={() => props.selectProgram(node.id)}>
              <span class="eyebrow">{node.operation}</span><strong>{node.label}</strong><small>{node.ports.map(port => port.label).join(', ')}</small>
            </button>
          }</For></div>
          <Show when={!selectedProgram() && selectedTableNode()?.command?.kind === 'filter'}>
            <button onClick={() => { if (!tableVisible()) props.setLayout('both'); editFilter?.(); }}>Edit selected filter</button>
          </Show>
          <Show when={!selectedProgram() && selectedTableNode()?.command?.kind === 'calculate-column'}>
            <button onClick={() => { if (!tableVisible()) props.setLayout('both'); editCalculation?.(); }}>Edit selected calculation</button>
          </Show>
          <Show when={!selectedProgram() && selectedTableNode()?.command?.kind === 'group-by'}>
            <button onClick={() => { if (!tableVisible()) props.setLayout('both'); editGroup?.(); }}>Edit selected grouping</button>
          </Show>
          <Show when={tableNodes().length} fallback={<p class="muted">Import or load a table to see its lineage.</p>}>
            <div class="lineage-scroll"><div class="lineage-canvas" style={{ width: `${width()}px` }}>
              <svg aria-hidden="true" width={width()} height="155" viewBox={`0 0 ${width()} 155`}>
                <For each={tableNodes()}>{(node, index) => {
                  const parent = () => node.input ? nodeOffsets().get(node.input) : undefined;
                  return <Show when={parent() !== undefined}>
                    <path d={`M ${parent()! * 220 + 200} 95 C ${parent()! * 220 + 210} 5, ${index() * 220 + 10} 5, ${index() * 220 + 20} 95`}
                      fill="none" stroke="#126d72" stroke-width="2" />
                  </Show>;
                }}</For>
              </svg>
              <For each={tableNodes()}>{(node, index) => {
                const parent = () => node.input ? nodeOffsets().get(node.input) : undefined;
                return <button class="graph-node lineage-node" style={{ left: `${index() * 220 + 20}px` }}
                  aria-pressed={!props.pendingOperator && !selectedProgram() && selectedRevision() === node.output ? "true" : "false"} onClick={() => select(node.output)}>
                  <strong>{label(node.operation)} revision {index() + 1}</strong>
                  <small>{parent() === undefined ? 'Table source' : `Input: revision ${parent()! + 1}`}</small>
                  {node.command?.kind === 'calculate-column' && <small>{node.command.label}: {columnLabel(node.input, node.command.left)} {node.command.operation} {columnLabel(node.input, node.command.right)}</small>}
                  {node.command?.kind === 'group-by' && <small>Group by {node.command.keys.map(id => columnLabel(node.input, id)).join(', ')} · {node.command.aggregates.length} aggregation(s)</small>}
                </button>;
              }}</For>
            </div></div>
          </Show>
        </div>
      </section>
      <section class="workspace-pane sheet-pane" aria-label="Table editor">
        <header class="workspace-pane-header"><h2>Table editor</h2><div class="pane-actions">
          <span class="tooltip"><button aria-label="Import CSV" aria-describedby="import-tooltip" onClick={event => {
            if (!tableVisible()) props.setLayout('both');
            openImport?.(event.currentTarget);
          }}>⇧</button><span role="tooltip" id="import-tooltip">Import CSV</span></span>
          <button disabled={!materialized() || !!selectedProgram()} onClick={() => {
            const table = materialized()?.table;
            if (table && !selectedProgram()) download(table);
          }}>Export CSV</button>
          <button disabled={!materialized() || !!selectedProgram()} onClick={() => { if (!tableVisible()) props.setLayout('both'); openGroup?.(); }}>Group by</button>
          <button aria-controls="workspace-table-body" aria-expanded={tableVisible() ? "true" : "false"} onClick={() => props.setLayout(tableVisible() ? 'node' : 'both')}>
            {tableVisible() ? 'Minimize table editor' : 'Restore table editor'}
          </button>
          <Show when={tableVisible()}>
            <button onClick={() => props.setLayout(props.layout === 'table' ? 'both' : 'table')}>
              {props.layout === 'table' ? 'Restore table editor' : 'Maximize table editor'}
            </button>
          </Show>
        </div></header>
        <div id="workspace-table-body" class="table-editor-body" hidden={!tableVisible()}>
          <Show when={selectedProgram()}>
            <p class="unavailable-output" role="status">No materialized table output is available for this program node. Select a table node to edit its output.</p>
          </Show>
          <TableEditor registerGroup={open => { openGroup = open; }} registerEditGroup={open => { editGroup = open; }} registerEditCalculation={open => { editCalculation = open; }} registerEditFilter={open => { editFilter = open; }} registerImport={open => { openImport = open; }} focusTable={() => {
            if (!tableSelector?.isConnected) return false;
            tableSelector.focus();
            return true;
          }} activeTable={selectedProgram() ? undefined : props.activeTable} draft={props.draft} commit={props.commit}
            revision={materialized()} selectRevision={props.selectRevision} editTable={props.editTable} outputUnavailable={!!selectedProgram()} />
        </div>
      </section>
    </div>
  </section>;
}

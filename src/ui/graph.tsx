import { createSignal, For, Show } from 'solid-js';
import type { Draft, InputTable, NodeId, TableId } from '../model/project.ts';
import { getTableRevision } from '../model/table-graph.ts';
import type { TableCommand } from '../model/table.ts';
import { EditableTable } from './table.tsx';

export default function Graph(props: { draft: Draft; select: (id: NodeId) => void; selected?: NodeId; tableSelection: Readonly<Partial<Record<TableId, string>>>; selectRevision: (table: TableId, revision: string) => void; editTable: (table: TableId, action: TableCommand) => InputTable }) {
  const [message, setMessage] = createSignal('');
  function edit(table: TableId, action: TableCommand): InputTable | undefined {
    try { const result = props.editTable(table, action); setMessage('Table updated.'); return result; }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Edit failed.'); }
  }
  return <section class="graph-surface" aria-label="Graph workspace">
    <p class="eyebrow">COMMERCIAL PROGRAM</p><h2>Model graph</h2><p class="muted">Select a program node to inspect its details.</p>
    <div class="node-list">{props.draft.project.programs.flatMap(program => program.nodes).map(node =>
      <button class="graph-node" aria-pressed={props.selected === node.id ? 'true' : 'false'} onClick={() => props.select(node.id)}>
        <span class="eyebrow">{node.operation}</span><strong>{node.label}</strong><small>{node.ports.map(port => port.label).join(', ')}</small>
      </button>)}</div>
    <h2>Table lineage</h2><p class="muted">Choose a revision to inspect or edit its output. Editing an earlier revision creates a branch.</p>
    <Show when={message()}><p role="status" aria-label="Graph updates">{message()}</p></Show>
    <For each={props.draft.project.tables.map(table => table.id)}>{tableId => {
      const table = () => props.draft.project.tables.find(item => item.id === tableId)!;
      const revision = () => getTableRevision(props.draft, tableId, props.tableSelection[tableId]);
      const nodes = () => props.draft.project.tableGraph?.nodes.filter(node => node.tableId === tableId) ?? [];
      return <section class="lineage"><h3>{table().label}</h3><div class="lineage-nodes"><For each={nodes()}>{node =>
        <button class="graph-node" aria-label={node.operation === 'source' ? `Source revision ${node.output}` : `Edit: ${node.operation}, revision ${node.output}`} aria-pressed={revision()?.id === node.output ? 'true' : 'false'} onClick={() => props.selectRevision(tableId, node.output)}>
          <span class="eyebrow">{node.operation}</span><strong>{node.operation === 'source' ? 'Source' : `Edit: ${node.operation}`}</strong>
          <small>Input: {node.input ?? 'none'}<br />Output: {node.output}</small>
        </button>}</For></div>
        <Show when={revision()}>{view => <><p>Selected output · {view().table.rows.length} rows · {view().columns.length} columns{view().id !== props.draft.project.tableGraph?.heads[tableId] ? ' · historical preview; results use the latest committed revision' : ''}</p>
          <Show when={view().parent}>{parent => <button onClick={() => props.selectRevision(tableId, parent())}>View input revision</button>}</Show>
          <EditableTable table={view().table} edit={action => edit(tableId, action)} report={setMessage} />
        </>}</Show>
      </section>;
    }}</For>
  </section>;
}

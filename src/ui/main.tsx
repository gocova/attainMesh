import { render } from '@solidjs/web';
import { createSignal, lazy, Show } from 'solid-js';
import type { Draft, InputTable, NodeId, TableId } from '../model/project.ts';
import { createSampleDraft, fixtureService, sampleRequest } from '../services/fixture.ts';
import { commitTableCommand, getTableRevision, seedTableGraph } from '../model/table-graph.ts';
import type { TableCommand } from '../model/table.ts';
import type { WorkspaceLayout } from './table-workspace.tsx';
import { acceptsResponse, type JobId, type RunResponse } from '../services/run.ts';
import './style.css';

const TableWorkspace = lazy(() => import('./table-workspace.tsx'));
const Inspector = lazy(() => import('./inspector.tsx'));
type Mode = 'Quick' | 'Table' | 'Graph';

function App() {
  const [draft, setDraft] = createSignal<Draft>();
  const [activeTable, setActiveTable] = createSignal<TableId>();
  const [layout, setLayout] = createSignal<WorkspaceLayout>('both');
  const [pathTips, setPathTips] = createSignal<Readonly<Partial<Record<TableId, string>>>>({});
  const [tableSelection, setTableSelection] = createSignal<Readonly<Partial<Record<TableId, string>>>>({});
  const [mode, setMode] = createSignal<Mode>('Quick');
  const [selected, setSelected] = createSignal<NodeId>();
  const [treeOpen, setTreeOpen] = createSignal(false);
  const [inspectorOpen, setInspectorOpen] = createSignal(false);
  const [resultsOpen, setResultsOpen] = createSignal(true);
  const [response, setResponse] = createSignal<RunResponse>();
  const [running, setRunning] = createSignal(false);
  let active: ReturnType<typeof sampleRequest> | undefined;
  let controller: AbortController | undefined;
  let nextJob = 0;

  function load() {
    const sample = createSampleDraft();
    const current = draft();
    if (current && (current.project.id !== sample.project.id || current.revision !== sample.revision) &&
        !window.confirm('Replace the current project and its edits with the synthetic sample?')) return;
    setSelected(undefined);
    setTableSelection({}); setPathTips({}); setActiveTable(undefined);
    setLayout('both');
    commitDraft(sample);
  }

  function commitDraft(next: Draft) {
    controller?.abort();
    active = undefined;
    setRunning(false);
    setResponse(undefined);
    const seeded = seedTableGraph(next, () => crypto.randomUUID());
    const previous = draft()?.project.tables ?? [];
    const added = seeded.project.tables.find(table => !previous.some(old => old.id === table.id));
    if (added || !seeded.project.tables.some(table => table.id === activeTable())) {
      selectTable((added ?? seeded.project.tables[0])?.id);
    }
    setDraft(seeded);
  }

  function selectTable(table: TableId | undefined) {
    setActiveTable(table);
    setSelected(undefined);
    setLayout(current => current === 'node' ? 'both' : current);
  }

  function selectProgram(node: NodeId) {
    setSelected(node);
    setLayout(current => current === 'node' ? 'both' : current);
  }

  function showRevision(table: TableId, revision: string) {
    selectTable(table);
    setTableSelection(current => ({ ...current, [table]: revision }));
  }

  function selectRevision(table: TableId, revision: string) {
    const graph = draft()?.project.tableGraph;
    const revisions = new Map(graph?.revisions.filter(item => item.tableId === table).map(item => [item.id, item]));
    if (!revisions.has(revision)) return;
    let cursor = revisions.get(pathTips()[table] ?? graph?.heads[table] ?? '');
    let onPath = false;
    const visited = new Set<string>();
    while (cursor && !visited.has(cursor.id)) {
      visited.add(cursor.id);
      if (cursor.id === revision) { onPath = true; break; }
      cursor = cursor.parent ? revisions.get(cursor.parent) : undefined;
    }
    if (!onPath) setPathTips(current => ({ ...current, [table]: revision }));
    showRevision(table, revision);
  }
  function editTable(table: TableId, action: TableCommand): InputTable {
    const current = draft();
    if (!current) throw new Error('No project loaded.');
    const input = getTableRevision(current, table, tableSelection()[table]);
    if (!input) throw new Error('Table revision not found.');
    const next = commitTableCommand(current, table, input.id, action, () => crypto.randomUUID());
    if (next === current) return input.table;
    const output = getTableRevision(next, table)!;
    commitDraft(next);
    setPathTips(current => ({ ...current, [table]: output.id }));
    showRevision(table, output.id);
    return output.table;
  }

  async function run() {
    const current = draft();
    if (!current || running()) return;
    const request = sampleRequest(current, `fixture-job-${++nextJob}` as JobId);
    controller = new AbortController();
    active = request;
    setRunning(true);
    setResponse(undefined);
    try {
      const result = await fixtureService.run(request, current, controller.signal);
      const latest = draft();
      if (latest && acceptsResponse(result, active, latest)) setResponse(result);
    } catch {
      if (active === request) setResponse({
        jobId: request.jobId, projectId: request.projectId, projectRevision: request.projectRevision,
        status: 'failed', diagnostics: [{ severity: 'error', code: 'service-failed', message: 'Unable to load the example result.' }],
      });
    } finally {
      if (active === request) setRunning(false);
    }
  }

  const status = () => {
    const result = response();
    if (running()) return 'Loading the fixed example…';
    if (result?.status === 'completed') return `${result.result.label}. ${result.result.description}`;
    if (result?.status === 'blocked' || result?.status === 'failed') return result.diagnostics.map(d => d.message).join(' ');
    if (result?.status === 'cancelled') return 'Example request cancelled.';
    return 'No results yet. Load the sample and show its fixture result.';
  };
  const selectedNode = () => draft()?.project.programs.flatMap(program => program.nodes).find(node => node.id === selected());

  return <div class="app">
    <header class="topbar"><a class="brand" href="#quick"><span class="logo">A</span> attainMesh</a>
      <span class="top-project">{draft()?.project.label ?? 'No project loaded'}</span>
      <span class="local-badge">Local workspace</span>
    </header>
    <nav class="modebar" aria-label="Workspace views">
      {(['Quick', 'Table', 'Graph'] as const).map(item =>
        <button aria-current={mode() === item ? 'page' : undefined} onClick={() => setMode(item)}>{item}</button>)}
      <span class="spacer" />
      <button aria-expanded={treeOpen() ? "true" : "false"} aria-controls="project-tree" onClick={() => setTreeOpen(!treeOpen())}>Project tree</button>
      <button aria-expanded={inspectorOpen() ? "true" : "false"} aria-controls="inspector" onClick={() => setInspectorOpen(!inspectorOpen())}>Inspector</button>
    </nav>
    <div class="workspace">
      <Show when={treeOpen()}><aside id="project-tree" class="side-panel tree" aria-label="Project tree">
        <div class="panel-title"><strong>Project</strong><button aria-label="Close project tree" onClick={() => setTreeOpen(false)}>×</button></div>
        <Show when={draft()} fallback={<p class="muted">Load a sample to browse its assets.</p>}>{loaded => <>
          <p class="tree-heading">DATA TABLES</p>
          {loaded().project.tables.map(table => <button class="tree-item" onClick={() => { selectTable(table.id); setMode('Table'); }}>{table.label}</button>)}
          <p class="tree-heading">GENERATORS</p><p class="empty">No generators</p>
          <p class="tree-heading">PROGRAMS</p>
          {loaded().project.programs.map(program => <button class="tree-item" onClick={() => setMode('Graph')}>{program.kind} program</button>)}
          <p class="tree-heading">SCENARIOS</p>{loaded().project.scenarios.map(scenario => <p class="empty">{scenario.label}</p>)}
          <p class="tree-heading">POLICIES</p><p class="empty">No policies</p>
          <p class="tree-heading">SNAPSHOTS &amp; RESULTS</p><p class="empty">No snapshots</p>
        </>}</Show>
      </aside></Show>
      <main class="content">
        <Show when={mode() === 'Quick'}><div class="breadcrumbs" aria-label="Current path">Workspace <span> / </span> {draft()?.project.label ?? 'No project'} <span> / </span> {mode()}</div></Show>
        <Show when={mode() === 'Quick'}>
          <section class="intro">
            <div><p class="eyebrow">YOUR WORKSPACE</p><h1>Start with a sample</h1>
              <p class="muted">Explore a small synthetic project before building your own model.</p></div>
            <span class="fixture-badge">Synthetic data</span>
          </section>
          <section class="card sample-card">
            <div class="sample-icon">▦</div><div><h2>Synthetic sample</h2>
              <p class="muted">A local example with source data and a commercial program.</p></div>
            <button class="primary" onClick={load}>Load synthetic sample</button>
          </section>
          <Show when={draft()}><section class="card quick-details"><div><p class="eyebrow">PROJECT LOADED</p>
            <h2>{draft()!.project.label}</h2><p class="muted">Explore the source table or inspect the program graph.</p></div>
            <button onClick={() => { selectTable(activeTable()); setMode('Table'); }}>View table →</button><button onClick={() => setMode('Graph')}>View graph →</button>
            {draft()!.project.tables.map(table => <p>Table: {table.label} · key {table.columns.find(column => column.id === table.keyColumn)?.label} · {table.columns.map(column => `${column.label} (${column.type === 'money' ? `money, ${column.currency}` : column.type})`).join(', ')}</p>)}
          </section>
          <section class="card"><h2>Example result</h2><p class="muted">The fixed fixture shows how a result will be presented.</p>
            <button onClick={() => void run()} disabled={running()}>Show fixture result</button></section></Show>
        </Show>
        <Show when={mode() !== 'Quick'}>
          <TableWorkspace draft={draft()} commit={commitDraft} selected={selected()} selectProgram={selectProgram}
            activeTable={activeTable()} selectTable={selectTable} tableSelection={tableSelection()} pathTips={pathTips()}
            layout={layout()} setLayout={setLayout}
            selectRevision={selectRevision} editTable={editTable} />
        </Show>
        <section class="results card" aria-label="Results and diagnostics">
          <div class="panel-title"><div><p class="eyebrow">OUTPUT</p><h2>Results &amp; diagnostics</h2></div>
            <button aria-expanded={resultsOpen() ? "true" : "false"} aria-controls="results-content" onClick={() => setResultsOpen(!resultsOpen())}>{resultsOpen() ? 'Collapse' : 'Expand'}</button></div>
          <Show when={resultsOpen()}><div id="results-content"><p role="status">{status()}</p>
            <Show when={(draft()?.diagnostics.length ?? 0) > 0} fallback={<p class="muted">No diagnostics to display.</p>}>
              {draft()!.diagnostics.map(diagnostic => <p>{diagnostic.severity}: {diagnostic.message}</p>)}
            </Show>
          </div></Show>
        </section>
      </main>
      <Show when={inspectorOpen()}><Inspector node={selectedNode()} close={() => setInspectorOpen(false)} /></Show>
    </div>
  </div>;
}
render(() => <App />, document.getElementById('app')!);

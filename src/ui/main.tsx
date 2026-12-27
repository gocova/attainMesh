import { render } from '@solidjs/web';
import { createSignal, lazy, Show } from 'solid-js';
import type { Draft, InputTable, NodeId, TableId } from '../model/project.ts';
import { createSampleDraft, fixtureService, sampleRequest } from '../services/fixture.ts';
import { commitTableCommand, getTableRevision, seedTableGraph } from '../model/table-graph.ts';
import type { TableCommand } from '../model/table.ts';
import { acceptsResponse, type JobId, type RunResponse } from '../services/run.ts';
import './style.css';

const Graph = lazy(() => import('./graph.tsx'));
const Inspector = lazy(() => import('./inspector.tsx'));
const TableEditor = lazy(() => import('./table.tsx'));
type Mode = 'Quick' | 'Table' | 'Graph';

function App() {
  const [draft, setDraft] = createSignal<Draft>();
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
    setTableSelection({});
    commitDraft(sample);
  }

  function commitDraft(next: Draft) {
    controller?.abort();
    active = undefined;
    setRunning(false);
    setResponse(undefined);
    setDraft(seedTableGraph(next, () => crypto.randomUUID()));
  }

  function selectRevision(table: TableId, revision: string) {
    setTableSelection(current => ({ ...current, [table]: revision }));
  }
  function editTable(table: TableId, action: TableCommand): InputTable {
    const current = draft();
    if (!current) throw new Error('No project loaded.');
    const input = getTableRevision(current, table, tableSelection()[table]);
    if (!input) throw new Error('Table revision not found.');
    const next = commitTableCommand(current, table, input.id, action, () => crypto.randomUUID());
    if (next !== current) {
      commitDraft(next);
      selectRevision(table, next.project.tableGraph!.heads[table]!);
    }
    return next === current ? input.table : getTableRevision(next, table)!.table;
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
          {loaded().project.tables.map(table => <button class="tree-item" onClick={() => setMode('Table')}>{table.label}</button>)}
          <p class="tree-heading">GENERATORS</p><p class="empty">No generators</p>
          <p class="tree-heading">PROGRAMS</p>
          {loaded().project.programs.map(program => <button class="tree-item" onClick={() => setMode('Graph')}>{program.kind} program</button>)}
          <p class="tree-heading">SCENARIOS</p>{loaded().project.scenarios.map(scenario => <p class="empty">{scenario.label}</p>)}
          <p class="tree-heading">POLICIES</p><p class="empty">No policies</p>
          <p class="tree-heading">SNAPSHOTS &amp; RESULTS</p><p class="empty">No snapshots</p>
        </>}</Show>
      </aside></Show>
      <main class="content">
        <div class="breadcrumbs" aria-label="Current path">Workspace <span> / </span> {draft()?.project.label ?? 'No project'} <span> / </span> {mode()}</div>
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
            <button onClick={() => setMode('Table')}>View table →</button><button onClick={() => setMode('Graph')}>View graph →</button>
            {draft()!.project.tables.map(table => <p>Table: {table.label} · key {table.columns.find(column => column.id === table.keyColumn)?.label} · {table.columns.map(column => `${column.label} (${column.type === 'money' ? `money, ${column.currency}` : column.type})`).join(', ')}</p>)}
          </section>
          <section class="card"><h2>Example result</h2><p class="muted">The fixed fixture shows how a result will be presented.</p>
            <button onClick={() => void run()} disabled={running()}>Show fixture result</button></section></Show>
        </Show>
        <Show when={mode() === 'Table'}>
          <TableEditor draft={draft()} commit={commitDraft} selected={tableSelection()} selectRevision={selectRevision} editTable={editTable} />
        </Show>
        <Show when={mode() === 'Graph'}>
          <Show when={draft()} fallback={<section class="card"><h1>Graph</h1><p class="muted">No project loaded. Return to Quick to load the sample.</p></section>}>{loaded =>
            <>
              <Graph draft={loaded()} selected={selected()} select={setSelected} tableSelection={tableSelection()} selectRevision={selectRevision} editTable={editTable} />
            </>
          }</Show>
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

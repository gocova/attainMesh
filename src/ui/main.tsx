import { createWorkspace, type TableCommandIntent, type WorkspaceState, type WorkspaceOutcome } from '../application/workspace.ts';
import { createActiveDrawService, type ActiveDrawState } from '../application/active-draw.ts';
import type { GenerateSettings } from './generated-column-inspector.tsx';
import { render } from '@solidjs/web';
import { createEffect, createMemo, createSignal, lazy, onCleanup, Show } from 'solid-js';
import type { ColumnId, Draft, Edge, GeneratorId, InputTable, Node, NodeId, Program, ProjectId, RowKey, TableId } from '../model/project.ts';
import { createSampleDraft, fixtureService, quickGeneratorNode, sampleRequest } from '../services/fixture.ts';
import { defaultDistribution } from '../core/generators.ts';
import { generatorVariableErrors, type GeneratorCommand } from '../model/generator.ts';
import { getTableRevision, isSourceEditLineage, revisionLabels, type TableRevision } from '../model/table-history.ts';
import { downstreamIds, type ActiveGraphPick, type GraphPickController, type GraphPickRequest } from './graph-picking.ts';
import { simulationLimits } from '../services/simulation-protocol.ts';
import { isCalculatedColumn, visibleCell, visibleColumns, type CellEdit, type CellEditDiagnostic, type TableCommand } from '../model/table.ts';
import { entityInputOperators, operatorCreationRoute, operatorDetails, tableCommandDraft } from './operator-catalog.ts';
import { OperatorIcon, OperatorToolbar, WorkspaceIcon } from './operator-icons.tsx';
import { openCellBatch, stageCellEdits, cellBatchChanged, cellBatchBranches, type CellBatch } from '../application/cell-batch.ts';
import { createSimulationRun } from '../application/simulation-run.ts';
import type { WorkspaceLayout } from './table-workspace.tsx';
import type { TableTransformSettings } from './table-transform-inspector.tsx';
import type { CalculateColumnSettings } from './calculated-column-inspector.tsx';
import { acceptsResponse, matchesDraft, type JobId, type RunResponse } from '../services/run.ts';
import { makeManifest } from '../services/simulation-manifest.ts';
import { workerTask } from '../services/simulation-client.ts';
import type { ReplayValue, SimulationManifest } from '../services/simulation-protocol.ts';
import CsvImport from './csv-import.tsx';
import './style.css';

const ProjectVariables = lazy(() => import('./project-variables.tsx'));

const TableWorkspace = lazy(() => import('./table-workspace.tsx'));
const Inspector = lazy(() => import('./inspector.tsx'));
type GeneratorInspection = { kind: 'asset'; id: GeneratorId } | { kind: 'binding'; id: NodeId };
type SimulationResult = { manifest: SimulationManifest; elapsed: number; peakBytes: number; lastWorld: readonly ReplayValue[] };
type WorldPreview = { value: ReplayValue; origin: 'batch' | 'replay' };

const INSPECTOR_MIN_WIDTH = 280;
const INSPECTOR_DEFAULT_WIDTH = 360;
const INSPECTOR_MAX_WIDTH = 720;
const INSPECTOR_MIN_MAIN_WIDTH = 520;
const INSPECTOR_RESIZE_STEP = 16;

function App() {
  // Presentation state only: navigation, dialogs, panels, and run results.
  const [workspaceState, setWorkspaceState] = createSignal<WorkspaceState>({ selection: { revisions: {}, tips: {} } });
  const draft = () => workspaceState().draft;
  const activeTable = () => workspaceState().selection.activeTable;
  const tableSelection = () => workspaceState().selection.revisions;
  const pathTips = () => workspaceState().selection.tips;
  const [layout, setLayout] = createSignal<WorkspaceLayout>('both');
  const [gridPreviewRow, setGridPreviewRow] = createSignal<{ revision: string; row: RowKey }>();
  const [quick, setQuick] = createSignal(true);
  const [variablesOpen, setVariablesOpen] = createSignal(false);
  const [selected, setSelected] = createSignal<NodeId>();
  const [pendingOperator, setPendingOperator] = createSignal<{
    id: NodeId; operation: string; tableInput?: { revision?: string };
    upstream?: NodeId; upstreamRevision?: string;
    filterColumn?: ColumnId;
  }>();
  const [filterHandoff, setFilterHandoff] = createSignal<(output?: InputTable) => void>();
  const [treeOpen, setTreeOpen] = createSignal(false);
  const [generatorInspection, setGeneratorInspection] = createSignal<GeneratorInspection>();
  const [inspectorOpen, setInspectorOpen] = createSignal(false);
  const [requestedInspectorWidth, setRequestedInspectorWidth] = createSignal(INSPECTOR_DEFAULT_WIDTH);
  const [inspectorMaxWidth, setInspectorMaxWidth] = createSignal(INSPECTOR_MAX_WIDTH);
  const [activeGraphPick, setActiveGraphPick] = createSignal<{ readonly token: number; readonly request: GraphPickRequest }>();
  let graphPickSerial = 0;
  const focusGraphPickReturn = (request: GraphPickRequest) => {
    const focus = () => {
      const target = request.returnFocus;
      if (target?.isConnected) { target.focus(); return; }
      const button = [...document.querySelectorAll<HTMLElement>('#inspector [data-pick-field]')]
        .find(element => element.dataset.pickField === request.fieldLabel);
      const control = button?.closest('.input-with-pick')
        ?.querySelector<HTMLElement>('select:not([disabled]), input:not([disabled]), textarea:not([disabled])');
      control?.focus();
    };
    requestAnimationFrame(focus);
  };
  const graphPickController: GraphPickController = {
    start(request) {
      setLayout(current => current === 'table' ? 'both' : current);
      setInspectorOpen(true);
      const token = ++graphPickSerial;
      setActiveGraphPick({ token, request });
      return () => {
        if (activeGraphPick()?.token === token) setActiveGraphPick(undefined);
      };
    },
  };
  function finishGraphPick(apply: (request: GraphPickRequest) => void) {
    const active = activeGraphPick();
    if (!active) return;
    setActiveGraphPick(undefined);
    apply(active.request);
    focusGraphPickReturn(active.request);
  }
  function cancelGraphPick() {
    const active = activeGraphPick();
    if (!active) return;
    setActiveGraphPick(undefined);
    focusGraphPickReturn(active.request);
  }
  createEffect(() => !inspectorOpen() || quick() || variablesOpen() || layout() === 'table', hidden => {
    if (hidden) setActiveGraphPick(undefined);
  });
  createEffect(() => activeGraphPick(), active => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancelGraphPick();
    };
    window.addEventListener('keydown', onKeyDown, true);
    onCleanup(() => window.removeEventListener('keydown', onKeyDown, true));
  });
  const graphSelectionPick = (): ActiveGraphPick | undefined => {
    const active = activeGraphPick();
    if (!active) return;
    return {
      token: active.token,
      request: active.request,
      pickRevision: revision => finishGraphPick(request => request.onPickRevision?.(revision)),
      pickNode: (node, port) => finishGraphPick(request => request.onPickNode?.(node, port)),
      cancel: cancelGraphPick,
    };
  };
  let workspaceShell!: HTMLDivElement;
  let inspectorRail!: HTMLDivElement;
  let mainContent!: HTMLElement;
  let inspectorDivider!: HTMLDivElement;
  const clampInspectorWidth = (value: number) =>
    Math.max(INSPECTOR_MIN_WIDTH, Math.min(inspectorMaxWidth(), Math.round(value)));
  const inspectorWidth = () => clampInspectorWidth(requestedInspectorWidth());
  let inspectorGesture: { pointer: number; startX: number; startWidth: number } | undefined;
  function startInspectorResize(event: PointerEvent & { currentTarget: HTMLDivElement }) {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    inspectorGesture = { pointer: event.pointerId, startX: event.clientX, startWidth: inspectorWidth() };
  }
  function moveInspectorResize(event: PointerEvent & { currentTarget: HTMLDivElement }) {
    if (!inspectorGesture || inspectorGesture.pointer !== event.pointerId || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    event.preventDefault();
    setRequestedInspectorWidth(clampInspectorWidth(inspectorGesture.startWidth + inspectorGesture.startX - event.clientX));
  }
  function endInspectorResize(event: PointerEvent & { currentTarget: HTMLDivElement }) {
    if (inspectorGesture?.pointer !== event.pointerId) return;
    inspectorGesture = undefined;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function resizeInspectorBy(delta: number) {
    const width = clampInspectorWidth(inspectorWidth() + delta);
    if (width !== inspectorWidth()) setRequestedInspectorWidth(width);
  }
  const [resultsOpen, setResultsOpen] = createSignal(false);
  const [response, setResponse] = createSignal<RunResponse>();
  const [running, setRunning] = createSignal(false);
  const [tablePreviewOpen, setTablePreviewOpen] = createSignal(false);
  const [tablePreviewWorld, setTablePreviewWorld] = createSignal(0);
  const [completedTableRun, setCompletedTableRun] = createSignal<SimulationManifest>();
  const [simulation, setSimulation] = createSignal<SimulationResult>();
  const [simulationRunning, setSimulationRunning] = createSignal(false);
  const [progress, setProgress] = createSignal(0);
  const [batchSize, setBatchSize] = createSignal(256);
  const [worldCount, setWorldCount] = createSignal(10000);
  const [world, setWorld] = createSignal(0);
  const [replay, setReplay] = createSignal<WorldPreview>();
  const [replayError, setReplayError] = createSignal('');
  const [simulationMessage, setSimulationMessage] = createSignal('');
  const activeDrawService = createActiveDrawService();
  const [activeDrawState, setActiveDrawState] = createSignal<ActiveDrawState>(activeDrawService.snapshot());
  onCleanup(activeDrawService.observe(setActiveDrawState));
  const calculationDrawService = createActiveDrawService(activeDrawService.selection);
  const [calculationDrawState, setCalculationDrawState] = createSignal<ActiveDrawState>(calculationDrawService.snapshot());
  onCleanup(calculationDrawService.observe(setCalculationDrawState));
  const [cellBatch, setCellBatch] = createSignal<CellBatch>();
  const [batchError, setBatchError] = createSignal('');
  const [batchDiagnostics, setBatchDiagnostics] = createSignal<readonly CellEditDiagnostic[]>([]);
  let batchPrompt: HTMLDialogElement | undefined;
  let samplePrompt: HTMLDialogElement | undefined;
  let leaveBatch: (() => void) | undefined;

  function resetTablePreview() {
    setCompletedTableRun(undefined);
    setTablePreviewWorld(0);
    setTablePreviewOpen(false);
  }

  function invalidateDraftRuns(keepCompletedRun = false) {
    controller?.abort();
    simulationRun.invalidate();
    replayController?.abort();
    replayController = undefined;
    setSimulationRunning(false);
    if (!keepCompletedRun) setSimulation(undefined);
    setReplay(undefined);
    setReplayError('');
    setSimulationMessage('');
    active = undefined;
    setRunning(false);
    setResponse(undefined);
  }

  // The workspace owns the draft, graph heads, and logical selection; the shell mirrors its state.
  const workspace = createWorkspace({
    makeId: () => crypto.randomUUID(),
    runs: { invalidate: retain => invalidateDraftRuns(retain === 'captured-completed') },
    limits: simulationLimits,
  });
  let observedProjectId: ProjectId | undefined;
  workspace.observe(state => {
    const projectId = state.draft?.project.id;
    if (projectId !== observedProjectId) {
      observedProjectId = projectId;
      setGridPreviewRow(undefined);
      resetTablePreview();
    }
    setWorkspaceState(state);
  });

  const simulationRun = createSimulationRun((request: { kind: 'run'; manifest: SimulationManifest }, signal, progress) => workerTask(request, signal, progress), () => workspace.snapshot().draft);
  let replayController: AbortController | undefined;
  let active: ReturnType<typeof sampleRequest> | undefined;
  let controller: AbortController | undefined;
  let nextJob = 0;
  let openCsvImport: (trigger: HTMLElement) => void;
  const [importedTable, setImportedTable] = createSignal<TableId>();
  const [newTableName, setNewTableName] = createSignal('');
  const [newTableError, setNewTableError] = createSignal('');
  let newTableDialog!: HTMLDialogElement;
  let newTableTrigger: HTMLButtonElement | undefined;

  /** The navigation resets that follow a table or revealed revision change. */
  function resetNavigationUI() {
    setVariablesOpen(false);
    setPendingOperator(undefined);
    setFilterHandoff(undefined);
    setGeneratorInspection(undefined);
    setSelected(undefined);
    setLayout(current => current === 'node' ? 'both' : current);
  }

  function cancelBatch() {
    setCellBatch(undefined);
    setBatchError(''); setBatchDiagnostics([]);
    if (pendingOperator()?.operation === 'table.edit-cells') cancelOperator();
  }

  function startBatch(table: TableId, revisionId: string, reopen = false) {
    const current = draft();
    if (!current) return false;
    const batch = openCellBatch(current, table, revisionId, reopen);
    if (!batch) return false;
    if (pendingOperator()) cancelOperator();
    setLayout(layout => layout === 'node' ? 'both' : layout);
    setBatchError(''); setBatchDiagnostics([]);
    setCellBatch(batch);
    return true;
  }

  function stageCells(updates: readonly CellEdit[]) {
    const batch = cellBatch();
    if (!batch) return;
    setCellBatch(stageCellEdits(batch, updates));
    setBatchError(''); setBatchDiagnostics([]);
  }

  const selectedBatch = () => {
    const current = draft(), table = activeTable();
    if (!current || !table || selected() || generatorInspection()) return;
    const revision = getTableRevision(current, table, tableSelection()[table]);
    const command = current.project.tableGraph?.nodes.find(node => node.output === revision?.id)?.command;
    if (revision && command?.kind === 'edit-cells') return {
      count: command.edits.length, open: () => startBatch(table, revision.id, true),
    };
  };

  const batchChanged = () => cellBatchChanged(draft(), cellBatch());
  const batchBranches = () => cellBatchBranches(draft(), cellBatch());
  const batchApplyLabel = () => batchBranches() ? 'Apply as new branch' : 'Apply';

  function applyBatch() {
    const batch = cellBatch(), current = draft();
    if (!batch || !current) return false;
    const pending = pendingOperator();
    const outcome = workspace.applyCellBatch(batch, {
      nodeId: pending?.operation === 'table.edit-cells' ? pending.id : undefined,
    });
    if (outcome.kind === 'rejected') { setBatchError(outcome.message); setBatchDiagnostics(outcome.diagnostics); return false; }
    if (outcome.kind === 'committed') resetNavigationUI();
    cancelBatch();
    return true;
  }

  function afterBatch(next: () => void) {
    if (batchChanged()) {
      leaveBatch = next;
      batchPrompt?.showModal();
      return;
    }
    cancelBatch();
    next();
  }

  function finishBatchPrompt(action: 'apply' | 'discard' | 'stay') {
    const next = leaveBatch;
    leaveBatch = undefined;
    batchPrompt?.close();
    if (action === 'stay' || (action === 'apply' && !applyBatch())) return;
    if (action === 'discard') cancelBatch();
    if (next) queueMicrotask(next);
  }

  function finishTableCreation(outcome: WorkspaceOutcome) {
    if (outcome.kind === 'rejected') throw new Error(outcome.message);
    resetNavigationUI();
    setQuick(false);
  }

  function importTable(table: InputTable) {
    finishTableCreation(workspace.attachTable(table));
    setImportedTable(table.id);
  }

  function suggestImportName(base: string) {
    const names = new Set(draft()?.project.tables.map(table => table.label.toLowerCase()));
    let label = base;
    for (let number = 2; names.has(label.toLowerCase()); number++) label = `${base} (${number})`;
    return label;
  }

  function suggestNewTableName() {
    const names = new Set(draft()?.project.tables.map(table => table.label.toLowerCase()));
    let number = 1;
    while (names.has(`table ${number}`)) number++;
    return `Table ${number}`;
  }

  function openNewTable(trigger: HTMLButtonElement) {
    afterBatch(() => {
      newTableTrigger = trigger;
      setNewTableName(suggestNewTableName());
      setNewTableError('');
      newTableDialog.showModal();
    });
  }

  function submitNewTable(event: SubmitEvent) {
    event.preventDefault();
    try {
      finishTableCreation(workspace.createTable(newTableName()));
      newTableDialog.close();
    } catch (cause) {
      setNewTableError(cause instanceof Error ? cause.message : 'Unable to create the table.');
    }
  }

  function openWorkspace() {
    setVariablesOpen(false);
    if (!draft()?.project.tables.length) finishTableCreation(workspace.createTable(suggestNewTableName()));
    else setQuick(false);
  }

  function load() {
    const sample = createSampleDraft();
    const current = draft();
    if (current && (current.project.id !== sample.project.id || current.revision !== sample.revision)) {
      samplePrompt?.showModal();
      return;
    }
    replaceWithSample();
  }

  function replaceWithSample() {
    const sample = createSampleDraft();
    samplePrompt?.close();
    cancelBatch();
    resetNavigationUI();
    setLayout('both');
    resetTablePreview();
    workspace.replaceProject(sample);
  }

  function selectTableUI(table: TableId | undefined) {
    workspace.selectTable(table);
    resetNavigationUI();
  }

  function selectProgram(node: NodeId) {
    setVariablesOpen(false);
    setInspectorOpen(true);
    setGeneratorInspection(undefined);
    if (pendingOperator()?.id === node) return;
    setPendingOperator(undefined);
    setFilterHandoff(undefined);
    setSelected(node);
    setLayout('both');
  }

  function editGenerator(command: GeneratorCommand) {
    const outcome = workspace.saveGenerator(command);
    if (outcome.kind === 'rejected') throw new Error(outcome.message);
  }

  function inspectGenerator(inspection: GeneratorInspection) {
    setGeneratorInspection(inspection);
    setInspectorOpen(true);
  }

  function createGenerator() {
    const id = crypto.randomUUID() as GeneratorId;
    editGenerator({ kind: 'save-generator', asset: {
      id, label: 'New generator', distribution: defaultDistribution('gaussian'),
    } });
    inspectGenerator({ kind: 'asset', id });
  }

  function openTable(table = activeTable()) {
    selectTableUI(table);
    setQuick(false);
  }

  function openProgram(program: Program) {
    setVariablesOpen(false);
    const node = program.nodes.find(node => node.id === selected()) ?? program.nodes[0];
    if (node) selectProgram(node.id);
    else {
      setGeneratorInspection(undefined);
      setSelected(undefined);
      setLayout('both');
    }
    setInspectorOpen(true);
    setQuick(false);
  }

  function selectRevisionUI(table: TableId, revision: string) {
    const outcome = workspace.selectRevision(table, revision);
    if (outcome.kind === 'rejected') return;
    resetNavigationUI();
    if (outcome.hasCommand) setInspectorOpen(true);
  }

  /** Grid and inspector table commands. Returns the output table so the grid can patch affected rows. */
  function applyEdit(table: TableId, action: TableCommand, intent?: TableCommandIntent): InputTable {
    const outcome = workspace.applyTableCommand(table, action, intent);
    if (outcome.kind === 'rejected') throw new Error(outcome.message);
    if (outcome.kind === 'committed') resetNavigationUI();
    return outcome.table;
  }

  /** The grid's edit contract: replace the command at the observed selected revision when given. */
  function editTable(table: TableId, action: TableCommand, revisedOutput?: TableRevision): InputTable {
    return applyEdit(table, action, revisedOutput !== undefined ? { replacing: revisedOutput.id, observed: revisedOutput } : undefined);
  }

  function cancelOperator() {
    setPendingOperator(undefined);
    setFilterHandoff(undefined);
    setSelected(undefined);
  }

  const draftInput = () => {
    const id = pendingOperator()?.tableInput?.revision;
    return id ? draft()?.project.tableGraph?.revisions.find(revision => revision.id === id) : undefined;
  };

  const inputLabels = createMemo(() => {
    const project = draft()?.project;
    return project?.tableGraph && revisionLabels(project.tableGraph, project.nodeNumbering);
  });
  const revisionLabel = (id: string, fallback: string) => inputLabels()?.get(id) ?? fallback;

  const revisionPickerOperation = createMemo(() => {
    const pending = pendingOperator();
    if (!pending?.tableInput || pending.operation === 'table.resize' || pending.operation === 'table.join' ||
        pending.operation === 'table.concat' || pending.operation === 'table.sort-rows' || pending.operation === 'table.generate-column') return;
    return pending.operation;
  });
  const revisionPickerOptions = createMemo(() => {
    const graph = draft()?.project.tableGraph, operation = revisionPickerOperation();
    if (!graph || !operation) return;
    const sourceRows = operation === 'table.add-row' || operation === 'table.remove-row';
    const options: { id: string; label: string }[] = [];
    for (const revision of graph.revisions) {
      if (!sourceRows || isSourceEditLineage(graph, revision.tableId, revision.id)) {
        options.push({ id: revision.id, label: revisionLabel(revision.id, revision.table.label) });
      }
    }
    return options;
  });
  const tableInputPicker = () => {
    const pending = pendingOperator(), options = revisionPickerOptions();
    if (!pending?.tableInput || !options) return;
    return {
      title: operatorDetails(pending.operation)?.label ?? pending.operation,
      selected: pending.tableInput.revision ?? '',
      options,
      change: (id: string) => {
        const revision = id || undefined;
        setPendingOperator(operator => operator?.id === pending.id && operator.tableInput?.revision !== revision
          ? { ...operator, tableInput: { revision } } : operator);
      },
      cancel: cancelOperator,
    };
  };

  const tableTransformSettings = (): TableTransformSettings | undefined => {
    const current = draft(), table = activeTable(), pending = pendingOperator();
    const graph = current?.project.tableGraph;
    if (!current || !table || !graph || generatorInspection() || cellBatch()) return;
    const revision = getTableRevision(current, table, tableSelection()[table]);
    const node = !selected() ? graph.nodes.find(item => item.id === revision?.nodeId) : undefined;
    const command = node?.command;
    const kind = pending?.operation === 'table.resize' ? 'resize'
      : pending?.operation === 'table.join' ? 'join'
      : pending?.operation === 'table.concat' ? 'concat'
      : pending?.operation === 'table.sort-rows' ? 'sort-rows'
      : command?.kind === 'resize' || command?.kind === 'join' || command?.kind === 'concat' || command?.kind === 'sort-rows' ? command.kind : undefined;
    if (!kind) return;
    const options = graph.revisions.map(revision => ({ revision, label: revisionLabel(revision.id, revision.table.label) }));
    return {
      key: pending?.id ?? revision!.id, kind, options, graphPick: graphPickController,
      graphPickExcluded: node?.command?.kind === 'join' && !pending
        ? () => new Set([node.output, ...downstreamIds(node.output, graph.nodes.flatMap(step =>
          [step.input, step.inputB].flatMap(input => input === undefined ? [] : [[input, step.output] as const])))])
        : undefined,
      inputA: pending?.tableInput?.revision ?? node?.input ?? '',
      inputB: node?.inputB,
      command: command?.kind === 'resize' || command?.kind === 'join' || command?.kind === 'concat' || command?.kind === 'sort-rows' ? command : undefined,
      cancel: cancelOperator,
      save: (action, inputA, inputB, branch) => {
        if (node && action.kind === 'join' && !branch) {
          // The pinned editor settings are the observed basis for an in-place join save.
          const left = options.find(item => item.revision.id === inputA)?.revision;
          const right = options.find(item => item.revision.id === inputB)?.revision;
          if (!left || !right) throw new Error('Select an input revision.');
          const outcome = workspace.saveJoin({ nodeId: node.id, inputA, inputB, command: action, basis: { node, left, right } });
          if (outcome.kind === 'rejected') throw new Error(outcome.message);
          return;
        }
        const input = options.find(item => item.revision.id === inputA)?.revision;
        if (!input) throw new Error('Select an input revision.');
        const right = inputB ? options.find(item => item.revision.id === inputB)?.revision : undefined;
        applyEdit(input.tableId, action, {
          nodeId: pending?.id, inputRevision: input.id, inputB: inputB || undefined, label: node?.label,
          observed: input, observedB: right, editedOutput: pending ? undefined : revision, branch,
        });
        if (pending) cancelOperator();
      },
    };
  };

  const inspectorGroup = () => {
    const current = draft(), table = activeTable(), pending = pendingOperator();
    if (!current || !table || generatorInspection()) return;
    const revision = getTableRevision(current, table, tableSelection()[table]);
    if (pending?.operation === 'table.group-by') {
      const input = draftInput();
      if (input) return { key: `${pending.id}:${input.id}`, input: input.table };
      return;
    }
    if (!revision || selected()) return;
    const graphNode = current.project.tableGraph?.nodes.find(item => item.id === revision.nodeId);
    if (graphNode?.command?.kind !== 'group-by' || !revision.parent) return;
    const input = getTableRevision(current, table, revision.parent);
    if (!input) return;
    return { key: revision.id, input: input.table, command: graphNode.command };
  };

  const calculationSettings = (): CalculateColumnSettings | undefined => {
    const current = draft(), table = activeTable(), pending = pendingOperator();
    if (!current || !table || generatorInspection()) return;
    const graph = current.project.tableGraph;
    const selectedRow = gridPreviewRow();
    const template = pending && tableCommandDraft(pending.operation);
    if (pending && template?.kind === 'calculate-column') {
      const chosen = draftInput();
      if (!chosen) return;
      const displayed = chosen === simulationInput();
      const drawState = () => {
        if (displayed) return activeDrawForSelection();
        const state = calculationDrawState();
        if (state.context?.draft === current && state.context.revision === chosen) return state;
      };
      return {
        key: `${pending.id}:${chosen.id}`, id: pending.id as unknown as ColumnId, input: chosen.table,
        inputLabel: revisionLabel(chosen.id, chosen.table.label), variables: current.project.variables ?? [],
        initialPreviewRow: selectedRow?.revision === chosen.id ? selectedRow.row : undefined,
        activeDraw: (columnId, rowKey, index) => drawState()?.table
          && (displayed ? activeDrawService : calculationDrawService).value(columnId, rowKey, index),
        activeDrawStatus: drawState()?.status ?? 'loading',
        cancel: cancelOperator,
        save: command => {
          applyEdit(chosen.tableId, command, { nodeId: pending.id, inputRevision: chosen.id, observed: chosen });
          cancelOperator();
        },
      };
    }
    if (selected()) return;
    const revision = getTableRevision(current, table, tableSelection()[table]);
    const node = graph?.nodes.find(item => item.id === revision?.nodeId);
    if (!revision?.parent || node?.command?.kind !== 'calculate-column') return;
    const input = getTableRevision(current, table, revision.parent);
    if (!input) return;
    return {
      key: revision.id, id: node.command.id, input: input.table, inputLabel: revisionLabel(input.id, input.table.label),
      variables: current.project.variables ?? [], command: node.command,
      initialPreviewRow: selectedRow?.revision === revision.id ? selectedRow.row : undefined,
      activeDraw: (columnId, rowKey, index) => activeDrawForSelection()?.table && activeDrawService.value(columnId, rowKey, index),
      activeDrawStatus: activeDrawForSelection()?.status ?? 'loading',
      save: replacement => {
        applyEdit(table, replacement, { replacing: revision.id, label: node.label, observed: revision });
      },
    };
  };

  const tableOperatorSettings = () => {
    const current = draft(), table = activeTable(), pending = pendingOperator();
    if (!current || !table || generatorInspection()) return;
    const revision = getTableRevision(current, table, tableSelection()[table]);
    const template = pending && tableCommandDraft(pending.operation);
    if (template?.kind === 'calculate-column') return;
    const chosen = draftInput();
    if (template && chosen) return {
      key: `${pending.id}:${chosen.id}`, input: chosen.table, inputLabel: revisionLabel(chosen.id, chosen.table.label), cancel: cancelOperator,
      command: template.kind === 'add-row' ? { ...template, rowId: pending.id }
        : template.kind === 'add-column' ? { ...template, id: pending.id }
        : template.kind === 'filter' ? { ...template, column: chosen.table.columns.find(column => column.id === pending.filterColumn)?.id ?? '' }
        : template,
      save: (command: TableCommand) => {
        const output = applyEdit(chosen.tableId, command, { nodeId: pending.id, inputRevision: chosen.id, observed: chosen });
        cancelOperator();
        return output;
      },
    };
    if (selected()) return;
    const node = current.project.tableGraph?.nodes.find(item => item.id === revision?.nodeId);
    const command = node?.command;
    if (!revision?.parent || !command || command.kind === 'group-by' || command.kind === 'edit-cells' || command.kind === 'resize' || command.kind === 'join' || command.kind === 'concat' || command.kind === 'sort-rows' || command.kind === 'generate-column' || command.kind === 'calculate-column') return;
    const input = getTableRevision(current, table, revision.parent);
    if (!input) return;
    return {
      key: revision.id, command, input: input.table, inputLabel: revisionLabel(input.id, input.table.label),
      save: (replacement: TableCommand) => {
        if (replacement.kind === 'filter') {
          applyEdit(table, replacement, { replacing: revision.id, label: node?.label, observed: revision });
          return;
        }
        applyEdit(table, replacement, { inputRevision: input.id, label: node?.label, observed: input, editedOutput: revision });
      },
    };
  };

  function saveGroup(command: Extract<TableCommand, { kind: 'group-by' }>) {
    const chosen = draftInput(), pending = pendingOperator();
    const table = chosen?.tableId ?? activeTable();
    if (!table) throw new Error('The active table is unavailable.');
    const group = inspectorGroup();
    if (!group) throw new Error('The selected revision changed.');
    applyEdit(table, command, {
      nodeId: pending?.id, inputRevision: chosen?.id,
      replacing: group.command ? group.key : undefined,
    });
    if (pending) cancelOperator();
  }

  function createOperator(operation: string, filterColumn?: ColumnId) {
    const revision = simulationInput(), current = draft(), upstream = selectedNode();
    const graph = current?.project.tableGraph;
    if (!revision || !current || !graph) return;
    setGeneratorInspection(undefined);
    setFilterHandoff(undefined);
    const id = crypto.randomUUID() as NodeId;
    const route = operatorCreationRoute(operation);
    if (route === 'cell-batch') {
      workspace.selectRevision(revision.tableId, revision.id, 'edit');
      resetNavigationUI();
      if (startBatch(revision.tableId, revision.id)) {
        setPendingOperator({ id, operation });
        setInspectorOpen(true);
      }
      return;
    }
    const sourceRows = operation === 'table.add-row' || operation === 'table.remove-row';
    const canUseRevision = !upstream && (!sourceRows || isSourceEditLineage(graph, revision.tableId, revision.id));
    const tableInput = route === 'program' ? undefined
      : { revision: route === 'table-configuration' || canUseRevision ? revision.id : undefined };
    let upstreamId = upstream?.id;
    if (upstreamId && entityInputOperators.has(operation)) {
      upstreamId = workspace.entityUpstream(revision.tableId, revision.id, upstreamId);
    }
    setPendingOperator({ id, operation, tableInput, upstream: upstreamId, upstreamRevision: upstream ? undefined : revision.id, filterColumn });
    setSelected(id);
    setInspectorOpen(true);
  }

  const generateSettings = (): GenerateSettings | undefined => {
    const current = draft(), graph = current?.project.tableGraph, pending = pendingOperator();
    if (!current || !graph || quick() || variablesOpen() || generatorInspection() ||
        selectedNode() || (pending && pending.operation !== 'table.generate-column')) return;
    const selectedRevision = simulationInput();
    const node = graph.nodes.find(item => item.id === selectedRevision?.nodeId);
    const recipe = !pending && node?.command?.kind === 'generate-column' ? node.command : undefined;
    if (!pending && !recipe) return;
    const input = pending?.tableInput?.revision ?? node?.input;
    if (!input) return;
    const draw = activeDrawForSelection();
    return {
      key: pending?.id ?? selectedRevision!.id,
      id: recipe?.id ?? pending!.id as string as ColumnId,
      input, recipe, variables: current.project.variables ?? [],
      revisions: graph.revisions.filter(revision => revision.id !== selectedRevision?.id || !recipe)
        .map(revision => ({ id: revision.id, label: revisionLabel(revision.id, revision.table.label), columns: revision.table.columns })),
      redraw: recipe ? () => {
        void activeDrawService.redraw(current, selectedRevision!, selectedRevision!.nodeId);
        setTablePreviewOpen(false);
      } : undefined,
      drawStatus: recipe && draw ? (draw.status === 'loading' ? 'Generating draw…' :
        draw.selections?.has(selectedRevision!.nodeId) ? `Active draw ${draw.selections.get(selectedRevision!.nodeId)}` : undefined) : undefined,
      graphPick: graphPickController,
      save: (revision, command) => {
        const source: TableRevision | undefined = graph.revisions.find(item => item.id === revision);
        if (!source) throw new Error('Choose an input revision.');
        applyEdit(source.tableId, command, { nodeId: pending?.id, inputRevision: source.id, label: command.label, observed: source, editedOutput: recipe ? selectedRevision : undefined });
        setTablePreviewOpen(false);
      },
      cancel: () => {
        if (pending) cancelOperator();
        setInspectorOpen(false);
      },
    };
  };

  function openColumnFilter(column: ColumnId, finish: (output?: InputTable) => void) {
    const revision = simulationInput();
    if (!revision?.table.columns.some(item => item.id === column)) return;
    const command = draft()?.project.tableGraph?.nodes.find(node => node.id === revision.nodeId)?.command;
    if (command?.kind === 'filter' && command.column === column) selectRevisionUI(revision.tableId, revision.id);
    else createOperator('table.filter', column);
    setFilterHandoff(() => output => {
      setFilterHandoff(undefined);
      finish(output);
    });
  }

  function saveOperator(node: Node, program: Program, edges: readonly Edge[]): Program {
    const outcome = workspace.saveProgram(node, program, edges);
    if (outcome.kind === 'rejected') throw new Error(outcome.message);
    setPendingOperator(undefined);
    setSelected(node.id);
    return outcome.program;
  }

  const operatorSettings = () => {
    const current = draft(), pending = pendingOperator(), node = selectedNode();
    if (!current || generatorInspection() || pending?.operation === 'table.edit-cells' || pending?.tableInput || (!pending && !node?.execution)) return;
    const selection = pending ?? node!;
    return { project: current.project, operation: selection.operation, id: selection.id,
      activeTable: activeTable(), upstream: pending?.upstream, selectedRevision: pending?.upstreamRevision, node, save: saveOperator,
      graphPick: graphPickController, cancel: pending ? cancelOperator : undefined };
  };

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

  async function runSimulation() {
    const current = draft(), table = activeTable(), revision = simulationInput();
    if (!current || !table || simulationRunning()) return;
    if (!revision) return;
    let manifest: SimulationManifest;
    try { manifest = makeManifest(current, table, revision.id, worldCount(), batchSize()); }
    catch (cause) { setSimulationMessage(cause instanceof Error ? cause.message : 'Invalid run.'); return; }
    replayController?.abort();
    setSimulation(undefined); setReplay(undefined); setProgress(0);
    setSimulationRunning(true); setSimulationMessage('');
    await simulationRun.start(manifest, {
      progress: setProgress,
      complete(result) {
        setWorld(manifest.count - 1);
        setSimulation({ manifest, elapsed: result.elapsed, peakBytes: result.peakBytes, lastWorld: result.lastWorld });
        setCompletedTableRun(manifest);
        setSimulationMessage('Simulation complete.');
      },
      failed(cause, cancelled) { setSimulationMessage(cancelled ? 'Simulation cancelled.' : cause instanceof Error ? cause.message : 'Simulation failed.'); },
      settled() { setSimulationRunning(false); },
    });
  }

  function showWorld(result: SimulationResult | undefined, target: NodeId | undefined, selectedWorld: number, useCache = true) {
    replayController?.abort();
    replayController = undefined;
    setReplay(undefined);
    setReplayError('');
    if (!result || !target) return;
    if (!Number.isInteger(selectedWorld) || selectedWorld < 0 || selectedWorld >= result.manifest.count) {
      setReplayError(`Enter a world index from 0 to ${result.manifest.count - 1}.`);
      return;
    }
    if (useCache && selectedWorld === result.manifest.count - 1) {
      const cached = result.lastWorld.find(value => value.node === target);
      if (cached) { setReplay({ value: cached, origin: 'batch' }); return; }
    }
    const task = new AbortController();
    replayController = task;
    void workerTask({ kind: 'replay', manifest: result.manifest, world: selectedWorld, target }, task.signal).then(reply => {
      if (replayController === task && !task.signal.aborted) setReplay({ value: reply.value, origin: 'replay' });
    }).catch(cause => {
      if (replayController === task && !task.signal.aborted) setReplayError(cause instanceof Error ? cause.message : 'Replay failed.');
    }).finally(() => {
      if (replayController === task) replayController = undefined;
    });
  }

  const status = () => {
    const result = response();
    if (running()) return 'Loading the fixed example…';
    if (result?.status === 'completed') return `${result.result.label}. ${result.result.description}`;
    if (result?.status === 'blocked' || result?.status === 'failed') return result.diagnostics.map(d => d.message).join(' ');
    if (result?.status === 'cancelled') return 'Example request cancelled.';
    return 'No results yet. Load the sample and show its fixture result.';
  };
  const variableErrors = createMemo(() => {
    const project = draft()?.project;
    return project?.programs.flatMap(program => program.nodes.flatMap(node => generatorVariableErrors(project, node))) ?? [];
  });
  const programNodes = () => draft()?.project.programs.flatMap(program => program.nodes) ?? [];
  const selectedNode = () => programNodes().find(node => node.id === selected());
  const binding = () => {
    const inspection = generatorInspection();
    if (inspection?.kind === 'asset') return;
    const node = inspection ? programNodes().find(item => item.id === inspection.id) : selectedNode();
    return node?.operation === 'generator.draw' ? node : undefined;
  };
  const assetId = () => {
    const inspection = generatorInspection();
    return inspection?.kind === 'asset' ? inspection.id : binding()?.references.find(ref => ref.kind === 'generator')?.id;
  };
  const generatorSources = () => {
    const current = draft(), input = binding()?.execution?.tableInput;
    if (!current || !input) return [];
    const view = getTableRevision(current, input.table, input.revision ?? tableSelection()[input.table])?.table;
    const keyColumn = view && visibleColumns(view).find(column => column.id === view.keyColumn);
    return view?.rows.map((row, index) => {
      const key = keyColumn && visibleCell(row, keyColumn.id);
      return { id: row.key, label: key == null ? `Row ${index + 1}` : String(key) };
    }) ?? [];
  };
  const quickStarter = () => programNodes().find(node => node.id === quickGeneratorNode);
  const simulationInput = () => {
    const current = draft(), table = activeTable();
    return current && table ? getTableRevision(current, table, tableSelection()[table]) : undefined;
  };
  createEffect(() => ({ current: draft(), revision: simulationInput(), regular: !quick() && !variablesOpen() && !tablePreviewOpen() }),
    ({ current, revision, regular }) => {
      if (regular) void activeDrawService.request(current, revision);
  });
  const activeDrawForSelection = () => {
    const revision = simulationInput(), state = activeDrawState();
    return state.context?.draft === draft() && state.context?.revision === revision ? state : undefined;
  };
  createEffect(() => ({
    current: draft(),
    revision: pendingOperator()?.operation === 'table.calculate-column' ? draftInput() : undefined,
    displayed: simulationInput(),
  }), ({ current, revision, displayed }) => {
    const alternate = revision !== displayed && revision;
    void calculationDrawService.request(alternate ? current : undefined, alternate || undefined);
  });
  const replayTarget = () => {
    if (quick()) return binding()?.id ?? simulation()?.manifest.defaultNode;
    if (pendingOperator()) return;
    return selectedNode()?.id ?? simulationInput()?.nodeId ?? simulation()?.manifest.defaultNode;
  };
  createEffect(() => ({ result: inspectorOpen() ? simulation() : undefined, target: replayTarget(), selectedWorld: world() }),
    ({ result, target, selectedWorld }) => showWorld(result, target, selectedWorld));
  createEffect(() => ({ open: inspectorOpen(), tree: treeOpen(), operators: !quick() && !variablesOpen() }), ({ open }) => {
    if (!open) {
      inspectorGesture = undefined;
      return;
    }
    function updateInspectorBounds() {
      const handleWidth = inspectorDivider.offsetWidth;
      if (!handleWidth) return;
      const available = inspectorRail.getBoundingClientRect().left - mainContent.getBoundingClientRect().left - handleWidth;
      setInspectorMaxWidth(Math.max(INSPECTOR_MIN_WIDTH, Math.min(INSPECTOR_MAX_WIDTH,
        Math.floor(available - INSPECTOR_MIN_MAIN_WIDTH))));
    }
    // Main and Inspector widths change during a drag, so observe the tracks that constrain them.
    const observer = new ResizeObserver(updateInspectorBounds);
    observer.observe(workspaceShell);
    for (const panel of workspaceShell.querySelectorAll(':scope > .tree, :scope > .operator-rail')) observer.observe(panel);
    updateInspectorBounds();
    onCleanup(() => observer.disconnect());
  });

  const canEditCells = () => {
    const table = simulationInput()?.table;
    return !!table?.rows.length && table.grain !== 'group' && table.columns.some(column => !isCalculatedColumn(column) && !column.worldVarying);
  };

  return <div class="app">
    <dialog ref={batchPrompt} aria-labelledby="unsaved-cells-title" onCancel={event => { event.preventDefault(); finishBatchPrompt('stay'); }}>
      <h2 id="unsaved-cells-title">Unapplied cell edits</h2>
      <p>Apply or discard this batch before leaving the table revision.</p>
      <div class="prompt-actions">
        <button data-action="apply" onClick={() => finishBatchPrompt('apply')}>{batchApplyLabel()}</button>
        <button data-action="cancel" onClick={() => finishBatchPrompt('discard')}>Discard changes</button>
        <button autofocus onClick={() => finishBatchPrompt('stay')}>Stay</button>
      </div>
    </dialog>
    <dialog ref={samplePrompt} aria-labelledby="replace-sample-title">
      <h2 id="replace-sample-title">Replace project with sample?</h2>
      <p>Loading the synthetic sample will remove the current project and its edits.</p>
      <div class="prompt-actions">
        <button data-action="apply" onClick={replaceWithSample}>Replace project</button>
        <button data-action="cancel" autofocus onClick={() => samplePrompt?.close()}>Cancel</button>
      </div>
    </dialog>
    <dialog ref={newTableDialog} aria-labelledby="new-table-title" onClose={() => newTableTrigger?.focus()}>
      <form class="name-form" onSubmit={submitNewTable}>
        <h2 id="new-table-title">New table</h2>
        <label>Table name <input autofocus required value={newTableName()} onInput={event => {
          setNewTableName(event.currentTarget.value);
          setNewTableError('');
        }} /></label>
        <Show when={newTableError()}><p role="alert">{newTableError()}</p></Show>
        <div class="prompt-actions">
          <button type="button" onClick={() => newTableDialog.close()}>Cancel</button>
          <button type="submit" disabled={!newTableName().trim()}>Create table</button>
        </div>
      </form>
    </dialog>
    <CsvImport registerImport={open => { openCsvImport = open; }} importTable={importTable} suggestName={suggestImportName} />
    <header class="topbar"><a class="brand" href="#quick" onClick={event => { event.preventDefault(); afterBatch(() => setQuick(true)); }}><span class="logo">A</span> attainMesh</a>
      <Show when={!quick()}><a class="home-link" href="#quick" onClick={event => { event.preventDefault(); afterBatch(() => setQuick(true)); }}>Home</a></Show>
      <span class="top-project">{draft()?.project.label ?? 'No project loaded'}</span>
      <span class="local-badge">Local workspace</span>
    </header>
    <div ref={workspaceShell} class="workspace" style={{ "--inspector-width": `${inspectorWidth()}px` }}>
      <div class="panel-rail"><button aria-label={treeOpen() ? 'Collapse project tree' : 'Expand project tree'} aria-expanded={treeOpen() ? 'true' : 'false'} aria-controls="project-tree" onClick={() => setTreeOpen(!treeOpen())}><span aria-hidden="true">{treeOpen() ? '‹' : '›'}</span></button></div>
      <div ref={inspectorRail} class="panel-rail inspector-rail"><button aria-label={inspectorOpen() ? 'Collapse inspector' : 'Expand inspector'} aria-expanded={inspectorOpen() ? 'true' : 'false'} aria-controls="inspector" onClick={() => setInspectorOpen(!inspectorOpen())}><span aria-hidden="true">{inspectorOpen() ? '›' : '‹'}</span></button></div>
      <Show when={treeOpen()}><aside id="project-tree" class="side-panel tree" aria-label="Project tree">
        <div class="panel-title"><strong>Project</strong></div>
        <Show when={draft()} fallback={<p class="muted">No project assets yet.</p>}>{loaded => <>
          <p class="tree-heading">SETTINGS</p>
          <button class="tree-item" aria-current={variablesOpen() && !quick() ? 'true' : undefined} onClick={() => afterBatch(() => { setVariablesOpen(true); setQuick(false); setInspectorOpen(false); })}>Project variables</button>
          <div role="group" aria-labelledby="data-tables-heading">
            <p class="tree-heading" id="data-tables-heading">DATA TABLES</p>
            {loaded().project.tables.map(table => <button class="tree-item"
              aria-current={!quick() && !variablesOpen() && !selected() && activeTable() === table.id ? 'true' : undefined}
              onClick={() => afterBatch(() => openTable(table.id))}><OperatorIcon operation="table.source" />{table.label}</button>)}
          </div>
          <p class="tree-heading">GENERATORS</p>
          <Show when={loaded().project.generators?.length} fallback={<p class="empty">No generators</p>}>
            {loaded().project.generators?.map(asset => <button class="tree-item"
              aria-current={inspectorOpen() && assetId() === asset.id ? 'true' : undefined}
              aria-controls="inspector" onClick={() => inspectGenerator({ kind: 'asset', id: asset.id })}><OperatorIcon operation="generator.draw" />{asset.label}</button>)}
          </Show>
          <button class="tree-item" onClick={createGenerator}><OperatorIcon operation="generator.draw" />Add generator</button>
          <p class="tree-heading">PROGRAMS</p>
          {loaded().project.programs.map(program => <button class="tree-item"
            aria-current={!quick() && !variablesOpen() && program.nodes.some(node => node.id === selected()) ? 'true' : undefined}
            onClick={() => afterBatch(() => openProgram(program))}>{program.kind} program</button>)}
          <p class="tree-heading">SCENARIOS</p>{loaded().project.scenarios.map(scenario => <p class="empty">{scenario.label}</p>)}
          <p class="tree-heading">POLICIES</p><p class="empty">No policies</p>
          <p class="tree-heading">SNAPSHOTS &amp; RESULTS</p><p class="empty">No snapshots</p>
        </>}</Show>
      </aside></Show>
      <Show when={!quick() && !variablesOpen()}><OperatorToolbar newTable={openNewTable} enabled={!!simulationInput()} canEditCells={canEditCells()} create={operation => afterBatch(() => createOperator(operation))} /></Show>
      <main ref={mainContent} class={quick() ? 'content' : 'content authoring-content'}>
        <Show when={quick()}>
          <div class="breadcrumbs" aria-label="Current path">Workspace <span> / </span> {draft()?.project.label ?? 'No project'} <span> / </span> Quick</div>
          <section class="intro">
            <h1>Get started</h1>
            <button class="primary" onClick={openWorkspace}>Open workspace</button>
          </section>
          <section class="card sample-card">
            <div class="sample-icon"><OperatorIcon operation="table.source" /></div><div><h2>Synthetic sample</h2>
              <p class="muted">A local example with source data and a commercial program.</p></div>
            <button onClick={load}>Load synthetic sample</button>
          </section>
          <section class="card sample-card">
            <div class="sample-icon"><WorkspaceIcon name="import-csv" /></div>
            <div><h2>Import CSV</h2><p class="muted">Add a table from a local CSV file.</p></div>
            <button onClick={event => openCsvImport(event.currentTarget)}>Import CSV</button>
          </section>
          <section class="card sample-card">
            <div class="sample-icon"><WorkspaceIcon name="import-project" /></div>
            <div><h2>Import project</h2><p id="project-import-help" class="muted">Available once project saving and export are supported.</p></div>
            <button disabled aria-describedby="project-import-help">Import project…</button>
          </section>
          <Show when={draft()}><section class="card quick-details"><div><p class="eyebrow">PROJECT LOADED</p>
            <h2>{draft()!.project.label}</h2></div>
            <button onClick={() => openTable()}><OperatorIcon operation="table.view" />View table</button>
            <Show when={draft()!.project.programs[0]}>{program =>
              <button onClick={() => openProgram(draft()!.project.programs.find(item => item.nodes.some(node => node.id === selected())) ?? program())}>View graph →</button>
            }</Show>
            {draft()!.project.tables.map(table => <p>Table: {table.label} · {visibleColumns(table).map(column => `${column.label} (${column.type === 'money' ? `money, ${column.currency}` : column.type})`).join(', ')}</p>)}
          </section>
          <Show when={quickStarter()}>{starter =>
            <section class="card"><h2>Quick starter distribution</h2>
              <p class="muted">{draft()?.project.generators?.find(asset => starter().references.some(ref => ref.kind === 'generator' && ref.id === asset.id))?.label} · Editable attainment assumptions</p>
              <button aria-controls="inspector" onClick={() => inspectGenerator({ kind: 'binding', id: starter().id })}><OperatorIcon operation="generator.draw" />Edit starter generator</button>
            </section>
          }</Show>
          <section class="card"><h2>Simulation</h2>
            <Show when={simulationInput()}>{revision => <p>Input {revision().table.label} · {revision().table.rows.length} rows</p>}</Show>
            <label>World count <input type="number" min="1" max="100000" value={worldCount()} disabled={simulationRunning()} onInput={event => setWorldCount(event.currentTarget.valueAsNumber)} /></label>
            <label>Batch size <input type="number" min="1" max="1024" value={batchSize()} disabled={simulationRunning()} onInput={event => setBatchSize(event.currentTarget.valueAsNumber)} /></label>
            <button onClick={() => void runSimulation()} disabled={simulationRunning() || !simulationInput()}>Run simulation</button>
            <Show when={simulationRunning()}><button data-action="cancel" onClick={() => simulationRun.cancel()}>Cancel simulation</button>
              <p role="status">Processed {progress()} of {worldCount()} worlds</p></Show>
            <p aria-live="polite">{simulationMessage()}</p>
            <Show when={simulation()}>{result => <>
              <Show when={draft()?.revision !== result().manifest.projectRevision}><p>Previous run · replays captured settings</p></Show>
              <p>{result().manifest.count} worlds · {result().elapsed.toFixed(1)} ms · peak column buffers {result().peakBytes} bytes</p>
              <button onClick={() => setInspectorOpen(true)} aria-controls="inspector">Inspect simulation world</button>
            </>}</Show>
          </section>
          <section class="card"><h2>Example result</h2><p class="muted">The fixed fixture shows how a result will be presented.</p>
            <button onClick={() => void run()} disabled={running()}>Show fixture result</button></section></Show>
        </Show>
        <Show when={variablesOpen() && !quick() ? draft() : undefined}>{current => <ProjectVariables draft={current()}
          prepare={workspace.prepareVariables} commit={workspace.commitVariables} />}</Show>
        <Show when={!quick() && !variablesOpen()}>
          <TableWorkspace draft={draft()} activeDraw={activeDrawForSelection()} retryDraw={() => { void activeDrawService.retry(); }} preview={{ open: tablePreviewOpen(), world: tablePreviewWorld(), setWorld: setTablePreviewWorld,
            setOpen: open => afterBatch(() => setTablePreviewOpen(open)), completed: completedTableRun(),
            draftWorlds: Number.isInteger(worldCount()) && worldCount() >= 1 && worldCount() <= 100000 ? worldCount() : 1 }} newTable={openNewTable} openImport={element => afterBatch(() => openCsvImport(element))} importedTable={importedTable()} clearImportedTable={() => setImportedTable(undefined)} selected={selected()} selectProgram={node => afterBatch(() => selectProgram(node))} pendingOperator={pendingOperator()}
            activeTable={activeTable()} selectTable={table => afterBatch(() => selectTableUI(table))} tableSelection={tableSelection()} pathTips={pathTips()}
            renameTable={(id, name) => { const outcome = workspace.renameTable(id, name); if (outcome.kind === 'rejected') throw new Error(outcome.message); }}
            renameNode={(id, name) => { const outcome = workspace.renameNode(id, name); if (outcome.kind === 'rejected') throw new Error(outcome.message); }}
            layout={layout()} setLayout={setLayout} graphPick={graphSelectionPick()}
            selectRevision={(table, revision) => afterBatch(() => selectRevisionUI(table, revision))} editTable={editTable} openColumnFilter={openColumnFilter}
            openGenerateColumn={() => afterBatch(() => createOperator('table.generate-column'))}
            selectPreviewRow={(revision, row) => setGridPreviewRow(row === undefined ? undefined : { revision, row })}
            openCalculatedColumn={() => afterBatch(() => createOperator('table.calculate-column'))}
            openCalculation={revision => { const table = activeTable(); if (table) afterBatch(() => selectRevisionUI(table, revision)); }}
            batch={{ current: cellBatch(), start: startBatch, stage: stageCells, apply: applyBatch, cancel: cancelBatch,
              changed: batchChanged(), branches: batchBranches(), applyLabel: batchApplyLabel(), error: batchError(), diagnostics: batchDiagnostics() }} />
        </Show>
        <section class="results card" aria-label="Results and diagnostics">
          <div class="panel-title"><div><p class="eyebrow">OUTPUT</p><h2>Results &amp; diagnostics</h2></div>
            <span class="results-status" aria-live={resultsOpen() ? 'off' : 'polite'}>{running() ? 'Run active' : response()?.status === 'completed' ? 'Result available' : response() || ((draft()?.diagnostics.length ?? 0) + variableErrors().length) ? 'Diagnostics available' : 'No results'}</span><button aria-expanded={resultsOpen() ? "true" : "false"} aria-controls="results-content" onClick={() => setResultsOpen(!resultsOpen())}>{resultsOpen() ? 'Collapse' : 'Expand'}</button></div>
          <div id="results-content" hidden={!resultsOpen()}><p role="status">{status()}</p>
            <Show when={(draft()?.diagnostics.length ?? 0) + variableErrors().length > 0} fallback={<p class="muted">No diagnostics to display.</p>}>
              {variableErrors().map(error => <p>error: {error}</p>)}
              {draft()!.diagnostics.map(diagnostic => <p>{diagnostic.severity}: {diagnostic.message}</p>)}
            </Show>
          </div>
        </section>
      </main>
      <Show when={inspectorOpen()}>
        <div ref={inspectorDivider} class="inspector-resize" role="separator" aria-label="Resize inspector" aria-controls="inspector"
          aria-orientation="vertical" aria-valuemin={INSPECTOR_MIN_WIDTH} aria-valuemax={inspectorMaxWidth()}
          aria-valuenow={inspectorWidth()} aria-valuetext={`${inspectorWidth()} pixels`} tabindex={0}
          onPointerDown={startInspectorResize}
          onPointerMove={moveInspectorResize}
          onPointerUp={endInspectorResize}
          onPointerCancel={endInspectorResize}
          onLostPointerCapture={endInspectorResize}
          onKeyDown={event => {
            if (event.key === 'ArrowLeft') { event.preventDefault(); resizeInspectorBy(INSPECTOR_RESIZE_STEP); }
            else if (event.key === 'ArrowRight') { event.preventDefault(); resizeInspectorBy(-INSPECTOR_RESIZE_STEP); }
            else if (event.key === 'Home') { event.preventDefault(); setRequestedInspectorWidth(INSPECTOR_MIN_WIDTH); }
            else if (event.key === 'End') { event.preventDefault(); setRequestedInspectorWidth(inspectorMaxWidth()); }
          }} />
        <Inspector node={generatorInspection() ? undefined : selectedNode()} asset={draft()?.project.generators?.find(asset => asset.id === assetId())}
          assets={draft()?.project.generators ?? []} variables={draft()?.project.variables ?? []} binding={binding()} sources={generatorSources()} commitGenerator={editGenerator} operator={operatorSettings()} tableOperator={tableOperatorSettings()} calculation={calculationSettings()} tableTransform={tableTransformSettings()} generate={generateSettings()} cellBatch={selectedBatch()} editingCells={!!cellBatch()} pendingCellBatch={pendingOperator()?.operation === 'table.edit-cells'} tableInputPicker={tableInputPicker()} filterHandoff={filterHandoff()} group={inspectorGroup()} saveGroup={saveGroup} cancelGroup={cancelOperator}
          simulation={simulation()?.manifest} draftRevision={draft()?.revision} pendingOperator={!quick() && !!pendingOperator()} world={world()} setWorld={setWorld} replay={replay()} replayError={replayError()}
          replayWorld={() => showWorld(simulation(), replayTarget(), world(), false)} closeInspector={() => setInspectorOpen(false)}
          nodeNumbering={draft()?.project.nodeNumbering} graphPick={graphPickController} />
      </Show>
    </div>
  </div>;
}
render(() => <App />, document.getElementById('app')!);

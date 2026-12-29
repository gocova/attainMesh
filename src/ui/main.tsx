import type { GenerateSettings } from './generated-column-inspector.tsx';
import { render } from '@solidjs/web';
import { createEffect, createMemo, createSignal, lazy, Show } from 'solid-js';
import type { ColumnId, Draft, Edge, GeneratorId, InputTable, Node, NodeId, Program, ProjectId, Revision, TableId } from '../model/project.ts';
import { createSampleDraft, fixtureService, quickGeneratorNode, sampleRequest } from '../services/fixture.ts';
import { defaultDistribution } from '../core/generators.ts';
import { commitGeneratorCommand, generatorVariableErrors, type GeneratorCommand } from '../model/generator.ts';
import { captureProjectExecution, commitTableCommand, getTableRevision, isSourceEditLineage, planProjectExecution, renameGraphNode, renameTable, restoreTableRevision, revisionLabels, seedTableGraph, tableExecutionSources, updateTableJoin, validateTableName } from '../model/table-graph.ts';
import { executeUnified } from '../core/unified.ts';
import { simulationLimits } from '../services/simulation.ts';
import { parseTypedValue, replaceTable, visibleCell, visibleColumns, type CellEdit, type TableCommand } from '../model/table.ts';
import { entityInputOperators, operatorDetails, tableCommandDraft } from './operator-catalog.ts';
import { OperatorIcon, OperatorToolbar, WorkspaceIcon } from './operator-icons.tsx';
import type { CellBatch } from './table.tsx';
import type { WorkspaceLayout } from './table-workspace.tsx';
import type { TableTransformSettings } from './table-transform-inspector.tsx';
import { acceptsResponse, matchesDraft, type JobId, type RunResponse } from '../services/run.ts';
import { makeManifest, workerTask, type ReplayValue, type SimulationManifest } from '../services/simulation.ts';
import CsvImport from './csv-import.tsx';
import './style.css';

const ProjectVariables = lazy(() => import('./project-variables.tsx'));

const TableWorkspace = lazy(() => import('./table-workspace.tsx'));
const Inspector = lazy(() => import('./inspector.tsx'));
type GeneratorInspection = { kind: 'asset'; id: GeneratorId } | { kind: 'binding'; id: NodeId };
type SimulationResult = { manifest: SimulationManifest; elapsed: number; peakBytes: number; lastWorld: readonly ReplayValue[] };
type WorldPreview = { value: ReplayValue; origin: 'batch' | 'replay' };
const authoringScope = { seed: 'simulation-v1', worlds: { id: 'simulation-worlds', keys: ['world:0'] } };
const cellAddress = (edit: CellEdit) => JSON.stringify([edit.rowId, edit.columnId]);

function App() {
  const [draft, setDraft] = createSignal<Draft>();
  const [activeTable, setActiveTable] = createSignal<TableId>();
  const [layout, setLayout] = createSignal<WorkspaceLayout>('both');
  const [pathTips, setPathTips] = createSignal<Readonly<Partial<Record<TableId, string>>>>({});
  const [tableSelection, setTableSelection] = createSignal<Readonly<Partial<Record<TableId, string>>>>({});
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
  const [cellBatch, setCellBatch] = createSignal<CellBatch>();
  const [batchError, setBatchError] = createSignal('');
  let batchPrompt: HTMLDialogElement | undefined;
  let samplePrompt: HTMLDialogElement | undefined;
  let leaveBatch: (() => void) | undefined;

  function cancelBatch() {
    setCellBatch(undefined);
    setBatchError('');
    if (pendingOperator()?.operation === 'table.edit-cells') cancelOperator();
  }

  function startBatch(table: TableId, revisionId: string, reopen = false) {
    const current = draft();
    if (!current) return false;
    const revision = getTableRevision(current, table, revisionId);
    const command = current.project.tableGraph?.nodes.find(node => node.output === revisionId)?.command;
    const input = reopen && revision?.parent ? getTableRevision(current, table, revision.parent) : revision;
    if (!input || input.table.grain === 'group' || (reopen && command?.kind !== 'edit-cells')) return false;
    if (pendingOperator()) cancelOperator();
    setLayout(layout => layout === 'node' ? 'both' : layout);
    setBatchError('');
    setCellBatch({
      input, replacing: reopen ? revisionId : undefined,
      edits: reopen && command?.kind === 'edit-cells' ? command.edits : [],
    });
    return true;
  }

  function stageCells(updates: readonly CellEdit[]) {
    const batch = cellBatch();
    if (!batch) return;
    const edits = new Map(batch.edits.map(edit => [cellAddress(edit), edit]));
    const columns = new Map(batch.input.table.columns.map(column => [column.id, column]));
    const rows = new Map(batch.input.table.rows.map(row => [row.key, row]));
    for (const edit of updates) {
      const column = columns.get(edit.columnId)!;
      const row = rows.get(edit.rowId);
      const original = row && visibleCell(row, edit.columnId);
      const address = cellAddress(edit);
      let matchesInput = edit.value === null && original == null;
      if (edit.value !== null) {
        try { matchesInput = parseTypedValue(edit.value, column.type) === original; }
        catch { /* Retain invalid input so the user can correct it. */ }
      }
      if (matchesInput) edits.delete(address);
      else edits.set(address, edit);
    }
    setCellBatch({ ...batch, edits: [...edits.values()] });
    setBatchError('');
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

  const batchChanged = () => {
    const batch = cellBatch();
    if (!batch) return false;
    if (!batch.replacing) return batch.edits.length > 0;
    const previous = draft()?.project.tableGraph?.nodes.find(node => node.output === batch.replacing)?.command;
    if (previous?.kind !== 'edit-cells' || previous.edits.length !== batch.edits.length) return true;
    const values = new Map(previous.edits.map(edit => [cellAddress(edit), edit.value]));
    return batch.edits.some(edit => values.get(cellAddress(edit)) !== edit.value);
  };

  const batchBranches = () => {
    const replacing = cellBatch()?.replacing;
    const project = draft()?.project;
    if (!replacing || !project) return false;
    const original = project.tableGraph?.nodes.find(node => node.output === replacing);
    return !!project.tableGraph?.nodes.some(node => node.input === replacing || node.inputB === replacing) ||
      project.programs.some(program =>
        program.nodes.some(node => node.execution?.tableInput?.revision === replacing) ||
        program.edges.some(edge => edge.from.node === original?.id));
  };

  const batchApplyLabel = () => batchBranches() ? 'Apply as new branch' : 'Apply';

  function applyBatch() {
    const batch = cellBatch();
    if (!batch || !batchChanged()) return false;
    try {
      editTable(batch.input.tableId, { kind: 'edit-cells', edits: batch.edits }, batch.replacing, pendingOperator()?.operation === 'table.edit-cells' ? pendingOperator()?.id : undefined, batch.replacing ?? batch.input.id);
      cancelBatch();
      return true;
    } catch (error) {
      setBatchError(error instanceof Error ? error.message : 'Cell edits could not be applied.');
      return false;
    }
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

  let simulationController: AbortController | undefined;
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

  function importTable(table: InputTable) {
    addTable(table);
    setImportedTable(table.id);
  }

  function addTable(table: InputTable) {
    const current = draft() ?? {
      revision: 0 as Revision,
      diagnostics: [],
      project: {
        id: crypto.randomUUID() as ProjectId, label: 'Untitled project',
        tables: [], programs: [], scenarios: [], policies: [],
      },
    };
    const label = validateTableName(current.project.tables, table.label);
    commitDraft(replaceTable(current, { ...table, label }));
    setQuick(false);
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

  function createTable(label: string) {
    addTable({
      id: crypto.randomUUID() as TableId,
      label,
      columns: [{ id: crypto.randomUUID() as ColumnId, label: 'Column 1', type: 'text' }],
      rows: [],
    });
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
      createTable(newTableName());
      newTableDialog.close();
    } catch (cause) {
      setNewTableError(cause instanceof Error ? cause.message : 'Unable to create the table.');
    }
  }

  function openWorkspace() {
    setVariablesOpen(false);
    if (!draft()?.project.tables.length) createTable(suggestNewTableName());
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
    setTableSelection({}); setPathTips({});
    selectTable(sample.project.tables[0]?.id);
    setLayout('both');
    resetTablePreview();
    commitDraft(sample);
  }

  function resetTablePreview() {
    setCompletedTableRun(undefined);
    setTablePreviewWorld(0);
    setTablePreviewOpen(false);
  }

  function commitDraft(next: Draft, keepCompletedRun = false) {
    if (draft()?.project.id !== next.project.id) resetTablePreview();
    controller?.abort();
    simulationController?.abort();
    replayController?.abort();
    simulationController = undefined;
    replayController = undefined;
    setSimulationRunning(false);
    if (!keepCompletedRun) setSimulation(undefined);
    setReplay(undefined);
    setReplayError('');
    setSimulationMessage('');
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
    setVariablesOpen(false);
    setPendingOperator(undefined);
    setFilterHandoff(undefined);
    setActiveTable(table);
    setGeneratorInspection(undefined);
    setSelected(undefined);
    setLayout(current => current === 'node' ? 'both' : current);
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
    const current = draft();
    if (!current) throw new Error('Load a project first.');
    const next = commitGeneratorCommand(current, command);
    if (next !== current) commitDraft(next);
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
    selectTable(table);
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

  function showRevision(table: TableId, revision: string) {
    selectTable(table);
    setTableSelection(current => ({ ...current, [table]: revision }));
  }

  function selectRevision(table: TableId, revision: string) {
    const current = draft();
    const graph = current?.project.tableGraph;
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
    const head = revisions.get(graph?.heads[table] ?? '');
    const target = revisions.get(revision)!;
    const graphNode = graph?.nodes.find(item => item.id === target.nodeId);
    // Stepping across a deletion on the active path moves the committed table head.
    if (current && head && head.id === tableSelection()[table]) {
      const undo = head.parent === revision && graph?.nodes.some(node => node.id === head.nodeId && node.operation === 'remove-row');
      const redo = onPath && target.parent === head.id && graphNode?.operation === 'remove-row';
      if (undo || redo) commitDraft(restoreTableRevision(current, table, revision));
    }
    showRevision(table, revision);
    if (graphNode?.command) setInspectorOpen(true);
  }
  function editTable(table: TableId, action: TableCommand, revisedOutput?: string, nodeId?: NodeId, inputRevision?: string, inputB?: string, label?: string): InputTable {
    const current = draft();
    if (!current) throw new Error('No project loaded.');
    const input = getTableRevision(current, table, inputRevision ?? tableSelection()[table]);
    if (!input) throw new Error('Table revision not found.');
    if (revisedOutput !== undefined && revisedOutput !== input.id) throw new Error('The selected revision changed; reopen the editor.');
    const next = commitTableCommand(current, table, input.id, action, () => crypto.randomUUID(), { nodeId, inputB, label, replaceFilter: revisedOutput !== undefined && action.kind === 'filter', replaceCalculation: revisedOutput !== undefined && action.kind === 'calculate-column', replaceGroup: revisedOutput !== undefined && action.kind === 'group-by', replaceCells: revisedOutput !== undefined && action.kind === 'edit-cells' });
    if (next === current) return input.table;
    const output = getTableRevision(next, table)!;
    commitDraft(next);
    setPathTips(current => ({ ...current, [table]: output.id }));
    showRevision(table, output.id);
    return output.table;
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
    const graph = draft()?.project.tableGraph;
    return graph && revisionLabels(graph);
  });
  const revisionLabel = (id: string, fallback: string) => inputLabels()?.get(id) ?? fallback;

  const tableInputPicker = () => {
    const pending = pendingOperator(), graph = draft()?.project.tableGraph;
    if (!graph || !pending?.tableInput || pending.operation === 'table.resize' || pending.operation === 'table.join' || pending.operation === 'table.concat' || pending.operation === 'table.sort-rows' || pending.operation === 'table.generate-column') return;
    const sourceRows = pending.operation === 'table.add-row' || pending.operation === 'table.remove-row';
    const options: { id: string; label: string }[] = [];
    for (const revision of graph.revisions) {
      if (!sourceRows || isSourceEditLineage(graph, revision.tableId, revision.id)) {
        options.push({ id: revision.id, label: revisionLabel(revision.id, revision.table.label) });
      }
    }
    return {
      title: operatorDetails(pending.operation)?.label ?? pending.operation,
      selected: pending.tableInput.revision ?? '',
      options,
      change: (id: string) => setPendingOperator(operator => operator?.id === pending.id
        ? { ...operator, tableInput: { revision: id || undefined } } : operator),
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
      key: pending?.id ?? revision!.id, kind, options,
      inputA: pending?.tableInput?.revision ?? node?.input ?? '',
      inputB: node?.inputB,
      command: command?.kind === 'resize' || command?.kind === 'join' || command?.kind === 'concat' || command?.kind === 'sort-rows' ? command : undefined,
      cancel: cancelOperator,
      save: (action, inputA, inputB, branch) => {
        const input = options.find(item => item.revision.id === inputA)?.revision;
        if (!input) throw new Error('Select an input revision.');
        if (node && action.kind === 'join' && !branch) {
          const next = updateTableJoin(current, node.id, inputA, inputB, action);
          if (next !== current) commitDraft(next);
          return;
        }
        if (!branch && node?.input === inputA && (node.inputB ?? '') === inputB && JSON.stringify(action) === JSON.stringify(command)) return;
        editTable(input.tableId, action, undefined, pending?.id, input.id, inputB || undefined, node?.label);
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

  const tableOperatorSettings = () => {
    const current = draft(), table = activeTable(), pending = pendingOperator();
    if (!current || !table || generatorInspection()) return;
    const revision = getTableRevision(current, table, tableSelection()[table]);
    const template = pending && tableCommandDraft(pending.operation);
    const chosen = draftInput();
    if (template && chosen) return {
      key: `${pending.id}:${chosen.id}`, input: chosen.table, inputLabel: revisionLabel(chosen.id, chosen.table.label), cancel: cancelOperator,
      command: template.kind === 'add-row' ? { ...template, rowId: pending.id }
        : template.kind === 'add-column' || template.kind === 'calculate-column' ? { ...template, id: pending.id }
        : template.kind === 'filter' ? { ...template, column: chosen.table.columns.find(column => column.id === pending.filterColumn)?.id ?? '' }
        : template,
      save: (command: TableCommand) => {
        const output = editTable(chosen.tableId, command, undefined, pending.id, chosen.id);
        cancelOperator();
        return output;
      },
    };
    if (selected()) return;
    const node = current.project.tableGraph?.nodes.find(item => item.id === revision?.nodeId);
    const command = node?.command;
    if (!revision?.parent || !command || command.kind === 'group-by' || command.kind === 'edit-cells' || command.kind === 'resize' || command.kind === 'join' || command.kind === 'concat' || command.kind === 'sort-rows' || command.kind === 'generate-column') return;
    const input = getTableRevision(current, table, revision.parent);
    if (!input) return;
    return {
      key: revision.id, command, input: input.table, inputLabel: revisionLabel(input.id, input.table.label),
      save: (replacement: TableCommand) => {
        if (draft() !== current || getTableRevision(current, table, tableSelection()[table])?.id !== revision.id) {
          throw new Error('The selected revision changed.');
        }
        if (JSON.stringify(replacement) === JSON.stringify(command)) return;
        if (replacement.kind === 'filter' || replacement.kind === 'calculate-column') {
          return editTable(table, replacement, revision.id);
        }
        const next = commitTableCommand(current, table, input.id, replacement, () => crypto.randomUUID(), { label: node?.label });
        if (next === current) return;
        const output = getTableRevision(next, table)!;
        commitDraft(next);
        setPathTips(tips => ({ ...tips, [table]: output.id }));
        showRevision(table, output.id);
      },
    };
  };

  function saveGroup(command: Extract<TableCommand, { kind: 'group-by' }>) {
    const chosen = draftInput(), pending = pendingOperator();
    const table = chosen?.tableId ?? activeTable();
    if (!table) throw new Error('The active table is unavailable.');
    const group = inspectorGroup();
    if (!group) throw new Error('The selected revision changed.');
    editTable(table, command, group.command ? group.key : undefined, pending?.id, chosen?.id);
    if (pending) cancelOperator();
  }

  function createOperator(operation: string, filterColumn?: ColumnId) {
    const revision = simulationInput(), current = draft(), upstream = selectedNode();
    const graph = current?.project.tableGraph;
    if (!revision || !current || !graph) return;
    setGeneratorInspection(undefined);
    setFilterHandoff(undefined);
    const id = crypto.randomUUID() as NodeId;
    if (operation === 'table.edit-cells') {
      showRevision(revision.tableId, revision.id);
      if (startBatch(revision.tableId, revision.id)) {
        setPendingOperator({ id, operation });
        setInspectorOpen(true);
      }
      return;
    }
    const transform = operation === 'table.resize' || operation === 'table.join' || operation === 'table.concat' || operation === 'table.sort-rows' || operation === 'table.generate-column';
    const tableCommand = transform || operation === 'table.group-by' || !!tableCommandDraft(operation);
    const sourceRows = operation === 'table.add-row' || operation === 'table.remove-row';
    const canUseRevision = !upstream && (!sourceRows || isSourceEditLineage(graph, revision.tableId, revision.id));
    const tableInput = tableCommand ? { revision: transform || canUseRevision ? revision.id : undefined } : undefined;
    let upstreamId = upstream?.id;
    if (upstreamId && entityInputOperators.has(operation)) {
      try {
        const snapshot = captureProjectExecution(current.project, revision.tableId, revision.id);
        const schema = planProjectExecution(snapshot, authoringScope, upstreamId).plan.schemas.get(upstreamId);
        if (!schema || (schema.kind === 'column' && !schema.column.entity)) upstreamId = undefined;
      } catch {
        upstreamId = undefined;
      }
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
    return {
      key: pending?.id ?? selectedRevision!.id,
      id: recipe?.id ?? pending!.id as string as ColumnId,
      input, recipe, variables: current.project.variables ?? [],
      revisions: graph.revisions.filter(revision => revision.id !== selectedRevision?.id || !recipe)
        .map(revision => ({ id: revision.id, label: revisionLabel(revision.id, revision.table.label), columns: revision.table.columns })),
      save: (revision, command) => {
        const source = graph.revisions.find(item => item.id === revision);
        if (!source) throw new Error('Choose an input revision.');
        if (!pending && source.id === input && JSON.stringify(recipe) === JSON.stringify(command)) return;
        editTable(source.tableId, command, undefined, pending?.id, source.id, undefined, command.label);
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
    if (command?.kind === 'filter' && command.column === column) selectRevision(revision.tableId, revision.id);
    else createOperator('table.filter', column);
    setFilterHandoff(() => output => {
      setFilterHandoff(undefined);
      finish(output);
    });
  }

  function saveOperator(node: Node, program: Program, edges: readonly Edge[]) {
    const current = draft(), table = activeTable();
    if (!current || !table) throw new Error('Select a table before applying an operator.');
    const revision = getTableRevision(current, table, tableSelection()[table]);
    if (!revision) throw new Error('The selected table revision is unavailable.');
    const nodes = program.nodes.some(item => item.id === node.id)
      ? program.nodes.map(item => item.id === node.id ? node : item) : [...program.nodes, node];
    const updated = { ...program, nodes, edges: [...program.edges.filter(edge => edge.to.node !== node.id), ...edges] };
    const programs = current.project.programs.some(item => item.id === program.id)
      ? current.project.programs.map(item => item.id === program.id ? updated : item) : [...current.project.programs, updated];
    const project = { ...current.project, programs };
    const snapshot = captureProjectExecution(project, table, revision.id);
    const full = planProjectExecution(snapshot, authoringScope);
    const failure = full.plan.diagnostics.find(item => item.severity === 'error');
    if (failure) throw new Error(failure.message);
    const compiled = planProjectExecution(snapshot, authoringScope, node.id);
    const result = executeUnified(compiled.plan, tableExecutionSources(compiled), simulationLimits);
    const invalid = result.diagnostics.find(item => item.severity === 'error');
    if (invalid) throw new Error(invalid.message);
    commitDraft({ ...current, project, revision: (current.revision + 1) as Draft['revision'] });
    setPendingOperator(undefined);
    setSelected(node.id);
  }

  const operatorSettings = () => {
    const current = draft(), pending = pendingOperator(), node = selectedNode();
    if (!current || generatorInspection() || pending?.operation === 'table.edit-cells' || pending?.tableInput || (!pending && !node?.execution)) return;
    const selection = pending ?? node!;
    return { project: current.project, operation: selection.operation, id: selection.id,
      activeTable: activeTable(), upstream: pending?.upstream, selectedRevision: pending?.upstreamRevision, node, save: saveOperator,
      cancel: pending ? cancelOperator : undefined };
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
    simulationController?.abort();
    replayController?.abort();
    const task = new AbortController();
    simulationController = task;
    setSimulation(undefined); setReplay(undefined); setProgress(0);
    setSimulationRunning(true); setSimulationMessage('');
    try {
      const result = await workerTask({ kind: 'run', manifest }, task.signal, value => {
        if (simulationController === task) setProgress(value);
      });
      const latest = draft();
      if (simulationController !== task || task.signal.aborted || !latest || !matchesDraft(manifest, latest)) return;
      setWorld(manifest.count - 1);
      setSimulation({ manifest, elapsed: result.elapsed, peakBytes: result.peakBytes, lastWorld: result.lastWorld });
      setCompletedTableRun(manifest);
      setSimulationMessage('Simulation complete.');
    } catch (cause) {
      if (simulationController === task) setSimulationMessage(task.signal.aborted ? 'Simulation cancelled.' : cause instanceof Error ? cause.message : 'Simulation failed.');
    } finally {
      if (simulationController === task) {
        simulationController = undefined;
        setSimulationRunning(false);
      }
    }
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
  const replayTarget = () => {
    if (quick()) return binding()?.id ?? simulation()?.manifest.defaultNode;
    if (pendingOperator()) return;
    return selectedNode()?.id ?? simulationInput()?.nodeId ?? simulation()?.manifest.defaultNode;
  };
  createEffect(() => ({ result: inspectorOpen() ? simulation() : undefined, target: replayTarget(), selectedWorld: world() }),
    ({ result, target, selectedWorld }) => showWorld(result, target, selectedWorld));

  const canEditCells = () => {
    const table = simulationInput()?.table;
    return !!table?.rows.length && table.grain !== 'group' && table.columns.some(column => !column.calculation && !column.worldVarying);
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
    <div class="workspace">
      <div class="panel-rail"><button aria-label={treeOpen() ? 'Collapse project tree' : 'Expand project tree'} aria-expanded={treeOpen() ? 'true' : 'false'} aria-controls="project-tree" onClick={() => setTreeOpen(!treeOpen())}><span aria-hidden="true">{treeOpen() ? '‹' : '›'}</span></button></div>
      <div class="panel-rail inspector-rail"><button aria-label={inspectorOpen() ? 'Collapse inspector' : 'Expand inspector'} aria-expanded={inspectorOpen() ? 'true' : 'false'} aria-controls="inspector" onClick={() => setInspectorOpen(!inspectorOpen())}><span aria-hidden="true">{inspectorOpen() ? '›' : '‹'}</span></button></div>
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
      <main class={quick() ? 'content' : 'content authoring-content'}>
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
            <Show when={simulationRunning()}><button data-action="cancel" onClick={() => simulationController?.abort()}>Cancel simulation</button>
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
        <Show when={variablesOpen() && !quick() ? draft() : undefined}>{current => <ProjectVariables draft={current()} commit={next => commitDraft(next, true)} />}</Show>
        <Show when={!quick() && !variablesOpen()}>
          <TableWorkspace draft={draft()} preview={{ open: tablePreviewOpen(), world: tablePreviewWorld(), setWorld: setTablePreviewWorld,
            setOpen: open => afterBatch(() => setTablePreviewOpen(open)), completed: completedTableRun(),
            draftWorlds: Number.isInteger(worldCount()) && worldCount() >= 1 && worldCount() <= 100000 ? worldCount() : 1 }} newTable={openNewTable} openImport={element => afterBatch(() => openCsvImport(element))} importedTable={importedTable()} clearImportedTable={() => setImportedTable(undefined)} selected={selected()} selectProgram={node => afterBatch(() => selectProgram(node))} pendingOperator={pendingOperator()}
            activeTable={activeTable()} selectTable={table => afterBatch(() => selectTable(table))} tableSelection={tableSelection()} pathTips={pathTips()}
            renameTable={(id, name) => { const current = draft(); if (current) { const next = renameTable(current, id, name); if (next !== current) commitDraft(next); } }}
            renameNode={(id, name) => { const current = draft(); if (current) { const next = renameGraphNode(current, id, name); if (next !== current) commitDraft(next); } }}
            layout={layout()} setLayout={setLayout}
            selectRevision={(table, revision) => afterBatch(() => selectRevision(table, revision))} editTable={editTable} openColumnFilter={openColumnFilter} openGenerateColumn={() => afterBatch(() => createOperator('table.generate-column'))}
            batch={{ current: cellBatch(), start: startBatch, stage: stageCells, apply: applyBatch, cancel: cancelBatch,
              changed: batchChanged(), branches: batchBranches(), applyLabel: batchApplyLabel(), error: batchError() }} />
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
      <Show when={inspectorOpen()}><Inspector node={generatorInspection() ? undefined : selectedNode()} asset={draft()?.project.generators?.find(asset => asset.id === assetId())}
        assets={draft()?.project.generators ?? []} variables={draft()?.project.variables ?? []} binding={binding()} sources={generatorSources()} commitGenerator={editGenerator} operator={operatorSettings()} tableOperator={tableOperatorSettings()} tableTransform={tableTransformSettings()} generate={generateSettings()} cellBatch={selectedBatch()} editingCells={!!cellBatch()} pendingCellBatch={pendingOperator()?.operation === 'table.edit-cells'} tableInputPicker={tableInputPicker()} filterHandoff={filterHandoff()} group={inspectorGroup()} saveGroup={saveGroup} cancelGroup={cancelOperator}
        simulation={simulation()?.manifest} draftRevision={draft()?.revision} pendingOperator={!quick() && !!pendingOperator()} world={world()} setWorld={setWorld} replay={replay()} replayError={replayError()}
        replayWorld={() => showWorld(simulation(), replayTarget(), world(), false)} /></Show>
    </div>
  </div>;
}
render(() => <App />, document.getElementById('app')!);

import type { ColumnId, Draft, Edge, InputTable, Node, NodeId, Program, ProjectId, Revision, TableId, VariableId } from '../model/project.ts';
import {
  commitTableCommand, refreshTableGraphForVariables, renameGraphNode as renameGraphNodeDraft, renameTable as renameTableDraft,
  restoreTableRevision, seedTableGraph, validateTableName,
} from '../model/table-graph.ts';
import { replaceTable, sameTableCommand, type JoinCommand, type TableCommand } from '../model/table.ts';
import { getTableRevision, type TableRevision } from '../model/table-history.ts';
import { commitGeneratorCommand, parameterAddress, type GeneratorCommand, type VariableBinding } from '../model/generator.ts';
import { editVariables, type VariableEdit } from '../model/variables.ts';
import { captureProjectExecution, planProjectExecution, tableExecutionSources } from '../compiler/table-compiler.ts';
import { executeUnified } from '../core/unified.ts';
import { applyCellBatch, type CellBatch, type CellBatchOutcome } from './cell-batch.ts';
import { saveJoin as applyJoinUpdate, type JoinEditBasis } from './join.ts';

/** The logical selection the shell mirrors: the active table, each table's selected revision, and its browsed path tip. */
export interface WorkspaceSelection {
  readonly activeTable?: TableId;
  readonly revisions: Readonly<Partial<Record<TableId, string>>>;
  readonly tips: Readonly<Partial<Record<TableId, string>>>;
}

export interface WorkspaceState {
  readonly draft?: Draft;
  readonly selection: WorkspaceSelection;
}

type WorkspaceListener = (state: WorkspaceState) => void;

/**
 * The run port. Publication calls it exactly once per committed publication; no-ops, rejections,
 * and selection-only transitions never call it. `'captured-completed'` retains a captured
 * completed result so replay can keep using its captured settings.
 */
export interface WorkspaceRuns {
  invalidate(retain?: 'captured-completed'): void;
}

export interface WorkspacePorts {
  readonly makeId: () => string;
  readonly runs: WorkspaceRuns;
  /** Execution limits for program validation, injected by the composition root. */
  readonly limits: { readonly tableRows: number; readonly columnBytes: number };
}

export type WorkspaceOutcome =
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'committed' }
  | { readonly kind: 'rejected'; readonly message: string };

type ProgramSaveOutcome =
  | { readonly kind: 'unchanged' | 'committed'; readonly program: Program }
  | { readonly kind: 'rejected'; readonly message: string };

export type TableCommandOutcome =
  | { readonly kind: 'unchanged'; readonly table: InputTable }
  | { readonly kind: 'committed'; readonly table: InputTable; readonly revision: TableRevision }
  | { readonly kind: 'rejected'; readonly message: string };

export type SelectionOutcome =
  | { readonly kind: 'selected'; readonly hasCommand: boolean }
  | { readonly kind: 'committed'; readonly hasCommand: boolean }
  | { readonly kind: 'rejected'; readonly message: string };

export type TableCommandIntent = {
  /** Toolbar operator id for a new node; omitted when editing an existing node in place. */
  readonly nodeId?: NodeId;
  readonly inputB?: string;
  readonly label?: string;
  /** Explicit input revision (operator pickers); defaults to the logical selection for the table. */
  readonly inputRevision?: string;
  /** The observed selected revision id for in-place replaces of filter, calculation, group, and cell commands. */
  readonly replacing?: string;
  /** Input basis observed when the editor opened; a stale basis is rejected. */
  readonly observed?: TableRevision;
  /** Second input basis observed when the editor opened. */
  readonly observedB?: TableRevision;
  /** Existing output whose command the editor is reopening. */
  readonly editedOutput?: TableRevision;
  /** A deliberate sibling of an identical transform; skips no-op equality. */
  readonly branch?: boolean;
};

export type JoinSaveIntent = {
  readonly nodeId: NodeId;
  readonly inputA: string;
  readonly inputB: string;
  readonly command: JoinCommand;
  /** The join editor's observed basis. */
  readonly basis: JoinEditBasis;
};

/** A prepared variable edit: applied only while the observed draft is still current. */
export interface VariableChange {
  readonly before: Draft;
  readonly after: Draft;
  readonly impacts: readonly string[];
}

const authoringScope = { seed: 'simulation-v1', worlds: { id: 'simulation-worlds', keys: ['world:0'] } };
const sameCommand = (a: TableCommand, b: TableCommand) => sameTableCommand(a, b);

/**
 * The workspace boundary for every live draft write and head-changing action. The shell owns
 * presentation only: dialogs, focus, navigation resets, CSV handling, and run presentation.
 */
export function createWorkspace(ports: WorkspacePorts) {
  const listeners = new Set<WorkspaceListener>();
  let state: WorkspaceState = { selection: { revisions: {}, tips: {} } };

  function notify() {
    for (const listener of listeners) listener(state);
  }

  /** Publish the draft, graph heads, and logical selection as one consistent transition. */
  function publish(next: Draft, options: { reveal?: { table: TableId; revision: string; moveTip?: boolean }; reset?: boolean; retain?: 'captured-completed' } = {}) {
    const seeded = seedTableGraph(next, ports.makeId);
    const previous = state;
    const previousTables = previous.draft?.project.tables ?? [];
    const tables = seeded.project.tables;
    const projectChanged = previous.draft !== undefined && previous.draft.project.id !== seeded.project.id;
    let selection = previous.selection;
    if (options.reset || projectChanged) {
      selection = { activeTable: tables[0]?.id, revisions: {}, tips: {} };
    } else {
      const added = tables.find(table => !previousTables.some(old => old.id === table.id));
      if (added !== undefined || !tables.some(table => table.id === selection.activeTable)) {
        selection = { ...selection, activeTable: (added ?? tables[0])?.id };
      }
    }
    const reveal = options.reveal;
    if (reveal !== undefined && tables.some(table => table.id === reveal.table)) {
      const { table, revision, moveTip } = reveal;
      selection = {
        ...selection, activeTable: table,
        revisions: { ...selection.revisions, [table]: revision },
        tips: moveTip ? { ...selection.tips, [table]: revision } : selection.tips,
      };
    }
    state = { draft: seeded, selection };
    ports.runs.invalidate(options.retain);
    notify();
  }

  const rejected = (message: string) => ({ kind: 'rejected' as const, message });

  function attachTable(table: InputTable): WorkspaceOutcome {
    const current = state.draft ?? {
      revision: 0 as Revision, diagnostics: [],
      project: { id: ports.makeId() as ProjectId, label: 'Untitled project', tables: [], programs: [], scenarios: [], policies: [] },
    };
    let labeled: InputTable;
    try {
      labeled = { ...table, label: validateTableName(current.project.tables, table.label) };
    } catch (cause) {
      return rejected(cause instanceof Error ? cause.message : 'Unable to add the table.');
    }
    publish(replaceTable(current, labeled));
    return { kind: 'committed' };
  }

  function applyTableCommand(table: TableId, command: TableCommand, intent?: TableCommandIntent): TableCommandOutcome {
    const current = state.draft;
    if (!current) return { kind: 'rejected', message: 'No project loaded.' };
    const graph = current.project.tableGraph;
    const input = getTableRevision(current, table, intent?.inputRevision ?? state.selection.revisions[table]);
    if (!input) return { kind: 'rejected', message: 'Table revision not found.' };
    if (intent?.observed !== undefined && input !== intent.observed) {
      return { kind: 'rejected', message: 'The selected revision changed; reopen the editor.' };
    }
    if (intent?.replacing !== undefined && input.id !== intent.replacing) {
      return { kind: 'rejected', message: 'The selected revision changed; reopen the editor.' };
    }
    const right = intent?.inputB !== undefined ? graph?.revisions.find(revision => revision.id === intent.inputB) : undefined;
    if (intent?.inputB !== undefined && !right) return { kind: 'rejected', message: 'Select a revision for Table B.' };
    if (intent?.observedB !== undefined && right !== intent.observedB) {
      return { kind: 'rejected', message: 'The second input changed; reopen the editor.' };
    }
    const edited = intent?.editedOutput;
    if (intent && edited !== undefined) {
      const selected = getTableRevision(current, edited.tableId, state.selection.revisions[edited.tableId]);
      if (state.selection.activeTable !== edited.tableId || selected !== edited) {
        return { kind: 'rejected', message: 'The selected revision changed; reopen the editor.' };
      }
      const node = graph?.nodes.find(item => item.id === edited.nodeId);
      if (intent.branch !== true && node?.command !== undefined && node.input === input.id &&
          node.inputB === intent.inputB && sameCommand(node.command, command)) {
        return { kind: 'unchanged', table: edited.table };
      }
    }
    let next: Draft;
    try {
      next = commitTableCommand(current, table, input.id, command, ports.makeId, {
        nodeId: intent?.nodeId, inputB: intent?.inputB, label: intent?.label,
        replaceFilter: intent?.replacing !== undefined && command.kind === 'filter',
        replaceCalculation: intent?.replacing !== undefined && command.kind === 'calculate-column',
        replaceGroup: intent?.replacing !== undefined && command.kind === 'group-by',
        replaceCells: intent?.replacing !== undefined && command.kind === 'edit-cells',
      });
    } catch (cause) {
      return { kind: 'rejected', message: cause instanceof Error ? cause.message : 'The table edit could not be applied.' };
    }
    if (next === current) return { kind: 'unchanged', table: input.table };
    const output = getTableRevision(next, table);
    if (!output) return { kind: 'rejected', message: 'The table output is unavailable.' };
    publish(next, { reveal: { table, revision: output.id, moveTip: true } });
    return { kind: 'committed', table: output.table, revision: output };
  }

  return {
    /** Read the current draft and selection together; the shell mirrors transitions through observe. */
    snapshot: (): WorkspaceState => state,
    observe(listener: WorkspaceListener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** Attach a parsed CSV table, or create the first table of a new project. */
    attachTable,
    createTable(label: string): WorkspaceOutcome {
      return attachTable({
        id: ports.makeId() as TableId, label,
        columns: [{ id: ports.makeId() as ColumnId, label: 'Column 1', type: 'text' }],
        rows: [],
      });
    },

    renameTable(id: TableId, name: string): WorkspaceOutcome {
      const current = state.draft;
      if (!current) return rejected('No project loaded.');
      let next: Draft;
      try { next = renameTableDraft(current, id, name); }
      catch (cause) { return rejected(cause instanceof Error ? cause.message : 'Unable to rename the table.'); }
      if (next === current) return { kind: 'unchanged' };
      publish(next);
      return { kind: 'committed' };
    },

    renameNode(id: NodeId, name: string): WorkspaceOutcome {
      const current = state.draft;
      if (!current) return rejected('No project loaded.');
      let next: Draft;
      try { next = renameGraphNodeDraft(current, id, name); }
      catch (cause) { return rejected(cause instanceof Error ? cause.message : 'Unable to rename the node.'); }
      if (next === current) return { kind: 'unchanged' };
      publish(next);
      return { kind: 'committed' };
    },

    /** Grid and inspector table commands: new revisions, sibling branches, and in-place replaces. */
    applyTableCommand,

    /** In-place join save through Prompt 2's shared authoring execution. */
    saveJoin(intent: JoinSaveIntent): WorkspaceOutcome {
      const current = state.draft;
      if (!current) return rejected('No project loaded.');
      const outcome = applyJoinUpdate(current, intent.basis, intent.nodeId, intent.inputA, intent.inputB, intent.command);
      if (outcome.kind === 'rejected') return rejected(outcome.message);
      if (outcome.kind === 'committed') publish(outcome.draft);
      return { kind: outcome.kind };
    },

    /** Browse a revision. Updates the logical selection; a delete undo/redo moves the committed head. */
    selectRevision(table: TableId, revision: string, intent: 'browse' | 'edit' = 'browse'): SelectionOutcome {
      const current = state.draft;
      const graph = current?.project.tableGraph;
      if (!current || !graph) return { kind: 'rejected', message: 'No project loaded.' };
      const revisions = new Map(graph.revisions.filter(item => item.tableId === table).map(item => [item.id, item]));
      const target = revisions.get(revision);
      if (!target) return { kind: 'rejected', message: 'The selected revision is unavailable.' };
      const graphNode = graph.nodes.find(item => item.id === target.nodeId);
      const hasCommand = graphNode?.command !== undefined;
      if (intent === 'edit') {
        state = {
          draft: current,
          selection: { ...state.selection, activeTable: table, revisions: { ...state.selection.revisions, [table]: revision } },
        };
        notify();
        return { kind: 'selected', hasCommand };
      }
      let cursor = revisions.get(state.selection.tips[table] ?? graph.heads[table] ?? '');
      let onPath = false;
      const visited = new Set<string>();
      while (cursor && !visited.has(cursor.id)) {
        visited.add(cursor.id);
        if (cursor.id === revision) { onPath = true; break; }
        cursor = cursor.parent ? revisions.get(cursor.parent) : undefined;
      }
      const head = revisions.get(graph.heads[table] ?? '');
      if (head !== undefined && head.id === state.selection.revisions[table]) {
        // Stepping across a deletion on the active path moves the committed table head.
        const undo = head.parent === revision && graph.nodes.some(node => node.id === head.nodeId && node.operation === 'remove-row');
        const redo = onPath && target.parent === head.id && graphNode?.operation === 'remove-row';
        if (undo || redo) {
          const next = restoreTableRevision(current, table, revision);
          if (next !== current) {
            publish(next, { reveal: { table, revision, moveTip: !onPath } });
            return { kind: 'committed', hasCommand };
          }
        }
      }
      state = {
        draft: current,
        selection: {
          activeTable: table,
          revisions: { ...state.selection.revisions, [table]: revision },
          tips: onPath ? state.selection.tips : { ...state.selection.tips, [table]: revision },
        },
      };
      notify();
      return { kind: 'selected', hasCommand };
    },

    /** Select a table without touching revision selection or the browsed path. */
    selectTable(table: TableId | undefined): void {
      if (state.selection.activeTable === table) return;
      state = { ...state, selection: { ...state.selection, activeTable: table } };
      notify();
    },

    /** Cell batches share the publication policy: reveal the new revision and invalidate once on commit. */
    applyCellBatch(batch: CellBatch, intent?: { nodeId?: NodeId }): CellBatchOutcome {
      const outcome = applyCellBatch(state.draft, batch, { makeId: ports.makeId, nodeId: intent?.nodeId });
      if (outcome.kind !== 'committed') return outcome;
      publish(outcome.draft, { reveal: { table: outcome.output.tableId, revision: outcome.output.id, moveTip: true } });
      return { ...outcome, draft: state.draft! };
    },

    /** Program node and edge saves: capture, plan, validate, and commit through Prompt 2's compiler. */
    saveProgram(node: Node, program: Program, edges: readonly Edge[]): ProgramSaveOutcome {
      const current = state.draft;
      if (!current) return rejected('Select a table before applying an operator.');
      const table = state.selection.activeTable;
      if (!table) return rejected('Select a table before applying an operator.');
      const revision = getTableRevision(current, table, state.selection.revisions[table]);
      if (!revision) return rejected('The selected table revision is unavailable.');
      // The program object doubles as the observed basis: another save must not be overwritten.
      const existing = current.project.programs.find(item => item.id === program.id);
      if (existing !== program && (existing !== undefined || program.nodes.length > 0 || program.edges.length > 0)) {
        return rejected('The program changed; reopen the operator editor.');
      }
      const nodes = program.nodes.some(item => item.id === node.id)
        ? program.nodes.map(item => item.id === node.id ? node : item) : [...program.nodes, node];
      const previousNode = existing?.nodes.find(item => item.id === node.id);
      const previousEdges = existing?.edges.filter(edge => edge.to.node === node.id);
      if (previousNode && JSON.stringify(previousNode) === JSON.stringify(node) &&
          JSON.stringify(previousEdges) === JSON.stringify(edges)) return { kind: 'unchanged', program };
      const updated = { ...program, nodes, edges: [...program.edges.filter(edge => edge.to.node !== node.id), ...edges] };
      const programs = existing !== undefined
        ? current.project.programs.map(item => item.id === program.id ? updated : item) : [...current.project.programs, updated];
      const project = { ...current.project, programs };
      let failure: { message: string } | undefined;
      try {
        const snapshot = captureProjectExecution(project, table, revision.id);
        const full = planProjectExecution(snapshot, authoringScope);
        failure = full.plan.diagnostics.find(item => item.severity === 'error');
        if (failure === undefined) {
          const compiled = planProjectExecution(snapshot, authoringScope, node.id);
          const result = executeUnified(compiled.plan, tableExecutionSources(compiled), ports.limits);
          failure = result.diagnostics.find(item => item.severity === 'error');
        }
      } catch (cause) {
        return rejected(cause instanceof Error ? cause.message : 'Unable to save the operator.');
      }
      if (failure !== undefined) return rejected(failure.message);
      publish({ ...current, project, revision: (current.revision + 1) as Revision });
      return { kind: 'committed', program: updated };
    },

    /**
     * Prepare a variable-sheet edit. Validation errors propagate as exceptions for the sheet's
     * error reporting; `undefined` means the edit changes nothing.
     */
    prepareVariables(edits: readonly VariableEdit[], remove: readonly VariableId[]): VariableChange | undefined {
      const before = state.draft;
      if (!before) return undefined;
      const edited = editVariables(before, edits, remove);
      if (edited === before) return undefined;
      const after = refreshTableGraphForVariables(before, edited);
      const previous = new Map(before.project.variables?.map(variable => [variable.id, variable]));
      const next = new Map(after.project.variables?.map(variable => [variable.id, variable]));
      const impactsFor = (label: string, bindings: readonly VariableBinding[]) => bindings.flatMap(binding => {
        const old = previous.get(binding.variable), updated = next.get(binding.variable);
        if (!old || old.type === updated?.type) return [];
        const field = parameterAddress(binding.path, binding.field);
        if (updated?.type === binding.type) return [`${label} · ${field}: ${old.name} returns to the expected type.`];
        return [`${label} · ${field}: ${old.name} will be ${updated ? 'incompatible' : 'unresolved'}.`];
      });
      const impacts = [
        ...before.project.programs.flatMap(program => program.nodes.flatMap(node => impactsFor(node.label, node.execution?.generator?.variables ?? []))),
        ...before.project.tableGraph?.nodes.flatMap(node => node.command?.kind === 'generate-column'
          ? impactsFor(node.label ?? node.command.label, node.command.bindings.filter(binding => binding.kind === 'variable')) : []) ?? [],
      ];
      return { before, after, impacts };
    },

    /** Apply a prepared variable edit while its observed draft is still current; retains a captured completed run. */
    commitVariables(change: VariableChange): WorkspaceOutcome {
      const current = state.draft;
      if (current === undefined || current !== change.before) return rejected('Project settings changed. Try the edit again.');
      publish(change.after, { retain: 'captured-completed' });
      return { kind: 'committed' };
    },

    /** Generator assets and bindings; the Inspector remains the parameter-editing surface. */
    saveGenerator(command: GeneratorCommand): WorkspaceOutcome {
      const current = state.draft;
      if (!current) return rejected('Load a project first.');
      let next: Draft;
      try { next = commitGeneratorCommand(current, command); }
      catch (cause) { return rejected(cause instanceof Error ? cause.message : 'Unable to save the generator.'); }
      if (next === current) return { kind: 'unchanged' };
      publish(next);
      return { kind: 'committed' };
    },

    /** Replace the whole project (the synthetic sample) and reset the logical selection. */
    replaceProject(next: Draft): WorkspaceOutcome {
      if (state.draft === next) return { kind: 'unchanged' };
      publish(next, { reset: true });
      return { kind: 'committed' };
    },

    /** Whether a program node can serve as an entity input for a new operator. */
    entityUpstream(table: TableId, revision: string, upstream: NodeId | undefined): NodeId | undefined {
      const current = state.draft;
      if (!current || upstream === undefined) return undefined;
      try {
        const snapshot = captureProjectExecution(current.project, table, revision);
        const schema = planProjectExecution(snapshot, authoringScope, upstream).plan.schemas.get(upstream);
        if (!schema || (schema.kind === 'column' && !schema.column.entity)) return undefined;
        return upstream;
      } catch {
        return undefined;
      }
    },
  };
}

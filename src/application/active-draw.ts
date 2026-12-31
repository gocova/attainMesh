import { authoringTableLimits, compileTableLineage, tableExecutionSources } from '../compiler/table-compiler.ts';
import { readColumnValue, type ColumnView } from '../core/columnar.ts';
import { TableBatchCache, type AuthoringDrawColumn, type ExecutionCache } from '../core/operator-contract.ts';
import { executeUnified } from '../core/unified.ts';
import type { ColumnId, Draft, InputTable, NodeId, RowKey } from '../model/project.ts';
import type { TableRevision } from '../model/table-history.ts';

interface DrawContext {
  readonly draft: Draft;
  readonly revision: TableRevision;
}

export interface ActiveDrawState {
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly context?: DrawContext;
  readonly table?: InputTable;
  readonly selections?: ReadonlyMap<NodeId, number>;
  readonly error?: string;
}

function displayDraw(table: InputTable, columns: ReadonlyMap<ColumnId, ColumnView>): InputTable {
  return {
    ...table,
    rows: table.rows.map((row, index) => {
      const cells = { ...row.cells };
      for (const [id, column] of columns) cells[id] = readColumnValue(column, 0, index);
      const generatedCells = row.generatedCells?.filter(id => !columns.has(id));
      return { ...row, cells, generatedCells };
    }),
  };
}

/** Session-local draw selections shared by every table target that uses the same generator. */
export function createActiveDrawService(sharedSelection?: (generator: NodeId) => number) {
  const listeners = new Set<(state: ActiveDrawState) => void>();
  const selections = new Map<NodeId, number>();
  const relationships: ExecutionCache['relationships'] = new Map();
  let state: ActiveDrawState = { status: 'idle' };
  let activeDraft: Draft | undefined;
  let plan: ReturnType<typeof compileTableLineage> | undefined;
  let plannedRevision: TableRevision | undefined;
  let tables = new TableBatchCache();
  let columns = new Map<NodeId, AuthoringDrawColumn>();
  let rowPositions: Map<RowKey, number> | undefined;
  let token = 0;
  const selection = (generator: NodeId) => sharedSelection?.(generator) ?? selections.get(generator) ?? 0;

  function publish(next: ActiveDrawState) {
    if (state.table !== next.table) rowPositions = undefined;
    state = next;
    for (const listener of listeners) listener(next);
  }

  function selectDraft(draft: Draft | undefined) {
    if (activeDraft?.project.id !== draft?.project.id) selections.clear();
    if (activeDraft === draft) return;
    activeDraft = draft;
    clearPlan();
    columns.clear();
  }

  function clearPlan() {
    plannedRevision = undefined;
    plan = undefined;
    tables = new TableBatchCache();
  }

  async function load(context: DrawContext) {
    const { draft, revision } = context;
    const current = ++token;
    const keep = state.context?.draft === draft && state.context.revision === revision ? state : undefined;
    publish({ status: 'loading', context, table: keep?.table, selections: keep?.selections });
    // Let selection changes and rapid redraws supersede a queued request before it executes.
    await Promise.resolve();
    if (current !== token) return;
    try {
      if (!plan || plannedRevision !== revision) {
        clearPlan();
        plan = compileTableLineage(draft.project.tableGraph!, revision.tableId, revision.id, [], draft.project.variables ?? []);
        plannedRevision = revision;
      }
      const selected = new Map<NodeId, number>();
      const worlds = new Map<NodeId, string>();
      for (const node of plan.plan.nodes) {
        if (node.operator !== 'table.generate-column') continue;
        const index = selection(node.id);
        selected.set(node.id, index);
        worlds.set(node.id, `world:${index}`);
      }
      const nextColumns = new Map(columns);
      const result = executeUnified(plan.plan, tableExecutionSources(plan), authoringTableLimits, {
        relationships, tables, authoringDraws: { worlds, columns: nextColumns },
      });
      const failure = result.diagnostics.find(item => item.severity === 'error');
      if (failure) throw new Error(failure.message);
      const output = result.outputs.get(revision.nodeId);
      if (output?.kind !== 'table' || !output.worldColumns ||
          output.table.rows.length !== revision.table.rows.length ||
          output.table.rows.some((row, index) => row.key !== revision.table.rows[index].key)) {
        throw new Error('The active draw did not match the selected table rows.');
      }
      const table = displayDraw(revision.table, output.worldColumns);
      columns = nextColumns;
      publish({ status: 'ready', context, table, selections: selected });
    } catch (cause) {
      publish({ status: 'error', context, table: keep?.table, selections: keep?.selections,
        error: cause instanceof Error ? cause.message : 'Unable to generate the active draw.' });
    }
  }

  return {
    selection,
    snapshot: () => state,
    observe(listener: (next: ActiveDrawState) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    request(draft: Draft | undefined, revision: TableRevision | undefined) {
      selectDraft(draft);
      if (!draft || !revision || !revision.table.columns.some(column => column.worldVarying)) {
        token++;
        if (state.status !== 'idle') publish({ status: 'idle' });
        return;
      }
      if (state.context?.draft === draft && state.context.revision === revision) return;
      return load({ draft, revision });
    },
    redraw(draft: Draft, revision: TableRevision, generator: NodeId) {
      selectDraft(draft);
      if (!draft.project.tableGraph?.nodes.some(node => node.id === generator && node.command?.kind === 'generate-column')) return;
      selections.set(generator, (selections.get(generator) ?? 0) + 1);
      return load({ draft, revision });
    },
    retry() {
      if (state.status === 'error' && state.context) return load(state.context);
    },
    /** Value in the draw currently displayed for this generated column and row. */
    value(columnId: ColumnId, rowKey: RowKey, rowIndex?: number): number | null | undefined {
      const table = state.table;
      if (!table?.columns.some(column => column.id === columnId && column.worldVarying)) return undefined;
      let index = rowIndex;
      if (index === undefined || table.rows[index]?.key !== rowKey) {
        rowPositions ??= new Map(table.rows.map((row, index) => [row.key, index]));
        index = rowPositions.get(rowKey);
      }
      if (index === undefined) return undefined;
      const value = table.rows[index].cells[columnId];
      return typeof value === 'number' || value === null ? value : undefined;
    },
  };
}

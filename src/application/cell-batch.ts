import type { Draft, NodeId, TableId } from '../model/project.ts';
import { findRowPositions, tableRowAt } from '../model/sparse-rows.ts';
import { commitTableCommand } from '../model/table-graph.ts';
import { getTableRevision, type TableRevision } from '../model/table-history.ts';
import { parseTypedValue, visibleCell, sameCellEdits, cellEditAddress, CellEditError, isCalculatedColumn, type CellEdit, type CellEditDiagnostic } from '../model/table.ts';

export type CellBatch = {
  readonly input: TableRevision;
  readonly projectId: Draft['project']['id'];
  readonly selected: TableRevision;
  readonly replacing?: string;
  readonly edits: readonly CellEdit[];
};

export function openCellBatch(draft: Draft, table: TableId, revisionId: string, reopen = false): CellBatch | undefined {
  const revision = getTableRevision(draft, table, revisionId);
  if (!revision) return;
  const command = reopen ? draft.project.tableGraph?.nodes.find(node => node.id === revision.nodeId)?.command : undefined;
  if (reopen && (revision.parent === undefined || command?.kind !== 'edit-cells')) return;
  const input = reopen ? getTableRevision(draft, table, revision.parent) : revision;
  if (!input || input.table.grain === 'group') return;
  return {
    input, projectId: draft.project.id, selected: revision,
    replacing: reopen ? revisionId : undefined,
    edits: reopen && command?.kind === 'edit-cells' ? command.edits : [],
  };
}

export function stageCellEdits(batch: CellBatch, updates: readonly CellEdit[]): CellBatch {
  if (!updates.length) return batch;
  const edits = new Map(batch.edits.map(edit => [cellEditAddress(edit), edit]));
  const columns = new Map(batch.input.table.columns.map(column => [column.id, column]));
  const table = batch.input.table;
  const positions = findRowPositions(table, new Set(updates.map(edit => edit.rowId)));
  for (const edit of updates) {
    const column = columns.get(edit.columnId);
    const position = positions.get(edit.rowId);
    const row = position === undefined ? undefined : tableRowAt(table, position);
    const address = cellEditAddress(edit);
    let matchesInput = false;
    if (row && column && !column.worldVarying && !isCalculatedColumn(column)) {
      const original = visibleCell(row, edit.columnId);
      try { matchesInput = edit.value === null ? original == null : parseTypedValue(edit.value, column.type) === original; }
      catch { /* Keep invalid input so the editor can display and correct it. */ }
    }
    if (matchesInput) edits.delete(address);
    else edits.set(address, edit);
  }
  return { ...batch, edits: [...edits.values()] };
}

export function cellBatchChanged(draft: Draft | undefined, batch: CellBatch | undefined): boolean {
  if (!batch) return false;
  if (!batch.replacing) return batch.edits.length > 0;
  const previous = draft?.project.tableGraph?.nodes.find(node => node.id === batch.selected.nodeId)?.command;
  return previous?.kind !== 'edit-cells' || !sameCellEdits(previous.edits, batch.edits);
}

export function cellBatchBranches(draft: Draft | undefined, batch: CellBatch | undefined): boolean {
  const replacing = batch?.replacing;
  if (!replacing || !draft) return false;
  const { tableGraph, programs } = draft.project;
  return !!tableGraph?.nodes.some(node => node.input === replacing || node.inputB === replacing) ||
    programs.some(program =>
      program.nodes.some(node => node.execution?.tableInput?.revision === replacing) ||
        program.edges.some(edge => edge.from.node === batch.selected.nodeId));
}

export type CellBatchOutcome =
  | { readonly kind: 'unchanged'; readonly draft: Draft }
  | { readonly kind: 'committed'; readonly draft: Draft; readonly output: TableRevision }
  | { readonly kind: 'rejected'; readonly draft: Draft | undefined; readonly message: string; readonly diagnostics: readonly CellEditDiagnostic[] };

/**
 * Apply a staged batch. The optional runs port keeps Prompt 01's direct entry point; the workspace
 * publication policy omits it and invalidates live work exactly once per committed publication.
 */
export function applyCellBatch(draft: Draft | undefined, batch: CellBatch, intent: { readonly makeId: () => string; readonly nodeId?: NodeId; readonly runs?: { invalidate(): void } }): CellBatchOutcome {
  const reject = (message: string, diagnostics: readonly CellEditDiagnostic[] = []): CellBatchOutcome => ({ kind: 'rejected', draft, message, diagnostics });
  if (!draft) return reject('Load a project before applying edits.');
  const table = batch.input.tableId;
  const selected = getTableRevision(draft, table, batch.selected.id);
  if (draft.project.id !== batch.projectId || selected?.table !== batch.selected.table || selected.nodeId !== batch.selected.nodeId ||
      (batch.replacing !== undefined && (selected.parent !== batch.input.id || getTableRevision(draft, table, batch.input.id)?.table !== batch.input.table))) {
    return reject('The edit input changed; reopen the editor.');
  }
  if (batch.replacing === undefined && !batch.edits.length) return { kind: 'unchanged', draft };
  let next: Draft;
  try {
    next = commitTableCommand(draft, table, selected.id, { kind: 'edit-cells', edits: batch.edits }, intent.makeId, { nodeId: intent.nodeId, replaceCells: batch.replacing !== undefined });
  } catch (error) {
    if (error instanceof CellEditError) return reject(error.message, error.diagnostics);
    return reject(error instanceof Error ? error.message : 'Cell edits could not be applied.');
  }
  if (next === draft) return { kind: 'unchanged', draft };
  const output = getTableRevision(next, table)!;
  intent.runs?.invalidate();
  return { kind: 'committed', draft: next, output };
}

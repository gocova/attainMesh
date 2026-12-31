import {
  evaluateFormulaTrace, prepareFormula,
  type FormulaContext, type FormulaExpression, type FormulaType, type FormulaEvaluationTrace, type PreparedFormula,
} from '../core/formula.ts';
import type { Cell, ColumnId, InputTable, RowKey } from '../model/project.ts';

type RowFormulaEvaluation = FormulaEvaluationTrace & { readonly type: FormulaType };

export type RowEvaluation =
  | { readonly status: 'ready'; readonly evaluation: RowFormulaEvaluation }
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string };

class PendingDrawError extends Error {}

/** Format one evaluated cell with the same plain conventions used by the table and formula preview. */
export function displayFormulaValue(value: Cell | undefined): string {
  if (value === undefined) return 'Awaiting input';
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

/** Resolve one row by stable key, falling back to the first available row. */
export function resolvePreviewRow<T extends { readonly key: string }>(rows: readonly T[], key: string | undefined): T | undefined {
  return rows.find(row => row.key === key) ?? rows[0];
}

/**
 * Evaluate a formula subtree for one input row and one active authoring draw.
 * Returns a loading state while the active draw is pending, or an actionable error.
 */
export function evaluateFormulaForRow(options: {
  readonly expression: FormulaExpression;
  readonly context: FormulaContext;
  readonly row: InputTable['rows'][number];
  readonly activeDraw?: (columnId: ColumnId, rowKey: RowKey, rowIndex?: number) => Cell | undefined;
  readonly activeDrawStatus?: 'idle' | 'loading' | 'ready' | 'error';
  readonly prepared?: PreparedFormula;
  readonly rowIndex?: number;
}): RowEvaluation {
  const prepared = options.prepared
    ? { ok: true as const, prepared: options.prepared }
    : prepareFormula(options.expression, options.context, { trace: true });
  if (!prepared.ok) {
    return { status: 'error', message: prepared.diagnostics.map(item => item.message).join(' ') };
  }
  const worldColumns = new Map(prepared.prepared.worldVarying
    ? options.context.columns.filter(column => column.worldVarying).map(column => [column.id, column.label]) : []);
  try {
    const trace = evaluateFormulaTrace(prepared.prepared, columnId => {
      const label = worldColumns.get(columnId);
      if (label !== undefined) {
        if (options.activeDrawStatus === 'loading') throw new PendingDrawError();
        const value = options.activeDraw?.(columnId, options.row.key, options.rowIndex);
        if (value === undefined) throw new Error(`Preview is waiting for the active draw of [${label}].`);
        return value;
      }
      return options.row.cells[columnId];
    }, { row: options.row.key });
    return { status: 'ready', evaluation: { ...trace, type: prepared.prepared.type } };
  } catch (cause) {
    if (cause instanceof PendingDrawError) return { status: 'loading' };
    return { status: 'error', message: cause instanceof Error ? cause.message : 'Preview failed.' };
  }
}

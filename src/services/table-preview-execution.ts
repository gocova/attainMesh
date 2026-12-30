import { guaranteesFiniteDraw, validateDistribution } from '../core/generators.ts';
import { executeUnified, planUnified, schemaForTable, type GenerationParams, type RuntimeNode, type UnifiedNode, type UnifiedPlan, type UnifiedValue } from '../core/unified.ts';
import { prepareGeneratedColumn, validBindingValue, withParameters } from '../model/generated-column.ts';
import type { Cell, InputTable, NodeId } from '../model/project.ts';
import { applyTableCommand } from '../model/table.ts';

type TableOutput = Extract<UnifiedValue, { kind: 'table' }>;
type Limits = Parameters<typeof executeUnified>[2];
type Generator = { node: RuntimeNode<'table.generate-column'>; scope: GenerationParams };

export function executePreviewTarget(plan: UnifiedPlan, sources: ReadonlyMap<string, UnifiedValue>, target: NodeId, limits: Limits): TableOutput {
  const result = executeUnified(plan, sources, limits);
  const failure = result.diagnostics.find(item => item.severity === 'error');
  if (failure) throw new Error(failure.message);
  const output = result.outputs.get(target);
  if (!output || output.kind !== 'table') throw new Error('This node has no table output.');
  return output;
}

/**
 * Page-local proof obligation: every skipped row must be guaranteed to produce a finite draw
 * without throwing during sampling. Any uncertain case conservatively declines eligibility and
 * falls back to full execution, where normal validation surfaces the authoritative error.
 */
function canSkipDraws(node: RuntimeNode<'table.generate-column'>, table: InputTable, scope: GenerationParams): boolean {
  const recipe = node.params.command;
  const { base, inputs } = prepareGeneratedColumn(recipe, table.columns, scope.variables);
  if (!inputs.length) return guaranteesFiniteDraw(base);
  const generated = new Set(table.columns.filter(column => column.worldVarying).map(column => column.id));
  if (inputs.some(binding => generated.has(binding.column))) {
    // A fixed draw can forward a finite, non-null value from an earlier eligible generator.
    return base.kind === 'fixed' && inputs.length === 1 && generated.has(inputs[0].column);
  }
  return table.rows.every(row => {
    const parameters = new Map<string, Cell>();
    for (const binding of inputs) {
      const value = row.cells[binding.column];
      if (!validBindingValue(value, binding.type)) return false;
      parameters.set(binding.key, value);
    }
    const distribution = withParameters(base, parameters);
    try { validateDistribution(distribution); }
    catch { return false; }
    return guaranteesFiniteDraw(distribution);
  });
}

/** Prepare row order once, then run the same generator kernels on just the requested rows. */
export function prepareTablePreview(plan: UnifiedPlan, sources: ReadonlyMap<string, UnifiedValue>, target: NodeId, limits: Limits) {
  // Use full replay for diagnostic plans so the normal execution path reports its original error.
  if (plan.diagnostics.some(item => item.severity === 'error')) return;
  if (plan.nodes.some(node => plan.schemas.get(node.id)?.kind !== 'table')) return;
  const first = plan.nodes.findIndex(node => node.operator === 'table.generate-column');
  if (first === -1) {
    const output = executePreviewTarget(plan, sources, target, limits);
    return { totalRows: output.table.rows.length, page: (_world: string, start: number, end: number): TableOutput =>
      ({ ...output, table: { ...output.table, rows: output.table.rows.slice(start, end) } }) };
  }

  const suffix = plan.nodes.slice(first);
  const sourceId = suffix[0]?.inputs[0];
  if (!sourceId) return;
  let previous = sourceId;
  for (const node of suffix) {
    if (node.inputs.length !== 1 || node.inputs[0] !== previous ||
        !['table.generate-column', 'table.sort-rows', 'table.filter', 'table.view'].includes(node.operator)) return;
    previous = node.id;
  }
  const prefix = { ...plan, nodes: plan.nodes.slice(0, first) };
  const source = executePreviewTarget(prefix, sources, sourceId, limits).table;
  const generators: Generator[] = [];
  let table = source;
  for (const node of suffix) {
    if (node.operator === 'table.generate-column') {
      const scope = node.params.generation, schema = plan.schemas.get(node.id);
      if (schema?.kind !== 'table' || !canSkipDraws(node, table, scope)) return;
      generators.push({ node, scope });
      table = { ...table, columns: schema.columns };
    } else if (node.operator === 'table.sort-rows' || node.operator === 'table.filter') {
      table = applyTableCommand(table, node.params.command);
    }
  }
  const totalRows = table.rows.length;
  return {
    totalRows,
    page(world: string, start: number, end: number): TableOutput {
      const pageSource = { ...source, rows: table.rows.slice(start, end) };
      const sourceNode: UnifiedNode = { id: sourceId, operator: 'table.source', inputs: [],
        params: { source: sourceId, tableSchema: schemaForTable(pageSource) } };
      const nodes: UnifiedNode[] = [sourceNode, ...generators.map(({ node, scope }, index): UnifiedNode => ({
        ...node, inputs: [generators[index - 1]?.node.id ?? sourceId],
        params: { command: node.params.command, generation: { ...scope, worlds: { ...scope.worlds, keys: [world] } } },
      }))];
      const outputId = generators.at(-1)?.node.id ?? sourceId;
      return executePreviewTarget(planUnified(nodes), new Map([[sourceId, { kind: 'table', table: pageSource }]]), outputId, limits);
    },
  };
}

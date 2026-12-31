import { guaranteesFiniteDraw, validateDistribution } from '../core/generators.ts';
import { executeUnified, planUnified, schemaForTable, type GenerationParams, type RuntimeNode, type UnifiedNode, type UnifiedPlan, type UnifiedValue } from '../core/unified.ts';
import { prepareGeneratedColumn, validBindingValue, withParameters } from '../model/generated-column.ts';
import type { Cell, InputTable, NodeId } from '../model/project.ts';
import { applyTableCommand, preserveTableWarnings } from '../model/table.ts';

type TableOutput = Extract<UnifiedValue, { kind: 'table' }>;
type Limits = Parameters<typeof executeUnified>[2];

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
  // Row-bound parameters often repeat. Prove each distinct single binding once
  // during this scan, without retaining samplers or per-row distributions.
  const single = inputs.length === 1 ? inputs[0] : undefined;
  const proven = single && new Set<Cell>();
  return table.rows.every(row => {
    const value = single && row.cells[single.column];
    if (value !== undefined && proven?.has(value)) return true;
    const parameters = new Map<string, Cell>();
    for (const binding of inputs) {
      const value = row.cells[binding.column];
      if (!validBindingValue(value, binding.type)) return false;
      parameters.set(binding.key, value);
    }
    const distribution = withParameters(base, parameters);
    try { validateDistribution(distribution); }
    catch { return false; }
    if (!guaranteesFiniteDraw(distribution)) return false;
    if (value !== undefined) proven?.add(value);
    return true;
  });
}

/** Prepare row order and invariant cells once, then sample generators on the visible rows. */
export function prepareTablePreview(plan: UnifiedPlan, sources: ReadonlyMap<string, UnifiedValue>, target: NodeId, limits: Limits) {
  // Use full replay for diagnostic plans so the normal execution path reports its original error.
  if (plan.diagnostics.some(item => item.severity === 'error')) return;
  if (plan.nodes.some(node => plan.schemas.get(node.id)?.kind !== 'table')) return;
  const first = plan.nodes.findIndex(node => node.operator === 'table.generate-column');
  if (first === -1) {
    const output = executePreviewTarget(plan, sources, target, limits);
    return { totalRows: output.table.rows.length, page: (_world: string, start: number, end: number): TableOutput => {
      const table = { ...output.table, rows: output.table.rows.slice(start, end) };
      preserveTableWarnings(output.table, table);
      return { ...output, table };
    } };
  }

  const suffix = plan.nodes.slice(first);
  const sourceId = suffix[0]?.inputs[0];
  if (!sourceId) return;
  const allowed = new Set(['table.generate-column', 'table.sort-rows', 'table.filter', 'table.view', 'table.calculate-column']);
  let previous = sourceId;
  for (const node of suffix) {
    if (node.inputs.length !== 1 || node.inputs[0] !== previous || !allowed.has(node.operator)) return;
    if (node.operator === 'table.calculate-column') {
      const schema = plan.schemas.get(node.id);
      // A world-varying calculation needs the requested world's generated values; use checked full replay.
      if (schema?.kind === 'table' && schema.columns.at(-1)?.worldVarying) return;
    }
    previous = node.id;
  }
  const prefix = { ...plan, nodes: plan.nodes.slice(0, first) };
  const source = executePreviewTarget(prefix, sources, sourceId, limits).table;
  let table = source;
  const generators: RuntimeNode<'table.generate-column'>[] = [];
  try {
    for (const node of suffix) {
      if (node.operator === 'table.generate-column') {
        const scope = node.params.generation, schema = plan.schemas.get(node.id);
        if (schema?.kind !== 'table' || !canSkipDraws(node, table, scope)) return;
        const prior = table;
        table = { ...prior, columns: schema.columns };
        preserveTableWarnings(prior, table);
        generators.push(node);
      } else if (node.operator === 'table.calculate-column') {
        table = applyTableCommand(table, node.params.command, { variables: node.params.variables ?? [] });
      } else if (node.operator === 'table.sort-rows' || node.operator === 'table.filter') {
        table = applyTableCommand(table, node.params.command);
      } else if (node.operator === 'table.view') {
        // Views do not alter rows, columns, or values; the page plan preserves their identity through the stage chain.
      } else return;
    }
  } catch {
    // Let checked full execution surface authoritative diagnostics for ineligible formula stages.
    return;
  }
  const invariantColumns = table.columns.filter(column => !column.worldVarying);
  const outputId = generators.at(-1)?.id ?? sourceId;
  return {
    totalRows: table.rows.length,
    page(world: string, start: number, end: number): TableOutput {
      // The full lineage has already validated and evaluated ordinary formulas in authored
      // order. Their values can seed this page because they cannot read any generated column.
      const pageSource: InputTable = { ...table, columns: invariantColumns, rows: table.rows.slice(start, end) };
      const sourceNode: UnifiedNode = {
        id: sourceId, operator: 'table.source', inputs: [],
        params: { source: sourceId, tableSchema: schemaForTable(pageSource) },
      };
      const nodes = [sourceNode, ...generators.map((node, index): RuntimeNode<'table.generate-column'> => {
        const { generation, command } = node.params;
        return {
          ...node, inputs: [generators[index - 1]?.id ?? sourceId],
          params: { command, generation: { ...generation, worlds: { ...generation.worlds, keys: [world] } } },
        };
      })];
      const output = executePreviewTarget(planUnified(nodes), new Map([[sourceId, { kind: 'table', table: pageSource }]]), outputId, limits);
      const orderedTable = { ...output.table, columns: table.columns };
      preserveTableWarnings(table, orderedTable);
      return { ...output, table: orderedTable };
    },
  };
}

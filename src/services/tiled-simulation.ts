import { readColumnValue } from '../core/columnar.ts';
import { createUnifiedBatchExecutor, createUnifiedBatchResources, outputColumns, planUnified, schemaForTable,
  type UnifiedNode, type UnifiedPlan, type UnifiedValue } from '../core/unified.ts';
import type { InputTable, NodeId, RowKey } from '../model/project.ts';
import type { BatchBufferStats } from '../core/batch-buffers.ts';
import { simulationLimits, type ReplayValue } from './simulation-protocol.ts';

const maxTileRows = 128;
const rowLocal = new Set([
  'table.view', 'table.generate-column', 'table.column', 'table.sort-rows', 'table.filter',
  'table.add-column', 'table.rename-column', 'table.remove-column', 'table.select', 'table.change-type', 'table.calculate-column',
  'generator.draw', 'constant', 'publish', 'consume', 'add', 'subtract', 'multiply', 'divide', 'max',
  'gt', 'gte', 'lt', 'lte', 'eq', 'select',
]);

function summaryColumn(output: UnifiedValue) {
  return output.kind === 'column' ? output.column : [...outputColumns(output)].at(-1);
}

function mergeStats(shape: BatchBufferStats, live: BatchBufferStats): BatchBufferStats {
  const merge = (a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>) => {
    const result: Record<string, number> = { ...a };
    for (const [key, value] of Object.entries(b)) result[key] = (result[key] ?? 0) + value;
    return result;
  };
  return {
    ...live,
    ...Object.fromEntries(([
      'backingAllocations', 'backingBytes', 'typedArrayViews', 'reuses', 'allocationFailures',
      'discards', 'discardedBytes', 'borrowedAllocations', 'rowIndexRequests', 'rowIndexBytes',
      'cumulativeRequestedBytes', 'cumulativeRoundingWasteBytes', 'cumulativeLeaseWasteBytes', 'alignmentWasteBytes',
    ] as const).map(key => [key, shape[key] + live[key]])),
    peakBytes: Math.max(shape.peakBytes, live.peakBytes),
    peakLiveBytes: Math.max(shape.peakLiveBytes, live.peakLiveBytes),
    requestsByLength: merge(shape.requestsByLength, live.requestsByLength),
    missesByLength: merge(shape.missesByLength, live.missesByLength),
    reusesByLength: merge(shape.reusesByLength, live.reusesByLength),
    allocationsByKind: merge(shape.allocationsByKind, live.allocationsByKind),
    discardReasons: merge(shape.discardReasons, live.discardReasons),
  };
}

export function summarizeOutput(node: NodeId, output: UnifiedValue, world: number): ReplayValue {
  const column = summaryColumn(output);
  if (!column && output.kind === 'table') return { node, kind: 'table', rows: output.table.rows.length };
  if (!column) throw new Error('Missing numeric output.');
  const rows = column.schema.entity?.keys.length ?? 1;
  const values = Array.from({ length: Math.min(rows, simulationLimits.previewRows) }, (_, row) =>
    readColumnValue(column, world, row));
  return { node, kind: 'column', rows, values };
}

/** Materialize invariant tables once, then run eligible operators on partitions of their row identities. */
export function prepareTiledSimulation(plan: UnifiedPlan, sources: ReadonlyMap<string, UnifiedValue>, worlds: string[],
  wanted: ReadonlySet<NodeId>) {
  // Small world batches already keep buffers compact without splitting the graph into tiles.
  if (worlds.length <= 32 || plan.diagnostics.some(item => item.severity === 'error') ||
      ![...sources.values()].some(value => value.kind === 'table' && value.table.rows.length > 4 * maxTileRows)) return;

  const staticTables = new Set<NodeId>();
  const varying = new Set<NodeId>();
  for (const node of plan.nodes) {
    const schema = plan.schemas.get(node.id);
    if (!schema) return;
    const world = schema.kind === 'table' ? schema.world : schema.column.world;
    if (world || node.inputs.some(id => varying.has(id))) varying.add(node.id);
    if (!varying.has(node.id) && schema.kind === 'table') staticTables.add(node.id);
    else if (!rowLocal.has(node.operator)) return;
  }
  if (!varying.size) return;

  const tileNodes = plan.nodes.filter(node => !staticTables.has(node.id));
  const boundaries = new Set(tileNodes.flatMap(node => node.inputs.filter(id => staticTables.has(id))));
  const tables = new Map<NodeId, InputTable>();
  const summaries = new Map<NodeId, ReplayValue>();
  const pending = new Map<NodeId, { indices?: ReadonlyMap<string, number>; values: (number | null)[] }>();
  const originalWorlds = worlds.splice(0);
  let shapeStats: BatchBufferStats;
  try {
    // An empty world axis resolves full row geometry without sampling. Invariant reductions and joins still run on full tables.
    const shapeExecutor = createUnifiedBatchExecutor(plan, sources, simulationLimits);
    const shape = shapeExecutor.execute((id, output) => {
      if (boundaries.has(id) && output.kind === 'table') tables.set(id, output.table);
      if (!wanted.has(id)) return;
      const summary = summarizeOutput(id, output, 0);
      summaries.set(id, summary);
      const column = summaryColumn(output);
      if (!column?.schema.world) return;
      const keys = column.schema.entity?.keys;
      const indices = keys && new Map(keys.slice(0, simulationLimits.previewRows).map((key, index) => [key, index]));
      const values = Array<number | null>(Math.min(summary.rows, simulationLimits.previewRows)).fill(null);
      summaries.set(id, { ...summary, values });
      pending.set(id, { indices, values });
    });
    if (shape.diagnostics.some(item => item.severity === 'error')) return;
    shapeStats = shapeExecutor.stats();
  } finally {
    worlds.push(...originalWorlds);
  }

  // Rows shared by two branches stay in the same tile even when the branches use different orders.
  const domains = new Map<string, Map<RowKey, number>>();
  for (const table of new Set(tables.values())) {
    let domain = domains.get(table.id);
    if (!domain) domains.set(table.id, domain = new Map());
    for (const { key } of table.rows) if (!domain.has(key)) domain.set(key, domain.size);
  }
  const rows = Math.max(0, ...Array.from(domains.values(), domain => domain.size));
  if (rows <= 4 * maxTileRows) return;
  const tileCount = Math.ceil(rows / maxTileRows);
  const partitions = new Map<InputTable, InputTable[]>();
  for (const table of new Set(tables.values())) {
    const domain = domains.get(table.id)!;
    const chunks: InputTable['rows'][number][][] = Array.from({ length: tileCount }, () => []);
    for (const row of table.rows) chunks[Math.floor(domain.get(row.key)! * tileCount / domain.size)].push(row);
    partitions.set(table, chunks.map(rows => ({ ...table, rows })));
  }

  // Neighboring tiles can have different heights at the same world width.
  const resources = createUnifiedBatchResources(simulationLimits, 'size-class');
  const tiles: ReturnType<typeof createUnifiedBatchExecutor>[] = [];
  for (let index = 0; index < tileCount; index++) {
    const tileSources = new Map<string, UnifiedValue>();
    const sourceNodes = [...tables].map(([id, full]): UnifiedNode => {
      const table = partitions.get(full)![index];
      tileSources.set(id, { kind: 'table', table });
      return { id, operator: 'table.source', inputs: [], params: { source: id, tableSchema: schemaForTable(table) } };
    });
    // Each tile keeps its own per-node shape work and borrows the same scratch pool.
    const tilePlan = planUnified([...sourceNodes, ...tileNodes.map(node => ({ ...node }))], plan.registry);
    if (tilePlan.diagnostics.some(item => item.severity === 'error')) return;
    tiles.push(createUnifiedBatchExecutor(tilePlan, tileSources, simulationLimits, resources));
  }
  return {
    summaries,
    clearIdle: () => resources.buffers.clearIdle(),
    stats: () => mergeStats(shapeStats, resources.buffers.stats()),
    execute(finalWorld?: number) {
      for (const tile of tiles) {
        const result = tile.execute(finalWorld === undefined ? undefined : (id, output) => {
          const target = pending.get(id);
          const column = target && summaryColumn(output);
          if (!target || !column) return;
          if (!target.indices) {
            target.values[0] = readColumnValue(column, finalWorld, 0);
            return;
          }
          column.schema.entity?.keys.forEach((key, row) => {
            const index = target.indices!.get(key);
            if (index === undefined) return;
            target.values[index] = readColumnValue(column, finalWorld, row);
          });
        });
        const failure = result.diagnostics.find(item => item.severity === 'error');
        if (failure) throw new Error(failure.message);
      }
      return Math.max(shapeStats.peakBytes, resources.buffers.peakBytes);
    },
  };
}

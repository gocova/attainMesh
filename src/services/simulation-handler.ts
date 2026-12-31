import { createUnifiedBatchExecutor, executeUnified } from '../core/unified.ts';
import { readColumnValue } from '../core/columnar.ts';
import { keyEncodingVersion, streamVersion } from '../core/generators.ts';
import { createPlannedWorker } from '../core/planned-worker.ts';
import { visibleCell, visibleColumns } from '../model/table.ts';
import type { Cell, ColumnId, NodeId } from '../model/project.ts';
import { planProjectExecution, tableExecutionSources } from '../compiler/table-compiler.ts';
import {
  executionVersion, simulationLimits, tablePreviewLimits, validateSimulationBounds,
  type ReplayValue, type SimulationManifest, type SimulationWorkerRequest, type TablePreviewContext,
  type TablePreviewPage, type WorkerReply,
} from './simulation-protocol.ts';
import { executePreviewTarget, prepareTablePreview } from './table-preview-execution.ts';
import { prepareTiledSimulation, summarizeOutput } from './tiled-simulation.ts';

type TableOutput = ReturnType<typeof executePreviewTarget>;

export interface SimulationHandlerOptions {
  readonly now?: () => number;
}
export interface SimulationHandler {
  handle(request: SimulationWorkerRequest): IterableIterator<WorkerReply>;
}

function pageStart(context: TablePreviewContext, totalRows: number) {
  const start = context.page * tablePreviewLimits.rows;
  if (start >= totalRows && context.page !== 0) throw new Error('This page is outside the table output.');
  return start;
}

function tablePage(context: TablePreviewContext, output: TableOutput, totalRows: number, start: number): TablePreviewPage {
  const { table } = output;
  const columns = visibleColumns(table);
  if (columns.length > tablePreviewLimits.columns) throw new Error('This table has too many columns to preview. Select fewer columns.');
  const visibleTable = {
    id: table.id, label: table.label, columns, grain: table.grain,
    keyColumn: columns.some(column => column.id === table.keyColumn) ? table.keyColumn : undefined,
    rows: [] as { key: typeof table.rows[number]['key']; cells: Record<ColumnId, Cell> }[],
  };
  const page = { context, table: visibleTable, totalRows };
  const encoder = new TextEncoder();
  const tooLarge = () => new Error('This preview page exceeds the payload limit. Select fewer columns or shorten large text cells.');
  let minimumBytes = encoder.encode(JSON.stringify(page)).length;
  if (minimumBytes > tablePreviewLimits.bytes) throw tooLarge();
  const columnKeyBytes = columns.reduce((total, column) => total + column.id.length + 3, 0);
  for (let index = start; index < Math.min(table.rows.length, start + tablePreviewLimits.rows); index++) {
    const source = table.rows[index];
    minimumBytes += source.key.length + columnKeyBytes;
    if (minimumBytes > tablePreviewLimits.bytes) throw tooLarge();
    const cells = Object.create(null) as Record<ColumnId, Cell>;
    for (const column of columns) {
      const buffer = output.worldColumns?.get(column.id);
      const cell = buffer ? readColumnValue(buffer, 0, index) : visibleCell(source, column.id) ?? null;
      // Each UTF-16 code unit takes at least one byte when encoded as JSON UTF-8.
      // Stop large pages before serializing their combined text.
      if (typeof cell === 'string') {
        minimumBytes += cell.length;
        if (minimumBytes > tablePreviewLimits.bytes) throw tooLarge();
      }
      cells[column.id] = cell;
    }
    visibleTable.rows.push({ key: source.key, cells });
  }
  if (encoder.encode(JSON.stringify(page)).length > tablePreviewLimits.bytes) throw tooLarge();
  return page;
}

function validateManifest(manifest: SimulationManifest) {
  if (manifest.executionVersion !== executionVersion || manifest.streamVersion !== streamVersion ||
      manifest.keyEncodingVersion !== keyEncodingVersion) throw new Error('Unsupported simulation version.');
  validateSimulationBounds(manifest.count, manifest.batchSize);
}

function validateWorld(world: number, count: number) {
  if (!Number.isInteger(world) || world < 0 || world >= count) throw new Error('Selected world is outside this run.');
}

function tablePreviewSession(manifest: SimulationManifest) {
  let active: { target: NodeId; prepared: ReturnType<typeof prepareTablePreview>; full?: { world: number; output: TableOutput } } | undefined;
  return (context: TablePreviewContext) => {
    if (!Number.isSafeInteger(context.page) || context.page < 0 ||
        context.page >= Math.ceil(simulationLimits.tableRows / tablePreviewLimits.rows) ||
        !manifest.snapshot.tableTargets.some(item => item.table === context.table && item.revision === context.revision && item.node === context.target)) {
      throw new Error('This table revision or page is unavailable in the snapshot.');
    }
    validateWorld(context.world, manifest.count);
    const world = `world:${context.world}`;
    const scope = { seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: [world] } };
    const compile = () => planProjectExecution(manifest.snapshot, scope, context.target);
    let compiled;
    if (active?.target !== context.target) {
      active = undefined;
      compiled = compile();
      active = { target: context.target, prepared: prepareTablePreview(compiled.plan, tableExecutionSources(compiled), context.target, simulationLimits) };
    }
    if (active.prepared) {
      const { totalRows } = active.prepared;
      const start = pageStart(context, totalRows);
      return tablePage(context, active.prepared.page(world, start, start + tablePreviewLimits.rows), totalRows, 0);
    }
    if (active.full?.world !== context.world) {
      active.full = undefined;
      compiled ??= compile();
      const output = executePreviewTarget(compiled.plan, tableExecutionSources(compiled), context.target, simulationLimits);
      active.full = { world: context.world, output };
    }
    const { output } = active.full;
    const totalRows = output.table.rows.length;
    return tablePage(context, output, totalRows, pageStart(context, totalRows));
  };
}

/** Transport-neutral worker handler: per-instance retained preview state and explicit request/reply generation. */
export function createSimulationHandler(options: SimulationHandlerOptions = {}): SimulationHandler {
  const now = options.now ?? (() => performance.now());
  let retained: ReturnType<typeof tablePreviewSession> | undefined;
  return {
    *handle(request) {
      const requestId = request.kind === 'table-preview' ? request.requestId : undefined;
      try {
        if (request.kind === 'table-preview') {
          let page = retained;
          if (request.manifest) {
            retained = undefined;
            validateManifest(request.manifest);
            page = tablePreviewSession(request.manifest);
            if (requestId !== undefined) retained = page;
          }
          if (!page) throw new Error('This world preview session is unavailable.');
          yield { kind: 'table-preview', value: page(request.context), requestId };
          return;
        }
        retained = undefined;
        const manifest = request.manifest;
        validateManifest(manifest);
        const replay = request.kind === 'replay' ? request : undefined;
        if (replay) validateWorld(replay.world, manifest.count);

        const start = now();
        const keys = Array.from({ length: replay ? 1 : Math.min(manifest.count, manifest.batchSize) },
          (_, index) => `world:${(replay?.world ?? 0) + index}`);
        const compiled = planProjectExecution(manifest.snapshot, {
          seed: manifest.seed, worlds: { id: 'simulation-worlds', keys },
        }, replay?.target);
        const sources = tableExecutionSources(compiled);
        if (replay) {
          const result = executeUnified(compiled.plan, sources, simulationLimits, { relationships: new Map() });
          const failure = result.diagnostics.find(item => item.severity === 'error');
          if (failure) throw new Error(failure.message);
          const output = result.outputs.get(replay.target);
          if (!output) throw new Error('The selected node has no output in this run.');
          yield { kind: 'replay', value: summarizeOutput(replay.target, output, 0) };
          return;
        }
        const ordered = compiled.plan.nodes.map(node => node.id);
        const summaryOrder = (ordered.includes(manifest.defaultNode)
          ? [manifest.defaultNode, ...ordered.filter(id => id !== manifest.defaultNode)]
          : ordered).slice(0, simulationLimits.cachedNodes);
        const wanted = new Set(summaryOrder);
        let planned = createPlannedWorker(compiled.plan, sources, simulationLimits, keys, wanted);
        const tiled = planned ? undefined : prepareTiledSimulation(compiled.plan, sources, keys, wanted);
        let executor: ReturnType<typeof createUnifiedBatchExecutor> | undefined;
        const lastWorld = planned?.summaries ?? tiled?.summaries ?? new Map<NodeId, ReplayValue>();
        let peakBytes = planned?.peakBytes ?? 0;
        for (let offset = 0; offset < manifest.count; offset += manifest.batchSize) {
          const count = Math.min(manifest.batchSize, manifest.count - offset);
          if (offset) {
            // The plan refers to this axis; completed batches retain only world-independent outputs and copied summaries.
            keys.length = count;
            for (let index = 0; index < count; index++) keys[index] = `world:${offset + index}`;
          }
          const finalBatch = offset + count === manifest.count;
          if (planned) {
            try {
              planned.execute(finalBatch ? count - 1 : undefined);
            } catch {
              // Fusion interleaves operators. Replay the batch in checked order to report
              // the same first failure as the unified executor.
              planned = undefined;
            }
          }
          if (tiled) {
            peakBytes = tiled.execute(finalBatch ? count - 1 : undefined);
          } else if (!planned) {
            const first = executor === undefined;
            executor ??= createUnifiedBatchExecutor(compiled.plan, sources, simulationLimits);
            const result = executor.execute(first || finalBatch ? (node, output, invariant) => {
              if (wanted.has(node) && (finalBatch || invariant)) lastWorld.set(node, summarizeOutput(node, output, count - 1));
            } : undefined);
            const failure = result.diagnostics.find(item => item.severity === 'error');
            if (failure) throw new Error(failure.message);
            peakBytes = Math.max(peakBytes, result.peakBytes);
          }
          yield { kind: 'progress', completed: offset + count };
        }
        yield { kind: 'complete', elapsed: now() - start, peakBytes,
          lastWorld: summaryOrder.map(id => lastWorld.get(id)!) };
      } catch (cause) {
        yield { kind: 'error', message: cause instanceof Error ? cause.message : 'Simulation failed.',
          ...(requestId !== undefined && { requestId, retained: retained !== undefined }) };
      }
    },
  };
}

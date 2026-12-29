import { executeUnified, outputColumns, type UnifiedValue } from '../core/unified.ts';
import { keyEncodingVersion, streamVersion } from '../core/generators.ts';
import { visibleCell, visibleColumns } from '../model/table.ts';
import type { Cell, ColumnId, NodeId } from '../model/project.ts';
import { planProjectExecution, tableExecutionSources } from '../model/table-graph.ts';
import { executionVersion, simulationLimits, tablePreviewLimits, type TablePreviewContext, type TablePreviewPage, validateSimulationBounds, type ReplayValue, type WorkerReply, type WorkerRequest } from './simulation.ts';

function preview(node: NodeId, output: UnifiedValue, worldIndex: number): ReplayValue {
  const column = output.kind === 'column' ? output.column : [...outputColumns(output)].at(-1);
  if (!column && output.kind === 'table') return { node, kind: 'table', rows: output.table.rows.length };
  if (!column) throw new Error('Missing numeric output.');
  const rows = column.schema.entity?.keys.length ?? 1;
  const start = column.schema.world ? worldIndex * rows : 0;
  const values = Array.from({ length: Math.min(rows, simulationLimits.previewRows) },
    (_, index) => column.validity[start + index] ? column.values[start + index] : null);
  return { node, kind: 'column', rows, values };
}

function tablePage(context: TablePreviewContext, output: UnifiedValue): TablePreviewPage {
  if (output.kind !== 'table') throw new Error('This node has no table output.');
  const { table } = output;
  const columns = visibleColumns(table);
  if (columns.length > tablePreviewLimits.columns) throw new Error('This table has too many columns to preview. Select fewer columns.');
  const totalRows = table.rows.length;
  const start = context.page * tablePreviewLimits.rows;
  if (start >= totalRows && context.page !== 0) throw new Error('This page is outside the table output.');
  const visibleTable = {
    id: table.id, label: table.label, columns, grain: table.grain,
    keyColumn: columns.some(column => column.id === table.keyColumn) ? table.keyColumn : undefined,
    rows: [] as { key: typeof table.rows[number]['key']; cells: Record<ColumnId, Cell> }[],
  };
  const page = { context, table: visibleTable, totalRows };
  const encoder = new TextEncoder();
  let bytes = encoder.encode(JSON.stringify(page)).length;
  const tooLarge = () => new Error('This preview page exceeds the payload limit. Select fewer columns or shorten large text cells.');
  if (bytes > tablePreviewLimits.bytes) throw tooLarge();
  for (let index = start; index < Math.min(totalRows, start + tablePreviewLimits.rows); index++) {
    const source = table.rows[index];
    const cells = Object.create(null) as Record<ColumnId, Cell>;
    bytes += encoder.encode(JSON.stringify({ key: source.key, cells: {} })).length + Number(index > start);
    for (const [columnIndex, column] of columns.entries()) {
      const buffer = output.worldColumns?.get(column.id);
      const cell = buffer ? (buffer.validity[index] ? buffer.values[index] : null) : visibleCell(source, column.id) ?? null;
      if (typeof cell === 'string' && cell.length > tablePreviewLimits.bytes - bytes) throw tooLarge();
      bytes += encoder.encode(JSON.stringify(column.id)).length + encoder.encode(JSON.stringify(cell)).length + 1 + Number(columnIndex > 0);
      if (bytes > tablePreviewLimits.bytes) throw tooLarge();
      cells[column.id] = cell;
    }
    if (bytes > tablePreviewLimits.bytes) throw tooLarge();
    visibleTable.rows.push({ key: source.key, cells });
  }
  return page;
}

const send = (message: WorkerReply) => self.postMessage(message);
self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  try {
    const request = event.data;
    const manifest = request.manifest;
    if (manifest.executionVersion !== executionVersion || manifest.streamVersion !== streamVersion ||
        manifest.keyEncodingVersion !== keyEncodingVersion) throw new Error('Unsupported simulation version.');
    validateSimulationBounds(manifest.count, manifest.batchSize);
    const context = request.kind === 'table-preview' ? request.context : undefined;
    if (context && (!Number.isSafeInteger(context.page) || context.page < 0 ||
        context.page >= Math.ceil(simulationLimits.tableRows / tablePreviewLimits.rows) ||
        !manifest.snapshot.tableTargets.some(item => item.table === context.table && item.revision === context.revision && item.node === context.target))) {
      throw new Error('This table revision or page is unavailable in the snapshot.');
    }
    const replay = request.kind === 'replay' ? request : context;
    if (replay && (!Number.isInteger(replay.world) || replay.world < 0 || replay.world >= manifest.count)) {
      throw new Error('Selected world is outside this run.');
    }

    const start = performance.now();
    const first = replay?.world ?? 0;
    const end = replay ? first + 1 : manifest.count;
    let peakBytes = 0;
    const lastWorld: ReplayValue[] = [];
    const cache = { relationships: new Map() };
    for (let offset = first; offset < end; offset += manifest.batchSize) {
      const count = Math.min(manifest.batchSize, end - offset);
      const worlds = Array.from({ length: count }, (_, index) => `world:${offset + index}`);
      const compiled = planProjectExecution(manifest.snapshot, {
        seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: worlds },
      }, replay?.target);
      const result = executeUnified(compiled.plan, tableExecutionSources(compiled), simulationLimits, cache);
      const failure = result.diagnostics.find(item => item.severity === 'error');
      if (failure) throw new Error(failure.message);
      if (replay) {
        const output = result.outputs.get(replay.target);
        if (!output) throw new Error('The selected node has no output in this run.');
        if (context) send({ kind: 'table-preview', value: tablePage(context, output) });
        else send({ kind: 'replay', value: preview(replay.target, output, 0) });
        return;
      }

      let bytes = 0;
      const countedBuffers = new Set<ArrayBufferLike>();
      const finalBatch = offset + count === end;
      if (finalBatch) {
        const output = result.outputs.get(manifest.defaultNode);
        if (output) lastWorld.push(preview(manifest.defaultNode, output, count - 1));
      }
      for (const [node, output] of result.outputs) {
        for (const column of outputColumns(output)) {
          for (const { buffer } of [column.values, column.validity]) {
            if (countedBuffers.has(buffer)) continue;
            countedBuffers.add(buffer);
            bytes += buffer.byteLength;
          }
        }
        if (finalBatch && node !== manifest.defaultNode && lastWorld.length < simulationLimits.cachedNodes) {
          lastWorld.push(preview(node, output, count - 1));
        }
      }
      peakBytes = Math.max(peakBytes, bytes);
      send({ kind: 'progress', completed: offset + count });
    }
    send({ kind: 'complete', elapsed: performance.now() - start, peakBytes, lastWorld });
  } catch (cause) {
    send({ kind: 'error', message: cause instanceof Error ? cause.message : 'Simulation failed.' });
  }
};

import { executeUnified, type UnifiedValue } from '../core/unified.ts';
import { keyEncodingVersion, streamVersion } from '../core/generators.ts';
import type { NodeId } from '../model/project.ts';
import { planProjectExecution } from '../model/table-graph.ts';
import { executionVersion, simulationLimits, validateSimulationBounds, type ReplayValue, type WorkerReply, type WorkerRequest } from './simulation.ts';

function preview(node: NodeId, output: UnifiedValue, worldIndex: number): ReplayValue {
  if (output.kind === 'table') return { node, kind: 'table', rows: output.table.rows.length };
  const column = output.column;
  const rows = column.schema.entity?.keys.length ?? 1;
  const start = column.schema.world ? worldIndex * rows : 0;
  const values = Array.from({ length: Math.min(rows, simulationLimits.previewRows) },
    (_, index) => column.validity[start + index] ? column.values[start + index] : null);
  return { node, kind: 'column', rows, values };
}

const send = (message: WorkerReply) => self.postMessage(message);
self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  try {
    const request = event.data;
    const manifest = request.manifest;
    if (manifest.executionVersion !== executionVersion || manifest.streamVersion !== streamVersion ||
        manifest.keyEncodingVersion !== keyEncodingVersion) throw new Error('Unsupported simulation version.');
    validateSimulationBounds(manifest.count, manifest.batchSize);
    const replay = request.kind === 'replay' ? request : undefined;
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
      const sources = new Map<string, UnifiedValue>([[compiled.sourceId, { kind: 'table', table: compiled.sourceTable }]]);
      for (const related of compiled.related) sources.set(related.sourceId, { kind: 'table', table: related.sourceTable });
      const result = executeUnified(compiled.plan, sources, simulationLimits, cache);
      const failure = result.diagnostics.find(item => item.severity === 'error');
      if (failure) throw new Error(failure.message);
      if (replay) {
        const output = result.outputs.get(replay.target);
        if (!output) throw new Error('The selected node has no output in this run.');
        send({ kind: 'replay', value: preview(replay.target, output, 0) });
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
        if (output.kind === 'column') {
          for (const { buffer } of [output.column.values, output.column.validity]) {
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

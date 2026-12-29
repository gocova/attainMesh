import type { Draft, InputTable, NodeId, TableId } from '../model/project.ts';
import { keyEncodingVersion, streamVersion } from '../core/generators.ts';
import { generatorVariableErrors } from '../model/generator.ts';
import { captureProjectExecution, planProjectExecution } from '../model/table-graph.ts';
import { hasDraftErrors, type JobId, type RunIdentity } from './run.ts';

export const executionVersion = 'unified-v1';
export const simulationLimits = { tableRows: 10000, columnBytes: 64 * 1024 * 1024, previewRows: 100, cachedNodes: 64 };
export const tablePreviewLimits = { rows: 100, bytes: 256 * 1024, columns: 512 };
export interface TablePreviewContext {
  readonly table: TableId;
  readonly revision: string;
  readonly target: NodeId;
  readonly world: number;
  readonly page: number;
}
export interface TablePreviewPage {
  readonly context: TablePreviewContext;
  readonly table: InputTable;
  readonly totalRows: number;
}
export interface SimulationManifest extends RunIdentity {
  readonly snapshot: ReturnType<typeof captureProjectExecution>;
  readonly table: TableId;
  readonly revision: string;
  readonly seed: string;
  readonly count: number;
  readonly batchSize: number;
  readonly defaultNode: NodeId;
  readonly executionVersion: string;
  readonly streamVersion: string;
  readonly keyEncodingVersion: string;
}
export interface ReplayValue {
  readonly node: NodeId;
  readonly kind: 'table' | 'column';
  readonly rows: number;
  readonly values?: readonly (number | null)[];
}
export type WorkerRequest = { readonly kind: 'table-preview'; readonly manifest: SimulationManifest; readonly context: TablePreviewContext } | { readonly kind: 'run'; readonly manifest: SimulationManifest } |
  { readonly kind: 'replay'; readonly manifest: SimulationManifest; readonly world: number; readonly target: NodeId };
export type WorkerReply = { readonly kind: 'progress'; readonly completed: number } |
  { readonly kind: 'complete'; readonly elapsed: number; readonly peakBytes: number; readonly lastWorld: readonly ReplayValue[] } |
  { readonly kind: 'replay'; readonly value: ReplayValue } |
  { readonly kind: 'table-preview'; readonly value: TablePreviewPage } |
  { readonly kind: 'error'; readonly message: string };

export function validateSimulationBounds(count: number, batchSize: number) {
  if (!Number.isInteger(count) || count < 1 || count > 100000 || !Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1024) {
    throw new Error('Choose 1–100,000 worlds and a batch size from 1 to 1,024.');
  }
}

export function makeManifest(draft: Draft, table: TableId, revision: string, count: number, batchSize = 256): SimulationManifest {
  validateSimulationBounds(count, batchSize);
  if (hasDraftErrors(draft)) throw new Error('Resolve project errors before running.');
  for (const program of draft.project.programs) for (const node of program.nodes) {
    const [error] = generatorVariableErrors(draft.project, node);
    if (error) throw new Error(error);
  }
  const snapshot = captureProjectExecution(draft.project, table, revision);
  if (snapshot.sourceTable.rows.length > simulationLimits.tableRows) {
    throw new Error(`Simulation tables are limited to ${simulationLimits.tableRows} rows.`);
  }
  const nodes = snapshot.programs.flatMap(program => program.nodes);
  const generated = new Set([...snapshot.nodes, ...snapshot.related.flatMap(item => item.nodes)]
    .filter(node => node.operator === 'table.generate-column').map(node => node.id));
  if (generated.size) {
    const { plan } = planProjectExecution(snapshot, {
      seed: 'simulation-v1', worlds: { id: 'simulation-worlds', keys: ['world:0'] },
    });
    const failure = plan.diagnostics.find(item => item.severity === 'error' && generated.has(item.node));
    if (failure) throw new Error(failure.message);
  }
  const defaultNode = snapshot.nodes.some(node => generated.has(node.id))
    ? snapshot.outputNode : (nodes.find(node => node.operation === 'generator.draw') ?? nodes.at(-1))?.id;
  if (!defaultNode) throw new Error('Add a simulation program for this table before running.');
  return {
    snapshot: structuredClone(snapshot), projectId: draft.project.id, projectRevision: draft.revision, jobId: crypto.randomUUID() as JobId,
    table, revision, defaultNode, seed: 'simulation-v1', count, batchSize, executionVersion, streamVersion, keyEncodingVersion,
  };
}

export function makeTablePreviewManifest(draft: Draft, table: TableId, revision: string, count: number): SimulationManifest {
  validateSimulationBounds(count, 1);
  const snapshot = captureProjectExecution({ ...draft.project, programs: [] }, table, revision);
  return {
    snapshot, projectId: draft.project.id, projectRevision: draft.revision, jobId: crypto.randomUUID() as JobId,
    table, revision, defaultNode: snapshot.outputNode, seed: 'simulation-v1', count, batchSize: 1,
    executionVersion, streamVersion, keyEncodingVersion,
  };
}

type TaskResult<Request extends WorkerRequest> = Extract<WorkerReply, { kind: Request['kind'] extends 'run' ? 'complete' : Request['kind'] }>;

export function workerTask<Request extends WorkerRequest>(request: Request, signal: AbortSignal, progress?: (completed: number) => void): Promise<TaskResult<Request>> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Cancelled', 'AbortError')); return; }
    const worker = new Worker(new URL('./simulation-worker.ts', import.meta.url), { type: 'module' });
    let finished = false;
    const finish = () => {
      finished = true;
      signal.removeEventListener('abort', abort);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
    };
    const abort = () => { finish(); reject(new DOMException('Cancelled', 'AbortError')); };
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = event => { finish(); reject(new Error(event.message || 'Worker failed.')); };
    worker.onmessageerror = () => { finish(); reject(new Error('Unable to read the simulation worker reply.')); };
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      if (finished) return;
      if (event.data.kind === 'progress') { progress?.(event.data.completed); return; }
      finish();
      if (event.data.kind === 'error') reject(new Error(event.data.message));
      else if (event.data.kind === (request.kind === 'run' ? 'complete' : request.kind)) resolve(event.data as TaskResult<Request>);
      else reject(new Error('Unexpected simulation worker reply.'));
    };
    // Structured cloning keeps authoring and published buffers owned by the UI.
    try { worker.postMessage(request); }
    catch (cause) { finish(); reject(cause); }
  });
}

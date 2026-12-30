import type {
  SimulationManifest, TablePreviewContext, TablePreviewPage, TablePreviewPageRequest, TablePreviewRequest,
  WorkerReply, WorkerRequest,
} from './simulation-protocol.ts';

export interface SimulationWorker {
  onmessage: ((event: { data: WorkerReply }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
  onmessageerror: (() => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}
export type SimulationWorkerFactory = () => SimulationWorker;
export interface SimulationClientOptions {
  readonly createWorker?: SimulationWorkerFactory;
}

function browserWorker(): SimulationWorker {
  return new Worker(new URL('./simulation-worker.ts', import.meta.url), { type: 'module' }) as unknown as SimulationWorker;
}

type TaskResult<Request extends WorkerRequest> = Extract<WorkerReply, { kind: Request['kind'] extends 'run' ? 'complete' : Request['kind'] }>;

export function workerTask<Request extends WorkerRequest>(
  request: Request, signal: AbortSignal, progress?: (completed: number) => void, options: SimulationClientOptions = {},
): Promise<TaskResult<Request>> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new DOMException('Cancelled', 'AbortError')); return; }
    const worker = (options.createWorker ?? browserWorker)();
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
    worker.onmessage = event => {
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

/** Keep one worker per captured snapshot and replace obsolete selections by request ID. */
export function createTablePreviewSession(manifest: SimulationManifest, options: SimulationClientOptions = {}) {
  const createWorker = options.createWorker ?? browserWorker;
  let worker: SimulationWorker | undefined;
  let sentManifest = false;
  let closed = false;
  let latestId = 0;
  let rejectActive: ((error: Error) => void) | undefined;
  const stop = () => {
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
    }
    worker = undefined;
    sentManifest = false;
  };
  const cancelled = () => new DOMException('Cancelled', 'AbortError');

  return {
    page(context: TablePreviewContext): Promise<TablePreviewPage> {
      return new Promise<TablePreviewPage>((resolve, reject) => {
        if (closed) { reject(cancelled()); return; }
        const active = worker ??= createWorker();
        const requestId = ++latestId;
        rejectActive?.(cancelled());
        rejectActive = reject;
        const fail = (cause: unknown) => {
          if (worker !== active || requestId !== latestId) return;
          rejectActive = undefined;
          stop();
          reject(cause);
        };
        active.onerror = event => fail(new Error(event.message || 'Worker failed.'));
        active.onmessageerror = () => fail(new Error('Unable to read the simulation worker reply.'));
        active.onmessage = event => {
          if (worker !== active || requestId !== latestId || (event.data.kind !== 'table-preview' && event.data.kind !== 'error') ||
              event.data.requestId !== requestId) return;
          rejectActive = undefined;
          if (event.data.kind === 'table-preview') {
            resolve(event.data.value);
          } else {
            if (!event.data.retained) stop();
            reject(new Error(event.data.message));
          }
        };
        // Worker messages are ordered, so subsequent requests can reference the snapshot immediately.
        const request: TablePreviewRequest | TablePreviewPageRequest = sentManifest
          ? { kind: 'table-preview', context, requestId }
          : { kind: 'table-preview', manifest, context, requestId };
        try {
          active.postMessage(request);
          sentManifest = true;
        }
        catch (cause) { fail(cause); }
      });
    },
    close() {
      closed = true;
      stop();
      rejectActive?.(cancelled());
      rejectActive = undefined;
    },
  };
}

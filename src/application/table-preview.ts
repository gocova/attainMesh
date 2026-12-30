import type { Draft } from '../model/project.ts';
import type { TableRevision } from '../model/table-history.ts';
import type {
  SimulationManifest, TablePreviewContext, TablePreviewPage, TablePreviewTarget,
} from '../services/simulation-protocol.ts';
import { makeTablePreviewManifest } from '../services/simulation-manifest.ts';

export interface TablePreviewPageSelection {
  readonly revision: string;
  readonly index: number;
}
export interface TablePreviewInput {
  readonly draft: Draft;
  readonly revision: TableRevision;
  readonly completed?: SimulationManifest;
  readonly draftWorlds: number;
  readonly world: number;
  readonly requestedPage?: TablePreviewPageSelection;
}
export type TablePreviewMode = 'draft' | 'completed' | 'captured';
export interface TablePreviewSelection {
  readonly mode: TablePreviewMode;
  readonly draft: Draft;
  readonly run?: SimulationManifest;
  readonly manifest?: SimulationManifest;
  readonly count: number;
  readonly target: TablePreviewTarget;
  readonly context: TablePreviewContext;
  readonly scope: string;
  readonly covered: boolean;
  readonly captured: boolean;
  readonly captureKey?: string;
  readonly showCapture: boolean;
}
export interface TablePreviewSessionPort {
  page(context: TablePreviewContext): Promise<TablePreviewPage>;
  close(): void;
}
export interface TablePreviewServiceOptions {
  readonly createSession: (manifest: SimulationManifest) => TablePreviewSessionPort;
}

interface ActiveSession {
  readonly manifest: SimulationManifest;
  readonly completed?: SimulationManifest;
  readonly draft?: Draft;
  readonly client: TablePreviewSessionPort;
}

const cancelled = () => new DOMException('Cancelled', 'AbortError');

export function createTablePreviewService(options: TablePreviewServiceOptions) {
  let capturedKey: string | undefined;
  let session: ActiveSession | undefined;
  let pending: { readonly token: number; readonly cancel: () => void } | undefined;
  let currentToken = 0;
  let closed = false;

  function select(input: TablePreviewInput): TablePreviewSelection {
    const { draft, revision } = input;
    const run = input.completed?.projectId === draft.project.id ? input.completed : undefined;
    const captureKey = run ? JSON.stringify([run.jobId, draft.revision, revision.id]) : undefined;
    const captured = captureKey !== undefined && captureKey === capturedKey;
    const covered = !!run?.snapshot.tableTargets.some(item =>
      item.node === revision.nodeId && item.revision === revision.id && item.table === revision.tableId);
    const manifest = run && (captured || (run.projectRevision === draft.revision && covered)) ? run : undefined;
    const mode: TablePreviewMode = manifest ? (captured ? 'captured' : 'completed') : 'draft';
    const count = manifest?.count ?? input.draftWorlds;
    const target: TablePreviewTarget = manifest
      ? covered
        ? { table: revision.tableId, revision: revision.id, target: revision.nodeId }
        : { table: manifest.table, revision: manifest.revision, target: manifest.snapshot.outputNode }
      : { table: revision.tableId, revision: revision.id, target: revision.nodeId };
    const page = input.requestedPage?.revision === target.revision ? input.requestedPage.index : 0;
    const context: TablePreviewContext = { ...target, world: input.world, page };
    return {
      mode, draft, run, manifest, count, target, context, covered, captured, captureKey,
      scope: JSON.stringify([
        draft.project.id, manifest?.jobId ?? draft.revision, count,
        context.table, context.revision, context.target, context.world,
      ]),
      showCapture: !!run && (run.projectRevision !== draft.revision || !covered),
    };
  }

  function toggleCapture(input: TablePreviewInput): TablePreviewSelection {
    const run = input.completed?.projectId === input.draft.project.id ? input.completed : undefined;
    if (run) {
      const key = JSON.stringify([run.jobId, input.draft.revision, input.revision.id]);
      capturedKey = capturedKey === key ? undefined : key;
    }
    return select(input);
  }

  function closeSession() {
    const current = session;
    session = undefined;
    current?.client.close();
  }

  function cancelPending() {
    const current = pending;
    pending = undefined;
    current?.cancel();
  }

  function load(selection: TablePreviewSelection): Promise<TablePreviewPage> {
    if (closed) return Promise.reject(cancelled());
    const draftIdentity = selection.mode === 'draft' ? selection.draft : undefined;
    cancelPending();
    if (session && (session.completed !== selection.manifest || session.draft !== draftIdentity ||
        session.manifest.count !== selection.count ||
        !session.manifest.snapshot.tableTargets.some(item => item.table === selection.context.table &&
          item.revision === selection.context.revision && item.node === selection.context.target))) closeSession();

    const token = ++currentToken;
    let resolvePromise!: (value: TablePreviewPage) => void;
    let rejectPromise!: (reason?: unknown) => void;
    const promise = new Promise<TablePreviewPage>((resolve, reject) => {
      resolvePromise = resolve;
      rejectPromise = reject;
    });
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      if (pending?.token === token) pending = undefined;
      action();
    };
    const cancel = () => finish(() => rejectPromise(cancelled()));
    pending = { token, cancel };

    void (async () => {
      try {
        const { context, count } = selection;
        if (!Number.isInteger(context.world) || context.world < 0 || context.world >= count) {
          throw new Error(`Enter a world number from 1 to ${count}.`);
        }
        if (!session) {
          const manifest = selection.manifest ?? makeTablePreviewManifest(selection.draft, context.table, context.revision, count);
          session = {
            manifest,
            completed: selection.manifest,
            draft: draftIdentity,
            client: options.createSession(manifest),
          };
        }
        const activeSession = session;
        const value = await activeSession.client.page(context);
        if (closed || token !== currentToken) { finish(() => rejectPromise(cancelled())); return; }
        const received = value.context;
        if (received.table !== context.table || received.revision !== context.revision ||
            received.target !== context.target || received.world !== context.world || received.page !== context.page) {
          throw new Error('The preview reply did not match the selected world.');
        }
        finish(() => resolvePromise(value));
      } catch (cause) {
        finish(() => rejectPromise(cause));
      }
    })();
    return promise;
  }

  return {
    select,
    toggleCapture,
    load,
    close() {
      closed = true;
      cancelPending();
      closeSession();
    },
  };
}

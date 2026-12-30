import { createEffect, createMemo, createSignal, onCleanup, Show } from 'solid-js';
import type { Draft } from '../model/project.ts';
import type { TableRevision } from '../model/table-history.ts';
import { createTablePreviewSession, makeTablePreviewManifest, tablePreviewLimits, type SimulationManifest, type TablePreviewPage } from '../services/simulation.ts';
import Spreadsheet from './spreadsheet.tsx';

export interface TablePreviewSettings {
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
  readonly world: number;
  readonly setWorld: (world: number) => void;
  readonly draftWorlds: number;
  readonly completed?: SimulationManifest;
}

export default function TableWorldPreview(props: { draft: Draft; revision: TableRevision; settings: TablePreviewSettings; returnToTable: () => void }) {
  const [capturedAt, setCapturedAt] = createSignal<string>();
  const [page, setPage] = createSignal<{ revision: string; index: number }>();
  let picker!: HTMLInputElement;
  let editButton!: HTMLButtonElement;
  const currentTarget = () => ({ table: props.revision.tableId, revision: props.revision.id, target: props.revision.nodeId });
  const covered = () => props.settings.completed?.snapshot.tableTargets.some(item =>
    item.node === props.revision.nodeId && item.revision === props.revision.id && item.table === props.revision.tableId);
  const run = () => props.settings.completed?.projectId === props.draft.project.id ? props.settings.completed : undefined;
  const captureKey = () => JSON.stringify([run()?.jobId, props.draft.revision, props.revision.id]);
  const captured = () => capturedAt() === captureKey();
  const completed = () => {
    const current = run();
    return captured() || (current?.projectRevision === props.draft.revision && covered()) ? current : undefined;
  };
  const count = () => completed()?.count ?? props.settings.draftWorlds;
  const target = () => {
    const run = completed();
    if (!run || covered()) return currentTarget();
    return { table: run.table, revision: run.revision, target: run.snapshot.outputNode };
  };
  const selection = createMemo(() => {
    const chosen = target();
    return {
      draft: props.draft, manifest: completed(), count: count(),
      context: { ...chosen, world: props.settings.world, page: page()?.revision === chosen.revision ? page()!.index : 0 },
    };
  });
  const [state, setState] = createSignal<{ selection: ReturnType<typeof selection>; value?: TablePreviewPage; error?: string }>();
  const [lastPage, setLastPage] = createSignal<TablePreviewPage>();
  const active = () => state()?.selection === selection() ? state() : undefined;
  const pageScope = (current: ReturnType<typeof selection>) => JSON.stringify([
    current.draft.project.id, current.manifest?.jobId ?? current.draft.revision, current.count,
    current.context.table, current.context.revision, current.context.target, current.context.world,
  ]);
  const [pageTotal, setPageTotal] = createSignal<{ scope: string; rows: number }>();
  const total = () => pageTotal()?.scope === pageScope(selection()) ? pageTotal()?.rows : undefined;
  let session: { manifest: SimulationManifest; completed?: SimulationManifest; draft?: Draft; worker: ReturnType<typeof createTablePreviewSession> } | undefined;
  const closeSession = () => {
    session?.worker.close();
    session = undefined;
  };
  onCleanup(closeSession);
  createEffect(selection, current => {
    const scope = pageScope(current);
    const draft = current.manifest ? undefined : current.draft;
    const { context } = current;
    if (session && (session.completed !== current.manifest || session.draft !== draft || session.manifest.count !== current.count ||
        !session.manifest.snapshot.tableTargets.some(item => item.table === context.table && item.revision === context.revision && item.node === context.target))) closeSession();
    void (async () => {
      try {
        if (!Number.isInteger(context.world) || context.world < 0 || context.world >= current.count) {
          throw new Error(`Enter a world number from 1 to ${current.count}.`);
        }
        if (!session) {
          const manifest = current.manifest ?? makeTablePreviewManifest(current.draft, context.table, context.revision, current.count);
          session = { manifest, completed: current.manifest, draft, worker: createTablePreviewSession(manifest) };
        }
        const activeSession = session;
        const value = await activeSession.worker.page(context);
        if (session !== activeSession || current !== selection()) return;
        const received = value.context;
        if (received.table !== context.table || received.revision !== context.revision || received.target !== context.target ||
            received.world !== context.world || received.page !== context.page) throw new Error('The preview reply did not match the selected world.');
        setPageTotal({ scope, rows: value.totalRows });
        setLastPage(value);
        setState({ selection: current, value });
      } catch (cause) {
        if ((cause as Error).name !== 'AbortError' && current === selection()) setState({ selection: current, error: (cause as Error).message });
      }
    })();
  });
  const offset = () => selection().context.page * tablePreviewLimits.rows;
  const shownRows = createMemo(() => lastPage()?.table.rows.map(row => row.key) ?? []);
  const jump = (index: number) => setPage({ revision: target().revision, index });
  return <section class="table-editor editable-table" aria-label="World table preview">
    <div class="table-actions">
      <button ref={editButton} onClick={props.returnToTable}>Return to table</button>
      <label>Preview world <input ref={picker} aria-label="Preview world" type="number" min="1" max={count()}
        value={Number.isFinite(selection().context.world) ? String(selection().context.world + 1) : ''}
        onInput={event => props.settings.setWorld(event.currentTarget.valueAsNumber - 1)} /></label>
      <Show when={run() && (run()!.projectRevision !== props.draft.revision || !covered())}>
        <button aria-pressed={captured() ? "true" : "false"} onClick={() => {
          setCapturedAt(captured() ? undefined : captureKey());
          setPage(undefined);
        }}>Replay captured table</button>
      </Show>
    </div>
    <p class="muted">{captured() ? 'Captured run' : completed() ? 'Completed run' : 'Draft preview'} · Read-only</p>
    <Show when={captured() && !covered()}>
      <p>Run’s original revision · {run()?.snapshot.tableTargets.find(item => item.revision === run()?.revision)?.label}</p>
    </Show>
    <Show when={active()?.error}><p role="alert">{active()!.error}</p></Show>
    <Show when={!active()}><p role="status">Loading world preview…</p></Show>
    <Show when={active()?.value}>{result =>
      <p role="status">World {result().context.world + 1} of {count()} · {result().totalRows
        ? `Rows ${offset() + 1}–${offset() + result().table.rows.length} of ${result().totalRows}` : 'No rows'}</p>
    }</Show>
    <Show when={lastPage()}>{result =>
      <Spreadsheet table={result().table} revision={JSON.stringify(result().context)} rows={shownRows()}
        rowOffset={result().context.page * tablePreviewLimits.rows} viewHidden={!active()?.value}
        readOnly fixedColumns sourceEditable={false} filters={[]} tableActions={null}
        before={() => picker} after={() => editButton} />
    }</Show>
    <Show when={total() !== undefined || selection().context.page > 0}>
      <div class="table-actions">
        <button disabled={!selection().context.page} onClick={() => jump(selection().context.page - 1)}>Previous page</button>
        <button disabled={offset() + tablePreviewLimits.rows >= (total() ?? 0)} onClick={() => jump(selection().context.page + 1)}>Next page</button>
      </div>
    </Show>
  </section>;
}

import { createEffect, createMemo, createSignal, onCleanup, Show } from 'solid-js';
import type { Draft } from '../model/project.ts';
import type { TableRevision } from '../model/table-history.ts';
import { createTablePreviewService, type TablePreviewInput, type TablePreviewSelection } from '../application/table-preview.ts';
import { createTablePreviewSession } from '../services/simulation-client.ts';
import { tablePreviewLimits, type SimulationManifest, type TablePreviewPage } from '../services/simulation-protocol.ts';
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
  const [captureVersion, setCaptureVersion] = createSignal(0);
  const [page, setPage] = createSignal<{ revision: string; index: number }>();
  let picker!: HTMLInputElement;
  let editButton!: HTMLButtonElement;
  const preview = createTablePreviewService({ createSession: manifest => createTablePreviewSession(manifest) });
  const input = (): TablePreviewInput => ({
    draft: props.draft, revision: props.revision, completed: props.settings.completed,
    draftWorlds: props.settings.draftWorlds, world: props.settings.world, requestedPage: page(),
  });
  const selection = createMemo(() => {
    captureVersion();
    return preview.select(input());
  });
  const [state, setState] = createSignal<{ selection: TablePreviewSelection; value?: TablePreviewPage; error?: string }>();
  const [lastPage, setLastPage] = createSignal<TablePreviewPage>();
  const active = () => state()?.selection === selection() ? state() : undefined;
  const [pageTotal, setPageTotal] = createSignal<{ scope: string; rows: number }>();
  const total = () => pageTotal()?.scope === selection().scope ? pageTotal()?.rows : undefined;
  onCleanup(() => preview.close());
  createEffect(selection, current => {
    void (async () => {
      try {
        const value = await preview.load(current);
        if (current !== selection()) return;
        setPageTotal({ scope: current.scope, rows: value.totalRows });
        setLastPage(value);
        setState({ selection: current, value });
      } catch (cause) {
        if ((cause as Error).name !== 'AbortError' && current === selection()) setState({ selection: current, error: (cause as Error).message });
      }
    })();
  });
  const offset = () => selection().context.page * tablePreviewLimits.rows;
  const shownRows = createMemo(() => lastPage()?.table.rows.map(row => row.key) ?? []);
  const jump = (index: number) => setPage({ revision: selection().target.revision, index });
  return <section class="table-editor editable-table" aria-label="World table preview">
    <div class="table-actions">
      <button ref={editButton} onClick={props.returnToTable}>Return to table</button>
      <label>Preview world <input ref={picker} aria-label="Preview world" type="number" min="1" max={selection().count}
        value={Number.isFinite(selection().context.world) ? String(selection().context.world + 1) : ''}
        onInput={event => props.settings.setWorld(event.currentTarget.valueAsNumber - 1)} /></label>
      <Show when={selection().showCapture}>
        <button aria-pressed={selection().captured ? "true" : "false"} onClick={() => {
          preview.toggleCapture(input());
          setCaptureVersion(version => version + 1);
          setPage(undefined);
        }}>Replay captured table</button>
      </Show>
    </div>
    <p class="muted">{selection().mode === 'captured' ? 'Captured run' : selection().mode === 'completed' ? 'Completed run' : 'Draft preview'} · Read-only</p>
    <Show when={selection().mode === 'captured' && !selection().covered}>
      <p>Run’s original revision · {selection().run?.snapshot.tableTargets.find(item => item.revision === selection().run?.revision)?.label}</p>
    </Show>
    <Show when={active()?.error}><p role="alert">{active()!.error}</p></Show>
    <Show when={!active()}><p role="status">Loading world preview…</p></Show>
    <Show when={active()?.value}>{result =>
      <p role="status">World {result().context.world + 1} of {selection().count} · {result().totalRows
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

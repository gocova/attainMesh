import { render } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { Draft } from '../model/project.ts';
import { createSampleDraft, fixtureService, sampleRequest } from '../services/fixture.ts';
import { acceptsResponse, type JobId, type RunResponse } from '../services/run.ts';
import './style.css';

function FixturePreview() {
  const [draft, setDraft] = createSignal<Draft>();
  const [response, setResponse] = createSignal<RunResponse>();
  const [running, setRunning] = createSignal(false);
  let active: ReturnType<typeof sampleRequest> | undefined;
  let controller: AbortController | undefined;
  let nextJob = 0;

  function load() {
    controller?.abort();
    active = undefined;
    setRunning(false);
    setResponse(undefined);
    setDraft(createSampleDraft());
  }

  async function run() {
    const current = draft();
    if (!current || running()) return;
    const request = sampleRequest(current, `fixture-job-${++nextJob}` as JobId);
    controller = new AbortController();
    active = request;
    setRunning(true);
    setResponse(undefined);
    const result = await fixtureService.run(request, current, controller.signal);
    const latest = draft();
    if (latest && acceptsResponse(result, active, latest)) setResponse(result);
    if (active === request) setRunning(false);
  }

  const status = () => {
    const result = response();
    if (running()) return 'Loading the fixed example…';
    if (result?.status === 'completed') return `${result.result.label}. ${result.result.description}`;
    if (result?.status === 'blocked' || result?.status === 'failed') return result.diagnostics.map(d => d.message).join(' ');
    if (result?.status === 'cancelled') return 'Example request cancelled.';
    return '';
  };

  return <main>
    <h1>AttainMesh fixture preview</h1>
    <button type="button" onClick={load}>Load synthetic sample</button>
    <Show when={draft()}>{loaded => <>
      <h2>{loaded().project.label}</h2>
      {loaded().project.tables.map(table => <table>
        <caption>{table.label}</caption>
        <thead><tr>{table.columns.map(column => <th scope="col">{column.label}</th>)}</tr></thead>
        <tbody>{table.rows.map(row => <tr>
          {table.columns.map(column => <td>{String(row.cells[column.id] ?? '')}</td>)}
        </tr>)}</tbody>
      </table>)}
      <button type="button" onClick={() => void run()} disabled={running()}>Show fixture result</button>
    </>}</Show>
    <p role="status">{status()}</p>
  </main>;
}

render(() => <FixturePreview />, document.getElementById('app')!);

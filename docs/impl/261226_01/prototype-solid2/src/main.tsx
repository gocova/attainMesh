import { render } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { fixture, valid, type Draft, type Point } from './fixture';
import './style.css';

const params = new URLSearchParams(location.search);
const stressRows = params.get('size') === 'stress' ? Array.from({ length: 1000 }, (_, i) => ({ id: String(i + 1).padStart(4, '0'), value: i % 10 / 10 })) : [];
const Graph = params.get('graph') === 'draw' ? (await import('./draw')).default
  : params.get('graph') === 'solid' ? (await import('./solid')).default : undefined;

function App() {
  const [draft, setDraft] = createSignal(fixture(params.get('size')));
  const [mounted, setMounted] = createSignal(true);
  const [source, setSource] = createSignal('source-0');
  const [target, setTarget] = createSignal('source-1');
  const [message, setMessage] = createSignal('');
  const past: Draft[] = [];
  const future: Draft[] = [];
  let next = 0;
  function commit(value: Draft, status: string) {
    past.push(draft());
    future.length = 0;
    setDraft(value);
    setMessage(status);
  }
  function connect(from: string, to: string) {
    if (!valid(draft(), from, to)) {
      setMessage('Connection rejected');
      return;
    }
    commit({ ...draft(), edges: [...draft().edges, { id: `link-${from}-${to}`, source: from, target: to }] }, 'Connected');
  }
  function remove(ids: string[], edges: string[]) {
    commit({
      nodes: draft().nodes.filter(n => !ids.includes(n.id)),
      edges: draft().edges.filter(e => !edges.includes(e.id) && !ids.includes(e.source) && !ids.includes(e.target)),
    }, 'Deleted');
  }
  function move(id: string, position: Point) {
    const previous = draft().nodes.find(n => n.id === id)?.position;
    if (!previous || (previous.x === position.x && previous.y === position.y)) return;
    commit({ ...draft(), nodes: draft().nodes.map(n => n.id === id ? { ...n, position } : n) }, 'Moved');
  }
  function add() {
    const id = `added-${++next}`;
    commit({ ...draft(), nodes: [...draft().nodes, { id, position: { x: 180, y: 230 }, data: { label: id, unit: 'ratio' } }] }, 'Created');
  }
  function history(from: Draft[], to: Draft[], status: string) {
    const value = from.pop();
    if (!value) return;
    to.push(draft());
    setDraft(value);
    setMessage(status);
  }
  return <main><h1>Synthetic graph comparison</h1>
    <Show when={Graph}>{graph => {
      const Canvas = graph();
      return <>
        <label>Source <select value={source()} onInput={e => setSource(e.currentTarget.value)}>
          {draft().nodes.map(n => <option value={n.id}>{n.id} ({n.data.unit})</option>)}
        </select></label>
        <label>Target <select value={target()} onInput={e => setTarget(e.currentTarget.value)}>
          {draft().nodes.map(n => <option value={n.id}>{n.id} ({n.data.unit})</option>)}
        </select></label>
        <button onClick={() => connect(source(), target())}>Connect ports</button>
        <button onClick={add}>Create node</button>
        <button onClick={() => remove([source()], [])}>Delete source</button>
        <button onClick={() => history(past, future, 'Undone')}>Undo</button>
        <button onClick={() => history(future, past, 'Redone')}>Redo</button>
        <button onClick={() => setMounted(!mounted())}>{mounted() ? 'Unmount canvas' : 'Mount canvas'}</button>
        <p role="status">{message()} · {draft().nodes.length} nodes · {draft().edges.length} edges</p>
        <Show when={mounted()}><Canvas draft={draft()} connect={connect} remove={remove} move={move} /></Show>
      </>;
    }}</Show>
    <Show when={stressRows.length > 0}>
      <table><caption>Synthetic source rows</caption><thead><tr><th scope="col">ID</th><th scope="col">Ratio</th></tr></thead>
        <tbody>{stressRows.map(row => <tr><td>{row.id}</td><td>{row.value}</td></tr>)}</tbody>
      </table>
    </Show>
  </main>;
}
render(() => <App />, document.getElementById('app')!);

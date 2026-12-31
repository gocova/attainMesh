import assert from 'node:assert/strict';
import test from 'node:test';
import { compileDistribution } from '../../src/core/generators.ts';
import { createActiveDrawService } from '../../src/application/active-draw.ts';
import { executeUnified } from '../../src/core/unified.ts';
import { commitTableCommand, compileTableLineage, getTableRevision, seedTableGraph, tableExecutionSources } from '../../src/model/table-graph.ts';
import { createSimulationHandler } from '../../src/services/simulation-handler.ts';
import { makeManifest } from '../../src/services/simulation-manifest.ts';

const uniform = { kind: 'uniform', parameters: { lower: 0.25, upper: 0.75 } };
const generate = (id, distribution = uniform, bindings = []) => ({ kind: 'generate-column', id, label: id, bindings, distribution });
const bound = (field, column) => ({ kind: 'column', path: [], field, column });
const draw = (binding, rowKey, selection = 0, distribution = uniform) => compileDistribution(distribution, {
  seed: 'simulation-v1', binding, stream: 'generate-column', source: rowKey,
})(`world:${selection}`, 0);

function fixture({ rows, otherTables = [], finish = true } = {}) {
  const table = {
    id: 'roster', label: 'Roster', keyColumn: 'employee',
    columns: [{ id: 'employee', label: 'Employee', type: 'text' }, { id: 'expected', label: 'Expected', type: 'ratio' }],
    rows: rows ?? [
      { key: 'A', cells: { employee: 'A', expected: 0.8 } },
      { key: 'B', cells: { employee: 'B', expected: 1.2 } },
    ],
  };
  let serial = 0;
  const next = () => `active-${++serial}`;
  let draft = seedTableGraph({
    revision: 0, diagnostics: [],
    project: { id: 'active-project', label: 'Active', tables: [table, ...otherTables], programs: [], scenarios: [], policies: [] },
  }, next);
  function apply(command, { tableId = table.id, ...options } = {}) {
    draft = commitTableCommand(draft, tableId, getTableRevision(draft, tableId).id, command, next, options);
    return getTableRevision(draft, tableId);
  }
  const first = apply(generate('drawA'), { nodeId: 'genA' });
  if (finish) apply(generate('drawB'), { nodeId: 'genB' });
  const head = finish ? apply(generate('derived', {
    kind: 'uniform', parameters: { lower: 0, upper: 1 },
  }, [bound('lower', 'drawA')]), { nodeId: 'genD' }) : first;
  return { draft: () => draft, table, apply, first, head };
}

function valuesOf(service, column) {
  assert.ok(service.snapshot().table);
  return service.snapshot().table.rows.map(row => row.cells[column]);
}

test('scoped redraw preserves independent values and uses the dependent generator’s original randomness', async () => {
  const f = fixture(), service = createActiveDrawService();
  const saved = structuredClone(f.head.table);
  const expected = (node, selection) => saved.rows.map(row => draw(node, row.key, selection));
  await service.request(f.draft(), f.head);
  assert.equal(service.snapshot().status, 'ready');
  assert.deepEqual(valuesOf(service, 'drawA'), expected('genA', 0));
  assert.deepEqual(valuesOf(service, 'drawB'), expected('genB', 0));

  await service.redraw(f.draft(), f.head, 'genA');
  assert.equal(service.snapshot().status, 'ready');
  assert.deepEqual([...service.snapshot().selections], [['genA', 1], ['genB', 0], ['genD', 0]]);
  const a = expected('genA', 1);
  assert.deepEqual(valuesOf(service, 'drawA'), a);
  assert.deepEqual(valuesOf(service, 'drawB'), expected('genB', 0));
  assert.deepEqual(valuesOf(service, 'derived'), saved.rows.map((row, index) => draw('genD', row.key, 0, {
    kind: 'uniform', parameters: { lower: a[index], upper: 1 },
  })));
  assert.deepEqual(f.head.table, saved);
  assert.equal(getTableRevision(f.draft(), f.table.id), f.head);
  assert.equal(service.snapshot().table.columns, f.head.table.columns);
  assert.deepEqual(service.snapshot().table.rows.map(row => row.key), saved.rows.map(row => row.key));
});

test('checked authoring execution reuses the independent column backing on redraw', () => {
  const f = fixture();
  const compiled = compileTableLineage(f.draft().project.tableGraph, f.table.id, f.head.id);
  const sources = tableExecutionSources(compiled);
  const authoringDraws = { worlds: new Map([['genA', 'world:0'], ['genB', 'world:0'], ['genD', 'world:0']]), columns: new Map() };
  const execute = () => {
    const result = executeUnified(compiled.plan, sources, undefined, { relationships: new Map(), authoringDraws });
    assert.deepEqual(result.diagnostics, []);
    return result.outputs.get(f.head.nodeId).worldColumns;
  };
  const initial = execute();
  authoringDraws.worlds.set('genA', 'world:1');
  const redrawn = execute();
  assert.equal(redrawn.get('drawB'), initial.get('drawB'));
  assert.notEqual(redrawn.get('drawA'), initial.get('drawA'));
  assert.notEqual(redrawn.get('derived'), initial.get('derived'));
});

test('history, sort and formula revisions share a draw by row key', async () => {
  const f = fixture(), service = createActiveDrawService();
  await service.request(f.draft(), f.head);
  await service.request(f.draft(), f.first);
  await service.redraw(f.draft(), f.first, 'genA');
  await service.request(f.draft(), f.head);
  const values = valuesOf(service, 'drawA');
  assert.deepEqual(values, ['A', 'B'].map(key => draw('genA', key, 1)));

  const sorted = f.apply({ kind: 'sort-rows', keys: [{ column: 'expected', direction: 'descending' }] });
  await service.request(f.draft(), sorted);
  assert.deepEqual(valuesOf(service, 'drawA'), [values[1], values[0]]);
  const calculated = f.apply({
    kind: 'calculate-column', id: 'scaled', label: 'Scaled',
    formula: { version: 1, expression: {
      kind: 'binary', operation: 'multiply',
      left: { kind: 'column', column: 'expected' }, right: { kind: 'fixed', type: 'ratio', value: 2 },
    } },
  });
  await service.request(f.draft(), calculated);
  assert.deepEqual(valuesOf(service, 'drawA'), [values[1], values[0]]);
  assert.deepEqual(valuesOf(service, 'scaled'), [2.4, 1.6]);
  assert.equal(service.value('drawA', 'A', 1), values[0]);
  assert.equal(service.value('drawA', 'A', 0), values[0], 'a stale position must fall back to the row key');
  assert.equal(service.value('scaled', 'A'), undefined);
});

test('joined draws retain source identities through fan-out, nulls and a redraw on the other table', async () => {
  const other = {
    id: 'other', label: 'Other', columns: [{ id: 'employee', label: 'Employee', type: 'text' }],
    rows: [{ key: 'X', cells: { employee: 'A' } }, { key: 'Y', cells: { employee: 'A' } }],
  };
  const f = fixture({ otherTables: [other], finish: false }), service = createActiveDrawService();
  const right = f.apply(generate('rightDraw'), { tableId: 'other', nodeId: 'rightGen' });
  const joined = f.apply({ kind: 'join', rules: [{ left: 'employee', right: 'employee' }], columns: ['rightDraw'] }, { inputB: right.id });
  const joinedColumn = joined.table.columns.find(column => column.label === 'rightDraw').id;
  await service.request(f.draft(), joined);
  assert.deepEqual(valuesOf(service, 'drawA'), ['A', 'A', 'B'].map(key => draw('genA', key)));
  assert.deepEqual(valuesOf(service, joinedColumn), [draw('rightGen', 'X'), draw('rightGen', 'Y'), null]);

  await service.request(f.draft(), right);
  await service.redraw(f.draft(), right, 'rightGen');
  await service.request(f.draft(), joined);
  assert.deepEqual(valuesOf(service, joinedColumn), [draw('rightGen', 'X', 1), draw('rightGen', 'Y', 1), null]);
  assert.deepEqual(valuesOf(service, 'drawA'), ['A', 'A', 'B'].map(key => draw('genA', key)));
});

test('append projects generated values from both inputs and leaves unmatched generated cells null', async () => {
  const other = {
    id: 'other', label: 'Other', columns: [{ id: 'employee', label: 'Employee', type: 'text' }],
    rows: [{ key: 'A', cells: { employee: 'X' } }],
  };
  const f = fixture({ otherTables: [other], finish: false }), service = createActiveDrawService();
  const right = f.apply(generate('rightDraw'), { tableId: other.id, nodeId: 'rightGen' });
  const appended = f.apply({ kind: 'concat', mode: 'append', includeUnmatched: true,
    mappings: [{ left: 'employee', right: 'employee' }],
    columns: [{ source: 'rightDraw', output: 'fromRight', label: 'From right' }],
  }, { inputB: right.id });
  await service.request(f.draft(), appended);
  assert.deepEqual(valuesOf(service, 'drawA'), [draw('genA', 'A'), draw('genA', 'B'), null]);
  assert.deepEqual(valuesOf(service, 'fromRight'), [null, null, draw('rightGen', 'A')]);
  assert.deepEqual(service.snapshot().table.rows.map(row => row.key), appended.rowSet.keys);
});

test('active draw initializes a generated table with zero rows', async () => {
  const f = fixture({ rows: [] }), service = createActiveDrawService();
  await service.request(f.draft(), f.head);
  assert.equal(service.snapshot().status, 'ready');
  assert.equal(service.snapshot().table.columns, f.head.table.columns);
  assert.deepEqual(service.snapshot().table.rows, []);
});

test('a real sampling failure retains the displayed draw, retries the same selection, and recovers on redraw', async () => {
  const key = Array.from({ length: 50 }, (_, index) => `row-${index}`).find(key =>
    draw('genA', key, 1) > Math.max(draw('genA', key, 0), draw('genA', key, 2)));
  assert.ok(key);
  const upper = (draw('genA', key, 1) + Math.max(draw('genA', key, 0), draw('genA', key, 2))) / 2;
  const f = fixture({ rows: [{ key, cells: { employee: 'A', expected: 1 } }], finish: false });
  const limited = f.apply(generate('limited', { kind: 'uniform', parameters: { lower: 0, upper } }, [bound('lower', 'drawA')]));
  const service = createActiveDrawService();
  await service.request(f.draft(), limited);
  const successful = service.snapshot().table;

  await service.redraw(f.draft(), limited, 'genA');
  const failed = service.snapshot();
  assert.equal(failed.status, 'error');
  assert.match(failed.error, /limited, row .*Bounds must be increasing/);
  assert.equal(failed.table, successful);
  assert.equal(failed.selections.get('genA'), 0);
  await service.retry();
  assert.equal(service.snapshot().status, 'error');
  assert.equal(service.snapshot().error, failed.error);
  assert.equal(service.snapshot().table, successful);
  await service.redraw(f.draft(), limited, 'genA');
  assert.equal(service.snapshot().status, 'ready');
  assert.deepEqual(valuesOf(service, 'drawA'), [draw('genA', key, 2)]);
});

test('rapid redraw and navigation publish only the latest queued context', async () => {
  const f = fixture(), service = createActiveDrawService();
  const published = [];
  service.observe(state => { if (state.status === 'ready') published.push(state); });
  await Promise.all([
    service.request(f.draft(), f.first),
    service.redraw(f.draft(), f.first, 'genA'),
    service.redraw(f.draft(), f.first, 'genA'),
    service.request(f.draft(), f.head),
  ]);
  assert.equal(published.length, 1);
  assert.equal(published[0].context.revision, f.head);
  assert.equal(published[0].selections.get('genA'), 2);
  assert.deepEqual(valuesOf(service, 'drawA'), ['A', 'B'].map(key => draw('genA', key, 2)));

  const next = service.request(f.draft(), f.first);
  service.request(undefined, undefined);
  await next;
  assert.equal(service.snapshot().status, 'idle');
  assert.equal(service.value('drawA', 'A'), undefined);
});

test('a completed simulation and its captured replay keep the original world after an authoring redraw', async () => {
  const f = fixture(), service = createActiveDrawService(), handler = createSimulationHandler();
  const manifest = makeManifest(f.draft(), f.table.id, f.head.id, 3, 2, { makeJobId: () => 'active-draw-run' });
  const run = () => Array.from(handler.handle({ kind: 'run', manifest })).at(-1);
  const complete = run();
  assert.equal(complete.kind, 'complete');
  const summary = complete.lastWorld.find(item => item.node === 'genA');
  assert.deepEqual(summary.values, ['A', 'B'].map(key => draw('genA', key, 2)));

  await service.request(f.draft(), f.head);
  await service.redraw(f.draft(), f.head, 'genA');
  assert.deepEqual(valuesOf(service, 'drawA'), ['A', 'B'].map(key => draw('genA', key, 1)));
  assert.deepEqual(run().lastWorld, complete.lastWorld);
  const replay = Array.from(handler.handle({
    kind: 'replay', manifest: structuredClone(manifest), world: 2, target: 'genA',
  })).at(-1);
  assert.equal(replay.kind, 'replay');
  assert.deepEqual(replay.value, summary);
});

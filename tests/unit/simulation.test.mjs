import assert from 'node:assert/strict';
import test from 'node:test';
import { executeUnified } from '../../src/core/unified.ts';
import { commitTableCommand, getTableRevision, planProjectExecution, seedTableGraph } from '../../src/model/table-graph.ts';
import { createSampleDraft, quickGeneratorNode } from '../../src/services/fixture.ts';
import { makeManifest, makeTablePreviewManifest, tablePreviewLimits, workerTask } from '../../src/services/simulation.ts';

function sample() {
  let id = 0;
  const nextId = () => `revision-${++id}`;
  const draft = seedTableGraph(createSampleDraft(), nextId);
  const table = draft.project.tables[0].id;
  return { draft, table, root: getTableRevision(draft, table), nextId };
}

function plan(manifest, target) {
  return planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: ['world:0', 'world:1'] },
  }, target);
}

test('simulation captures the selected lineage and replays only the requested dependencies', () => {
  const { draft, table, root, nextId } = sample();
  const edit = (input, value) => commitTableCommand(input, table, root.id, {
    kind: 'range', row: 0, column: 1, values: [[value]],
  }, nextId);
  const edited = edit(draft, '600');
  const selected = getTableRevision(edited, table);
  const withSibling = edit(edited, '700');
  const manifest = makeManifest(withSibling, table, selected.id, 2);
  assert.deepEqual(manifest.snapshot.revisionIds, [root.id, selected.id]);
  assert.deepEqual(manifest.snapshot.tableTargets.map(item => [item.node, item.table, item.revision]), [
    [root.nodeId, table, root.id], [selected.nodeId, table, selected.id],
  ]);
  assert.notEqual(manifest.snapshot.sourceTable, root.table);
  assert.equal(manifest.projectRevision, withSibling.revision);
  assert.equal(manifest.snapshot.sourceTable.rows[0].cells.quota, 500);

  const full = plan(manifest);
  const replay = plan(manifest, 'sample-source');
  assert.deepEqual(full.plan.diagnostics, []);
  assert.deepEqual(replay.plan.nodes.map(node => node.id), [root.nodeId, selected.nodeId, 'sample-source']);
  const sources = new Map([[full.sourceId, { kind: 'table', table: full.sourceTable }]]);
  const batch = executeUnified(full.plan, sources);
  const projected = executeUnified(replay.plan, sources);
  assert.deepEqual(projected.diagnostics, []);
  assert.deepEqual([...projected.outputs.get('sample-source').column.values], [600, 750]);
  assert.deepEqual(projected.outputs.get('sample-source'), batch.outputs.get('sample-source'));
  assert.equal(projected.outputs.has(quickGeneratorNode), false);
  assert.throws(() => plan(manifest, 'unrelated-node'), /unavailable/);
});

test('the buffer budget uses realized grouped axes before executing their column kernels', () => {
  const { draft, table, root, nextId } = sample();
  const grouped = commitTableCommand(draft, table, root.id, {
    kind: 'group-by', keys: ['source-id'], keyColumn: 'group-id', keyLabel: 'Group',
    aggregates: [{ id: 'quota', label: 'Total quota', operation: 'sum', column: 'quota' }],
  }, nextId);
  const revision = getTableRevision(grouped, table);
  const manifest = makeManifest(grouped, table, revision.id, 2);
  const compiled = plan(manifest, quickGeneratorNode);
  assert.deepEqual(compiled.plan.schemas.get(quickGeneratorNode).column.entity.keys, []);
  const sources = new Map([[compiled.sourceId, { kind: 'table', table: compiled.sourceTable }]]);
  const failed = executeUnified(compiled.plan, sources, { columnBytes: 35, tableRows: 2 });
  assert.equal(failed.outputs.size, 0);
  assert.equal(failed.diagnostics.at(-1).node, quickGeneratorNode);
  assert.match(failed.diagnostics.at(-1).message, /buffer budget/);
  const result = executeUnified(compiled.plan, sources, { columnBytes: 36, tableRows: 2 });
  assert.deepEqual(result.diagnostics, []);
  const output = result.outputs.get(quickGeneratorNode).column;
  assert.equal(output.values.length, 4);
  assert.equal(output.values.byteLength + output.validity.byteLength, 36);
});

test('worker transport settles and terminates on cancellation and message failures', async t => {
  const { draft, table, root } = sample();
  const request = { kind: 'run', manifest: makeManifest(draft, table, root.id, 2) };
  let worker, failPost = false;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'Worker', original);
    else delete globalThis.Worker;
  });
  Object.defineProperty(globalThis, 'Worker', { configurable: true, value: class {
    constructor() { worker = this; }
    terminate() { this.terminated = true; }
    postMessage(message, transfer) {
      assert.equal(message, request);
      assert.equal(transfer, undefined);
      if (failPost) throw new Error('Cannot clone');
    }
  } });

  const controller = new AbortController();
  const pending = workerTask(request, controller.signal);
  const deliver = worker.onmessage;
  controller.abort();
  deliver({ data: { kind: 'complete' } });
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(worker.terminated, true);
  assert.equal(worker.onmessage, null);

  const illegible = workerTask(request, new AbortController().signal);
  worker.onmessageerror();
  await assert.rejects(illegible, /read the simulation worker reply/);
  assert.equal(worker.terminated, true);

  failPost = true;
  await assert.rejects(workerTask(request, new AbortController().signal), /Cannot clone/);
  assert.equal(worker.terminated, true);
});

test('table preview worker validates the target tuple and bounds serialized page data', async t => {
  const original = createSampleDraft();
  const source = original.project.tables[0];
  const rows = Array.from({ length: 102 }, (_, index) => ({
    key: `row-${index}`,
    cells: { 'source-id': index === 100 ? 'é'.repeat(tablePreviewLimits.bytes / 2) : String(index), quota: index },
  }));
  const draft = seedTableGraph({ ...original, project: { ...original.project, tables: [{ ...source, rows }] } },
    (() => { let id = 0; return () => `preview-${++id}`; })());
  const root = getTableRevision(draft, source.id);
  const manifest = makeTablePreviewManifest(draft, source.id, root.id, 4);
  assert.deepEqual(manifest.snapshot.programs, []);

  let reply;
  const worker = { postMessage: message => { reply = message; } };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'self');
  Object.defineProperty(globalThis, 'self', { configurable: true, value: worker });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'self', previous);
    else delete globalThis.self;
  });
  await import('../../src/services/simulation-worker.ts');
  const context = { table: source.id, revision: root.id, target: root.nodeId, world: 2, page: 0 };
  const send = (change, options = { manifest }) => {
    worker.onmessage({ data: { kind: 'table-preview', ...options, context: { ...context, ...change } } });
    return reply;
  };
  const first = send({});
  assert.equal(first.kind, 'table-preview');
  assert.deepEqual(first.value.context, context);
  assert.equal(first.value.totalRows, 102);
  assert.equal(first.value.table.keyColumn, source.keyColumn);
  assert.deepEqual(first.value.table.rows.map(row => row.key), rows.slice(0, 100).map(row => row.key));
  assert.match(send({ revision: 'wrong' }).message, /unavailable/);
  assert.match(send({ target: quickGeneratorNode }).message, /unavailable/);
  assert.match(send({ world: 4 }).message, /outside this run/);
  assert.match(send({ page: 1 }).message, /payload limit/);
  assert.match(send({ page: 2 }).message, /outside the table output/);
  const oversized = send({ page: 1 }, { manifest, requestId: 1 });
  assert.match(oversized.message, /payload limit/);
  assert.equal(oversized.requestId, 1);
  assert.equal(oversized.retained, true);
  assert.match(send({ world: 1 }, { requestId: 2 }).message, /session is unavailable/);
  assert.deepEqual(send({}, { requestId: 3 }), { ...first, requestId: 3 });
});

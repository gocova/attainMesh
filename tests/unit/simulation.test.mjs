import assert from 'node:assert/strict';
import test from 'node:test';
import { columnOffset } from '../../src/core/columnar.ts';
import { createUnifiedBatchExecutor, executeUnified, planUnified, schemaForTable, unifiedOperators } from '../../src/core/unified.ts';
import { commitTableCommand, getTableRevision, planProjectExecution, seedTableGraph, tableExecutionSources } from '../../src/model/table-graph.ts';
import { createSampleDraft, quickGeneratorNode } from '../../src/services/fixture.ts';
import { makeManifest, makeTablePreviewManifest } from '../../src/services/simulation-manifest.ts';
import { simulationLimits, tablePreviewLimits } from '../../src/services/simulation-protocol.ts';
import { workerTask } from '../../src/services/simulation-client.ts';
import { createSimulationHandler } from '../../src/services/simulation-handler.ts';
import { executePreviewTarget, prepareTablePreview } from '../../src/services/table-preview-execution.ts';
import { prepareTiledSimulation, summarizeOutput } from '../../src/services/tiled-simulation.ts';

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

test('worker transport settles and terminates on cancellation and message failures', async () => {
  const { draft, table, root } = sample();
  const request = { kind: 'run', manifest: makeManifest(draft, table, root.id, 2) };
  const workers = [];
  let failPost = false;
  const createWorker = () => {
    const worker = {
      onmessage: null, onerror: null, onmessageerror: null, terminated: false, messages: [],
      postMessage(message, transfer) {
        assert.equal(message, request);
        assert.equal(transfer, undefined);
        worker.messages.push(message);
        if (failPost) throw new Error('Cannot clone');
      },
      terminate() { worker.terminated = true; },
    };
    workers.push(worker);
    return worker;
  };

  const controller = new AbortController();
  const pending = workerTask(request, controller.signal, undefined, { createWorker });
  const worker = workers.at(-1);
  const deliver = worker.onmessage;
  controller.abort();
  deliver({ data: { kind: 'complete' } });
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(worker.terminated, true);
  assert.equal(worker.onmessage, null);
  assert.deepEqual(worker.messages, [request]);

  const illegible = workerTask(request, new AbortController().signal, undefined, { createWorker });
  const illegibleWorker = workers.at(-1);
  illegibleWorker.onmessageerror();
  await assert.rejects(illegible, /read the simulation worker reply/);
  assert.equal(illegibleWorker.terminated, true);

  failPost = true;
  await assert.rejects(workerTask(request, new AbortController().signal, undefined, { createWorker }), /Cannot clone/);
  assert.equal(workers.at(-1).terminated, true);

  const aborted = new AbortController();
  aborted.abort();
  const before = workers.length;
  await assert.rejects(workerTask(request, aborted.signal, undefined, { createWorker }), { name: 'AbortError' });
  assert.equal(workers.length, before);
});

test('table preview handler validates the target tuple and bounds serialized page data', () => {
  const original = createSampleDraft();
  const source = original.project.tables[0];
  const rows = Array.from({ length: 102 }, (_, index) => ({
    key: `row-${index}`,
    cells: { 'source-id': index === 100 ? 'é'.repeat(tablePreviewLimits.bytes / 2) : String(index), quota: index },
  }));
  const draft = seedTableGraph({ ...original, project: { ...original.project, tables: [{ ...source, rows }] } },
    (() => { let id = 0; return () => `preview-${++id}`; })());
  const root = getTableRevision(draft, source.id);
  const manifest = makeTablePreviewManifest(draft, source.id, root.id, 4, { makeJobId: () => 'preview-job' });
  assert.equal(manifest.jobId, 'preview-job');
  assert.deepEqual(manifest.snapshot.programs, []);

  const handler = createSimulationHandler();
  const context = { table: source.id, revision: root.id, target: root.nodeId, world: 2, page: 0 };
  const send = (change, options = { manifest }) => {
    const replies = Array.from(handler.handle({ kind: 'table-preview', ...options, context: { ...context, ...change } }));
    assert.equal(replies.length, 1);
    return replies[0];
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
  assert.deepEqual(send({ world: 1 }, { requestId: 2 }).value, { ...first.value, context: { ...context, world: 1 } });
  assert.deepEqual(send({}, { requestId: 3 }), { ...first, requestId: 3 });

  // The exact UTF-8 JSON limit includes escaped text and the rest of the page envelope.
  const boundary = structuredClone(manifest);
  const baselineBytes = new TextEncoder().encode(JSON.stringify(first.value)).length;
  const cells = boundary.snapshot.sources[0][1].rows[0].cells;
  cells['source-id'] = '"' + 'a'.repeat(tablePreviewLimits.bytes - baselineBytes - 1);
  const atLimit = send({}, { manifest: boundary });
  assert.equal(atLimit.kind, 'table-preview');
  assert.equal(new TextEncoder().encode(JSON.stringify(atLimit.value)).length, tablePreviewLimits.bytes);
  cells['source-id'] += 'a';
  assert.match(send({}, { manifest: boundary }).message, /payload limit/);

  // Individually small cells can also exceed the aggregate page budget.
  for (const [index, row] of boundary.snapshot.sources[0][1].rows.slice(0, 4).entries()) {
    row.cells['source-id'] = String(index) + 'a'.repeat(tablePreviewLimits.bytes / 4);
  }
  assert.match(send({}, { manifest: boundary }).message, /payload limit/);
});

test('page-local draws exactly match full replay after sorting and filtering', () => {
  const original = createSampleDraft();
  const source = { ...original.project.tables[0],
    rows: Array.from({ length: 230 }, (_, index) => ({
      key: `row-${index}`, cells: { 'source-id': `Employee ${index}`, quota: index + 1 },
    })) };
  let serial = 0;
  const id = () => `page-${++serial}`;
  let draft = seedTableGraph({ ...original, project: { ...original.project, tables: [source] } }, id);
  const apply = command => { draft = commitTableCommand(draft, source.id, getTableRevision(draft, source.id).id, command, id); };
  apply({ kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [{ kind: 'column', path: [], field: 'center', column: 'quota' }],
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } } });
  apply({ kind: 'sort-rows', keys: [{ column: 'quota', direction: 'descending' }] });
  apply({ kind: 'generate-column', id: 'dependent', label: 'Dependent', bindings: [{ kind: 'column', path: [], field: 'value', column: 'draw' }],
    distribution: { kind: 'fixed', parameters: { value: 0 } } });
  apply({ kind: 'filter', column: 'quota', operator: 'gt', value: 12 });
  const revision = getTableRevision(draft, source.id);
  const manifest = makeTablePreviewManifest(draft, source.id, revision.id, 10);
  const compile = (snapshot, world) => planProjectExecution(snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: [world] },
  }, revision.nodeId);
  const initial = compile(manifest.snapshot, 'world:0');
  const prepared = prepareTablePreview(initial.plan, tableExecutionSources(initial), revision.nodeId, simulationLimits);
  assert.ok(prepared);
  assert.equal(prepared.totalRows, 218);
  for (const world of ['world:0', 'world:9']) {
    const compiled = compile(manifest.snapshot, world);
    const full = executePreviewTarget(compiled.plan, tableExecutionSources(compiled), revision.nodeId, simulationLimits);
    for (const start of [0, 100, 200]) {
      const page = prepared.page(world, start, start + 100);
      assert.deepEqual(page.table.rows, full.table.rows.slice(start, start + 100));
      assert.deepEqual(page.table.columns, full.table.columns);
      for (const [id, column] of page.worldColumns) {
        const whole = full.worldColumns.get(id);
        assert.equal(column.values.length, page.table.rows.length);
        for (let row = 0; row < page.table.rows.length; row++) {
          const offset = columnOffset(whole, 0, start + row);
          assert.equal(column.values[row], whole.values[offset]);
          assert.equal(column.validity[row], whole.validity[offset]);
        }
      }
    }
  }
  const invalid = structuredClone(manifest.snapshot);
  invalid.sources[0][1].rows[0].cells.quota = null; // Invalid input outside the sorted first page.
  const compiled = compile(invalid, 'world:0');
  const sources = tableExecutionSources(compiled);
  assert.equal(prepareTablePreview(compiled.plan, sources, revision.nodeId, simulationLimits), undefined);
  assert.throws(() => executePreviewTarget(compiled.plan, sources, revision.nodeId, simulationLimits), /row row-0.*Parameter center/);
});

test('a batched plan reuses invariant inputs and frees aliases only after their last consumer', () => {
  const table = { id: 'table', label: 'Table', columns: [{ id: 'rank', label: 'Rank', type: 'ratio' }], rows: [
    { key: 'a', cells: { rank: 1 } }, { key: 'b', cells: { rank: null } }, { key: 'c', cells: { rank: 3 } },
  ] };
  const source = { id: 'source', operator: 'table.source', inputs: [], params: { source: 'table', tableSchema: schemaForTable(table) } };
  const sorted = { id: 'sort', operator: 'table.sort-rows', inputs: ['generate'],
    params: { command: { kind: 'sort-rows', keys: [{ column: 'rank', direction: 'descending' }] } } };
  const nodes = [source, { id: 'generate', operator: 'table.generate-column', inputs: [source.id], params: {
    generation: { seed: 'test', worlds: { id: 'worlds', keys: ['world:0', 'world:1'] }, variables: [] },
    command: { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
      distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } } },
  } }, sorted,
  { id: 'draw', operator: 'table.column', inputs: [sorted.id], params: { column: 'draw' } },
  { id: 'published', operator: 'publish', inputs: ['draw'] },
  { id: 'rank', operator: 'table.column', inputs: [source.id], params: { column: 'rank' } },
  { id: 'constant', operator: 'constant', inputs: [], params: { constant: { value: 2, unit: 'ratio' } } },
  { id: 'square', operator: 'multiply', inputs: ['published', 'published'] },
  { id: 'total', operator: 'add', inputs: ['square', 'draw'] }];
  for (let i = 0; i < 6; i++) nodes.push({ id: `step-${i}`, operator: 'multiply', inputs: [nodes.at(-1).id, 'constant'] });
  const sources = new Map([['table', { kind: 'table', table }]]);
  const registry = new Map(unifiedOperators);
  const constant = registry.get('constant');
  let constantCalls = 0;
  registry.set('constant', { ...constant, execute(...args) { constantCalls++; return constant.execute(...args); } });
  const compiled = planUnified(nodes, registry);
  const limits = { columnBytes: 200, tableRows: 3 };
  const session = createUnifiedBatchExecutor(compiled, sources, limits);
  const keys = nodes[1].params.generation.worlds.keys;
  const normalize = ({ column }) => Array.from({ length: column.schema.world?.keys.length ?? 1 }, (_, world) =>
    Array.from({ length: column.schema.entity?.keys.length ?? 1 }, (_, row) => {
      const offset = columnOffset(column, world, row);
      return column.validity[offset] ? column.values[offset] : null;
    }));
  for (const worlds of [['world:0', 'world:1'], ['world:2', 'world:3'], ['world:4']]) {
    if (worlds.length !== keys.length) session.clearIdle();
    keys.splice(0, keys.length, ...worlds);
    const reference = executeUnified(planUnified(nodes), sources, { ...limits, columnBytes: 1000 });
    assert.deepEqual(reference.diagnostics, []);
    const result = session.execute((id, output) => {
      if (output.kind === 'column') assert.deepEqual(normalize(output), normalize(reference.outputs.get(id)));
    });
    assert.deepEqual(result.diagnostics, []);
    assert.ok(result.peakBytes <= limits.columnBytes);
  }
  assert.equal(constantCalls, 1);
  assert.match(executeUnified(planUnified(nodes), sources, limits).diagnostics.at(-1).message, /buffer budget/);
});

test('row tiles preserve sorted and filtered summaries, nulls, and short final batches', () => {
  const table = { id: 'table', label: 'Table', columns: [
    { id: 'order', label: 'Order', type: 'ratio' }, { id: 'factor', label: 'Factor', type: 'ratio' },
  ], rows: Array.from({ length: 777 }, (_, row) => ({
    key: `row-${row}`, cells: { order: row % 29, factor: row % 7 === 0 ? null : row / 777 },
  })) };
  const worlds = Array.from({ length: 48 }, (_, i) => `world:${i}`);
  const source = { id: 'source', operator: 'table.source', inputs: [], params: { source: 'table', tableSchema: schemaForTable(table) } };
  const generate = { id: 'generate', operator: 'table.generate-column', inputs: [source.id], params: {
    generation: { seed: 'test', worlds: { id: 'worlds', keys: worlds }, variables: [] },
    command: { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
      distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } } },
  } };
  const nodes = [source, generate,
    { id: 'sort', operator: 'table.sort-rows', inputs: ['generate'],
      params: { command: { kind: 'sort-rows', keys: [{ column: 'order', direction: 'descending' }] } } },
    { id: 'filter', operator: 'table.filter', inputs: ['sort'],
      params: { command: { kind: 'filter', column: 'order', operator: 'gte', value: 5 } } },
    { id: 'draw', operator: 'table.column', inputs: ['filter'], params: { column: 'draw' } },
    { id: 'factor', operator: 'table.column', inputs: ['filter'], params: { column: 'factor' } },
    { id: 'square', operator: 'multiply', inputs: ['draw', 'draw'] },
    { id: 'result', operator: 'multiply', inputs: ['square', 'factor'] },
  ];
  const sources = new Map([['table', { kind: 'table', table }]]);
  const plan = planUnified(nodes);
  const wanted = new Set(nodes.map(node => node.id));
  const tiled = prepareTiledSimulation(plan, sources, worlds, wanted);
  assert.ok(tiled);
  assert.equal(worlds.length, 48);
  const expected = executeUnified(plan, sources, simulationLimits);
  assert.deepEqual(expected.diagnostics, []);
  const peak = tiled.execute(47);
  assert.ok(peak < table.rows.length * worlds.length * 9);
  const compare = (outputs, world) => {
    for (const [id, output] of outputs) assert.deepEqual(tiled.summaries.get(id), summarizeOutput(id, output, world));
  };
  compare(expected.outputs, 47);
  worlds.splice(0, worlds.length, 'world:48', 'world:49', 'world:50');
  tiled.clearIdle();
  tiled.execute(2);
  compare(executeUnified(plan, sources, simulationLimits).outputs, 2);
  assert.ok(tiled.summaries.get('result').values.includes(null));

  worlds.splice(0, worlds.length, ...Array.from({ length: 48 }, (_, i) => `world:${i}`));
  const crossRow = { id: 'allocation', operator: 'allocate', inputs: ['draw'], params: {
    relationship: { target: { id: 'all', keys: ['total'] }, links: [], missing: 'null' },
  } };
  assert.equal(prepareTiledSimulation(planUnified([...nodes, crossRow]), sources, worlds, wanted), undefined);

  const bound = { ...generate, params: { ...generate.params, command: { ...generate.params.command,
    bindings: [{ kind: 'column', path: [], field: 'center', column: 'factor' }] } } };
  const complete = structuredClone(table);
  complete.rows.forEach(row => { row.cells.factor = 1; });
  complete.rows[742].cells.factor = null;
  const failing = prepareTiledSimulation(planUnified([source, bound]), new Map([['table', { kind: 'table', table: complete }]]), worlds, wanted);
  assert.ok(failing);
  assert.throws(() => failing.execute(), /row row-742, world world:0: Parameter center/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { columnOffset } from '../../src/core/columnar.ts';
import { createTablePreviewService } from '../../src/application/table-preview.ts';
import { commitTableCommand, getTableRevision, planProjectExecution, seedTableGraph, tableExecutionSources } from '../../src/model/table-graph.ts';
import { createSampleDraft } from '../../src/services/fixture.ts';
import { makeManifest, makeTablePreviewManifest } from '../../src/services/simulation-manifest.ts';
import { createSimulationHandler } from '../../src/services/simulation-handler.ts';
import { createTablePreviewSession, workerTask } from '../../src/services/simulation-client.ts';
import { executionVersion, simulationLimits, tablePreviewLimits, validateSimulationBounds } from '../../src/services/simulation-protocol.ts';
import { executePreviewTarget, prepareTablePreview } from '../../src/services/table-preview-execution.ts';
import { summarizeOutput } from '../../src/services/tiled-simulation.ts';

function fakeWorker({ failPost = false } = {}) {
  return {
    onmessage: null, onerror: null, onmessageerror: null, terminated: 0, posts: [],
    postMessage(message) {
      this.posts.push(message);
      if (failPost) throw new Error('Cannot clone');
    },
    terminate() { this.terminated++; },
  };
}

function fakePage(context, totalRows = 0) {
  return { context, totalRows, table: { id: context.table, label: 'Preview', columns: [], rows: [] } };
}

function previewFixture() {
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
  const manifest = makeTablePreviewManifest(draft, source.id, revision.id, 10, { makeJobId: () => 'preview-fixed' });
  return { draft, tableId: source.id, revision, manifest };
}

function compiledFor(manifest, target, world) {
  return planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: [`world:${world}`] },
  }, target);
}

function assertPageMatchesFull(page, full, start) {
  const expectedRows = full.table.rows.slice(start, start + tablePreviewLimits.rows);
  assert.equal(page.table.rows.length, expectedRows.length);
  assert.deepEqual(page.table.rows.map(row => row.key), expectedRows.map(row => row.key));
  assert.deepEqual(page.table.columns, full.table.columns);
  for (let row = 0; row < page.table.rows.length; row++) {
    for (const column of page.table.columns) {
      const buffer = full.worldColumns.get(column.id);
      let expected;
      if (buffer) {
        const offset = columnOffset(buffer, 0, start + row);
        expected = buffer.validity[offset] ? buffer.values[offset] : null;
      } else {
        expected = expectedRows[row].cells[column.id] ?? null;
      }
      assert.equal(page.table.rows[row].cells[column.id], expected);
    }
  }
}

test('handler page-local output matches full execution by row ID, value, and validity across worlds and pages', () => {
  const { revision, manifest } = previewFixture();
  assert.equal(manifest.jobId, 'preview-fixed');
  const base = planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: ['world:0'] },
  }, revision.nodeId);
  assert.ok(prepareTablePreview(base.plan, tableExecutionSources(base), revision.nodeId, simulationLimits), 'fixture uses page-local execution');

  const handler = createSimulationHandler();
  let requestId = 0;
  const requestPage = (world, page) => {
    const context = { table: revision.tableId, revision: revision.id, target: revision.nodeId, world, page };
    const request = requestId === 0
      ? { kind: 'table-preview', manifest, context, requestId: ++requestId }
      : { kind: 'table-preview', context, requestId: ++requestId };
    const replies = Array.from(handler.handle(request));
    assert.equal(replies.length, 1);
    return replies[0];
  };
  for (const world of [0, 1, 4, 9]) {
    const compiled = compiledFor(manifest, revision.nodeId, world);
    const full = executePreviewTarget(compiled.plan, tableExecutionSources(compiled), revision.nodeId, simulationLimits);
    assert.equal(full.table.rows.length, 218);
    for (const page of [0, 1, 2]) {
      const reply = requestPage(world, page);
      assert.equal(reply.kind, 'table-preview');
      assert.deepEqual(reply.value.context, { table: revision.tableId, revision: revision.id, target: revision.nodeId, world, page });
      assert.equal(reply.value.totalRows, full.table.rows.length);
      assertPageMatchesFull(reply.value, full, page * tablePreviewLimits.rows);
    }
  }
});

test('handler falls back for invalid off-page bindings, ineligible routes, and unproven finite draws', () => {
  const eligible = previewFixture();
  const { revision, manifest } = eligible;
  const invalid = structuredClone(manifest);
  invalid.snapshot.sources[0][1].rows[0].cells.quota = null;
  const compiled = compiledFor(invalid, revision.nodeId, 0);
  assert.equal(prepareTablePreview(compiled.plan, tableExecutionSources(compiled), revision.nodeId, simulationLimits), undefined);
  const handler = createSimulationHandler();
  const invalidReply = Array.from(handler.handle({ kind: 'table-preview', manifest: invalid, requestId: 1,
    context: { table: revision.tableId, revision: revision.id, target: revision.nodeId, world: 0, page: 0 } })).at(-1);
  assert.equal(invalidReply.kind, 'error');
  assert.match(invalidReply.message, /row row-0.*Parameter center/);

  const original = createSampleDraft();
  const source = { ...original.project.tables[0],
    rows: Array.from({ length: 120 }, (_, index) => ({
      key: `row-${index}`, cells: { 'source-id': `Employee ${index}`, quota: index + 1 },
    })) };
  let serial = 0;
  const id = () => `fallback-${++serial}`;
  let draft = seedTableGraph({ ...original, project: { ...original.project, tables: [source] } }, id);
  const apply = command => { draft = commitTableCommand(draft, source.id, getTableRevision(draft, source.id).id, command, id); };
  apply({ kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [], distribution: { kind: 'beta', parameters: { alpha: 2, beta: 2, lower: 0.6, upper: 0.9 } } });
  const betaRevision = getTableRevision(draft, source.id);
  const betaManifest = makeTablePreviewManifest(draft, source.id, betaRevision.id, 2, { makeJobId: () => 'beta-fixed' });
  const betaPlan = compiledFor(betaManifest, betaRevision.nodeId, 0);
  assert.equal(prepareTablePreview(betaPlan.plan, tableExecutionSources(betaPlan), betaRevision.nodeId, simulationLimits), undefined);
  const betaReply = Array.from(handler.handle({ kind: 'table-preview', manifest: betaManifest, requestId: 1,
    context: { table: source.id, revision: betaRevision.id, target: betaRevision.nodeId, world: 0, page: 0 } })).at(-1);
  assert.equal(betaReply.kind, 'table-preview');
  assert.equal(betaReply.value.totalRows, 120);
  const betaFull = executePreviewTarget(betaPlan.plan, tableExecutionSources(betaPlan), betaRevision.nodeId, simulationLimits);
  assertPageMatchesFull(betaReply.value, betaFull, 0);

  const renamed = commitTableCommand(eligible.draft, eligible.tableId, revision.id,
    { kind: 'rename-column', id: 'draw', label: 'Renamed draw' }, id);
  const renamedRevision = getTableRevision(renamed, eligible.tableId);
  const renamedManifest = makeTablePreviewManifest(renamed, eligible.tableId, renamedRevision.id, 2);
  const renamedPlan = compiledFor(renamedManifest, renamedRevision.nodeId, 1);
  assert.equal(prepareTablePreview(renamedPlan.plan, tableExecutionSources(renamedPlan), renamedRevision.nodeId, simulationLimits), undefined);
  const renamedReply = Array.from(handler.handle({ kind: 'table-preview', manifest: renamedManifest, requestId: 1,
    context: { table: eligible.tableId, revision: renamedRevision.id, target: renamedRevision.nodeId, world: 1, page: 2 } })).at(-1);
  assert.equal(renamedReply.kind, 'table-preview');
  assert.equal(renamedReply.value.totalRows, 218);
  assert.equal(renamedReply.value.table.rows.length, 18);
  const renamedFull = executePreviewTarget(renamedPlan.plan, tableExecutionSources(renamedPlan), renamedRevision.nodeId, simulationLimits);
  assertPageMatchesFull(renamedReply.value, renamedFull, 200);
});

test('handler runs short final batches, replays, and matches tiled and normal summaries with injected clock', () => {
  const original = createSampleDraft();
  let serial = 0;
  const id = () => `run-${++serial}`;
  const draft = seedTableGraph(original, id);
  const table = draft.project.tables[0].id;
  const root = getTableRevision(draft, table);
  const manifest = makeManifest(draft, table, root.id, 5, 2, { makeJobId: () => 'run-fixed' });
  assert.equal(manifest.jobId, 'run-fixed');
  let ticks = 0;
  const handler = createSimulationHandler({ now: () => ticks++ ? 137 : 100 });
  const replies = Array.from(handler.handle({ kind: 'run', manifest }));
  assert.deepEqual(replies.map(reply => reply.kind), ['progress', 'progress', 'progress', 'complete']);
  assert.deepEqual(replies.filter(reply => reply.kind === 'progress').map(reply => reply.completed), [2, 4, 5]);
  const complete = replies.at(-1);
  assert.equal(complete.elapsed, 37);
  const replay = Array.from(handler.handle({ kind: 'replay', manifest, world: 4, target: manifest.defaultNode })).at(-1);
  assert.equal(replay.kind, 'replay');
  assert.deepEqual(complete.lastWorld.find(item => item.node === manifest.defaultNode), replay.value);
  const batchOne = Array.from(createSimulationHandler().handle({ kind: 'run', manifest: { ...manifest, batchSize: 1 } })).at(-1);
  assert.deepEqual(batchOne.lastWorld, complete.lastWorld);

  const source = { ...original.project.tables[0],
    rows: Array.from({ length: 601 }, (_, index) => ({
      key: `row-${index}`, cells: { 'source-id': `Employee ${index}`, quota: index % 31 },
    })) };
  let tiledSerial = 0;
  const tiledId = () => `tiled-${++tiledSerial}`;
  let tiledDraft = seedTableGraph({ ...original, project: { ...original.project, tables: [source] } }, tiledId);
  const apply = command => { tiledDraft = commitTableCommand(tiledDraft, source.id, getTableRevision(tiledDraft, source.id).id, command, tiledId); };
  apply({ kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } } });
  apply({ kind: 'sort-rows', keys: [{ column: 'source-id', direction: 'descending' }] });
  const sorted = getTableRevision(tiledDraft, source.id);
  const tiledManifest = makeManifest(tiledDraft, source.id, sorted.id, 37, 36, { makeJobId: () => 'tiled-fixed' });
  const tiledResult = Array.from(createSimulationHandler().handle({ kind: 'run', manifest: tiledManifest })).at(-1);
  assert.equal(tiledResult.kind, 'complete');
  assert.ok(tiledResult.peakBytes > 0);
  assert.ok(tiledResult.peakBytes < 601 * 36 * 9);
  const tiledReplay = Array.from(createSimulationHandler().handle({ kind: 'replay', manifest: tiledManifest, world: 36, target: tiledManifest.defaultNode })).at(-1);
  assert.deepEqual(tiledResult.lastWorld.find(item => item.node === tiledManifest.defaultNode), tiledReplay.value);
  const fullPlan = planProjectExecution(tiledManifest.snapshot, {
    seed: tiledManifest.seed, worlds: { id: 'simulation-worlds', keys: Array.from({ length: 37 }, (_, index) => `world:${index}`) },
  });
  const full = executePreviewTarget(fullPlan.plan, tableExecutionSources(fullPlan), tiledManifest.defaultNode, simulationLimits);
  assert.deepEqual(tiledResult.lastWorld.find(item => item.node === tiledManifest.defaultNode),
    summarizeOutput(tiledManifest.defaultNode, full, 36));
});

test('handler handles empty pages, manifest replacement, invalid versions, and oversized-page recovery', () => {
  const original = createSampleDraft();
  const source = original.project.tables[0];
  const emptySource = { ...source, rows: [] };
  const emptyDraft = seedTableGraph({ ...original, project: { ...original.project, tables: [emptySource] } }, () => 'empty-id');
  const emptyRoot = getTableRevision(emptyDraft, emptySource.id);
  const emptyManifest = makeTablePreviewManifest(emptyDraft, emptySource.id, emptyRoot.id, 2, { makeJobId: () => 'empty-fixed' });
  const handler = createSimulationHandler();
  const emptyPage = Array.from(handler.handle({ kind: 'table-preview', manifest: emptyManifest, requestId: 1,
    context: { table: emptySource.id, revision: emptyRoot.id, target: emptyRoot.nodeId, world: 0, page: 0 } })).at(-1);
  assert.equal(emptyPage.kind, 'table-preview');
  assert.equal(emptyPage.value.totalRows, 0);
  assert.deepEqual(emptyPage.value.table.rows, []);
  const emptyBeyond = Array.from(handler.handle({ kind: 'table-preview', requestId: 2,
    context: { table: emptySource.id, revision: emptyRoot.id, target: emptyRoot.nodeId, world: 0, page: 1 } })).at(-1);
  assert.match(emptyBeyond.message, /outside the table output/);
  assert.equal(emptyBeyond.requestId, 2);
  assert.equal(emptyBeyond.retained, true);

  const otherManifest = makeTablePreviewManifest(emptyDraft, emptySource.id, emptyRoot.id, 1, { makeJobId: () => 'other-fixed' });
  const replaced = Array.from(handler.handle({ kind: 'table-preview', manifest: otherManifest, requestId: 3,
    context: { table: emptySource.id, revision: emptyRoot.id, target: emptyRoot.nodeId, world: 0, page: 0 } })).at(-1);
  assert.equal(replaced.kind, 'table-preview');
  const oldWorld = Array.from(handler.handle({ kind: 'table-preview', requestId: 4,
    context: { table: emptySource.id, revision: emptyRoot.id, target: emptyRoot.nodeId, world: 1, page: 0 } })).at(-1);
  assert.match(oldWorld.message, /outside this run/);
  const invalidManifest = { ...otherManifest, executionVersion: 'unsupported' };
  const badVersion = Array.from(handler.handle({ kind: 'table-preview', manifest: invalidManifest, requestId: 5,
    context: { table: emptySource.id, revision: emptyRoot.id, target: emptyRoot.nodeId, world: 0, page: 0 } })).at(-1);
  assert.match(badVersion.message, /Unsupported simulation version/);
  assert.equal(badVersion.requestId, 5);
  assert.equal(badVersion.retained, false);
  const missing = Array.from(handler.handle({ kind: 'table-preview', requestId: 6,
    context: { table: emptySource.id, revision: emptyRoot.id, target: emptyRoot.nodeId, world: 0, page: 0 } })).at(-1);
  assert.match(missing.message, /session is unavailable/);

  const localOnly = Array.from(handler.handle({ kind: 'table-preview', manifest: otherManifest,
    context: { table: emptySource.id, revision: emptyRoot.id, target: emptyRoot.nodeId, world: 0, page: 0 } })).at(-1);
  assert.equal(localOnly.kind, 'table-preview');
  assert.equal(localOnly.requestId, undefined);
  const noSession = Array.from(handler.handle({ kind: 'table-preview', requestId: 7,
    context: { table: emptySource.id, revision: emptyRoot.id, target: emptyRoot.nodeId, world: 0, page: 0 } })).at(-1);
  assert.match(noSession.message, /session is unavailable/);

  let calls = 0;
  assert.throws(() => makeManifest(emptyDraft, emptySource.id, emptyRoot.id, 0, 1, { makeJobId: () => { calls++; return 'unused'; } }), /Choose 1–100,000/);
  assert.equal(calls, 0);
  assert.throws(() => validateSimulationBounds(1, 0), /Choose 1–100,000/);
  assert.equal(executionVersion, 'unified-v1');
});

test('injected fake worker exercises correlation, supersession, cleanup, and manifest replay', async () => {
  const request = { kind: 'replay', manifest: { seed: 'fake' }, world: 1, target: 'node' };
  const workers = [];
  const progress = [];
  const factory = () => {
    const worker = fakeWorker();
    workers.push(worker);
    return worker;
  };
  const task = workerTask(request, new AbortController().signal, value => progress.push(value), { createWorker: factory });
  const worker = workers.at(-1);
  assert.deepEqual(worker.posts, [request]);
  worker.onmessage({ data: { kind: 'progress', completed: 2 } });
  worker.onmessage({ data: { kind: 'progress', completed: 4 } });
  worker.onmessage({ data: { kind: 'replay', value: { node: 'node', kind: 'column', rows: 1, values: [3] } } });
  assert.deepEqual(await task, { kind: 'replay', value: { node: 'node', kind: 'column', rows: 1, values: [3] } });
  assert.deepEqual(progress, [2, 4]);
  assert.equal(worker.terminated, 1);
  assert.equal(worker.onmessage, null);
  assert.equal(worker.onerror, null);
  assert.equal(worker.onmessageerror, null);

  const manifest = { seed: 'preview' };
  const sessionWorkers = [];
  const session = createTablePreviewSession(manifest, { createWorker: () => {
    const created = fakeWorker();
    sessionWorkers.push(created);
    return created;
  } });
  const context1 = { table: 'table', revision: 'rev', target: 'node', world: 0, page: 0 };
  const context2 = { ...context1, world: 1 };
  const first = session.page(context1);
  const firstError = first.then(() => undefined, error => error);
  const active = sessionWorkers[0];
  assert.deepEqual(active.posts[0], { kind: 'table-preview', manifest, context: context1, requestId: 1 });
  const second = session.page(context2);
  assert.equal((await firstError).name, 'AbortError');
  assert.deepEqual(active.posts[1], { kind: 'table-preview', context: context2, requestId: 2 });
  assert.equal('manifest' in active.posts[1], false);
  active.onmessage({ data: { kind: 'table-preview', value: fakePage(context1, 99), requestId: 1 } });
  active.onmessage({ data: { kind: 'error', message: 'stale', requestId: 1 } });
  active.onmessage({ data: { kind: 'table-preview', value: fakePage(context2, 7), requestId: 2 } });
  assert.deepEqual(await second, fakePage(context2, 7));
  assert.equal(active.terminated, 0);

  const forcedClose = session.page({ ...context1, world: 2 });
  const forcedError = forcedClose.then(() => undefined, error => error);
  session.close();
  assert.equal((await forcedError).name, 'AbortError');
  assert.equal(active.terminated, 1);
  assert.equal(active.onmessage, null);
  await assert.rejects(session.page(context1), { name: 'AbortError' });
  assert.equal(sessionWorkers.length, 1);

  const retryWorkers = [];
  const retry = createTablePreviewSession(manifest, { createWorker: () => {
    const created = fakeWorker();
    retryWorkers.push(created);
    return created;
  } });
  const failed = retry.page(context1);
  const failedResult = failed.then(() => undefined, error => error);
  retryWorkers[0].onmessage({ data: { kind: 'error', message: 'payload limit', requestId: 1, retained: false } });
  assert.match((await failedResult).message, /payload limit/);
  assert.equal(retryWorkers[0].terminated, 1);
  const afterFailure = retry.page(context2);
  assert.equal(retryWorkers.length, 2);
  assert.deepEqual(retryWorkers[1].posts[0], { kind: 'table-preview', manifest, context: context2, requestId: 2 });
  retryWorkers[1].onmessage({ data: { kind: 'table-preview', value: fakePage(context2, 2), requestId: 2 } });
  assert.deepEqual(await afterFailure, fakePage(context2, 2));

  const retainingWorkers = [];
  const retaining = createTablePreviewSession(manifest, { createWorker: () => {
    const created = fakeWorker();
    retainingWorkers.push(created);
    return created;
  } });
  const retainedFailure = retaining.page(context1);
  const retainedError = retainedFailure.then(() => undefined, error => error);
  retainingWorkers[0].onmessage({ data: { kind: 'error', message: 'oversized', requestId: 1, retained: true } });
  assert.match((await retainedError).message, /oversized/);
  assert.equal(retainingWorkers[0].terminated, 0);
  const recovered = retaining.page(context2);
  assert.equal(retainingWorkers.length, 1);
  assert.deepEqual(retainingWorkers[0].posts[1], { kind: 'table-preview', context: context2, requestId: 2 });
  retainingWorkers[0].onmessage({ data: { kind: 'table-preview', value: fakePage(context2, 3), requestId: 2 } });
  assert.equal((await recovered).totalRows, 3);

  const errorWorker = fakeWorker();
  const errorSession = createTablePreviewSession(manifest, { createWorker: () => errorWorker });
  const errored = errorSession.page(context1);
  const erroredResult = errored.then(() => undefined, error => error);
  errorWorker.onerror({ message: 'worker crashed' });
  assert.match((await erroredResult).message, /worker crashed/);
  assert.equal(errorWorker.terminated, 1);

  const postFailureWorker = fakeWorker({ failPost: true });
  const postFailure = createTablePreviewSession(manifest, { createWorker: () => postFailureWorker });
  await assert.rejects(postFailure.page(context1), /Cannot clone/);
  assert.equal(postFailureWorker.terminated, 1);
});

test('preview application service selects draft, completed, and captured runs and keeps the tuple explicit', () => {
  const original = createSampleDraft();
  let serial = 0;
  const id = () => `selection-${++serial}`;
  const draft = seedTableGraph(original, id);
  const table = draft.project.tables[0].id;
  const root = getTableRevision(draft, table);
  const completed = makeManifest(draft, table, root.id, 4, 2, { makeJobId: () => 'completed-fixed' });
  const sessions = [];
  const service = createTablePreviewService({ createSession: manifest => {
    const session = { manifest, closed: 0, page: () => Promise.reject(new Error('not used')), close() { session.closed++; } };
    sessions.push(session);
    return session;
  } });
  const input = (changes = {}) => ({ draft, revision: root, completed, draftWorlds: 3, world: 1, ...changes });
  const completedSelection = service.select(input({ requestedPage: { revision: root.id, index: 1 } }));
  assert.equal(completedSelection.mode, 'completed');
  assert.equal(completedSelection.manifest, completed);
  assert.equal(completedSelection.count, 4);
  assert.deepEqual(completedSelection.target, { table, revision: root.id, target: root.nodeId });
  assert.deepEqual(completedSelection.context, { table, revision: root.id, target: root.nodeId, world: 1, page: 1 });
  assert.equal(completedSelection.showCapture, false);
  const wrongPage = service.select(input({ revision: { ...root, id: 'other-revision' }, requestedPage: { revision: root.id, index: 1 } }));
  assert.equal(wrongPage.context.page, 0);

  const draftOnly = service.select(input({ completed: undefined, world: 2 }));
  assert.equal(draftOnly.mode, 'draft');
  assert.equal(draftOnly.manifest, undefined);
  assert.equal(draftOnly.count, 3);
  assert.equal(draftOnly.context.world, 2);
  assert.equal(draftOnly.context.page, 0);

  const edited = commitTableCommand(draft, table, root.id, { kind: 'range', row: 0, column: 1, values: [['600']] }, id);
  const editedRevision = getTableRevision(edited, table);
  const afterEditInput = input({ draft: edited, revision: editedRevision, world: 0 });
  const afterEdit = service.select(afterEditInput);
  assert.equal(afterEdit.mode, 'draft');
  assert.equal(afterEdit.manifest, undefined);
  assert.equal(afterEdit.count, 3);
  assert.equal(afterEdit.showCapture, true);
  assert.equal(afterEdit.covered, false);
  const captured = service.toggleCapture(afterEditInput);
  assert.equal(captured.mode, 'captured');
  assert.equal(captured.manifest, completed);
  assert.equal(captured.count, completed.count);
  assert.deepEqual(captured.target, { table: completed.table, revision: completed.revision, target: completed.snapshot.outputNode });
  assert.deepEqual(captured.context, { table: completed.table, revision: completed.revision, target: completed.snapshot.outputNode, world: 0, page: 0 });
  assert.equal(captured.captured, true);
  const toggledOff = service.toggleCapture(afterEditInput);
  assert.equal(toggledOff.mode, 'draft');
  assert.equal(toggledOff.captured, false);
});

test('preview application service reuses or replaces sessions, accepts only current matching replies, and cancels cleanly', async () => {
  const original = createSampleDraft();
  let serial = 0;
  const id = () => `load-${++serial}`;
  const draft = seedTableGraph(original, id);
  const table = draft.project.tables[0].id;
  const root = getTableRevision(draft, table);
  const sessions = [];
  const service = createTablePreviewService({
    createSession: manifest => {
      const session = {
        manifest, closed: 0, calls: [], pending: [],
        page(context) {
          session.calls.push(context);
          return new Promise((resolve, reject) => { session.pending.push({ context, resolve, reject }); });
        },
        close() {
          session.closed++;
          for (const item of session.pending.splice(0)) item.reject(new DOMException('Cancelled', 'AbortError'));
        },
      };
      sessions.push(session);
      return session;
    },
  });
  const input = (changes = {}) => ({ draft, revision: root, draftWorlds: 3, world: 0, ...changes });

  const load = changes => service.load(service.select(input(changes)));
  const first = load({ requestedPage: { revision: root.id, index: 1 } });
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].manifest.count, 3);
  assert.equal(sessions[0].pending.length, 1);
  assert.deepEqual(sessions[0].pending[0].context, { table, revision: root.id, target: root.nodeId, world: 0, page: 1 });
  sessions[0].pending.shift().resolve(fakePage({ table, revision: root.id, target: root.nodeId, world: 0, page: 1 }, 5));
  assert.equal((await first).totalRows, 5);
  const second = load({ world: 1 });
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].pending.length, 1);
  sessions[0].pending.shift().resolve(fakePage({ table, revision: root.id, target: root.nodeId, world: 1, page: 0 }, 5));
  assert.equal((await second).context.world, 1);

  const replaced = load({ draftWorlds: 4 });
  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].closed, 1);
  assert.equal(sessions[1].manifest.count, 4);
  sessions[1].pending.shift().resolve(fakePage({ table, revision: root.id, target: root.nodeId, world: 0, page: 0 }, 5));
  assert.equal((await replaced).totalRows, 5);

  const stalePromise = load({ world: 2, draftWorlds: 4 });
  const staleResult = stalePromise.then(() => undefined, error => error);
  const currentPromise = load({ world: 3, draftWorlds: 4 });
  const currentSession = sessions.at(-1);
  assert.equal(sessions.length, 2);
  const staleError = await staleResult;
  assert.equal(staleError.name, 'AbortError');
  assert.equal(currentSession.pending.length, 2);
  currentSession.pending.shift().resolve(fakePage({ table, revision: root.id, target: root.nodeId, world: 2, page: 0 }, 5));
  await Promise.resolve();
  currentSession.pending.shift().resolve(fakePage({ table, revision: root.id, target: root.nodeId, world: 3, page: 0 }, 5));
  const currentValue = await currentPromise;
  assert.equal(currentValue.context.world, 3);
  assert.equal(staleError.name, 'AbortError');

  const mismatched = load({ world: 0, draftWorlds: 4 });
  const mismatchSession = sessions.at(-1);
  mismatchSession.pending.shift().resolve(fakePage({ table, revision: root.id, target: root.nodeId, world: 99, page: 0 }, 5));
  await assert.rejects(mismatched, /did not match the selected world/);
  assert.equal(mismatchSession.closed, 0);
  const recovered = load({ world: 1, draftWorlds: 4 });
  assert.equal(sessions.at(-1), mismatchSession);
  mismatchSession.pending.shift().resolve(fakePage({ table, revision: root.id, target: root.nodeId, world: 1, page: 0 }, 5));
  assert.equal((await recovered).context.world, 1);

  const errored = load({ world: 2, draftWorlds: 4 });
  const errorResult = errored.then(() => undefined, error => error);
  mismatchSession.pending.shift().reject(new Error('This preview page exceeds the payload limit.'));
  assert.match((await errorResult).message, /payload limit/);
  assert.equal(mismatchSession.closed, 0);
  const afterError = load({ world: 0, draftWorlds: 4, requestedPage: { revision: root.id, index: 1 } });
  mismatchSession.pending.shift().resolve(fakePage({ table, revision: root.id, target: root.nodeId, world: 0, page: 1 }, 5));
  assert.equal((await afterError).context.page, 1);

  const invalid = load({ world: 4, draftWorlds: 4 });
  await assert.rejects(invalid, /Enter a world number from 1 to 4/);
  assert.equal(sessions.length, 2);

  const closing = load({ world: 1, draftWorlds: 4 });
  const closingResult = closing.then(() => undefined, error => error);
  service.close();
  assert.equal((await closingResult).name, 'AbortError');
  assert.equal(mismatchSession.closed, 1);
  await assert.rejects(load({ world: 0, draftWorlds: 4 }), { name: 'AbortError' });
  assert.equal(sessions.length, 2);
});

test('captured preview loads the run manifest and original target after a draft edit', async () => {
  const original = createSampleDraft();
  let serial = 0;
  const id = () => `capture-${++serial}`;
  let draft = seedTableGraph(original, id);
  const table = draft.project.tables[0].id;
  const root = getTableRevision(draft, table);
  const completed = makeManifest(draft, table, root.id, 4, 2, { makeJobId: () => 'capture-run' });
  draft = commitTableCommand(draft, table, root.id, { kind: 'range', row: 0, column: 1, values: [['640']] }, id);
  const editedRevision = getTableRevision(draft, table);
  const sessions = [];
  const service = createTablePreviewService({
    createSession: manifest => {
      const session = {
        manifest, closed: 0, calls: [], pending: [],
        page(context) {
          session.calls.push(context);
          return new Promise((resolve, reject) => { session.pending.push({ context, resolve, reject }); });
        },
        close() { session.closed++; for (const item of session.pending.splice(0)) item.reject(new DOMException('Cancelled', 'AbortError')); },
      };
      sessions.push(session);
      return session;
    },
  });
  const input = { draft, revision: editedRevision, completed, draftWorlds: 5, world: 2 };
  assert.equal(service.select(input).mode, 'draft');
  service.toggleCapture(input);
  const selection = service.select(input);
  assert.equal(selection.mode, 'captured');
  assert.equal(selection.manifest, completed);
  assert.equal(selection.count, completed.count);
  assert.deepEqual(selection.target, { table: completed.table, revision: completed.revision, target: completed.snapshot.outputNode });
  const loading = service.load(selection);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].manifest, completed);
  const context = { table: completed.table, revision: completed.revision, target: completed.snapshot.outputNode, world: 2, page: 0 };
  assert.deepEqual(sessions[0].pending[0].context, context);
  sessions[0].pending.shift().resolve(fakePage(context, 2));
  assert.deepEqual((await loading).context, context);
});

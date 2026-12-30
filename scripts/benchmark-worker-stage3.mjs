import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker as NodeWorker } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { createSampleDraft } from '../src/services/fixture.ts';
import { commitTableCommand, getTableRevision, seedTableGraph } from '../src/model/table-graph.ts';
import { schemaForTable } from '../src/core/unified.ts';
import { makeTablePreviewManifest } from '../src/services/simulation-manifest.ts';
import { executionVersion, keyEncodingVersion, streamVersion } from '../src/services/simulation-protocol.ts';
import { createSimulationHandler } from '../src/services/simulation-handler.ts';
import { createTablePreviewSession, workerTask } from '../src/services/simulation-client.ts';
import { createTablePreviewService } from '../src/application/table-preview.ts';

const selected = process.env.WORKER_BENCH_CASE;
const trials = Number(process.env.WORKER_BENCH_TRIALS ?? 7);
const runTrials = Number(process.env.WORKER_BENCH_RUN_TRIALS ?? 2);
const rows = Number(process.env.WORKER_BENCH_ROWS ?? 10000);
const runRows = Number(process.env.WORKER_BENCH_RUN_ROWS ?? 2000);
const runCount = Number(process.env.WORKER_BENCH_RUN_WORLDS ?? 1537);
const runBatch = Number(process.env.WORKER_BENCH_RUN_BATCH ?? 128);
const baseline = process.env.WORKER_BENCH_BASELINE_DIR;
const workerSource = baseline
  ? pathToFileURL(resolve(baseline, 'src/services/simulation-worker.ts'))
  : new URL('../src/services/simulation-worker.ts', import.meta.url);
assert.ok(Number.isSafeInteger(trials) && trials > 0);
assert.ok(Number.isSafeInteger(runTrials) && runTrials > 0);
assert.ok(Number.isSafeInteger(rows) && rows > 200);
assert.ok(Number.isSafeInteger(runRows) && runRows > 600 && runRows <= 10000);
assert.ok(Number.isSafeInteger(runCount) && runCount > runBatch && runBatch > 32 && runBatch <= 1024);

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
function summarize(samples) {
  return {
    medianMs: Number(median(samples).toFixed(4)),
    minMs: Number(Math.min(...samples).toFixed(4)),
    maxMs: Number(Math.max(...samples).toFixed(4)),
    samples: samples.map(value => Number(value.toFixed(4))),
  };
}
function report(value) {
  console.log(JSON.stringify({
    command: 'scripts/benchmark-worker-stage3.mjs', node: process.version,
    workerEntry: workerSource.pathname,
    processMaxRssKiB: Math.round(process.resourceUsage().maxRSS), ...value,
  }));
}

let serial = 0;
const nextId = () => `worker-bench-${++serial}`;

function previewFixture(fallback) {
  const original = createSampleDraft();
  const source = {
    ...original.project.tables[0],
    rows: Array.from({ length: rows }, (_, index) => ({
      key: `row-${index}`,
      cells: { 'source-id': `Employee ${index}`, quota: index + 1 },
    })),
  };
  let draft = seedTableGraph({ ...original, project: { ...original.project, tables: [source] } }, nextId);
  const apply = command => {
    draft = commitTableCommand(draft, source.id, getTableRevision(draft, source.id).id, command, nextId);
  };
  apply(fallback
    ? { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
      distribution: { kind: 'beta', parameters: { alpha: 2, beta: 2, lower: 0.6, upper: 0.9 } } }
    : { kind: 'generate-column', id: 'draw', label: 'Draw',
      bindings: [{ kind: 'column', path: [], field: 'center', column: 'quota' }],
      distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } } });
  apply({ kind: 'sort-rows', keys: [{ column: 'quota', direction: 'descending' }] });
  apply({ kind: 'filter', column: 'quota', operator: 'gt', value: 10 });
  const revision = getTableRevision(draft, source.id);
  const manifest = makeTablePreviewManifest(draft, source.id, revision.id, 100, { makeJobId: () => 'bench-preview' });
  return { draft, source, revision, manifest };
}

function simulationFixture() {
  const table = {
    id: 'sim-source', label: 'Simulation source',
    columns: [
      { id: 'rank', label: 'Rank', type: 'ratio' },
      { id: 'note', label: 'Note', type: 'text' },
      { id: 'threshold', label: 'Threshold', type: 'ratio' },
    ],
    rows: Array.from({ length: runRows }, (_, index) => ({
      key: `row-${index}`,
      cells: {
        rank: (index * 997) % runRows,
        note: index % 5 ? 'team' : null,
        threshold: index % 7 ? 0.98 : null,
      },
    })),
  };
  const nodes = [{ id: 'source', operator: 'table.source', inputs: [], params: { source: 'root', tableSchema: schemaForTable(table) } }];
  const append = (id, command) => nodes.push({ id, operator: 'table.' + command.kind, inputs: [nodes.at(-1).id], params: { command } });
  append('filter-before', { kind: 'filter', column: 'rank', operator: 'gte', value: 0 });
  append('sort-before', { kind: 'sort-rows', keys: [{ column: 'rank', direction: 'ascending' }] });
  append('generator', {
    kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.25, clampZero: true } },
  });
  append('sort-after', { kind: 'sort-rows', keys: [{ column: 'rank', direction: 'descending' }] });
  const tableNode = nodes.at(-1).id;
  const program = { id: 'math', kind: 'commercial', nodes: [], edges: [] };
  const port = (id, direction, type) => ({ id, label: id, direction, type });
  const op = (id, operation, dependencies, params, tableInput) => {
    program.nodes.push({ id, label: id, operation, references: [], execution: { params, tableInput },
      ports: [...(tableInput ? [port('table', 'input', 'table')] : dependencies.map((_, index) => port('in' + index, 'input', 'ratio'))), port('out', 'output', 'ratio')] });
    dependencies.forEach((from, index) => program.edges.push({ id: id + '-' + index, from: { node: from, port: 'out' }, to: { node: id, port: 'in' + index } }));
    return id;
  };
  const draw = op('draw', 'table.column', [], { column: 'draw' }, { table: table.id, port: 'table' });
  const threshold = op('threshold', 'table.column', [], { column: 'threshold' }, { table: table.id, port: 'table' });
  const one = op('scale', 'constant', [], { constant: { value: 1.001, unit: 'ratio' } });
  const pub = op('publish', 'publish', [draw], {});
  let target = op('initialize', 'multiply', [threshold, pub], {});
  for (let index = 0; index < 18; index++) {
    target = index % 5 === 0 ? op('stage-' + index, 'max', [target, pub], {}) : op('stage-' + index, 'multiply', [target, one], {});
  }
  const snapshot = {
    sourceTable: table, sources: [['root', table]], sourceId: 'root',
    nodes, related: [], programs: [program], variables: [], outputNode: tableNode, revisionIds: ['rev'],
    tableTargets: [{ table: table.id, revision: 'rev', node: tableNode }],
  };
  return {
    manifest: {
      snapshot, defaultNode: target, jobId: 'bench-run', projectId: 'bench-project', projectRevision: 1,
      table: table.id, revision: 'rev', seed: 'simulation-v1', count: runCount, batchSize: runBatch,
      executionVersion, streamVersion, keyEncodingVersion,
    },
  };
}

function requestPage(handler, manifest, context, requestId, withManifest = true) {
  const request = withManifest
    ? { kind: 'table-preview', manifest, context, requestId }
    : { kind: 'table-preview', context, requestId };
  const replies = Array.from(handler.handle(request));
  const reply = replies.at(-1);
  assert.equal(reply.kind, 'table-preview', reply.message);
  return reply.value;
}

// Node worker adapter for startup and structured-clone transfer measurements.
const workerEntry = `
  const { parentPort, workerData } = require('node:worker_threads');
  globalThis.self = { postMessage: reply => parentPort.postMessage(reply) };
  import(workerData.href).then(() => parentPort.on('message', data => self.onmessage({ data })));
`;
function nodeWorkerFactory() {
  const created = [];
  const createWorker = () => {
    const thread = new NodeWorker(workerEntry, {
      eval: true,
      workerData: { href: workerSource.href },
    });
    const adapter = {
      onmessage: null, onerror: null, onmessageerror: null,
      postMessage(message) { thread.postMessage(message); },
      terminate() { void thread.terminate(); },
      exitPromise: new Promise(resolve => thread.on('exit', resolve)),
    };
    thread.on('message', data => adapter.onmessage?.({ data }));
    thread.on('error', error => adapter.onerror?.({ message: error.message }));
    thread.on('messageerror', error => adapter.onmessageerror?.(error));
    created.push(adapter);
    return adapter;
  };
  return { createWorker, created };
}

async function waitWorkers(factory) {
  await Promise.all(factory.created.map(worker => worker.exitPromise));
}

if (selected === undefined || selected === 'manifest') {
  const buildManifest = baseline
    ? (await import(new URL('./simulation.ts', workerSource))).makeTablePreviewManifest
    : makeTablePreviewManifest;
  for (const fallback of [false, true]) {
    const { draft, source, revision, manifest: reference } = previewFixture(fallback);
    const samples = [];
    let coldMs = 0;
    for (let trial = 0; trial <= trials; trial++) {
      const start = performance.now();
      const manifest = buildManifest(draft, source.id, revision.id, 100);
      const elapsed = performance.now() - start;
      assert.equal(manifest.snapshot.sourceTable.rows.length, rows);
      if (trial === 0) coldMs = elapsed;
      else samples.push(elapsed);
    }
    assert.deepEqual({ ...buildManifest(draft, source.id, revision.id, 100), jobId: reference.jobId }, reference);
    report({ case: 'manifest', variant: fallback ? 'preview-fallback' : 'preview-page-local', rows, coldMs: Number(coldMs.toFixed(4)), ...summarize(samples) });
  }
}

if (selected === undefined || selected === 'handler-preview') {
  for (const fallback of [false, true]) {
    const { revision, manifest } = previewFixture(fallback);
    const context = { table: revision.tableId, revision: revision.id, target: revision.nodeId, world: 3, page: 2 };
    const context2 = { ...context, page: 3 };
    let coldMs = 0, warmSamples = [];
    let pageBytes = 0, pageRows = 0;
    for (let trial = 0; trial <= trials; trial++) {
      const handler = createSimulationHandler();
      const start = performance.now();
      const coldPage = requestPage(handler, manifest, context, 1);
      const elapsed = performance.now() - start;
      const nextStart = performance.now();
      const warmPage = requestPage(handler, manifest, context2, 2, false);
      const warmElapsed = performance.now() - nextStart;
      assert.equal(coldPage.context.page, 2);
      assert.equal(warmPage.context.page, 3);
      assert.ok(coldPage.totalRows > 0);
      pageRows = coldPage.table.rows.length;
      pageBytes = Buffer.byteLength(JSON.stringify(coldPage));
      if (trial === 0) coldMs = elapsed;
      else warmSamples.push(warmElapsed);
    }
    report({
      case: 'handler-preview', variant: fallback ? 'fallback' : 'page-local', rows,
      coldMs: Number(coldMs.toFixed(4)), warm: summarize(warmSamples),
      pageRows, pageSerializedBytes: pageBytes,
      note: 'cold includes first request with manifest and session preparation; warm is a subsequent page on the same world.',
    });
  }
}

if (selected === undefined || selected === 'handler-preview-phases') {
  for (const fallback of [false, true]) {
    const { revision, manifest } = previewFixture(fallback);
    const { prepareTablePreview, executePreviewTarget } = await import('../src/services/table-preview-execution.ts');
    const { planProjectExecution, tableExecutionSources } = await import('../src/compiler/table-compiler.ts');
    const compileSamples = [], prepareSamples = [], fullSamples = [], engineSamples = [];
    const firstRequestSamples = [], warmHandlerSamples = [];
    let pageBytes = 0, pageRows = 0;
    for (let trial = 0; trial <= trials; trial++) {
      const compileStart = performance.now();
      const plan = planProjectExecution(manifest.snapshot,
        { seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: ['world:3'] } }, revision.nodeId);
      const sources = tableExecutionSources(plan);
      const compileElapsed = performance.now() - compileStart;
      const prepareStart = performance.now();
      const prepared = prepareTablePreview(plan.plan, sources, revision.nodeId, { tableRows: 10000, columnBytes: 64 * 1024 * 1024, previewRows: 100, cachedNodes: 64 });
      const prepareElapsed = performance.now() - prepareStart;
      let full;
      let fullElapsed = 0;
      if (!prepared) {
        const fullStart = performance.now();
        full = executePreviewTarget(plan.plan, sources, revision.nodeId, { tableRows: 10000, columnBytes: 64 * 1024 * 1024, previewRows: 100, cachedNodes: 64 });
        fullElapsed = performance.now() - fullStart;
      }
      let enginePage;
      const engineStart = performance.now();
      if (prepared) enginePage = prepared.page('world:3', 300, 400);
      else enginePage = { ...full, table: { ...full.table, rows: full.table.rows.slice(300, 400) } };
      const engineElapsed = performance.now() - engineStart;
      assert.equal(enginePage.table.rows.length, 100);
      const handler = createSimulationHandler();
      const firstStart = performance.now();
      const firstPage = requestPage(handler, manifest, { table: revision.tableId, revision: revision.id, target: revision.nodeId, world: 3, page: 2 }, 1);
      const firstElapsed = performance.now() - firstStart;
      const warmStart = performance.now();
      const page = requestPage(handler, manifest, { table: revision.tableId, revision: revision.id, target: revision.nodeId, world: 3, page: 3 }, 2, false);
      const warmElapsed = performance.now() - warmStart;
      assert.equal(firstPage.table.rows.length, 100);
      assert.equal(page.table.rows.length, 100);
      pageRows = page.table.rows.length;
      pageBytes = Buffer.byteLength(JSON.stringify(page));
      if (trial > 0) {
        compileSamples.push(compileElapsed);
        prepareSamples.push(prepareElapsed);
        if (!prepared) fullSamples.push(fullElapsed);
        engineSamples.push(engineElapsed);
        firstRequestSamples.push(firstElapsed);
        warmHandlerSamples.push(warmElapsed);
      }
    }
    const reportData = {
      case: 'handler-preview-phases', variant: fallback ? 'fallback' : 'page-local', rows,
      compile: summarize(compileSamples),
      prepare: summarize(prepareSamples), enginePage: summarize(engineSamples),
      warmHandlerRequest: summarize(warmHandlerSamples), firstRequestWithManifest: summarize(firstRequestSamples),
      pageOutputDeltaMs: Number((median(warmHandlerSamples) - median(engineSamples)).toFixed(4)),
      pageRows, pageSerializedBytes: pageBytes,
      note: 'compile builds the plan and sources; prepare evaluates eligibility and row mapping on the compiled plan. pageOutputDelta is an estimate from separate warm-handler and direct engine/slice medians for the same page.',
    };
    if (fullSamples.length) reportData.fullFallback = summarize(fullSamples);
    report(reportData);
  }
}

if (selected === undefined || selected === 'worker-preview') {
  for (const fallback of [false, true]) {
    const { revision, manifest } = previewFixture(fallback);
    const context = { table: revision.tableId, revision: revision.id, target: revision.nodeId, world: 3, page: 0 };
    const coldSamples = [], warmSamples = [];
    let coldMs = 0;
    for (let trial = 0; trial <= Math.min(trials, 4); trial++) {
      const factory = nodeWorkerFactory();
      const session = createTablePreviewSession(manifest, { createWorker: factory.createWorker });
      const coldStart = performance.now();
      const first = await session.page(context);
      const coldElapsed = performance.now() - coldStart;
      const warmStart = performance.now();
      const second = await session.page({ ...context, page: 1 });
      const warmElapsed = performance.now() - warmStart;
      const oracle = createSimulationHandler();
      assert.deepEqual(first, structuredClone(requestPage(oracle, manifest, context, 1)));
      assert.deepEqual(second, structuredClone(requestPage(oracle, manifest, { ...context, page: 1 }, 2, false)));
      session.close();
      await waitWorkers(factory);
      if (trial === 0) coldMs = coldElapsed;
      else { coldSamples.push(coldElapsed); warmSamples.push(warmElapsed); }
    }
    report({
      case: 'worker-preview', variant: fallback ? 'fallback' : 'page-local', rows,
      firstWorkerPageMs: Number(coldMs.toFixed(4)), coldWorkerPage: summarize(coldSamples), warmWorkerPage: summarize(warmSamples),
      note: 'Node worker_threads adapter; cold includes worker startup, manifest transfer, and handler; warm reuses worker and session.',
    });
  }
}

if (selected === undefined || selected === 'handler-run') {
  const { manifest } = simulationFixture();
  // Warm up and measure tiled handler execution and real worker startup/transfer separately.
  const handlerRuns = [], handlerReplays = [];
  let complete, replay;
  for (let trial = 0; trial <= runTrials; trial++) {
    const handler = createSimulationHandler();
    const start = performance.now();
    const replies = Array.from(handler.handle({ kind: 'run', manifest }));
    const elapsed = performance.now() - start;
    const result = replies.at(-1);
    assert.equal(result.kind, 'complete');
    const replayStart = performance.now();
    const replayReplies = Array.from(handler.handle({ kind: 'replay', manifest, world: manifest.count - 1, target: manifest.defaultNode }));
    const replayElapsed = performance.now() - replayStart;
    complete = result;
    replay = replayReplies.at(-1);
    assert.equal(replay.kind, 'replay');
    assert.deepEqual(result.lastWorld.find(item => item.node === manifest.defaultNode), replay.value);
    if (trial > 0) { handlerRuns.push(elapsed); handlerReplays.push(replayElapsed); }
  }
  report({
    case: 'handler-run', variant: 'tiled', rows: runRows, worlds: runCount, batchSize: runBatch,
    run: summarize(handlerRuns), replay: summarize(handlerReplays),
    peakBytes: complete.peakBytes, elapsedMs: complete.elapsed,
  });

  const workerRuns = [], workerReplays = [];
  let workerComplete;
  for (let trial = 0; trial <= Math.min(runTrials, 2); trial++) {
    const runFactory = nodeWorkerFactory();
    const runStart = performance.now();
    const runReply = await workerTask({ kind: 'run', manifest }, new AbortController().signal, undefined, { createWorker: runFactory.createWorker });
    const runElapsed = performance.now() - runStart;
    await waitWorkers(runFactory);
    assert.deepEqual(runReply.lastWorld, complete.lastWorld);
    const replayFactory = nodeWorkerFactory();
    const replayStart = performance.now();
    const replayReply = await workerTask({ kind: 'replay', manifest, world: manifest.count - 1, target: manifest.defaultNode },
      new AbortController().signal, undefined, { createWorker: replayFactory.createWorker });
    const replayElapsed = performance.now() - replayStart;
    await waitWorkers(replayFactory);
    assert.deepEqual(replayReply.value, replay.value);
    workerComplete = runReply;
    if (trial > 0) { workerRuns.push(runElapsed); workerReplays.push(replayElapsed); }
  }
  const handlerRunMs = median(handlerRuns);
  const handlerReplayMs = median(handlerReplays);
  report({
    case: 'worker-run', variant: 'tiled', rows: runRows, worlds: runCount, batchSize: runBatch,
    runWall: summarize(workerRuns), replayWall: summarize(workerReplays),
    startupTransferRunDeltaMs: Number((median(workerRuns) - handlerRunMs).toFixed(4)),
    startupTransferReplayDeltaMs: Number((median(workerReplays) - handlerReplayMs).toFixed(4)),
    peakBytes: workerComplete.peakBytes,
    note: 'workerTask creates one worker per request; deltas include startup, transfer, and scheduling relative to the candidate in-process handler. Waiting for worker exit is outside the timed interval.',
  });
}

if (selected === undefined || selected === 'normal-run') {
  const source = new URL('../src/', import.meta.url);
  const temp = await mkdtemp(join(tmpdir(), 'attainmesh-normal-'));
  try {
    await cp(source, temp, { recursive: true });
    const handlerPath = join(temp, 'services', 'simulation-handler.ts');
    const sourceText = await readFile(handlerPath, 'utf8');
    const selection = 'const tiled = prepareTiledSimulation(compiled.plan, sources, keys, wanted);';
    assert.ok(sourceText.includes(selection));
    await writeFile(handlerPath, sourceText.replace(selection, 'const tiled = undefined;'));
    const { createSimulationHandler: createNormalHandler } = await import(pathToFileURL(join(temp, 'services', 'simulation-handler.ts')).href);
    const { manifest } = simulationFixture();
    const tiled = Array.from(createSimulationHandler().handle({ kind: 'run', manifest })).at(-1);
    assert.equal(tiled.kind, 'complete');
    const samples = [];
    let complete, replay;
    for (let trial = 0; trial <= runTrials; trial++) {
      const handler = createNormalHandler();
      const start = performance.now();
      const replies = Array.from(handler.handle({ kind: 'run', manifest }));
      const elapsed = performance.now() - start;
      const result = replies.at(-1);
      assert.equal(result.kind, 'complete');
      const replayReplies = Array.from(handler.handle({ kind: 'replay', manifest, world: manifest.count - 1, target: manifest.defaultNode }));
      complete = result;
      replay = replayReplies.at(-1);
      assert.equal(replay.kind, 'replay');
      assert.deepEqual(result.lastWorld.find(item => item.node === manifest.defaultNode), replay.value);
      if (trial > 0) samples.push(elapsed);
    }
    assert.deepEqual(complete.lastWorld, tiled.lastWorld);
    report({
      case: 'handler-run', variant: 'normal-untiled', rows: runRows, worlds: runCount, batchSize: runBatch,
      run: summarize(samples), peakBytes: complete.peakBytes, elapsedMs: complete.elapsed,
      note: 'Equivalent handler with prepareTiledSimulation disabled in a temporary copy; output and replay parity checked.',
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

if (selected === undefined || selected === 'session-memory') {
  if (typeof global.gc !== 'function') {
    report({ case: 'session-memory', unavailable: 'Run with node --expose-gc to sample retained heap.' });
  } else {
    const { draft, revision } = previewFixture(false);
    const payloadObjects = 300000;
    const makePayload = () => Array.from({ length: payloadObjects }, (_, index) => ({ index }));
    const service = createTablePreviewService({
      createSession: manifest => {
        const payload = manifest.count === 3 ? makePayload() : [];
        const pending = [];
        const session = {
          manifest, payload, closed: 0, pending,
          page(context) {
            return new Promise((resolve, reject) => { pending.push({ context, resolve, reject }); });
          },
          close() {
            session.closed++;
            for (const item of pending.splice(0)) item.reject(new DOMException('Cancelled', 'AbortError'));
          },
        };
        return session;
      },
    });
    const settle = async () => {
      await Promise.resolve();
      await Promise.resolve();
      await new Promise(resolve => setTimeout(resolve, 0));
    };
    const heap = async () => {
      await settle();
      global.gc();
      await settle();
      global.gc();
      const usage = process.memoryUsage();
      return { heapUsed: usage.heapUsed, rss: usage.rss };
    };
    const input = (changes = {}) => ({ draft, revision, draftWorlds: 3, world: 0, ...changes });
    const baseline = await heap();
    const firstLoad = service.load(service.select(input())).catch(() => undefined);
    const retained = await heap();
    const replaceLoad = service.load(service.select(input({ draftWorlds: 2 }))).catch(() => undefined);
    const afterSupersession = await heap();
    service.close();
    await Promise.all([firstLoad, replaceLoad]);
    const afterCancellation = await heap();
    const retainedDelta = retained.heapUsed - baseline.heapUsed;
    const supersessionRetained = afterSupersession.heapUsed - baseline.heapUsed;
    const cancellationRetained = afterCancellation.heapUsed - baseline.heapUsed;
    assert.ok(retainedDelta > 1024 * 1024, 'retained payload is visible in heap');
    assert.ok(supersessionRetained < retainedDelta / 2, 'supersession releases the replaced session payload');
    assert.ok(cancellationRetained < retainedDelta / 2, 'cancellation releases the active session payload');
    report({
      case: 'session-memory', payloadObjects, supersession: true, cancellation: true,
      baselineHeapBytes: baseline.heapUsed, retainedHeapBytes: retained.heapUsed,
      afterSupersessionHeapBytes: afterSupersession.heapUsed,
      afterCancellationHeapBytes: afterCancellation.heapUsed,
      payloadRetainedBytes: retainedDelta, supersessionRetainedBytes: supersessionRetained,
      cancellationRetainedBytes: cancellationRetained,
      note: 'Application service with a fake session holding a ~300k-object payload; GC sampled heap after load, replacement, and close. Fake close does not clear its payload, so retained droop measures service release.',
    });
  }
}

if (selected === undefined || selected === 'parity') {
  const { revision, manifest } = previewFixture(false);
  const handler = createSimulationHandler();
  const page = requestPage(handler, manifest, { table: revision.tableId, revision: revision.id, target: revision.nodeId, world: 3, page: 2 }, 1);
  const contextAfter = requestPage(handler, manifest, { table: revision.tableId, revision: revision.id, target: revision.nodeId, world: 3, page: 3 }, 2, false);
  assert.equal(page.totalRows, contextAfter.totalRows);
  const { manifest: runManifest } = simulationFixture();
  const replies = Array.from(createSimulationHandler().handle({ kind: 'run', manifest: runManifest }));
  const complete = replies.at(-1);
  assert.equal(complete.kind, 'complete');
  for (const summary of complete.lastWorld) {
    const replay = Array.from(createSimulationHandler().handle({
      kind: 'replay', manifest: runManifest, world: runManifest.count - 1, target: summary.node,
    })).at(-1);
    assert.equal(replay.kind, 'replay');
    assert.deepEqual(summary, replay.value);
  }
  report({ case: 'parity', previewPages: 2, previewWorlds: [3], simulationWorlds: runCount, summaries: complete.lastWorld.length });
}

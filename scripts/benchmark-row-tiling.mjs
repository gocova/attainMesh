import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker as NodeWorker } from 'node:worker_threads';

const batches = [32, 128, 256];
const args = process.argv.slice(2);
const [mode = 'compare', rssVariant, rssBatch] = args;
if (!['compare', 'quick', 'rss'].includes(mode) ||
    (mode === 'rss' ? args.length !== 3 || !['untiled', 'current'].includes(rssVariant) || !batches.includes(Number(rssBatch)) : args.length > 1)) {
  throw new Error('Usage: node --experimental-strip-types scripts/benchmark-row-tiling.mjs [compare | quick | rss <untiled|current> <32|128|256>]');
}

const workerEntry = `
  const { parentPort, workerData } = require('node:worker_threads');
  globalThis.self = { postMessage: reply => parentPort.postMessage(reply) };
  import(workerData.href).then(() => parentPort.on('message', data => self.onmessage({ data })));
`;
let termination;
globalThis.Worker = class {
  constructor(url) {
    this.worker = new NodeWorker(workerEntry, { eval: true, workerData: { href: url.href } });
    this.worker.on('message', data => this.onmessage?.({ data }));
    this.worker.on('error', error => this.onerror?.(error));
    this.worker.on('messageerror', error => this.onmessageerror?.(error));
  }
  postMessage(request) { this.worker.postMessage(request); }
  terminate() { termination = this.worker.terminate(); }
};

async function load(root) {
  const [simulation, generators, core] = await Promise.all([
    import(new URL('services/simulation.ts', root)),
    import(new URL('core/generators.ts', root)),
    import(new URL('core/unified.ts', root)),
  ]);
  return { ...simulation, ...generators, ...core };
}

function build(api, batchSize) {
  const rows = 2000, count = 1537, stages = 18;
  const table = {
    id: 'roster', label: 'Roster',
    columns: [{ id: 'rank', label: 'Rank', type: 'ratio' }, { id: 'note', label: 'Note', type: 'text' },
      { id: 'threshold', label: 'Threshold', type: 'ratio' }],
    rows: Array.from({ length: rows }, (_, index) => ({ key: 'r' + index, cells: {
      rank: (index * 997) % rows,
      note: index % 5 ? 'team' : null,
      threshold: index % 7 ? 0.98 : null,
    } })),
  };
  const nodes = [{ id: 'roster', operator: 'table.source', inputs: [], params: { source: 'root', tableSchema: api.schemaForTable(table) } }];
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
      ports: [...(tableInput ? [port('table', 'input', 'table')] : dependencies.map((_, i) => port('in' + i, 'input', 'ratio'))), port('out', 'output', 'ratio')],
    });
    dependencies.forEach((from, i) => program.edges.push({ id: id + '-' + i, from: { node: from, port: 'out' }, to: { node: id, port: 'in' + i } }));
    return id;
  };
  const draw = op('draw', 'table.column', [], { column: 'draw' }, { table: table.id, port: 'table' });
  const threshold = op('threshold', 'table.column', [], { column: 'threshold' }, { table: table.id, port: 'table' });
  const one = op('scale', 'constant', [], { constant: { value: 1.001, unit: 'ratio' } });
  const pub = op('publish', 'publish', [draw], {});
  let target = op('initialize', 'multiply', [threshold, pub], {});
  for (let i = 0; i < stages; i++) {
    target = i % 5 === 0 ? op('stage-' + i, 'max', [target, pub], {}) : op('stage-' + i, 'multiply', [target, one], {});
  }
  const snapshot = {
    sourceTable: table, sources: [['root', table]], sourceId: 'root',
    nodes, related: [], programs: [program], variables: [], outputNode: tableNode, revisionIds: ['rev'],
    tableTargets: [{ table: table.id, revision: 'rev', node: tableNode }],
  };
  return {
    snapshot, defaultNode: target, jobId: 'bench', table: table.id, revision: 'rev', seed: 'simulation-v1', count, batchSize,
    executionVersion: api.executionVersion, streamVersion: api.streamVersion, keyEncodingVersion: api.keyEncodingVersion,
  };
}
const signal = new AbortController().signal;
async function dispatch(api, message) {
  const start = performance.now();
  const reply = await api.workerTask(message, signal);
  const wallMs = performance.now() - start;
  await termination;
  return { ...reply, wallMs };
}

function median(values) {
  return Number(values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)].toFixed(2));
}

async function compare(apis) {
  const cases = batches.flatMap(batchSize => ['untiled', 'current'].map(variant => ({
    variant, api: apis[variant], batchSize, samples: [],
  })));
  let reference;
  for (let pass = 0; pass < (mode === 'quick' ? 1 : 6); pass++) {
    for (const entry of pass % 2 ? cases.toReversed() : cases) {
      const result = await dispatch(entry.api, { kind: 'run', manifest: build(entry.api, entry.batchSize) });
      reference ??= result.lastWorld;
      assert.deepEqual(result.lastWorld, reference);
      if (pass || mode === 'quick') entry.samples.push(result);
    }
  }
  for (const { variant, batchSize, samples } of cases) {
    console.log(JSON.stringify({ variant, batchSize, summaries: reference.length,
      medianWorkerMs: median(samples.map(sample => sample.elapsed)),
      medianWallMs: median(samples.map(sample => sample.wallMs)), peakBytes: samples[0].peakBytes }));
  }
  if (mode === 'quick') return;

  const manifest = build(apis.current, 128);
  const finalWorld = manifest.count - 1;
  for (const summary of reference) {
    const reply = await dispatch(apis.current, { kind: 'replay', manifest, world: finalWorld, target: summary.node });
    assert.deepEqual(reply.value, summary);
  }
  let previewRows = 0;
  for (const world of [0, 127, 128, 1024, finalWorld]) {
    for (const page of [0, 1, 7, 15, 19]) {
      const request = { kind: 'table-preview', manifest, context: {
        table: manifest.table, revision: manifest.revision, target: manifest.snapshot.outputNode, world, page,
      } };
      const baseline = await dispatch(apis.untiled, request);
      const tiled = await dispatch(apis.current, request);
      assert.deepEqual(tiled.value, baseline.value);
      previewRows += tiled.value.table.rows.length;
    }
  }
  console.log(JSON.stringify({ explicitReplays: reference.length, comparedPreviewRows: previewRows }));
}

const source = new URL('../src/', import.meta.url);
let baseline;
try {
  if (mode !== 'rss' || rssVariant === 'untiled') {
    baseline = await mkdtemp(join(tmpdir(), 'attainmesh-untiled-'));
    await cp(source, baseline, { recursive: true });
    const path = join(baseline, 'services', 'simulation-handler.ts');
    const handler = await readFile(path, 'utf8');
    const selection = 'const tiled = prepareTiledSimulation(compiled.plan, sources, keys, wanted);';
    assert.ok(handler.includes(selection), 'Update the benchmark baseline to match the current tiling call.');
    await writeFile(path, handler.replace(selection, 'const tiled = undefined;'));
  }
  const baselineUrl = baseline && pathToFileURL(baseline + '/');
  if (mode === 'rss') {
    const api = await load(rssVariant === 'untiled' ? baselineUrl : source);
    const batchSize = Number(rssBatch);
    const result = await dispatch(api, { kind: 'run', manifest: build(api, batchSize) });
    console.log(JSON.stringify({ variant: rssVariant, batchSize, peakBytes: result.peakBytes,
      maxRssKiB: process.resourceUsage().maxRSS }));
  } else {
    const [untiled, current] = await Promise.all([load(baselineUrl), load(source)]);
    await compare({ untiled, current });
  }
} finally {
  if (baseline) await rm(baseline, { recursive: true });
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { BatchBuffers } from '../../src/core/batch-buffers.ts';
import { columnLayout, readColumnValue } from '../../src/core/columnar.ts';
import { compileDistribution } from '../../src/core/generators.ts';
import { createUnifiedBatchExecutor, defineExtensionOperator, executeUnified, planUnified, schemaForTable } from '../../src/core/unified.ts';
import { prepareTiledSimulation, summarizeOutput } from '../../src/services/tiled-simulation.ts';
import { simulationLimits } from '../../src/services/simulation-protocol.ts';

function schemaFor(cells, { world = true } = {}) {
  return {
    type: 'number', storage: 'float64', unit: 'ratio', nullable: false,
    entity: { id: 'entity', keys: Array.from({ length: cells }, (_, index) => `r${index}`) },
    ...(world ? { world: { id: 'worlds', keys: ['w0'] } } : {}),
  };
}
function publish(buffers, schema, values = null, validity = null) {
  if (values) buffers.values.set(values);
  if (validity) buffers.validity.set(validity);
  return { schema, values: buffers.values, validity: buffers.validity, ownership: 'produced' };
}

test('size-class reservations, view lengths, reuse, zeroing and borrowed accounting are separate', () => {
  const buffers = new BatchBuffers(100_000, 'size-class');
  const schema126 = schemaFor(126);
  const first = buffers.allocate(schema126);
  assert.equal(first.values.length, 126);
  assert.equal(first.validity.length, 126);
  assert.equal(first.values.buffer.byteLength, 128 * 8);
  assert.equal(first.validity.buffer.byteLength, 128);
  let stats = buffers.stats();
  assert.equal(stats.backingAllocations, 2);
  assert.equal(stats.backingBytes, 128 * 9);
  assert.equal(stats.typedArrayViews, 2);
  assert.equal(stats.requestedBytes, 126 * 9);
  assert.equal(stats.capacityBytes, 128 * 9);
  assert.equal(stats.liveWasteBytes, 2 * 9);
  assert.equal(stats.cumulativeRoundingWasteBytes, 2 * 9);
  const observed = publish(first, schema126, Array(126).fill(1), Array(126).fill(1));
  assert.equal(observed.values.buffer, first.values.buffer);
  buffers.retain([observed]);
  assert.equal(buffers.stats().liveBytes, 128 * 9);
  buffers.release([observed]);
  stats = buffers.stats();
  assert.equal(stats.liveBytes, 0);
  assert.equal(stats.idleBytes, 128 * 9);
  assert.equal(stats.reservedBytes, 128 * 9);

  // A different length in the same class reuses the idle capacity with a shorter view and initialized range.
  const schema127 = schemaFor(127);
  const second = buffers.allocate(schema127);
  assert.equal(second.values.buffer, first.values.buffer);
  assert.equal(second.validity.buffer, first.validity.buffer);
  assert.equal(second.values.length, 127);
  assert.deepEqual([...second.values], Array(127).fill(0));
  assert.deepEqual([...second.validity], Array(127).fill(0));
  stats = buffers.stats();
  assert.equal(stats.backingAllocations, 2);
  assert.equal(stats.reuses, 2);
  assert.equal(stats.typedArrayViews, 4);
  const secondView = publish(second, schema127);
  buffers.retain([secondView]);
  buffers.release([secondView]);

  // Shorter dense leases can reuse larger idle capacity; scalar constants keep their own small class.
  const schema100 = schemaFor(100);
  const shortLease = buffers.allocate(schema100);
  assert.equal(shortLease.values.length, 100);
  assert.equal(shortLease.values.buffer, first.values.buffer);
  assert.equal(buffers.stats().backingAllocations, 2);
  const shortView = publish(shortLease, schema100);
  buffers.retain([shortView]);
  buffers.release([shortView]);
  const scalarSchema = { type: 'number', storage: 'float64', unit: 'ratio', nullable: false };
  const scalar = buffers.allocate(scalarSchema);
  assert.notEqual(scalar.values.buffer, first.values.buffer);
  assert.equal(scalar.values.length, 1);
  assert.equal(buffers.stats().backingAllocations, 4);
  const scalarView = publish(scalar, scalarSchema);
  buffers.retain([scalarView]);
  buffers.release([scalarView]);

  // Borrowed external backing is charged once across aliases and released without becoming idle capacity.
  const externalValue = new Float64Array(10);
  const externalValidity = new Uint8Array(10);
  const external = { schema: schemaFor(10, { world: false }), values: externalValue, validity: externalValidity, ownership: 'inherited' };
  buffers.retain([external]);
  buffers.retain([external]);
  assert.equal(buffers.stats().borrowedAllocations, 2);
  assert.equal(buffers.stats().liveBorrowedBytes, 90);
  buffers.release([external]);
  assert.equal(buffers.stats().liveBorrowedBytes, 90);
  buffers.release([external]);
  assert.equal(buffers.stats().liveBorrowedBytes, 0);

  const invariant = buffers.allocate(schemaFor(100, { world: false }));
  assert.equal(invariant.values.buffer.byteLength, 104 * 8);
  const repeatedBacking = invariant.values.buffer;
  buffers.abandon([invariant.values.buffer, invariant.validity.buffer]);
  const repeated = buffers.allocate(schemaFor(100, { world: false }));
  assert.equal(repeated.values.buffer, repeatedBacking);
  assert.equal(buffers.stats().typedArrayViews, 10);
});

test('budget pressure evicts idle capacity and admits exact-fit logical requests', () => {
  const budget = 128 * 9;
  const buffers = new BatchBuffers(budget, 'size-class');
  const schema126 = schemaFor(126);
  const first = buffers.allocate(schema126);
  const view = publish(first, schema126);
  buffers.retain([view]);
  buffers.release([view]);
  assert.equal(buffers.stats().idleBytes, budget);

  const schema130 = schemaFor(130);
  assert.throws(() => buffers.allocate(schema130), /buffer budget/);
  const stats = buffers.stats();
  assert.equal(stats.idleBytes, budget);
  assert.equal(stats.reservedBytes, budget);
  assert.equal(stats.liveBytes, 0);
  assert.equal(stats.discards, 0);
  assert.equal(stats.allocationFailures, 1);

  // Rounded capacity does not force a previously valid batch to fail.
  const tight = new BatchBuffers(900, 'size-class');
  const schema = schemaFor(100);
  const exact = tight.allocate(schema);
  assert.equal(exact.values.buffer.byteLength, 800);
  assert.equal(exact.validity.buffer.byteLength, 100);
  assert.equal(tight.stats().reservedBytes, 900);

  // An oversized idle block can fit alone but would starve the published result's other blocks.
  const split = new BatchBuffers(1300, 'size-class');
  const original = split.allocate(schema126);
  split.retain([
    { schema: schema126, values: new Float64Array(0), validity: original.validity, ownership: 'inherited' },
    { schema, values: new Float64Array(0), validity: new Uint8Array(148), ownership: 'inherited' },
  ]);
  split.abandon([original.values.buffer]);
  const compact = split.allocate(schema);
  assert.equal(compact.values.buffer.byteLength, 800);
  assert.equal(compact.validity.buffer.byteLength, 100);
  assert.equal(split.stats().reservedBytes, 1_176);
  assert.equal(new BatchBuffers(400, 'size-class').rowIndices(100).buffer.byteLength, 400);

  // Idle capacity is evicted to admit a new different-size request when that makes the budget fit.
  const reusing = new BatchBuffers(128 * 9 + 900, 'size-class');
  const old = reusing.allocate(schema126);
  const oldView = publish(old, schema126);
  reusing.retain([oldView]);
  reusing.release([oldView]);
  const next = reusing.allocate(schema130);
  assert.equal(next.values.length, 130);
  assert.equal(reusing.stats().discards, 2);
  assert.equal(reusing.stats().discardReasons.pressure, 2);
  assert.equal(reusing.stats().reservedBytes, 136 * 9);
});

test('a native failure allocating validity rolls back both reservations', t => {
  const buffers = new BatchBuffers(2_000, 'size-class');
  const schema = schemaFor(126);
  const allocation = t.mock.method(globalThis, 'ArrayBuffer', new Proxy(ArrayBuffer, {
    construct(target, args) {
      if (args[0] === 128) throw new RangeError('validity allocation failed');
      return Reflect.construct(target, args);
    },
  }));
  assert.throws(() => buffers.allocate(schema), /validity allocation failed/);
  allocation.mock.restore();
  const stats = buffers.stats();
  assert.equal(stats.reservedBytes, 0);
  assert.equal(stats.liveBytes, 0);
  assert.equal(stats.allocationFailures, 1);
  assert.equal(stats.backingAllocations, 1);
  assert.equal(stats.discardReasons['allocation-failed'], 1);
  assert.equal(buffers.allocate(schema).values.length, 126);
});

test('row-index leases share aliases, survive until the final release and reuse larger capacity', () => {
  const buffers = new BatchBuffers(100_000, 'size-class');
  const emptySchema = schemaFor(0);
  const zero = buffers.allocate(emptySchema);
  const indices = buffers.rowIndices(126);
  indices[0] = 9;
  indices[125] = 7;
  const column = {
    schema: emptySchema, values: zero.values, validity: zero.validity,
    rows: { indices, stride: 256 }, ownership: 'produced',
  };
  buffers.retain([column]);
  buffers.retain([column]);
  const before = buffers.stats();
  assert.equal(before.rowIndexRequests, 1);
  assert.equal(before.rowIndexBytes, 126 * 4);
  assert.equal(before.liveBorrowedBytes, 0);
  assert.equal(indices[0], 9);
  const other = buffers.rowIndices(127);
  assert.notEqual(other.buffer, indices.buffer);
  other[0] = 11;
  assert.equal(indices[0], 9);
  buffers.release([column]);
  // One alias still holds the original row-index buffer, so it remains active and unchanged through clearIdle.
  assert.equal(indices[0], 9);
  const liveBeforeClear = buffers.stats().liveBytes;
  buffers.clearIdle();
  assert.equal(buffers.stats().liveBytes, liveBeforeClear);
  const whileAliased = buffers.rowIndices(127);
  assert.notEqual(whileAliased.buffer, indices.buffer);
  buffers.release([column]);
  buffers.abandon([other.buffer, whileAliased.buffer]);
  const afterAlias = buffers.stats();
  assert.ok(afterAlias.idleBytes >= 128 * 4);
  const shorter = buffers.rowIndices(100);
  assert.equal(shorter.length, 100);
  assert.ok([...shorter].every(value => value === 0));
  assert.equal(buffers.stats().rowIndexRequests, 4);
  assert.ok(buffers.stats().reuses >= 1);
});

test('idle capacity is bounded per kind and explicit clear drops only idle blocks', () => {
  const buffers = new BatchBuffers(100_000);
  for (const length of [10, 20, 30, 40, 50]) {
    const schema = schemaFor(length);
    const allocated = buffers.allocate(schema);
    const view = publish(allocated, schema);
    buffers.retain([view]);
    buffers.release([view]);
  }
  let stats = buffers.stats();
  assert.equal(stats.idleBlocks, 8);
  assert.equal(stats.discards, 2);
  assert.equal(stats.discardReasons['idle-limit'], 2);
  buffers.clearIdle();
  stats = buffers.stats();
  assert.equal(stats.idleBytes, 0);
  assert.equal(stats.idleBlocks, 0);
  assert.equal(stats.reservedBytes, 0);
  assert.equal(stats.discardReasons.clearIdle, 8);
  const schema = schemaFor(10);
  const fresh = buffers.allocate(schema);
  assert.equal(fresh.values.buffer.byteLength, 10 * 8);
  assert.deepEqual([...fresh.values], Array(10).fill(0));
  assert.deepEqual([...fresh.validity], Array(10).fill(0));
});

test('operator failure after allocation abandons leases and surviving executor recovers without growth', () => {
  let fail = true;
  let calls = 0;
  const extension = defineExtensionOperator({
    id: 'test.flaky', capabilities: {},
    parseParams: raw => raw === undefined
      ? { ok: true, value: undefined }
      : { ok: false, code: 'invalid-flaky', message: 'No parameters.' },
    validate: () => [],
    infer: () => ({ kind: 'column', column: { type: 'number', storage: 'float64', unit: 'ratio', nullable: false } }),
    execute(_node, _inputs, schema, _prepared, _cache, allocate) {
      const buffers = allocate(schema.column);
      buffers.values[0] = 7;
      buffers.validity[0] = 1;
      calls++;
      if (fail) {
        fail = false;
        throw new Error('operator failed after allocation');
      }
      return { kind: 'column', column: { schema: schema.column, values: buffers.values, validity: buffers.validity, ownership: 'produced', layout: 'constant' } };
    },
  });
  const registry = new Map([[extension.id, extension]]);
  const plan = planUnified([{ id: 'out', operator: extension.id, inputs: [] }], registry);
  const executor = createUnifiedBatchExecutor(plan, new Map(), { tableRows: 10, columnBytes: 64 });
  const failed = executor.execute();
  assert.equal(calls, 1);
  assert.match(failed.diagnostics.at(-1).message, /failed after allocation/);
  assert.equal(executor.stats().liveBytes, 0);
  assert.equal(executor.stats().idleBytes, 9);
  const observed = [];
  const retried = executor.execute((_id, value) => {
    if (value.kind === 'column') observed.push([...value.column.values]);
  });
  assert.deepEqual(retried.diagnostics, []);
  assert.equal(calls, 2);
  assert.deepEqual(observed, [[7]]);
  assert.equal(executor.stats().backingAllocations, 2);
  assert.equal(executor.stats().reuses, 2);
  assert.equal(executor.stats().liveBytes, 0);
});

test('failed output retention rolls back new leases without releasing a surviving invariant', () => {
  const worlds = { id: 'worlds', keys: ['w0'] };
  let borrowedBytes = 64;
  const invariant = defineExtensionOperator({
    id: 'test.invariant', capabilities: {},
    parseParams: () => ({ ok: true, value: undefined }),
    validate: () => [],
    infer: () => ({ kind: 'column', column: schemaForScalar() }),
    execute(_node, _inputs, { column: schema }, _prepared, _cache, allocate) {
      const buffers = allocate(schema);
      return { kind: 'column', column: publish(buffers, schema, [7], [1]) };
    },
  });
  const varying = defineExtensionOperator({
    id: 'test.varying', capabilities: {},
    parseParams: () => ({ ok: true, value: undefined }),
    validate: () => [],
    infer: () => ({ kind: 'column', column: { ...schemaForScalar(), world: worlds } }),
    execute(_node, [input], { column: schema }, _prepared, _cache, allocate) {
      allocate(schema).values[0] = 99;
      const { values, validity } = input.column;
      const outputValidity = borrowedBytes ? new Uint8Array(new ArrayBuffer(borrowedBytes), 0, 1) : validity;
      if (borrowedBytes) outputValidity[0] = 1;
      return { kind: 'column', column: {
        schema, values, validity: outputValidity, ownership: 'inherited',
      } };
    },
  });
  const registry = new Map([[invariant.id, invariant], [varying.id, varying]]);
  const plan = planUnified([
    { id: 'constant', operator: invariant.id, inputs: [] },
    { id: 'output', operator: varying.id, inputs: ['constant'] },
  ], registry);
  const executor = createUnifiedBatchExecutor(plan, new Map(), { tableRows: 10, columnBytes: 64 });

  assert.match(executor.execute().diagnostics.at(-1).message, /buffer budget/);
  assert.equal(executor.stats().liveBytes, 0);
  // The unused 9-byte callback allocation must be abandoned before charging the 50-byte borrowed view.
  borrowedBytes = 50;
  const values = [];
  const observe = (id, output) => {
    if (id === 'output') values.push(readColumnValue(output.column, 0, 0));
  };
  assert.deepEqual(executor.execute(observe).diagnostics, []);
  assert.equal(executor.stats().liveBytes, 9);

  borrowedBytes = 64;
  assert.match(executor.execute().diagnostics.at(-1).message, /buffer budget/);
  assert.equal(executor.stats().liveBytes, 9);
  borrowedBytes = 0;
  assert.deepEqual(executor.execute(observe).diagnostics, []);
  assert.deepEqual(values, [7, 7]);
  assert.equal(executor.stats().liveBytes, 9);
});

function schemaForScalar() {
  return { type: 'number', storage: 'float64', unit: 'ratio', nullable: false };
}

function fixtureTable(rows = 601) {
  return {
    id: 'source', label: 'Source', keyColumn: 'key',
    columns: [
      { id: 'key', label: 'Key', type: 'text' },
      { id: 'amount', label: 'Amount', type: 'ratio' },
      { id: 'offset', label: 'Offset', type: 'ratio' },
    ],
    rows: Array.from({ length: rows }, (_, index) => ({
      key: `r${index}`,
      cells: { key: `K${index}`, amount: ((index * 37) % 193 - 96) / 16, offset: index % 11 === 0 ? null : ((index * 17) % 53) / 10 },
    })),
  };
}
const distribution = { kind: 'uniform', parameters: { lower: 0.1, upper: 2.5 } };
function stochasticPlan(table, worldKeys) {
  const nodes = [
    { id: 'source', operator: 'table.source', inputs: [], params: { source: 'source', tableSchema: schemaForTable(table) } },
    { id: 'gen', operator: 'table.generate-column', inputs: ['source'], params: {
      command: { kind: 'generate-column', id: 'draw', label: 'Draw', distribution, bindings: [] },
      generation: { seed: 'capacity-seed', worlds: { id: 'worlds', keys: worldKeys }, variables: [] },
    } },
    { id: 'project', operator: 'table.column', inputs: ['gen'], params: { column: 'draw' } },
    { id: 'two', operator: 'constant', inputs: [], params: { constant: { value: 2, unit: 'ratio' } } },
    { id: 'consumer', operator: 'multiply', inputs: ['project', 'two'] },
  ];
  return planUnified(nodes);
}
function columnsOf(result) {
  return {
    draw: result.outputs.get('gen').worldColumns.get('draw'),
    project: result.outputs.get('project').column,
    consumer: result.outputs.get('consumer').column,
  };
}

test('seeded stochastic draws match direct execution across normal, batched and tiled execution', () => {
  const rows = fixtureTable(601);
  const sources = new Map([['source', { kind: 'table', table: rows }]]);
  const boundary = [0, 31, 32, 127, 128, 1535, 1536];
  const worldKeys = [...boundary.map(value => `world:${value}`),
    ...Array.from({ length: 40 - boundary.length }, (_, index) => `world:extra-${index}`)];
  const limits = { tableRows: 10_000, columnBytes: simulationLimits.columnBytes };
  const referencePlan = stochasticPlan(rows, worldKeys.slice());
  const reference = executeUnified(referencePlan, sources, limits);
  assert.deepEqual(reference.diagnostics, []);
  const referenceColumns = columnsOf(reference);
  const samplers = rows.rows.map(row => compileDistribution(distribution, {
    seed: 'capacity-seed', binding: 'gen', stream: 'generate-column', source: row.key,
  }));
  for (let world = 0; world < worldKeys.length; world++) {
    for (let row = 0; row < rows.rows.length; row++) {
      const expected = samplers[row](worldKeys[world], 0);
      assert.equal(readColumnValue(referenceColumns.draw, world, row), expected);
      assert.equal(readColumnValue(referenceColumns.project, world, row), expected);
      assert.equal(readColumnValue(referenceColumns.consumer, world, row), expected * 2);
    }
  }

  const keys = worldKeys.slice(0, 33);
  const batchedPlan = stochasticPlan(rows, keys);
  const executor = createUnifiedBatchExecutor(batchedPlan, sources, limits);
  let offset = 0;
  for (const count of [33, 6, 1]) {
    if (offset) {
      keys.length = count;
      for (let index = 0; index < count; index++) keys[index] = worldKeys[offset + index];
    }
    const checked = [];
    const result = executor.execute((id, output) => {
      if (id !== 'project' && id !== 'consumer') return;
      checked.push(id);
      for (let world = 0; world < count; world++) {
        for (let row = 0; row < rows.rows.length; row++) {
          assert.equal(readColumnValue(output.column, world, row), readColumnValue(referenceColumns[id], offset + world, row));
          assert.equal(output.column.validity[world * rows.rows.length + row], 1);
        }
      }
    });
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual(checked, ['project', 'consumer']);
    offset += count;
  }
  assert.equal(executor.stats().backingBytes > 0, true);

  const tiledKeys = worldKeys.slice();
  const tiledPlan = stochasticPlan(rows, tiledKeys);
  const wanted = new Set(tiledPlan.nodes.map(node => node.id));
  const tiled = prepareTiledSimulation(tiledPlan, sources, tiledKeys, wanted);
  assert.ok(tiled);
  assert.equal(tiledKeys.length, worldKeys.length);
  const peak = tiled.execute(worldKeys.length - 1);
  assert.ok(peak > 0);
  const lastWorld = worldKeys.length - 1;
  const expectedConsumer = summarizeOutput('consumer', reference.outputs.get('consumer'), lastWorld);
  assert.deepEqual(tiled.summaries.get('consumer'), expectedConsumer);
  assert.deepEqual(tiled.summaries.get('project'), summarizeOutput('project', reference.outputs.get('project'), lastWorld));
  assert.deepEqual(tiled.summaries.get('gen'), summarizeOutput('gen', reference.outputs.get('gen'), lastWorld));
  const tiledStats = tiled.stats();
  assert.ok(tiledStats.reuses > 0);
  assert.equal(tiledStats.alignmentWasteBytes, 0);
  assert.ok(tiledStats.cumulativeLeaseWasteBytes >= tiledStats.cumulativeRoundingWasteBytes);
});

test('compact fixed draws reuse pool capacity across batches and summaries stay stable after reuse', () => {
  const table = {
    id: 'source', label: 'Source', keyColumn: 'key',
    columns: [{ id: 'key', label: 'Key', type: 'text' }, { id: 'base', label: 'Base', type: 'ratio' }],
    rows: Array.from({ length: 20 }, (_, index) => ({ key: `r${index}`, cells: { key: `K${index}`, base: index - 5 } })),
  };
  const sources = new Map([['source', { kind: 'table', table }]]);
  const worldKeys = ['world:0', 'world:1', 'world:2', 'world:3'];
  const nodes = [
    { id: 'source', operator: 'table.source', inputs: [], params: { source: 'source', tableSchema: schemaForTable(table) } },
    { id: 'flat', operator: 'table.generate-column', inputs: ['source'], params: {
      command: { kind: 'generate-column', id: 'flat', label: 'Flat', distribution: { kind: 'fixed', parameters: { value: 2.5 } }, bindings: [] },
      generation: { seed: 'fixed-pool', worlds: { id: 'worlds', keys: worldKeys }, variables: [] },
    } },
    { id: 'bound', operator: 'table.generate-column', inputs: ['flat'], params: {
      command: { kind: 'generate-column', id: 'bound', label: 'Bound', distribution: { kind: 'fixed', parameters: { value: 0 } },
        bindings: [{ kind: 'column', path: [], field: 'value', column: 'base' }] },
      generation: { seed: 'fixed-pool', worlds: { id: 'worlds', keys: worldKeys }, variables: [] },
    } },
    { id: 'project', operator: 'table.column', inputs: ['bound'], params: { column: 'bound' } },
    { id: 'two', operator: 'constant', inputs: [], params: { constant: { value: 2, unit: 'ratio' } } },
    { id: 'scaled', operator: 'multiply', inputs: ['project', 'two'] },
  ];
  const plan = planUnified(nodes);
  const executor = createUnifiedBatchExecutor(plan, sources, { tableRows: 100, columnBytes: 1024 * 1024 });
  const stable = [];
  let offset = 0;
  for (const count of [3, 1]) {
    if (offset) {
      worldKeys.length = count;
      worldKeys[0] = 'world:3';
    }
    const sampled = {};
    const result = executor.execute((id, output) => {
      if (id === 'bound') {
        const flat = output.worldColumns.get('flat');
        const bound = output.worldColumns.get('bound');
        sampled.flatLayout = columnLayout(flat);
        sampled.boundLayout = columnLayout(bound);
        sampled.flatLength = flat.values.length;
        sampled.boundLength = bound.values.length;
        sampled.flat = Array.from({ length: count }, (_, world) => Array.from({ length: 20 }, (_, row) => readColumnValue(flat, world, row)));
        sampled.bound = Array.from({ length: count }, (_, world) => Array.from({ length: 20 }, (_, row) => readColumnValue(bound, world, row)));
      }
      if (id === 'scaled') {
        const column = output.column;
        sampled.scaled = Array.from({ length: count }, (_, world) => Array.from({ length: 20 }, (_, row) => readColumnValue(column, world, row)));
        const summary = summarizeOutput('scaled', output, count - 1);
        sampled.summary = summary;
        sampled.summaryCopy = [...summary.values];
      }
    });
    assert.deepEqual(result.diagnostics, []);
    assert.equal(sampled.flatLayout, 'constant');
    assert.equal(sampled.boundLayout, 'row');
    assert.equal(sampled.flatLength, 1);
    assert.equal(sampled.boundLength, 20);
    for (let world = 0; world < count; world++) {
      for (let row = 0; row < 20; row++) {
        assert.equal(sampled.flat[world][row], 2.5);
        assert.equal(sampled.bound[world][row], row - 5);
        assert.equal(sampled.scaled[world][row], (row - 5) * 2);
      }
    }
    stable.push({ summary: sampled.summary, copy: sampled.summaryCopy });
    offset += count;
  }
  assert.deepEqual(stable[0].summary.values, stable[0].copy);
  assert.ok(executor.stats().reuses > 0);
  executor.clearIdle();
  assert.equal(executor.stats().idleBytes, 0);
});

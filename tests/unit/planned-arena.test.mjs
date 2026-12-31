import assert from 'node:assert/strict';
import test from 'node:test';
import { HybridPlannedArena, PlannedArena, RuntimeSlabAllocator } from '../../scripts/allocator-experiments/planned-arena.ts';

function schema(cells, world = true) {
  return {
    type: 'number', storage: 'float64', unit: 'ratio', nullable: false,
    entity: { id: 'entity', keys: Array.from({ length: cells }, (_, index) => `r${index}`) },
    ...(world ? { world: { id: 'worlds', keys: ['w0'] } } : {}),
  };
}
function publish(buffers, columnSchema = schema(buffers.values.length)) {
  return { schema: columnSchema, values: buffers.values, validity: buffers.validity, ownership: 'produced' };
}

test('planned arena assigns aligned non-overlapping slots, reuses ranges after their final consumer, and copies out independently', () => {
  const arena = new PlannedArena(100_000, [
    { id: 'a:values', kind: 'values', capacity: 10, first: 0, last: 1, alignment: 8 },
    { id: 'b:values', kind: 'values', capacity: 10, first: 2, last: 3, alignment: 8 },
    { id: 'c:values', kind: 'values', capacity: 10, first: 1, last: 2, alignment: 8 },
  ]);
  let stats = arena.stats();
  assert.equal(stats.arenaBytes, 160);
  assert.equal(stats.arenaPeakBytes, 160);
  assert.equal(stats.plannedSlots, 3);
  assert.equal(stats.backingAllocations, 1);
  assert.equal(stats.slabsRetained, 1);
  assert.equal(stats.reservedBytes, 160);
  assert.equal(stats.idleBytes, 160);
  assert.equal(stats.utilizations, 0);

  const a = arena.acquireSlot('a:values', 10);
  assert.ok(a instanceof Float64Array);
  assert.equal(a.byteOffset % 8, 0);
  a.fill(1);
  a[0] = 9;
  const c = arena.acquireSlot('c:values', 10);
  assert.equal(c.buffer, a.buffer);
  assert.notEqual(c.byteOffset, a.byteOffset);
  c.fill(2);
  assert.equal(a[0], 9);
  assert.equal(c[0], 2);
  stats = arena.stats();
  assert.equal(stats.liveBytes, 160);
  assert.equal(stats.peakLiveBytes, 160);
  assert.equal(stats.plannedLeases, 2);
  assert.equal(stats.utilizations, 1);

  // A is released at its last consumer; B reuses the same byte range and sees a zeroed view.
  arena.releaseSlot('a:values');
  const b = arena.acquireSlot('b:values', 5);
  assert.equal(b.buffer, a.buffer);
  assert.equal(b.byteOffset, a.byteOffset);
  assert.equal(b.length, 5);
  assert.deepEqual([...b], [0, 0, 0, 0, 0]);
  assert.equal(c[0], 2);
  b.set([11, 12, 13, 14, 15]);
  stats = arena.stats();
  assert.equal(stats.plannedLeases, 3);
  assert.equal(stats.plannedReuses, 0);
  assert.equal(stats.requestedBytes, 10 * 8 + 5 * 8);
  assert.equal(stats.liveWasteBytes, 5 * 8);
  assert.equal(stats.cumulativeLeaseWasteBytes, 5 * 8);

  // Copy-out storage is independent and survives reuse of the scratch slab.
  const reply = arena.copyOut(b, new Uint8Array([1, 1, 1, 1, 1]));
  assert.notEqual(reply.values.buffer, b.buffer);
  assert.deepEqual([...reply.values], [11, 12, 13, 14, 15]);
  arena.releaseSlot('b:values');
  const reused = arena.acquireSlot('a:values', 5);
  reused.set([90, 91, 92, 93, 94]);
  assert.deepEqual([...reply.values], [11, 12, 13, 14, 15]);
  assert.deepEqual([...reply.validity], [1, 1, 1, 1, 1]);
  stats = arena.stats();
  assert.equal(stats.copyOutBytes, 5 * 9);
  assert.equal(stats.plannedReuses, 1);

  assert.throws(() => arena.acquireSlot('a:values', 5), /already live/);
  assert.throws(() => arena.acquireSlot('a:values', 11), /exceeds capacity/);
  assert.throws(() => arena.acquireSlot('missing', 1), /Unknown planned slot/);
  assert.throws(() => arena.acquireSlot('a:values', -1), /Invalid planned slot length/);
  arena.releaseSlot('a:values');
  assert.throws(() => arena.releaseSlot('a:values'), /not live/);
});

test('planned arena rejects reservations over budget and keeps alignment and slab identity explicit', () => {
  assert.throws(() => new PlannedArena(100, [
    { id: 'slot', kind: 'values', capacity: 20, first: 0, last: 0 },
  ]), /buffer budget/);
  const arena = new PlannedArena(1000, [
    { id: 'aligned:values', kind: 'values', capacity: 2, first: 0, last: 1, alignment: 16 },
    { id: 'overlap:values', kind: 'values', capacity: 2, first: 0, last: 1, alignment: 8 },
  ]);
  const aligned = arena.acquireSlot('aligned:values', 2);
  const overlap = arena.acquireSlot('overlap:values', 2);
  assert.equal(aligned.byteOffset % 16, 0);
  assert.equal(overlap.byteOffset % 8, 0);
  assert.equal(aligned.buffer, overlap.buffer);
  assert.notEqual(aligned.byteOffset, overlap.byteOffset);
  const stats = arena.stats();
  assert.equal(stats.arenaBytes, 32);
  assert.equal(stats.backingBytes, 32);
  assert.equal(stats.slabAllocations, 1);
});

test('planned arena routes runtime-sized requests through the accepted pool or hybrid slab fallback', () => {
  const pooled = new PlannedArena(50_000, [
    { id: 'slot:values', kind: 'values', capacity: 4, first: 0, last: 1 },
  ]);
  const slot = pooled.acquireSlot('slot:values', 4);
  slot.set([1, 2, 3, 4]);
  const buffers = pooled.allocate(schema(2));
  buffers.values.set([5, 6]);
  buffers.validity.fill(1);
  const column = publish(buffers, schema(2));
  pooled.retain([column]);
  let stats = pooled.stats();
  assert.equal(stats.arenaBytes, 32);
  assert.equal(stats.plannedFallbackRequests, 1);
  assert.equal(stats.plannedFallbackBytes, 18);
  assert.equal(stats.backingAllocations, 3);
  assert.equal(stats.peakBytes, 50);
  assert.equal(column.values.buffer === slot.buffer, false);
  pooled.release([column]);
  pooled.releaseSlot('slot:values');
  pooled.clearIdle();
  assert.equal(pooled.stats().reservedBytes, 32);

  const hybrid = new HybridPlannedArena(100_000, [
    { id: 'slot:values', kind: 'values', capacity: 4, first: 0, last: 1 },
  ]);
  const hybridSlot = hybrid.acquireSlot('slot:values', 4);
  hybridSlot.fill(3);
  const slabBuffers = hybrid.allocate(schema(2));
  slabBuffers.values.set([7, 8]);
  slabBuffers.validity.fill(1);
  const slabColumn = publish(slabBuffers, schema(2));
  hybrid.retain([slabColumn]);
  stats = hybrid.stats();
  assert.equal(stats.plannedFallbackRequests, 1);
  assert.equal(stats.plannedFallbackBytes, 18);
  assert.equal(stats.slabAllocations, 3);
  assert.ok(stats.peakBytes > 32);
  assert.notEqual(slabBuffers.values.buffer, hybridSlot.buffer);
  const copy = hybrid.copyOut(hybridSlot, new Uint8Array([1, 1, 1, 1]));
  assert.notEqual(copy.values.buffer, hybridSlot.buffer);
  assert.deepEqual([...copy.values], [3, 3, 3, 3]);
  hybrid.release([slabColumn]);
  hybrid.clearIdle();
  assert.equal(hybrid.stats().reservedBytes, 32);
  assert.equal(hybrid.stats().plannedFallbackRequests, 1);
});

test('runtime slab allocator charges whole slabs, reuses blocks after release, and isolates borrowed backing', () => {
  const allocator = new RuntimeSlabAllocator(10_000);
  const first = allocator.allocate(schema(10));
  let stats = allocator.stats();
  assert.equal(first.values.length, 10);
  assert.equal(first.validity.length, 10);
  assert.equal(stats.backingAllocations, 2);
  assert.equal(stats.slabAllocations, 2);
  assert.equal(stats.slabsRetained, 2);
  assert.equal(stats.slabBytes, 5760);
  assert.equal(stats.reservedBytes, 5760);
  assert.equal(stats.peakBytes, 5760);
  assert.equal(stats.liveManagedBytes, 90);
  assert.equal(stats.idleBytes, 5670);
  first.values.fill(4);
  first.validity.fill(1);
  const firstColumn = publish(first, schema(10));
  allocator.retain([firstColumn]);
  allocator.release([firstColumn]);
  assert.equal(allocator.stats().liveBytes, 0);

  const second = allocator.allocate(schema(10));
  assert.equal(second.values.buffer, first.values.buffer);
  assert.equal(second.validity.buffer, first.validity.buffer);
  assert.deepEqual([...second.values], Array(10).fill(0));
  assert.deepEqual([...second.validity], Array(10).fill(0));
  stats = allocator.stats();
  assert.equal(stats.backingAllocations, 2);
  assert.equal(stats.reuses, 2);
  assert.equal(stats.liveWasteBytes, 0);

  // Borrowed external buffers are charged by backing byte length, are shared across aliases and never enter the free list.
  const externalValues = new Float64Array(4);
  const externalValidity = new Uint8Array(4);
  const external = { schema: schema(4), values: externalValues, validity: externalValidity, ownership: 'inherited' };
  allocator.retain([external]);
  allocator.retain([external]);
  stats = allocator.stats();
  assert.equal(stats.borrowedAllocations, 2);
  assert.equal(stats.liveBorrowedBytes, externalValues.byteLength + externalValidity.byteLength);
  allocator.release([external]);
  assert.equal(allocator.stats().liveBorrowedBytes, externalValues.byteLength + externalValidity.byteLength);
  allocator.release([external]);
  assert.equal(allocator.stats().liveBorrowedBytes, 0);

  const column = publish(second, schema(10));
  allocator.retain([column]);
  allocator.release([column]);
  allocator.clearIdle();
  stats = allocator.stats();
  assert.equal(stats.reservedBytes, 0);
  assert.equal(stats.slabsRetained, 0);
  assert.equal(stats.discardReasons.clearIdle, 2);
});

test('runtime slab allocator evicts idle slabs under pressure, reuses row indices, and rejects over-budget requests', () => {
  const allocator = new RuntimeSlabAllocator(5_760);
  const old = allocator.allocate(schema(10));
  const oldColumn = publish(old, schema(10));
  allocator.retain([oldColumn]);
  allocator.release([oldColumn]);
  assert.equal(allocator.stats().idleBytes, 5760);

  const next = allocator.allocate(schema(5));
  assert.equal(next.values.length, 5);
  const stats = allocator.stats();
  assert.equal(stats.discardReasons.pressure, 2);
  assert.equal(stats.reservedBytes, 2880);
  assert.equal(stats.peakBytes, 5760);

  const indices = new RuntimeSlabAllocator(10_000);
  const mapping = indices.rowIndices(10);
  mapping[0] = 7;
  const schema10 = schema(10);
  const indexed = {
    schema: schema10, values: new Float64Array(10), validity: new Uint8Array(10),
    rows: { indices: mapping, stride: 10 }, ownership: 'produced',
  };
  indices.retain([indexed]);
  assert.equal(indices.stats().rowIndexRequests, 1);
  assert.equal(indices.stats().rowIndexBytes, 40);
  indices.release([indexed]);
  const reused = indices.rowIndices(10);
  assert.equal(reused.buffer, mapping.buffer);
  assert.deepEqual([...reused], Array(10).fill(0));
  assert.equal(indices.stats().reuses, 1);

  const tiny = new RuntimeSlabAllocator(100);
  assert.throws(() => tiny.allocate(schema(1)), /buffer budget/);
  assert.equal(tiny.stats().reservedBytes, 0);
  assert.equal(tiny.stats().allocationFailures, 1);
});

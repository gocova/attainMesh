import { columnPhysicalLength, type ColumnLayout, type ColumnSchema, type ColumnView } from '../../src/core/columnar.ts';
import { BatchBuffers, type BatchBufferStats } from '../../src/core/batch-buffers.ts';

type Kind = 'values' | 'validity' | 'indices';
type View = Float64Array | Uint8Array | Uint32Array;
const ELEMENT_BYTES: Record<Kind, number> = { values: 8, validity: 1, indices: 4 };
const SLAB_BYTES = 256 * 1024;
const BUDGET_MESSAGE = 'Batch exceeds the column buffer budget. Reduce batch size.';

export interface ArenaStats extends BatchBufferStats {
  readonly slabAllocations: number;
  readonly slabBytes: number;
  readonly slabsRetained: number;
  readonly arenaBytes: number;
  readonly arenaPeakBytes: number;
  readonly plannedSlots: number;
  readonly plannedLeases: number;
  readonly plannedReuses: number;
  readonly plannedFallbackRequests: number;
  readonly plannedFallbackBytes: number;
  readonly copyOutBytes: number;
  readonly utilizations: number;
}

function sizeClass(length: number): number {
  if (length <= 64) return length;
  if (length <= 512) return Math.ceil(length / 8) * 8;
  if (length <= 8192) return Math.ceil(length / 64) * 64;
  if (length <= 65536) return Math.ceil(length / 128) * 128;
  return length;
}
const mergeHist = (a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>) => {
  const result: Record<string, number> = { ...a };
  for (const [key, value] of Object.entries(b)) result[key] = (result[key] ?? 0) + value;
  return result;
};

export interface SlabBlock {
  readonly slab: Slab;
  readonly offset: number;
  readonly bytes: number;
  readonly capacity: number;
  readonly kind: Kind;
  state: 'active' | 'idle';
  requestedLength: number;
  view?: View;
}

export interface Slab {
  readonly buffer: ArrayBuffer;
  readonly bytes: number;
  readonly blockBytes: number;
  readonly capacity: number;
  readonly kind: Kind;
  readonly blocks: SlabBlock[];
  live: number;
}

export interface LeaseEntry {
  references: number;
  block: SlabBlock;
}

/**
 * jemalloc-inspired size-class slabs over ordinary ArrayBuffers.
 * Full slab backing is charged once until the slab is discarded. Blocks are
 * reused at their final release and borrowed views are charged separately.
 */
export class RuntimeSlabAllocator {
  private readonly slabs: Slab[] = [];
  private readonly free = new Map<string, SlabBlock[]>();
  private readonly leases = new Map<View, LeaseEntry>();
  private readonly pending = new Map<View, SlabBlock>();
  private readonly borrowed = new Map<ArrayBufferLike, { references: number; bytes: number }>();
  private readonly budget: number;
  private bytes = 0;
  private liveManagedBytes = 0;
  private liveBorrowedBytes = 0;
  private liveRequestedBytes = 0;
  private liveWasteBytes = 0;
  private idleBytes = 0;
  private idleBlocks = 0;
  private cumulativeRequestedBytes = 0;
  private cumulativeRoundingWaste = 0;
  private cumulativeLeaseWaste = 0;
  private peakLive = 0;
  private counter = {
    backingAllocations: 0, backingBytes: 0, typedArrayViews: 0, reuses: 0, allocationFailures: 0,
    discards: 0, discardedBytes: 0, borrowedAllocations: 0, rowIndexRequests: 0, rowIndexBytes: 0,
    slabAllocations: 0,
  };
  private readonly requests: Record<string, number> = {};
  private readonly misses: Record<string, number> = {};
  private readonly reusesByLength: Record<string, number> = {};
  private readonly discards: Record<string, number> = {};
  private readonly allocByKind: Record<string, number> = {};
  peakBytes = 0;

  constructor(budget: number) {
    this.budget = budget;
  }

  private bump(key: keyof typeof this.counter, amount = 1) { this.counter[key] += amount; }
  private hist(target: Record<string, number>, key: string) { target[key] = (target[key] ?? 0) + 1; }
  private updatePeakLive() {
    this.peakLive = Math.max(this.peakLive, this.liveManagedBytes + this.liveBorrowedBytes);
  }

  private reserve(bytes: number) {
    if (this.bytes + bytes > this.budget) this.evictIdleSlabs('pressure');
    if (this.bytes + bytes > this.budget) throw new Error(BUDGET_MESSAGE);
    this.bytes += bytes;
  }

  private discardSlab(slab: Slab, reason: string) {
    const index = this.slabs.indexOf(slab);
    if (index < 0) return;
    this.slabs.splice(index, 1);
    for (const block of slab.blocks) {
      const list = this.free.get(`${block.kind}:${block.capacity}`);
      if (list) {
        const at = list.indexOf(block);
        if (at >= 0) list.splice(at, 1);
        if (!list.length) this.free.delete(`${block.kind}:${block.capacity}`);
      }
      if (block.state === 'idle') {
        this.idleBytes -= block.bytes;
        this.idleBlocks--;
      }
      if (block.view) this.pending.delete(block.view as View);
      // Views retained by the caller remain valid only while the slab stays live.
      // A discarded slab has no live blocks.
    }
    this.bytes -= slab.bytes;
    this.bump('discards', slab.blocks.length);
    this.bump('discardedBytes', slab.bytes);
    this.hist(this.discards, reason);
  }

  private evictIdleSlabs(reason: string) {
    for (let index = this.slabs.length - 1; index >= 0; index--) {
      const slab = this.slabs[index];
      if (slab.live === 0) this.discardSlab(slab, reason);
    }
  }

  clearIdle() {
    this.evictIdleSlabs('clearIdle');
  }

  private createSlab(kind: Kind, capacity: number): { slab: Slab; block: SlabBlock } {
    const blockBytes = capacity * ELEMENT_BYTES[kind];
    const count = blockBytes > SLAB_BYTES
      ? 1
      : Math.min(64, Math.max(4, Math.floor(SLAB_BYTES / Math.max(8, blockBytes))));
    const slabBytes = count * blockBytes;
    this.reserve(slabBytes);
    let buffer: ArrayBuffer;
    try {
      buffer = new ArrayBuffer(slabBytes);
    } catch (cause) {
      this.bytes -= slabBytes;
      throw cause;
    }
    this.peakBytes = Math.max(this.peakBytes, this.bytes);
    const blocks: SlabBlock[] = [];
    const slab: Slab = { buffer, bytes: slabBytes, blockBytes, capacity, kind, blocks, live: 1 };
    const key = `${kind}:${capacity}`;
    const list = this.free.get(key) ?? [];
    for (let index = 0; index < count; index++) {
      const block: SlabBlock = {
        slab, offset: index * blockBytes, bytes: blockBytes, capacity, kind,
        state: index === 0 ? 'active' : 'idle', requestedLength: 0,
      };
      blocks.push(block);
      if (index > 0) {
        list.push(block);
        this.idleBytes += blockBytes;
        this.idleBlocks++;
      }
    }
    this.free.set(key, list);
    this.slabs.push(slab);
    this.bump('backingAllocations');
    this.bump('backingBytes', slabBytes);
    this.bump('slabAllocations');
    this.hist(this.allocByKind, kind);
    return { slab, block: blocks[0] };
  }

  private acquire(kind: Kind, length: number): { block: SlabBlock; reused: boolean } {
    const capacity = sizeClass(length);
    const key = `${kind}:${capacity}`;
    this.hist(this.requests, `${kind}:${length}`);
    const requestedBytes = length * ELEMENT_BYTES[kind];
    this.cumulativeRequestedBytes += requestedBytes;
    if (kind === 'indices') {
      this.bump('rowIndexRequests');
      this.bump('rowIndexBytes', requestedBytes);
    }
    const list = this.free.get(key);
    let block = list?.pop();
    let reused = false;
    if (block) {
      reused = true;
      this.idleBytes -= block.bytes;
      this.idleBlocks--;
      this.bump('reuses');
      this.hist(this.reusesByLength, `${kind}:${length}`);
      block.state = 'active';
      block.requestedLength = length;
      block.slab.live++;
    } else {
      const created = this.createSlab(kind, capacity);
      block = created.block;
      block.requestedLength = length;
      this.hist(this.misses, `${kind}:${length}>${capacity}`);
      this.cumulativeRoundingWaste += (capacity - length) * ELEMENT_BYTES[kind];
    }
    this.liveManagedBytes += block.bytes;
    this.liveRequestedBytes += requestedBytes;
    const waste = (block.capacity - length) * ELEMENT_BYTES[kind];
    this.liveWasteBytes += waste;
    this.cumulativeLeaseWaste += waste;
    this.updatePeakLive();
    return { block, reused };
  }

  private makeView(block: SlabBlock, length: number): View {
    if (block.view?.length === length) return block.view;
    this.bump('typedArrayViews');
    if (block.kind === 'values') return (block.view = new Float64Array(block.slab.buffer, block.offset, length));
    if (block.kind === 'validity') return (block.view = new Uint8Array(block.slab.buffer, block.offset, length));
    return (block.view = new Uint32Array(block.slab.buffer, block.offset, length));
  }

  private returnToIdle(block: SlabBlock) {
    if (block.state === 'idle') return;
    block.state = 'idle';
    block.slab.live--;
    this.liveManagedBytes -= block.bytes;
    this.liveRequestedBytes -= block.requestedLength * ELEMENT_BYTES[block.kind];
    this.liveWasteBytes -= (block.capacity - block.requestedLength) * ELEMENT_BYTES[block.kind];
    this.idleBytes += block.bytes;
    this.idleBlocks++;
    const key = `${block.kind}:${block.capacity}`;
    const list = this.free.get(key) ?? [];
    list.push(block);
    this.free.set(key, list);
  }

  allocate(schema: ColumnSchema, layout: ColumnLayout = 'dense', stride = schema.entity?.keys.length ?? 1): { values: Float64Array; validity: Uint8Array } {
    const length = columnPhysicalLength(schema, layout, stride);
    try {
      const cellBytes = ELEMENT_BYTES.values + ELEMENT_BYTES.validity;
      if (length * cellBytes > this.budget - this.liveManagedBytes - this.liveBorrowedBytes) throw new Error(BUDGET_MESSAGE);
      const values = this.acquire('values', length);
      let validity: { block: SlabBlock; reused: boolean };
      try {
        validity = this.acquire('validity', length);
      } catch (cause) {
        this.returnToIdle(values.block);
        if (values.block.slab.live === 0) this.discardSlab(values.block.slab, 'allocation-failed');
        throw cause;
      }
      const vv = this.makeView(values.block, length) as Float64Array;
      const uv = this.makeView(validity.block, length) as Uint8Array;
      try {
        if (values.reused) vv.fill(0);
        if (validity.reused) uv.fill(0);
      } catch (cause) {
        this.returnToIdle(values.block);
        this.returnToIdle(validity.block);
        this.bump('allocationFailures');
        throw cause;
      }
      this.pending.set(vv, values.block);
      this.pending.set(uv, validity.block);
      return { values: vv, validity: uv };
    } catch (cause) {
      this.bump('allocationFailures');
      throw cause;
    }
  }

  rowIndices(length: number): Uint32Array {
    try {
      if (length * ELEMENT_BYTES.indices > this.budget - this.liveManagedBytes - this.liveBorrowedBytes) throw new Error(BUDGET_MESSAGE);
      const { block, reused } = this.acquire('indices', length);
      const view = this.makeView(block, length) as Uint32Array;
      if (reused) view.fill(0);
      this.pending.set(view, block);
      return view;
    } catch (cause) {
      this.bump('allocationFailures');
      throw cause;
    }
  }

  retain(columns: Iterable<ColumnView>, pending?: readonly ArrayBufferLike[]) {
    const list = [...columns];
    if (pending?.length) {
      const published = list.flatMap(column => [column.values.buffer, column.validity.buffer, ...(column.rows ? [column.rows.indices.buffer] : [])]);
      this.abandon(pending, published);
    }
    for (const column of list) {
      const views: [View, Kind][] = [[column.values, 'values'], [column.validity, 'validity']];
      if (column.rows) views.push([column.rows.indices, 'indices']);
      for (const [view] of views) {
        const existing = this.leases.get(view);
        if (existing) {
          existing.references++;
          continue;
        }
        const block = this.pending.get(view);
        if (block) {
          if (block.state !== 'active') throw new Error('Cannot retain a released column buffer.');
          this.pending.delete(view);
          this.leases.set(view, { references: 1, block });
          continue;
        }
        const borrowed = this.borrowed.get(view.buffer);
        if (borrowed) {
          borrowed.references++;
          continue;
        }
        this.reserve(view.buffer.byteLength);
        this.bump('borrowedAllocations');
        this.liveBorrowedBytes += view.buffer.byteLength;
        this.liveRequestedBytes += view.buffer.byteLength;
        this.cumulativeRequestedBytes += view.buffer.byteLength;
        this.borrowed.set(view.buffer, { references: 1, bytes: view.buffer.byteLength });
        this.updatePeakLive();
      }
    }
  }

  release(columns: Iterable<ColumnView>) {
    for (const column of columns) {
      const views: View[] = [column.values, column.validity];
      if (column.rows) views.push(column.rows.indices);
      for (const view of views) {
        const use = this.leases.get(view);
        if (use) {
          if (use.references <= 0) continue;
          if (--use.references !== 0) continue;
          this.leases.delete(view);
          this.returnToIdle(use.block);
          continue;
        }
        const borrowed = this.borrowed.get(view.buffer);
        if (!borrowed || borrowed.references <= 0) continue;
        if (--borrowed.references !== 0) continue;
        this.borrowed.delete(view.buffer);
        this.bytes -= borrowed.bytes;
        this.liveBorrowedBytes -= borrowed.bytes;
        this.liveRequestedBytes -= borrowed.bytes;
      }
    }
  }

  abandon(buffers: readonly ArrayBufferLike[], published?: readonly ArrayBufferLike[]) {
    const pending = [...this.pending.entries()];
    for (const [view, block] of pending) {
      if (!buffers.includes(view.buffer)) continue;
      if (published?.includes(view.buffer)) continue;
      this.pending.delete(view);
      this.returnToIdle(block);
    }
  }

  stats(): ArenaStats {
    const slabBytes = this.slabs.reduce((sum, slab) => sum + slab.bytes, 0);
    return {
      ...this.counter,
      requestsByLength: { ...this.requests },
      missesByLength: { ...this.misses },
      reusesByLength: { ...this.reusesByLength },
      allocationsByKind: { ...this.allocByKind },
      discardReasons: { ...this.discards },
      requestedBytes: this.liveRequestedBytes,
      capacityBytes: this.liveManagedBytes + this.liveBorrowedBytes,
      liveBytes: this.liveManagedBytes + this.liveBorrowedBytes,
      liveManagedBytes: this.liveManagedBytes,
      liveBorrowedBytes: this.liveBorrowedBytes,
      liveWasteBytes: this.liveWasteBytes,
      idleBytes: this.idleBytes,
      idleBlocks: this.idleBlocks,
      reservedBytes: this.bytes,
      peakBytes: this.peakBytes,
      peakLiveBytes: this.peakLive,
      cumulativeRequestedBytes: this.cumulativeRequestedBytes,
      cumulativeRoundingWasteBytes: this.cumulativeRoundingWaste,
      cumulativeLeaseWasteBytes: this.cumulativeLeaseWaste,
      alignmentWasteBytes: 0,
      slabAllocations: this.counter.slabAllocations,
      slabBytes,
      slabsRetained: this.slabs.length,
      arenaBytes: 0,
      arenaPeakBytes: 0,
      plannedSlots: 0,
      plannedLeases: 0,
      plannedReuses: 0,
      plannedFallbackRequests: 0,
      plannedFallbackBytes: 0,
      copyOutBytes: 0,
      utilizations: 0,
    };
  }
}

export interface PlannedSlotSpec {
  readonly id: string;
  readonly kind: Kind;
  readonly capacity: number;
  readonly first: number;
  readonly last: number;
  readonly alignment?: number;
  readonly retention?: 'scratch' | 'retained';
}

interface PlannedSlot extends PlannedSlotSpec {
  readonly bytes: number;
  readonly alignment: number;
  slab?: PlannedSlab;
  offset: number;
  active: boolean;
  everLeased: boolean;
  requestedLength: number;
}

interface PlannedSlab {
  buffer: ArrayBuffer;
  bytes: number;
  slots: PlannedSlot[];
}

/** Planned JavaScript arena: aligned slot offsets are resolved before execution over bounded slabs. */
export class PlannedArena {
  private readonly slots = new Map<string, PlannedSlot>();
  private readonly slabs: PlannedSlab[] = [];
  private readonly fallback: RuntimeSlabAllocator | BatchBuffers;
  private readonly budget: number;
  private arenaBytes = 0;
  private arenaPeak = 0;
  private leaseCount = 0;
  private reuseCount = 0;
  private fallbackRequests = 0;
  private fallbackBytes = 0;
  private copyOutBytes = 0;
  private activeSlots = 0;
  private activeBytes = 0;
  private activeRequestedBytes = 0;
  private peakActiveBytes = 0;
  private cumulativeRequestedBytes = 0;
  private cumulativeLeaseWaste = 0;

  constructor(budget: number, specs: readonly PlannedSlotSpec[] = [], fallback: 'pool' | 'slabs' = 'pool') {
    this.budget = budget;
    this.layout(specs);
    this.fallback = fallback === 'slabs' ? new RuntimeSlabAllocator(budget - this.arenaBytes) : new BatchBuffers(budget - this.arenaBytes, 'size-class');
  }

  private layout(specs: readonly PlannedSlotSpec[]) {
    this.slots.clear();
    this.slabs.length = 0;
    this.arenaBytes = 0;
    const sorted = specs.map(spec => {
      const alignment = Math.max(ELEMENT_BYTES[spec.kind], spec.alignment ?? 0);
      const bytes = Math.max(alignment, spec.capacity * ELEMENT_BYTES[spec.kind]);
      return { ...spec, alignment, bytes };
    }).sort((a, b) => a.first - b.first || b.bytes - a.bytes || a.id.localeCompare(b.id));
    const conflict = (slab: PlannedSlab, slot: PlannedSlot, offset: number) => slab.slots.some(other =>
      other.first <= slot.last && slot.first <= other.last &&
      offset < other.offset + other.bytes && other.offset < offset + slot.bytes);
    for (const sortedSlot of sorted) {
      const slot: PlannedSlot = {
        ...sortedSlot, offset: 0, active: false, everLeased: false, requestedLength: 0,
      };
      let placed = false;
      for (const slab of this.slabs) {
        if (slot.bytes > SLAB_BYTES) break;
        for (let offset = 0; offset + slot.bytes <= SLAB_BYTES; offset += slot.alignment) {
          if (slot.bytes === 0 || conflict(slab, slot, offset)) continue;
          const previous = slab.bytes;
          const next = Math.max(previous, offset + slot.bytes);
          if (this.arenaBytes + (next - previous) > this.budget) throw new Error(BUDGET_MESSAGE);
          slot.slab = slab;
          slot.offset = offset;
          slab.slots.push(slot);
          slab.bytes = next;
          this.arenaBytes += next - previous;
          placed = true;
          break;
        }
        if (placed) break;
      }
      if (!placed) {
        const bytes = slot.bytes;
        if (this.arenaBytes + bytes > this.budget) throw new Error(BUDGET_MESSAGE);
        const slab: PlannedSlab = { buffer: new ArrayBuffer(0), bytes, slots: [] };
        slab.bytes = bytes;
        slot.slab = slab;
        slot.offset = 0;
        slab.slots.push(slot);
        this.slabs.push(slab);
        this.arenaBytes += bytes;
      }
      this.slots.set(slot.id, slot);
    }
    for (const slab of this.slabs) slab.buffer = new ArrayBuffer(slab.bytes);
    this.arenaPeak = this.arenaBytes;
  }

  acquireSlot(id: string, length: number): View {
    const slot = this.slots.get(id);
    if (!slot) throw new Error(`Unknown planned slot ${id}.`);
    if (!Number.isSafeInteger(length) || length < 0) throw new RangeError('Invalid planned slot length.');
    if (length > slot.capacity) throw new Error(`Planned slot ${id} exceeds capacity.`);
    if (slot.active) throw new Error(`Planned slot ${id} is already live.`);
    const slab = slot.slab!;
    for (const other of slab.slots) {
      if (other !== slot && other.active && other.offset < slot.offset + slot.bytes && slot.offset < other.offset + other.bytes) {
        throw new Error(`Planned slot ${id} overlaps live range ${other.id}.`);
      }
    }
    slot.active = true;
    slot.requestedLength = length;
    if (slot.everLeased) this.reuseCount++;
    else slot.everLeased = true;
    this.leaseCount++;
    this.activeSlots++;
    this.activeBytes += slot.bytes;
    this.activeRequestedBytes += length * ELEMENT_BYTES[slot.kind];
    this.cumulativeRequestedBytes += length * ELEMENT_BYTES[slot.kind];
    this.cumulativeLeaseWaste += (slot.bytes - length * ELEMENT_BYTES[slot.kind]);
    this.peakActiveBytes = Math.max(this.peakActiveBytes, this.activeBytes);
    const view = this.makeView(slot, length);
    view.fill(0);
    return view;
  }

  private makeView(slot: PlannedSlot, length: number): View {
    const buffer = slot.slab!.buffer;
    if (slot.kind === 'values') return new Float64Array(buffer, slot.offset, length);
    if (slot.kind === 'validity') return new Uint8Array(buffer, slot.offset, length);
    return new Uint32Array(buffer, slot.offset, length);
  }

  releaseSlot(id: string) {
    const slot = this.slots.get(id);
    if (!slot || !slot.active) throw new Error(`Planned slot ${id} is not live.`);
    slot.active = false;
    this.activeSlots--;
    this.activeBytes -= slot.bytes;
    this.activeRequestedBytes -= slot.requestedLength * ELEMENT_BYTES[slot.kind];
  }

  /** Independent owned copy-out storage; never pins an arena or fallback slab. */
  copyOut(values: Float64Array, validity: Uint8Array): { values: Float64Array; validity: Uint8Array } {
    const valuesCopy = new Float64Array(values.length);
    const validityCopy = new Uint8Array(validity.length);
    valuesCopy.set(values);
    validityCopy.set(validity);
    this.recordCopyOut(valuesCopy.byteLength + validityCopy.byteLength);
    return { values: valuesCopy, validity: validityCopy };
  }

  /** Charge independently owned reply, retained, or dense storage in peak and copy-out metrics. */
  recordCopyOut(bytes: number) {
    this.copyOutBytes += bytes;
  }

  allocate(schema: ColumnSchema, layout: ColumnLayout = 'dense', stride?: number): { values: Float64Array; validity: Uint8Array } {
    this.fallbackRequests++;
    this.fallbackBytes += columnPhysicalLength(schema, layout, stride) * (ELEMENT_BYTES.values + ELEMENT_BYTES.validity);
    return this.fallback.allocate(schema, layout, stride);
  }

  rowIndices(length: number): Uint32Array {
    this.fallbackRequests++;
    this.fallbackBytes += length * ELEMENT_BYTES.indices;
    return this.fallback.rowIndices(length);
  }

  retain(columns: Iterable<ColumnView>, pending?: readonly ArrayBufferLike[]) {
    this.fallback.retain(columns, pending);
  }

  release(columns: Iterable<ColumnView>) {
    this.fallback.release(columns);
  }

  abandon(buffers: readonly ArrayBufferLike[], published?: readonly ArrayBufferLike[]) {
    this.fallback.abandon(buffers, published);
  }

  clearIdle() {
    this.fallback.clearIdle();
  }

  stats(): ArenaStats {
    const base = this.fallback.stats() as ArenaStats;
    const slabs = this.slabs.length;
    return {
      ...base,
      backingAllocations: base.backingAllocations + slabs,
      backingBytes: base.backingBytes + this.arenaBytes,
      typedArrayViews: base.typedArrayViews + this.leaseCount,
      reuses: base.reuses + this.reuseCount,
      requestsByLength: mergeHist(base.requestsByLength, { planned: this.leaseCount }),
      discardReasons: { ...base.discardReasons },
      requestedBytes: base.requestedBytes + this.activeRequestedBytes,
      capacityBytes: base.capacityBytes + this.activeBytes,
      liveBytes: base.liveBytes + this.activeBytes,
      liveManagedBytes: base.liveManagedBytes + this.activeBytes,
      liveWasteBytes: base.liveWasteBytes + Math.max(0, this.activeBytes - this.activeRequestedBytes),
      liveBorrowedBytes: base.liveBorrowedBytes,
      idleBytes: base.idleBytes + (this.arenaBytes - this.activeBytes),
      idleBlocks: base.idleBlocks + (this.slots.size - this.activeSlots),
      reservedBytes: this.arenaBytes + base.reservedBytes,
      peakBytes: this.arenaBytes + base.peakBytes + this.copyOutBytes,
      peakLiveBytes: Math.max(base.peakLiveBytes, this.peakActiveBytes),
      cumulativeRequestedBytes: base.cumulativeRequestedBytes + this.cumulativeRequestedBytes,
      cumulativeRoundingWasteBytes: base.cumulativeRoundingWasteBytes,
      cumulativeLeaseWasteBytes: base.cumulativeLeaseWasteBytes + this.cumulativeLeaseWaste,
      alignmentWasteBytes: base.alignmentWasteBytes,
      slabAllocations: (base.slabAllocations ?? 0) + slabs,
      slabBytes: (base.slabBytes ?? 0) + this.arenaBytes,
      slabsRetained: (base.slabsRetained ?? 0) + slabs,
      arenaBytes: this.arenaBytes,
      arenaPeakBytes: this.arenaPeak,
      plannedSlots: this.slots.size,
      plannedLeases: this.leaseCount,
      plannedReuses: this.reuseCount,
      plannedFallbackRequests: this.fallbackRequests,
      plannedFallbackBytes: this.fallbackBytes,
      copyOutBytes: this.copyOutBytes,
      utilizations: this.arenaBytes === 0 ? 0 : Math.min(1, this.peakActiveBytes / this.arenaBytes),
    };
  }

  get peakBytes() {
    return this.stats().peakBytes;
  }
}

/** Planned slots for known lifetimes with the runtime slab allocator as the runtime-sized fallback. */
export class HybridPlannedArena extends PlannedArena {
  constructor(budget: number, specs: readonly PlannedSlotSpec[] = []) {
    super(budget, specs, 'slabs');
  }
}

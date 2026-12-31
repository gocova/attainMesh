import { columnPhysicalLength, type ColumnLayout, type ColumnSchema, type ColumnView } from './columnar.ts';

type BufferKind = 'values' | 'validity' | 'indices';
type ColumnBuffers = { readonly values: Float64Array; readonly validity: Uint8Array };
type BufferView = Float64Array | Uint8Array | Uint32Array;
export type BatchBufferSizing = 'exact' | 'size-class';

interface Block {
  readonly kind: BufferKind;
  readonly buffer: ArrayBuffer;
  /** Capacity in elements (cells for columns, indices for row mappings). */
  readonly capacity: number;
  readonly bytes: number;
  state: 'active' | 'idle';
  requestedLength: number;
  view?: BufferView;
}

interface BufferUse {
  references: number;
  block?: Block;
}

export interface BatchBufferStats {
  readonly backingAllocations: number;
  readonly backingBytes: number;
  readonly typedArrayViews: number;
  readonly reuses: number;
  readonly allocationFailures: number;
  readonly requestsByLength: Readonly<Record<string, number>>;
  readonly missesByLength: Readonly<Record<string, number>>;
  readonly reusesByLength: Readonly<Record<string, number>>;
  readonly allocationsByKind: Readonly<Record<string, number>>;
  readonly discards: number;
  readonly discardedBytes: number;
  readonly discardReasons: Readonly<Record<string, number>>;
  readonly borrowedAllocations: number;
  readonly rowIndexRequests: number;
  readonly rowIndexBytes: number;
  /** Live logical bytes requested by active leases and borrowed buffers. */
  readonly requestedBytes: number;
  /** Live backing capacity bytes including active borrowed buffers. */
  readonly capacityBytes: number;
  readonly liveBytes: number;
  readonly liveManagedBytes: number;
  readonly liveBorrowedBytes: number;
  readonly liveWasteBytes: number;
  readonly idleBytes: number;
  readonly idleBlocks: number;
  /** Live plus reusable idle backing capacity charged against the budget. */
  readonly reservedBytes: number;
  readonly peakBytes: number;
  readonly peakLiveBytes: number;
  readonly cumulativeRequestedBytes: number;
  readonly cumulativeRoundingWasteBytes: number;
  readonly cumulativeLeaseWasteBytes: number;
  readonly alignmentWasteBytes: number;
}

const ELEMENT_BYTES: Record<BufferKind, number> = { values: 8, validity: 1, indices: 4 };
const MAX_IDLE_PER_KIND = 4;
const EXACT_LIMIT = 64;
const GRANULARITY_512_LIMIT = 512;
const GRANULARITY_8192_LIMIT = 8192;
const LARGE_EXACT_LIMIT = 65536;

/**
 * Capacity classes: exact small cells, then 8/64/128-cell rounding for
 * tile-scale requests, and exact standalone blocks for large requests.
 */
function capacityClass(length: number): number {
  if (length <= EXACT_LIMIT) return length;
  if (length <= GRANULARITY_512_LIMIT) return Math.ceil(length / 8) * 8;
  if (length <= GRANULARITY_8192_LIMIT) return Math.ceil(length / 64) * 64;
  if (length <= LARGE_EXACT_LIMIT) return Math.ceil(length / 128) * 128;
  return length;
}

/**
 * Leases standalone typed-array views over size-classed backing blocks.
 * Backing capacity is charged once until discarded; live aliases and idle
 * reusable capacity are tracked separately from logical requested bytes.
 */
export class BatchBuffers {
  private readonly uses = new Map<ArrayBufferLike, BufferUse>();
  private readonly idle: Record<BufferKind, Block[]> = { values: [], validity: [], indices: [] };
  private readonly budget: number;
  private readonly sizing: BatchBufferSizing;
  private bytes = 0;
  private liveManagedBytes = 0;
  private liveBorrowedBytes = 0;
  private liveRequestedBytes = 0;
  private liveWasteBytes = 0;
  private idleBytes = 0;
  private idleBlocks = 0;
  private cumulativeRequestedBytes = 0;
  private cumulativeRoundingWasteBytes = 0;
  private cumulativeLeaseWasteBytes = 0;
  private peakLiveBytes = 0;
  private counter = {
    backingAllocations: 0, backingBytes: 0, typedArrayViews: 0, reuses: 0, allocationFailures: 0,
    discards: 0, discardedBytes: 0, borrowedAllocations: 0, rowIndexRequests: 0, rowIndexBytes: 0,
  };
  private readonly requestsByLength: Record<string, number> = {};
  private readonly missesByLength: Record<string, number> = {};
  private readonly reusesByLength: Record<string, number> = {};
  private readonly allocationsByKind: Record<string, number> = {};
  private readonly discardReasons: Record<string, number> = {};
  peakBytes = 0;

  constructor(budget: number, sizing: BatchBufferSizing = 'exact') {
    this.budget = budget;
    this.sizing = sizing;
  }

  private bump(key: keyof typeof this.counter, amount = 1) { this.counter[key] += amount; }
  private hist(target: Record<string, number>, key: string) { target[key] = (target[key] ?? 0) + 1; }

  private updatePeakLive() {
    this.peakLiveBytes = Math.max(this.peakLiveBytes, this.liveManagedBytes + this.liveBorrowedBytes);
  }

  private reserve(bytes: number) {
    if (this.bytes + bytes > this.budget) this.evictIdle('pressure');
    if (this.bytes + bytes > this.budget) throw new Error('Batch exceeds the column buffer budget. Reduce batch size.');
    this.bytes += bytes;
    this.peakBytes = Math.max(this.peakBytes, this.bytes);
  }

  private evictIdle(reason: string) {
    for (const kind of ['values', 'validity', 'indices'] as const) {
      while (this.idle[kind].length) this.discardIdle(this.idle[kind].pop()!, reason);
    }
  }

  clearIdle() {
    this.evictIdle('clearIdle');
  }

  private discardIdle(block: Block, reason: string) {
    this.idleBytes -= block.bytes;
    this.idleBlocks--;
    this.uses.delete(block.buffer);
    this.bytes -= block.bytes;
    this.bump('discards');
    this.bump('discardedBytes', block.bytes);
    this.hist(this.discardReasons, reason);
  }

  private discardUnpublished(block: Block, reason: string) {
    this.liveManagedBytes -= block.bytes;
    this.liveRequestedBytes -= block.requestedLength * ELEMENT_BYTES[block.kind];
    this.liveWasteBytes -= (block.capacity - block.requestedLength) * ELEMENT_BYTES[block.kind];
    this.uses.delete(block.buffer);
    this.bytes -= block.bytes;
    this.bump('discards');
    this.bump('discardedBytes', block.bytes);
    this.hist(this.discardReasons, reason);
  }

  private makeView(block: Block, length: number): BufferView {
    this.bump('typedArrayViews');
    switch (block.kind) {
      case 'values': return new Float64Array(block.buffer, 0, length);
      case 'validity': return new Uint8Array(block.buffer, 0, length);
      case 'indices': return new Uint32Array(block.buffer, 0, length);
    }
  }

  private findIdle(kind: BufferKind, length: number, maxCapacity: number): Block | undefined {
    let best: Block | undefined;
    for (const block of this.idle[kind]) {
      if (block.capacity < length || block.capacity > maxCapacity) continue;
      if (!best || block.capacity < best.capacity) best = block;
    }
    return best;
  }

  private acquire(kind: BufferKind, length: number, capacity: number, idle?: Block): Block {
    const requestedBytes = length * ELEMENT_BYTES[kind];
    const request = `${kind}:${length}`;
    this.hist(this.requestsByLength, request);
    this.cumulativeRequestedBytes += requestedBytes;
    if (kind === 'indices') {
      this.bump('rowIndexRequests');
      this.bump('rowIndexBytes', requestedBytes);
    }
    let block: Block;
    if (idle) {
      block = idle;
      const blocks = this.idle[kind];
      blocks.splice(blocks.indexOf(block), 1);
      this.idleBytes -= block.bytes;
      this.idleBlocks--;
      this.bump('reuses');
      this.hist(this.reusesByLength, request);
      block.state = 'active';
      block.requestedLength = length;
    } else {
      const bytes = capacity * ELEMENT_BYTES[kind];
      this.reserve(bytes);
      let buffer: ArrayBuffer;
      try {
        buffer = new ArrayBuffer(bytes);
      } catch (cause) {
        this.bytes -= bytes;
        throw cause;
      }
      block = { kind, buffer, capacity, bytes, state: 'active', requestedLength: length };
      this.uses.set(buffer, { references: 0, block });
      this.bump('backingAllocations');
      this.bump('backingBytes', bytes);
      this.hist(this.allocationsByKind, kind);
      this.hist(this.missesByLength, `${request}>${capacity}`);
      const waste = (capacity - length) * ELEMENT_BYTES[kind];
      this.cumulativeRoundingWasteBytes += waste;
    }
    const waste = (block.capacity - length) * ELEMENT_BYTES[kind];
    this.liveManagedBytes += block.bytes;
    this.liveRequestedBytes += requestedBytes;
    this.liveWasteBytes += waste;
    this.cumulativeLeaseWasteBytes += waste;
    this.updatePeakLive();
    try {
      if (block.view?.length !== length) block.view = this.makeView(block, length);
      if (idle) block.view.fill(0);
    } catch (cause) {
      this.discardUnpublished(block, 'allocation-failed');
      throw cause;
    }
    return block;
  }

  private requireCapacity(length: number, bytes: number) {
    if (!Number.isSafeInteger(length) || length < 0) throw new RangeError('Invalid column buffer length.');
    if (bytes > this.budget - this.liveManagedBytes - this.liveBorrowedBytes) {
      throw new Error('Batch exceeds the column buffer budget. Reduce batch size.');
    }
  }

  allocate(schema: ColumnSchema, layout: ColumnLayout = 'dense', stride = schema.entity?.keys.length ?? 1): ColumnBuffers {
    const length = columnPhysicalLength(schema, layout, stride);
    let values: Block | undefined;
    let validity: Block | undefined;
    let idleValues: Block | undefined;
    let idleValidity: Block | undefined;
    try {
      const cellBytes = ELEMENT_BYTES.values + ELEMENT_BYTES.validity;
      this.requireCapacity(length, length * cellBytes);
      let capacity = this.sizing === 'size-class' ? capacityClass(length) : length;
      // Keep compact and world-invariant leases from tying up large batch blocks.
      const maxCapacity = length !== 0 && layout === 'dense' && schema.world
        ? Infinity : capacity;
      idleValues = this.findIdle('values', length, maxCapacity);
      idleValidity = this.findIdle('validity', length, maxCapacity);
      const bytes = (idleValues?.capacity ?? capacity) * ELEMENT_BYTES.values +
        (idleValidity?.capacity ?? capacity) * ELEMENT_BYTES.validity;
      if (bytes > this.budget - this.liveManagedBytes - this.liveBorrowedBytes) {
        // A batch that fits at logical size also fits when rounding or reuse would exceed the budget.
        capacity = length;
        idleValues = this.findIdle('values', length, length);
        idleValidity = this.findIdle('validity', length, length);
      }
      // Activate a reusable validity block before reserving new values, so pressure cannot evict it.
      if (idleValidity) validity = this.acquire('validity', length, capacity, idleValidity);
      values = this.acquire('values', length, capacity, idleValues);
      validity ??= this.acquire('validity', length, capacity);
    } catch (cause) {
      this.bump('allocationFailures');
      if (values) {
        if (idleValues) this.returnToIdle(values);
        else this.discardUnpublished(values, 'allocation-failed');
      }
      if (validity) this.returnToIdle(validity);
      throw cause;
    }
    return { values: values.view as Float64Array, validity: validity.view as Uint8Array };
  }

  rowIndices(length: number): Uint32Array {
    try {
      this.requireCapacity(length, length * ELEMENT_BYTES.indices);
      const maxCapacity = length === 0 ? 0 :
        Math.floor((this.budget - this.liveManagedBytes - this.liveBorrowedBytes) / ELEMENT_BYTES.indices);
      const idle = this.findIdle('indices', length, maxCapacity);
      const rounded = this.sizing === 'size-class' ? capacityClass(length) : length;
      return this.acquire('indices', length, rounded <= maxCapacity ? rounded : length, idle).view as Uint32Array;
    } catch (cause) {
      this.bump('allocationFailures');
      throw cause;
    }
  }

  /** Release callback allocations that were never returned or retained by an operator. */
  abandon(buffers: readonly ArrayBufferLike[], published?: readonly ArrayBufferLike[]) {
    for (const buffer of buffers) {
      if (published?.includes(buffer)) continue;
      const use = this.uses.get(buffer);
      if (!use?.block || use.references !== 0 || use.block.state !== 'active') continue;
      this.returnToIdle(use.block);
    }
  }

  private returnToIdle(block: Block) {
    block.state = 'idle';
    this.liveManagedBytes -= block.bytes;
    this.liveRequestedBytes -= block.requestedLength * ELEMENT_BYTES[block.kind];
    this.liveWasteBytes -= (block.capacity - block.requestedLength) * ELEMENT_BYTES[block.kind];
    this.idleBytes += block.bytes;
    this.idleBlocks++;
    this.idle[block.kind].push(block);
    if (this.idle[block.kind].length > MAX_IDLE_PER_KIND) {
      this.discardIdle(this.idle[block.kind].shift()!, 'idle-limit');
    }
  }

  retain(columns: Iterable<ColumnView>, pending?: readonly ArrayBufferLike[]) {
    const buffers: ArrayBufferLike[] = [];
    for (const column of columns) {
      buffers.push(column.values.buffer, column.validity.buffer);
      if (column.rows) buffers.push(column.rows.indices.buffer);
    }
    // Release temporary work before admitting the output's borrowed backing against the budget.
    if (pending?.length) this.abandon(pending, buffers);
    let retained = 0;
    try {
      for (; retained < buffers.length; retained++) this.retainBuffer(buffers[retained]);
    } catch (cause) {
      while (retained > 0) this.releaseBuffer(buffers[--retained]);
      throw cause;
    }
  }

  release(columns: Iterable<ColumnView>) {
    for (const column of columns) {
      this.releaseBuffer(column.values.buffer);
      this.releaseBuffer(column.validity.buffer);
      if (column.rows) this.releaseBuffer(column.rows.indices.buffer);
    }
  }

  private retainBuffer(buffer: ArrayBufferLike) {
    const use = this.uses.get(buffer);
    if (use) {
      if (use.block?.state === 'idle') throw new Error('Cannot retain a released column buffer.');
      use.references++;
      return;
    }
    this.reserve(buffer.byteLength);
    this.bump('borrowedAllocations');
    this.liveBorrowedBytes += buffer.byteLength;
    this.liveRequestedBytes += buffer.byteLength;
    this.cumulativeRequestedBytes += buffer.byteLength;
    this.updatePeakLive();
    this.uses.set(buffer, { references: 1 });
  }

  private releaseBuffer(buffer: ArrayBufferLike) {
    const use = this.uses.get(buffer);
    if (!use || use.references <= 0) return;
    if (--use.references !== 0) return;
    const { block } = use;
    if (!block) {
      this.uses.delete(buffer);
      this.bytes -= buffer.byteLength;
      this.liveBorrowedBytes -= buffer.byteLength;
      this.liveRequestedBytes -= buffer.byteLength;
      return;
    }
    if (block.state === 'active') this.returnToIdle(block);
  }

  stats(): BatchBufferStats {
    return {
      ...this.counter,
      requestsByLength: { ...this.requestsByLength },
      missesByLength: { ...this.missesByLength },
      reusesByLength: { ...this.reusesByLength },
      allocationsByKind: { ...this.allocationsByKind },
      discardReasons: { ...this.discardReasons },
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
      peakLiveBytes: this.peakLiveBytes,
      cumulativeRequestedBytes: this.cumulativeRequestedBytes,
      cumulativeRoundingWasteBytes: this.cumulativeRoundingWasteBytes,
      cumulativeLeaseWasteBytes: this.cumulativeLeaseWasteBytes,
      alignmentWasteBytes: 0,
    };
  }
}

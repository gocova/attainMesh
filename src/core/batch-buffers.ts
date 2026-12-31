import { allocateColumnBuffers, columnPhysicalLength, type ColumnLayout, type ColumnSchema, type ColumnView } from './columnar.ts';

type ColumnBuffers = ReturnType<typeof allocateColumnBuffers>;
type BufferUse = { references: number; pair?: ColumnBuffers };

/** Tracks backing buffers across aliases and keeps up to two reusable column pairs. */
export class BatchBuffers {
  private readonly uses = new Map<ArrayBufferLike, BufferUse>();
  private readonly free: ColumnBuffers[] = [];
  private readonly budget: number;
  private bytes = 0;
  peakBytes = 0;

  constructor(budget: number) { this.budget = budget; }

  private reserve(bytes: number) {
    if (this.bytes + bytes > this.budget) this.clearIdle();
    if (this.bytes + bytes > this.budget) throw new Error('Batch exceeds the column buffer budget. Reduce batch size.');
    this.bytes += bytes;
    this.peakBytes = Math.max(this.peakBytes, this.bytes);
  }

  clearIdle() {
    while (this.free.length) this.discard(this.free.pop()!);
  }

  allocate(schema: ColumnSchema, layout: ColumnLayout = 'dense', stride = schema.entity?.keys.length ?? 1): ColumnBuffers {
    const length = columnPhysicalLength(schema, layout, stride);
    const index = this.free.findIndex(pair => pair.values.length === length);
    if (index !== -1) {
      const [pair] = this.free.splice(index, 1);
      pair.values.fill(0);
      pair.validity.fill(0);
      return pair;
    }
    this.reserve(length * (Float64Array.BYTES_PER_ELEMENT + Uint8Array.BYTES_PER_ELEMENT));
    const pair = allocateColumnBuffers(schema, layout, stride);
    this.uses.set(pair.values.buffer, { references: 0, pair });
    this.uses.set(pair.validity.buffer, { references: 0, pair });
    return pair;
  }

  rowIndices(length: number): Uint32Array {
    this.reserve(length * Uint32Array.BYTES_PER_ELEMENT);
    const indices = new Uint32Array(length);
    this.uses.set(indices.buffer, { references: 0 });
    return indices;
  }

  retain(columns: Iterable<ColumnView>) {
    for (const column of columns) {
      this.retainBuffer(column.values.buffer);
      this.retainBuffer(column.validity.buffer);
      if (column.rows) this.retainBuffer(column.rows.indices.buffer);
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
    if (use) use.references++;
    else {
      this.reserve(buffer.byteLength);
      this.uses.set(buffer, { references: 1 });
    }
  }

  private releaseBuffer(buffer: ArrayBufferLike) {
    const use = this.uses.get(buffer)!;
    if (--use.references !== 0) return;
    const { pair } = use;
    if (!pair) {
      this.uses.delete(buffer);
      this.bytes -= buffer.byteLength;
      return;
    }
    if (this.uses.get(pair.values.buffer)!.references || this.uses.get(pair.validity.buffer)!.references) return;
    if (this.free.length >= 2) this.discard(this.free.shift()!);
    this.free.push(pair);
  }

  private discard(pair: ColumnBuffers) {
    this.uses.delete(pair.values.buffer);
    this.uses.delete(pair.validity.buffer);
    this.bytes -= pair.values.byteLength + pair.validity.byteLength;
  }
}

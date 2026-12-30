import { keyEncodingVersion, streamVersion } from '../core/generators.ts';
import type { captureProjectExecution } from '../compiler/table-compiler.ts';
import type { InputTable, NodeId, TableId } from '../model/project.ts';
import type { RunIdentity } from './run.ts';

export const executionVersion = 'unified-v1';
export const simulationLimits = { tableRows: 10000, columnBytes: 64 * 1024 * 1024, previewRows: 100, cachedNodes: 64 };
export const tablePreviewLimits = { rows: 100, bytes: 256 * 1024, columns: 512 };

export interface TablePreviewTarget {
  readonly table: TableId;
  readonly revision: string;
  readonly target: NodeId;
}
export interface TablePreviewContext extends TablePreviewTarget {
  readonly world: number;
  readonly page: number;
}
export interface TablePreviewPage {
  readonly context: TablePreviewContext;
  readonly table: InputTable;
  readonly totalRows: number;
}
export interface SimulationManifest extends RunIdentity {
  readonly snapshot: ReturnType<typeof captureProjectExecution>;
  readonly table: TableId;
  readonly revision: string;
  readonly seed: string;
  readonly count: number;
  readonly batchSize: number;
  readonly defaultNode: NodeId;
  readonly executionVersion: string;
  readonly streamVersion: string;
  readonly keyEncodingVersion: string;
}
export interface ReplayValue {
  readonly node: NodeId;
  readonly kind: 'table' | 'column';
  readonly rows: number;
  readonly values?: readonly (number | null)[];
}
export type TablePreviewRequest = {
  readonly kind: 'table-preview';
  readonly manifest: SimulationManifest;
  readonly context: TablePreviewContext;
  readonly requestId?: number;
};
export type TablePreviewPageRequest = {
  readonly kind: 'table-preview';
  readonly context: TablePreviewContext;
  readonly requestId: number;
  readonly manifest?: undefined;
};
export type WorkerRequest = TablePreviewRequest | { readonly kind: 'run'; readonly manifest: SimulationManifest } |
  { readonly kind: 'replay'; readonly manifest: SimulationManifest; readonly world: number; readonly target: NodeId };
export type SimulationWorkerRequest = WorkerRequest | TablePreviewPageRequest;
export type WorkerReply = { readonly kind: 'progress'; readonly completed: number } |
  { readonly kind: 'complete'; readonly elapsed: number; readonly peakBytes: number; readonly lastWorld: readonly ReplayValue[] } |
  { readonly kind: 'replay'; readonly value: ReplayValue } |
  { readonly kind: 'table-preview'; readonly value: TablePreviewPage; readonly requestId?: number } |
  { readonly kind: 'error'; readonly message: string; readonly requestId?: number; readonly retained?: boolean };

export { keyEncodingVersion, streamVersion };

export function validateSimulationBounds(count: number, batchSize: number) {
  if (!Number.isInteger(count) || count < 1 || count > 100000 || !Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1024) {
    throw new Error('Choose 1–100,000 worlds and a batch size from 1 to 1,024.');
  }
}

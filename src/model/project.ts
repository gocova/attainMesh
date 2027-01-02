import type { AuthoredParameters } from './authored-parameters.ts';
import type { FormulaPayload } from './formula-types.ts';
import type { GeneratorAsset, GeneratorBinding } from './generator.ts';
import type { TableGraph } from './table-history.ts';
import type { NodeNumbering } from './node-numbers.ts';

declare const idBrand: unique symbol;
type Id<Kind extends string> = string & { readonly [idBrand]: Kind };

export type ProjectId = Id<'project'>;
export type TableId = Id<'table'>;
export type ColumnId = Id<'column'>;
export type NodeId = Id<'node'>;
export type PortId = Id<'port'>;
export type EdgeId = Id<'edge'>;
export type ProgramId = Id<'program'>;
export type ScenarioId = Id<'scenario'>;
export type PolicyId = Id<'policy'>;
export type GeneratorId = Id<'generator'>;
export type CurveId = Id<'curve'>;
export type AssetId = Id<'asset'>;
export type RowKey = Id<'row-key'>;
export type Revision = number & { readonly [idBrand]: 'revision' };
export type VariableId = Id<'variable'>;
export type ProjectVariable = { readonly id: VariableId; readonly name: string } & (
  | { readonly type: 'number' | 'percentage'; readonly value: number }
  | { readonly type: 'boolean'; readonly value: boolean }
  | { readonly type: 'text'; readonly value: string }
);

export type ValueType = 'text' | 'money' | 'ratio' | 'boolean';
export type Calculation = { readonly left: ColumnId; readonly right: ColumnId; readonly operation: 'add' | 'subtract' | 'multiply' | 'divide' };
export type Column = {
  readonly id: ColumnId;
  readonly label: string;
  /** Legacy binary calculation metadata. Do not combine with `formula`. */
  readonly calculation?: Calculation;
  /** Versioned typed formula metadata with stable column and variable IDs. */
  readonly formula?: FormulaPayload;
  /** Resolved project-variable definitions referenced by `formula` in this snapshot. */
  readonly formulaVariables?: readonly ProjectVariable[];
  readonly worldVarying?: true;
  readonly worldNullable?: true;
  readonly internal?: true;
} & (
  | { readonly type: 'money'; readonly currency: string }
  | { readonly type: Exclude<ValueType, 'money'> }
);
export type Cell = string | number | boolean | null;
export interface InputTable {
  readonly id: TableId;
  readonly label: string;
  readonly columns: readonly Column[];
  readonly keyColumn?: ColumnId;
  /** Grouped views have a distinct grain and do not accept direct row or cell writes. */
  readonly grain?: 'group';
  readonly rows: readonly {
    readonly key: RowKey;
    readonly cells: Readonly<Partial<Record<ColumnId, Cell>>>;
    /** Legacy generated values retained for replay and hidden in user-facing data. */
    readonly generatedCells?: readonly ColumnId[];
    /** A blank row added by Resize can receive its data key later. */
    readonly awaitingKey?: true;
  }[];
}

export type ProgramKind = 'stochastic' | 'commercial' | 'policy';
export type AssetRef =
  | { readonly kind: 'generator'; readonly id: GeneratorId }
  | { readonly kind: 'curve'; readonly id: CurveId }
  | { readonly kind: 'asset'; readonly id: AssetId }
  | { readonly kind: 'table'; readonly id: TableId };
export interface Port {
  readonly id: PortId;
  readonly label: string;
  readonly type: ValueType | 'table';
  readonly direction: 'input' | 'output';
}
export interface Node {
  /** The operation names the operator and program edges wire the remaining inputs. */
  readonly execution?: {
    readonly params?: AuthoredParameters;
    readonly generator?: GeneratorBinding;
    readonly tableInput?: { readonly port: PortId; readonly table: TableId; readonly revision?: string };
  };
  readonly id: NodeId;
  readonly label: string;
  readonly operation: string;
  readonly ports: readonly Port[];
  readonly references: readonly AssetRef[];
}
export interface Endpoint {
  readonly node: NodeId;
  readonly port: PortId;
}
export interface Edge {
  readonly id: EdgeId;
  readonly from: Endpoint;
  readonly to: Endpoint;
}
export interface Program {
  readonly id: ProgramId;
  readonly kind: ProgramKind;
  readonly nodes: readonly Node[];
  readonly edges: readonly Edge[];
}
export interface Project {
  readonly variables?: readonly ProjectVariable[];
  readonly settingsRevision?: number;
  /** Project-wide display numbers for committed nodes; never used by execution references. */
  readonly nodeNumbering?: NodeNumbering;
  readonly tableGraph?: TableGraph;
  readonly generators?: readonly GeneratorAsset[];
  readonly id: ProjectId;
  readonly label: string;
  readonly tables: readonly InputTable[];
  readonly programs: readonly Program[];
  readonly scenarios: readonly { readonly id: ScenarioId; readonly label: string }[];
  readonly policies: readonly { readonly id: PolicyId; readonly program: ProgramId }[];
}
export interface Diagnostic {
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly message: string;
  readonly location?: { readonly table: TableId; readonly row?: RowKey; readonly column?: ColumnId }
    | { readonly program: ProgramId; readonly endpoint?: Endpoint };
}
export interface Draft {
  readonly revision: Revision;
  readonly project: Project;
  readonly diagnostics: readonly Diagnostic[];
}
export interface ViewMetadata {
  readonly selectedNode?: NodeId;
  readonly positions: Readonly<Partial<Record<NodeId, { readonly x: number; readonly y: number }>>>;
}

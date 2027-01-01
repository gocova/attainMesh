import type { ColumnId, VariableId } from './project.ts';

export type FormulaType =
  | { readonly type: 'ratio' }
  | { readonly type: 'money'; readonly currency: string }
  | { readonly type: 'boolean' }
  | { readonly type: 'text' };

export type FormulaUnaryOperation = 'negate' | 'abs' | 'square' | 'sqrt' | 'not';
export type FormulaBinaryOperation =
  | 'add' | 'subtract' | 'multiply' | 'divide' | 'min' | 'max' | 'power' | 'root'
  | 'gt' | 'lt' | 'gte' | 'lte' | 'eq' | 'ne' | 'and' | 'or';

export interface FormulaFixedRatio { readonly kind: 'fixed'; readonly type: 'ratio'; readonly value: number }
export interface FormulaFixedMoney { readonly kind: 'fixed'; readonly type: 'money'; readonly currency: string; readonly value: number }
export interface FormulaFixedBoolean { readonly kind: 'fixed'; readonly type: 'boolean'; readonly value: boolean }
export interface FormulaFixedText { readonly kind: 'fixed'; readonly type: 'text'; readonly value: string }
export type FormulaFixed = FormulaFixedRatio | FormulaFixedMoney | FormulaFixedBoolean | FormulaFixedText;

export interface FormulaColumn { readonly kind: 'column'; readonly column: ColumnId }
export interface FormulaGlobal { readonly kind: 'global'; readonly variable: VariableId }
export interface FormulaUnary { readonly kind: 'unary'; readonly operation: FormulaUnaryOperation; readonly operand: FormulaExpression }
export interface FormulaBinary {
  readonly kind: 'binary';
  readonly operation: FormulaBinaryOperation;
  readonly left: FormulaExpression;
  readonly right: FormulaExpression;
}
export interface FormulaConditional {
  readonly kind: 'conditional';
  readonly condition: FormulaExpression;
  readonly then: FormulaExpression;
  readonly else: FormulaExpression;
}
export interface FormulaConvert {
  readonly kind: 'convert';
  readonly amount: FormulaExpression;
  readonly rate: FormulaExpression;
  readonly currency: string;
}
export type FormulaCutoff = (FormulaFixedRatio | FormulaFixedMoney) | FormulaGlobal;
export interface FormulaRangeBranch { readonly cutoff: FormulaCutoff; readonly result: FormulaExpression }
export interface FormulaRange {
  readonly kind: 'range';
  readonly selector: FormulaExpression;
  readonly branches: readonly FormulaRangeBranch[];
  readonly otherwise: FormulaExpression;
}
export type FormulaExpression =
  | FormulaFixed | FormulaColumn | FormulaGlobal | FormulaUnary | FormulaBinary | FormulaConditional | FormulaConvert | FormulaRange;
export interface FormulaPayload {
  readonly version: 1;
  readonly expression: FormulaExpression;
}

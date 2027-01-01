import { formulaOperations, type FormulaBinaryOperation, type FormulaUnaryOperation } from '../core/formula.ts';
import type { FormulaOperationName } from './formula-guidance.ts';

export type FormulaOperationChoice = FormulaOperationName;
export type FormulaOperationCategory = 'Arithmetic' | 'Numeric functions' | 'Currency' | 'Comparisons' | 'Logic';

export const formulaOperationCategories: readonly FormulaOperationCategory[] = [
  'Arithmetic', 'Numeric functions', 'Currency', 'Comparisons', 'Logic',
];

/** One purpose map shared by the Structured operation controls and formula help. */
const categoryByOperation: Readonly<Record<FormulaOperationChoice, FormulaOperationCategory>> = {
  negate: 'Arithmetic',
  add: 'Arithmetic', subtract: 'Arithmetic', multiply: 'Arithmetic', divide: 'Arithmetic',
  abs: 'Numeric functions', square: 'Numeric functions', sqrt: 'Numeric functions',
  min: 'Numeric functions', max: 'Numeric functions', power: 'Numeric functions', root: 'Numeric functions',
  convert: 'Currency',
  gt: 'Comparisons', lt: 'Comparisons', gte: 'Comparisons', lte: 'Comparisons', eq: 'Comparisons', ne: 'Comparisons',
  not: 'Logic', and: 'Logic', or: 'Logic',
};

export function operationSymbol(value: FormulaOperationChoice): string {
  if (value === 'convert') return 'CONVERT';
  if (Object.hasOwn(formulaOperations.unary, value)) {
    const definition = formulaOperations.unary[value as FormulaUnaryOperation];
    if ('symbol' in definition) return definition.symbol;
    return 'keyword' in definition ? definition.keyword : definition.call;
  }
  const definition = formulaOperations.binary[value as FormulaBinaryOperation];
  if ('symbol' in definition) return definition.symbol;
  return 'keyword' in definition ? definition.keyword : definition.call;
}

function operationLabel(value: FormulaOperationChoice): string {
  if (value === 'convert') return 'Convert currency';
  if (Object.hasOwn(formulaOperations.unary, value)) {
    return formulaOperations.unary[value as FormulaUnaryOperation].label;
  }
  return formulaOperations.binary[value as FormulaBinaryOperation].label;
}

export interface FormulaOperationItem {
  readonly value: FormulaOperationChoice;
  readonly label: string;
  readonly symbol: string;
  readonly category: FormulaOperationCategory;
}

export const formulaOperationItems: readonly FormulaOperationItem[] = [
  ...(Object.keys(formulaOperations.unary) as FormulaUnaryOperation[]),
  ...(Object.keys(formulaOperations.binary) as FormulaBinaryOperation[]),
  'convert' as const,
].map(value => ({
  value,
  label: operationLabel(value),
  symbol: operationSymbol(value),
  category: categoryByOperation[value],
}));

export function groupFormulaOperations<T extends { readonly category: FormulaOperationCategory }>(
  items: readonly T[],
): { readonly category: FormulaOperationCategory; readonly items: readonly T[] }[] {
  return formulaOperationCategories.flatMap(category => {
    const grouped = items.filter(item => item.category === category);
    return grouped.length ? [{ category, items: grouped }] : [];
  });
}

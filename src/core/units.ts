/** Resolve units for the representable numeric table and column operations. */
export function arithmeticUnit(operation: 'add' | 'subtract' | 'multiply' | 'divide', left: string, right: string): string | undefined {
  if (operation === 'add' || operation === 'subtract') return left === right ? left : undefined;
  if (operation === 'multiply') return left === 'ratio' ? right : right === 'ratio' ? left : undefined;
  return left === right ? 'ratio' : right === 'ratio' ? left : undefined;
}

export type CalculationOperation = 'add' | 'subtract' | 'multiply' | 'divide' | 'min' | 'max';

/**
 * Resolve units for Calculated column formulas and legacy Calculated column commands.
 * Ratio combines with either ratio or money for arithmetic; matching money keeps its
 * currency, and MIN/MAX require identical units because they order their operands.
 */
export function calculationUnit(operation: CalculationOperation, left: string, right: string): string | undefined {
  if (operation === 'min' || operation === 'max') return left === right ? left : undefined;
  if (operation === 'divide') {
    if (left === 'ratio') return 'ratio';
    if (right === 'ratio') return left;
    return left === right ? 'ratio' : undefined;
  }
  if (left === 'ratio') return right;
  if (right === 'ratio') return left;
  return left === right ? left : undefined;
}

/** Resolve units for the representable numeric table and column operations. */
export function arithmeticUnit(operation: 'add' | 'subtract' | 'multiply' | 'divide', left: string, right: string): string | undefined {
  if (operation === 'add' || operation === 'subtract') return left === right ? left : undefined;
  if (operation === 'multiply') return left === 'ratio' ? right : right === 'ratio' ? left : undefined;
  return left === right ? 'ratio' : right === 'ratio' ? left : undefined;
}

export type FormulaTokenKind = 'plain' | 'column' | 'global' | 'literal' | 'operation' | 'group';
export interface FormulaToken {
  readonly kind: FormulaTokenKind;
  readonly text: string;
}

/** Split canonical formula text into display tokens without changing its exact characters. */
export function tokenizeFormula(text: string): FormulaToken[] {
  const tokens: FormulaToken[] = [];
  const push = (kind: FormulaTokenKind, start: number, end: number) => {
    tokens.push({ kind, text: text.slice(start, end) });
  };
  const numberPattern = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?%?/y;
  const identifierPattern = /[A-Za-z_][A-Za-z0-9_]*/y;
  const operationPattern = /[><=!]=|<>|[?:+*/><=,-]/y;
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (/\s/.test(char)) {
      let end = index + 1;
      while (end < text.length && /\s/.test(text[end])) end++;
      push('plain', index, end);
      index = end;
      continue;
    }
    if (char === '"') {
      let end = index + 1;
      while (end < text.length) {
        if (text[end] === '\\') { end += 2; continue; }
        if (text[end] === '"') { end++; break; }
        end++;
      }
      push('literal', index, end);
      index = end;
      continue;
    }
    if (char === '[' || char === '{') {
      const closing = char === '[' ? ']' : '}';
      let end = index + 1;
      while (end < text.length) {
        if (text[end] === '\\') { end += 2; continue; }
        if (text[end] === closing) { end++; break; }
        end++;
      }
      push(char === '[' ? 'column' : 'global', index, end);
      index = end;
      continue;
    }
    if (char === '(' || char === ')') {
      push('group', index, index + 1);
      index++;
      continue;
    }
    numberPattern.lastIndex = index;
    const number = numberPattern.exec(text);
    if (number) {
      push('literal', index, index + number[0].length);
      index += number[0].length;
      continue;
    }
    identifierPattern.lastIndex = index;
    const identifier = identifierPattern.exec(text);
    if (identifier) {
      const word = identifier[0];
      const upper = word.toUpperCase();
      const kind: FormulaTokenKind = ['TRUE', 'FALSE', 'MONEY', 'RATIO'].includes(upper) ? 'literal'
        : upper === 'COLUMN_ID' ? 'column' : upper === 'GLOBAL_ID' ? 'global' : 'operation';
      push(kind, index, index + word.length);
      index += word.length;
      continue;
    }
    operationPattern.lastIndex = index;
    const operation = operationPattern.exec(text);
    if (operation) {
      push('operation', index, operationPattern.lastIndex);
      index = operationPattern.lastIndex;
      continue;
    }
    push('plain', index, index + 1);
    index++;
  }
  return tokens;
}


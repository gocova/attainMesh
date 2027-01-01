function escapeName(name: string, opening: '[' | '{'): string {
  const closing = opening === '[' ? ']' : '}';
  return name.replaceAll('\\', '\\\\').replaceAll(closing, `\\${closing}`).replaceAll(opening, `\\${opening}`);
}

export function referenceText(kind: 'column' | 'global', id: string, name: string, duplicate: boolean): string {
  if (!name || duplicate) return `${kind === 'column' ? 'COLUMN_ID' : 'GLOBAL_ID'}(${JSON.stringify(id)})`;
  if (kind === 'column') return `[${escapeName(name, '[')}]`;
  return `{${escapeName(name, '{')}}`;
}

interface SuggestionContext {
  readonly opening: '[' | '{';
  readonly start: number;
  readonly end: number;
  readonly query: string;
}

export function findSuggestionContext(text: string, caret: number): SuggestionContext | undefined {
  let opening: '[' | '{' | '' = '';
  let start = -1;
  let quoted = false;
  for (let index = 0; index < caret; index++) {
    const char = text[index];
    if (char === '\\' && (opening || quoted)) { index++; continue; }
    if (opening) {
      if (char === (opening === '[' ? ']' : '}')) opening = '';
    } else if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && (char === '[' || char === '{')) {
      opening = char;
      start = index;
    }
  }
  if (!opening) return;
  let end = caret;
  const closing = opening === '[' ? ']' : '}';
  for (let index = caret; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === closing) { end = index + 1; break; }
  }
  return { opening, start, end, query: text.slice(start + 1, caret).replace(/\\(.)/g, '$1') };
}

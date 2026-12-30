import type { Draft, ProjectVariable, Revision, VariableId } from './project.ts';
import { parseTypedValue } from './table.ts';

export const variableTypes = ['number', 'percentage', 'boolean', 'text'] as const satisfies readonly ProjectVariable['type'][];
/** A raw sheet edit before validation; the write boundary parses and validates it. */
export type VariableEdit = { id: VariableId; name: string; type: string; raw: string };

function parseVariable({ id, name, type, raw }: VariableEdit): ProjectVariable {
  const identity = { id, name: name.trim() };
  if (!identity.name) throw new Error('Variable name is required.');
  switch (type) {
    case 'text': return { ...identity, type, value: raw };
    case 'boolean': return { ...identity, type, value: parseTypedValue(raw.toLowerCase(), 'boolean') as boolean };
    case 'number':
    case 'percentage': {
      const text = raw.trim();
      const percent = type === 'percentage' && text.endsWith('%');
      const numeric = percent ? text.slice(0, -1) : text;
      let value: number;
      try { value = parseTypedValue(numeric, 'ratio') as number; }
      catch { throw new Error('Enter a finite number.'); }
      return { ...identity, type, value: percent ? value / 100 : value };
    }
    default: throw new Error('Choose Number, Percentage, Boolean or Text.');
  }
}

export function editVariables(draft: Draft, edits: readonly VariableEdit[], remove: readonly VariableId[] = []): Draft {
  const initial = draft.project.variables ?? [];
  const byId = new Map(initial.map(variable => [variable.id, variable]));
  for (const id of remove) byId.delete(id);
  for (const edit of edits) {
    const next = parseVariable(edit);
    const previous = byId.get(next.id);
    if (previous?.name === next.name && previous.type === next.type && previous.value === next.value) continue;
    byId.set(next.id, next);
  }
  const variables = [...byId.values()];
  if (new Set(variables.map(variable => variable.name)).size !== variables.length) {
    throw new Error('Variable name must be unique.');
  }
  if (variables.length === initial.length && variables.every((variable, index) => variable === initial[index])) return draft;
  return { ...draft, revision: (draft.revision + 1) as Revision, project: { ...draft.project,
    settingsRevision: (draft.project.settingsRevision ?? 0) + 1, variables } };
}

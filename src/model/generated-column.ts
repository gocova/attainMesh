import { branches, parameterFields, validateDistribution, type Branch, type Distribution } from '../core/generators.ts';
import { compatibleVariable, parameterAddress, type VariableBinding } from './generator.ts';
import type { Cell, Column, ColumnId, ProjectVariable } from './project.ts';

export type ParameterBinding = VariableBinding & { readonly kind: 'variable' } |
  { readonly kind: 'column'; readonly path: readonly Branch[]; readonly field: string; readonly column: ColumnId };

export interface GenerateColumn {
  readonly kind: 'generate-column';
  readonly id: ColumnId;
  readonly label: string;
  readonly distribution: Distribution;
  readonly bindings: readonly ParameterBinding[];
}

function distributionFields(distribution: Distribution, path: readonly Branch[] = []): {
  path: readonly Branch[]; field: string; value: number | boolean;
}[] {
  const fields = parameterFields[distribution.kind].map(field => ({
    path, field, value: Reflect.get(distribution.parameters, field) as number | boolean,
  }));
  if (distribution.kind !== 'router') return fields;
  return [...fields, ...branches.flatMap(branch => distributionFields(distribution.branches[branch], [...path, branch]))];
}

export function compatibleColumn(value: number | boolean, column: Column) {
  return !column.internal && (typeof value === 'boolean' ? column.type === 'boolean' : column.type === 'ratio' || column.type === 'money');
}

/** Shared generated-value binding check for normal execution and page-local draw proofs. */
export function validBindingValue(value: unknown, type: 'number' | 'boolean'): value is number | boolean {
  return value != null && typeof value === type && (typeof value !== 'number' || Number.isFinite(value));
}

export function requireBindingValue(value: Cell | undefined, type: 'number' | 'boolean', key: string): number | boolean {
  if (!validBindingValue(value, type)) throw new Error(`Parameter ${key} needs a present ${type} value.`);
  return value;
}

const address = (entry: Pick<ParameterBinding, 'path' | 'field'>) => parameterAddress(entry.path, entry.field);

export function withParameters(base: Distribution, values: ReadonlyMap<string, Cell>, path: readonly Branch[] = []): Distribution {
  const parameters = { ...base.parameters };
  for (const field of parameterFields[base.kind]) {
    const key = parameterAddress(path, field);
    if (values.has(key)) Reflect.set(parameters, field, values.get(key));
  }
  if (base.kind !== 'router') return { ...base, parameters } as Distribution;
  return { ...base, parameters, branches: {
    under: withParameters(base.branches.under, values, [...path, 'under']),
    core: withParameters(base.branches.core, values, [...path, 'core']),
    over: withParameters(base.branches.over, values, [...path, 'over']),
  } } as Distribution;
}

export function prepareGeneratedColumn(recipe: GenerateColumn, columns: readonly Column[], variables: readonly ProjectVariable[]) {
  const fields = new Map(distributionFields(recipe.distribution).map(field => [address(field), field]));
  const scalars = new Map<string, Cell>();
  const inputs: { key: string; column: ColumnId; type: 'number' | 'boolean' }[] = [];
  for (const binding of recipe.bindings) {
    if (!Array.isArray(binding.path) || Array.from(binding.path).some(branch => !branches.includes(branch)) ||
        typeof binding.field !== 'string' || binding.field.includes('.')) {
      throw new Error('Invalid generator parameter path.');
    }
    const key = address(binding);
    const field = fields.get(key);
    if (!field) throw new Error(`Unknown or duplicate parameter ${key}.`);
    fields.delete(key);
    if (binding.kind === 'variable') {
      const variable = variables.find(item => item.id === binding.variable);
      if (!variable || variable.type !== binding.type || !compatibleVariable(field.value, variable.type)) {
        throw new Error(`Parameter ${key} needs a compatible project variable.`);
      }
      scalars.set(key, variable.value);
    } else if (binding.kind === 'column') {
      const column = columns.find(item => item.id === binding.column);
      if (!column || !compatibleColumn(field.value, column)) throw new Error(`Parameter ${key} needs a compatible input column.`);
      inputs.push({ key, column: column.id, type: typeof field.value === 'boolean' ? 'boolean' : 'number' });
    } else {
      throw new Error(`Parameter ${key} needs a valid binding source.`);
    }
  }
  const base = withParameters(recipe.distribution, scalars);
  const deferred = new Set(inputs.map(binding => binding.key));
  validateDistribution(base, (path, field) => deferred.has(parameterAddress(path, field)));
  return { base, inputs };
}

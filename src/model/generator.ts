import {
  branches, compileDistribution, parameterFields, resolveDistribution, validateDistribution, type Branch, type Distribution, type ParameterOverride,
} from '../core/generators.ts';
import type { Draft, GeneratorId, Node, NodeId, Project, ProjectVariable, Revision, RowKey, VariableId } from './project.ts';

export interface GeneratorAsset {
  readonly id: GeneratorId;
  readonly label: string;
  readonly distribution: Distribution;
}
export interface SourceOverride {
  readonly source: RowKey;
  readonly fields: readonly ParameterOverride[];
}
export interface VariableBinding {
  readonly path: readonly Branch[];
  readonly field: string;
  readonly variable: VariableId;
  readonly type: ProjectVariable['type'];
}
export const parameterAddress = (path: readonly Branch[], field: string) => [...path, field].join('.');
export const compatibleVariable = (value: unknown, type: ProjectVariable['type']) =>
  typeof value === 'boolean' ? type === 'boolean' : typeof value === 'number' && (type === 'number' || type === 'percentage');

export interface GeneratorBinding {
  readonly variables?: readonly VariableBinding[];
  readonly stream: string;
  readonly overrides?: readonly SourceOverride[];
}
export interface ResolvedGenerator {
  readonly asset: GeneratorAsset;
  readonly binding: NodeId;
  readonly stream: string;
  readonly bySource: ReadonlyMap<RowKey, Distribution>;
}

export function resolveGeneratorVariables(base: Distribution, bindings: readonly VariableBinding[], variables: readonly ProjectVariable[]): Distribution {
  if (!bindings.length) return base;
  const byId = new Map(variables.map(variable => [variable.id, variable]));
  const pending = new Map<string, VariableBinding>();
  for (const binding of bindings) {
    if (!Array.isArray(binding.path) || Array.from(binding.path).some(branch => !branches.includes(branch))) {
      throw new Error('Project variable binding paths must contain valid branch names.');
    }
    const address = parameterAddress(binding.path, binding.field);
    const key = JSON.stringify([binding.path, binding.field]);
    if (pending.has(key)) throw new Error(`Duplicate variable binding for ${address}.`);
    pending.set(key, binding);
  }
  function visit(distribution: Distribution, path: readonly Branch[]): Distribution {
    const parameters = { ...distribution.parameters };
    for (const field of parameterFields[distribution.kind]) {
      const key = JSON.stringify([path, field]);
      const binding = pending.get(key);
      if (!binding) continue;
      pending.delete(key);
      const variable = byId.get(binding.variable);
      if (!variable || variable.type !== binding.type || !compatibleVariable(Reflect.get(parameters, field), variable.type)) {
        throw new Error(`Project variable for ${parameterAddress(path, field)} is missing or incompatible. Choose a compatible variable or restore the asset default.`);
      }
      Reflect.set(parameters, field, variable.value);
    }
    const resolved = { ...distribution, parameters } as Distribution;
    if (resolved.kind !== 'router') return resolved;
    return { ...resolved, branches: {
      under: visit(resolved.branches.under, [...path, 'under']),
      core: visit(resolved.branches.core, [...path, 'core']),
      over: visit(resolved.branches.over, [...path, 'over']),
    } };
  }
  const resolved = visit(base, []);
  const obsolete = pending.values().next().value;
  if (obsolete) throw new Error(`Parameter ${parameterAddress(obsolete.path, obsolete.field)} no longer exists. Remove its project variable binding.`);
  try { validateDistribution(resolved); }
  catch (cause) { throw new Error(`${(cause as Error).message} Check the bound project variables or restore the asset defaults.`, { cause }); }
  return resolved;
}

export function generatorVariableErrors(project: Pick<Project, 'generators' | 'variables'>, node: Node): string[] {
  const bindings = node.execution?.generator?.variables;
  if (!bindings?.length) return [];
  const errors = bindings.flatMap(binding => {
    const variable = project.variables?.find(item => item.id === binding.variable);
    return variable?.type === binding.type ? [] : [
      `${node.label}: Project variable for ${parameterAddress(binding.path, binding.field)} is missing or incompatible. Choose a compatible variable or restore the asset default.`,
    ];
  });
  if (errors.length) return errors;
  try { resolveGenerator(project, node); return []; }
  catch (cause) { return [`${node.label}: ${(cause as Error).message}`]; }
}

export function resolveGenerator(project: Pick<Project, 'generators' | 'variables'>, node: Node): ResolvedGenerator {
  const config = node.execution?.generator;
  const refs = node.references.filter(ref => ref.kind === 'generator');
  if (node.operation !== 'generator.draw' || refs.length !== 1 || !config?.stream || typeof config.stream !== 'string') {
    throw new Error('A generator draw needs one asset reference and a stream ID.');
  }
  const candidates = project.generators?.filter(asset => asset.id === refs[0].id);
  if (candidates?.length !== 1) throw new Error('Generator asset is missing or ambiguous.');
  const original = candidates[0];
  const asset = config.variables?.length
    ? { ...original, distribution: resolveGeneratorVariables(original.distribution, config.variables, project.variables ?? []) }
    : original;
  if (!config.variables?.length) validateDistribution(asset.distribution);
  const bySource = new Map<RowKey, Distribution>();
  for (const override of config.overrides ?? []) {
    if (typeof override.source !== 'string' || !override.source || bySource.has(override.source)) {
      throw new Error('Each source override needs a unique nonempty source ID.');
    }
    bySource.set(override.source, resolveDistribution(asset.distribution, override.fields));
  }
  return { asset, binding: node.id, stream: config.stream, bySource };
}

export function compileGeneratorSource(generator: ResolvedGenerator, seed: string, source: RowKey) {
  return compileDistribution(generator.bySource.get(source) ?? generator.asset.distribution, {
    seed, source, binding: generator.binding, stream: generator.stream,
  });
}

export type GeneratorCommand =
  | { readonly kind: 'save-generator'; readonly asset: GeneratorAsset }
  | { readonly kind: 'assign-generator'; readonly node: NodeId; readonly asset: GeneratorId }
  | { readonly kind: 'variable-bindings'; readonly node: NodeId; readonly bindings: readonly VariableBinding[] }
  | { readonly kind: 'source-override'; readonly node: NodeId; readonly override: SourceOverride };

export function commitGeneratorCommand(draft: Draft, command: GeneratorCommand): Draft {
  let { project } = draft;
  const nodes = project.programs.flatMap(program => program.nodes);
  if (command.kind === 'save-generator') {
    const asset = { ...structuredClone(command.asset), label: command.asset.label.trim() };
    if (!asset.label || !asset.id) throw new Error('Give the generator a name and ID.');
    validateDistribution(asset.distribution);
    const generators = project.generators ?? [];
    const previous = generators.find(item => item.id === asset.id);
    if (previous && JSON.stringify(previous) === JSON.stringify(asset)) return draft;
    project = { ...project, generators: previous ? generators.map(item => item.id === asset.id ? asset : item) : [...generators, asset] };
    for (const node of nodes) {
      if (node.references.some(ref => ref.kind === 'generator' && ref.id === asset.id)) resolveGenerator(project, node);
    }
  } else {
    const previous = nodes.find(node => node.id === command.node);
    if (!previous?.execution?.generator) throw new Error('Generator binding is missing.');
    let node: Node;
    if (command.kind === 'assign-generator') {
      if (previous.references.some(ref => ref.kind === 'generator' && ref.id === command.asset)) return draft;
      node = {
        ...previous,
        references: [...previous.references.filter(ref => ref.kind !== 'generator'), { kind: 'generator', id: command.asset }],
      };
    } else if (command.kind === 'variable-bindings') {
      node = { ...previous, execution: { ...previous.execution, generator: {
        ...previous.execution.generator, variables: structuredClone(command.bindings),
      } } };
    } else {
      const config = previous.execution.generator;
      const { override } = command;
      const existing = config.overrides ?? [];
      const index = existing.findIndex(item => item.source === override.source);
      if (index < 0 && !override.fields.length) return draft;
      const overrides = [...existing];
      if (!override.fields.length) overrides.splice(index, 1);
      else if (index < 0) overrides.push(structuredClone(override));
      else overrides[index] = structuredClone(override);
      node = { ...previous, execution: { ...previous.execution, generator: { ...config, overrides } } };
    }
    if (JSON.stringify(previous) === JSON.stringify(node)) return draft;
    resolveGenerator(project, node);
    project = {
      ...project,
      programs: project.programs.map(program => program.nodes.includes(previous)
        ? { ...program, nodes: program.nodes.map(item => item === previous ? node : item) }
        : program),
    };
  }
  return { ...draft, project, revision: (draft.revision + 1) as Revision };
}

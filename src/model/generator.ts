import {
  compileDistribution, resolveDistribution, validateDistribution, type Distribution, type ParameterOverride,
} from '../core/generators.ts';
import type { Draft, GeneratorId, Node, NodeId, Project, Revision, RowKey } from './project.ts';

export interface GeneratorAsset {
  readonly id: GeneratorId;
  readonly label: string;
  readonly distribution: Distribution;
}
export interface SourceOverride {
  readonly source: RowKey;
  readonly fields: readonly ParameterOverride[];
}
export interface GeneratorBinding {
  readonly stream: string;
  readonly overrides?: readonly SourceOverride[];
}
export interface ResolvedGenerator {
  readonly asset: GeneratorAsset;
  readonly binding: NodeId;
  readonly stream: string;
  readonly bySource: ReadonlyMap<RowKey, Distribution>;
}

export function resolveGenerator(project: Pick<Project, 'generators'>, node: Node): ResolvedGenerator {
  const config = node.execution?.generator;
  const refs = node.references.filter(ref => ref.kind === 'generator');
  if (node.operation !== 'generator.draw' || refs.length !== 1 || !config?.stream || typeof config.stream !== 'string') {
    throw new Error('A generator draw needs one asset reference and a stream ID.');
  }
  const candidates = project.generators?.filter(asset => asset.id === refs[0].id);
  if (candidates?.length !== 1) throw new Error('Generator asset is missing or ambiguous.');
  const asset = candidates[0];
  validateDistribution(asset.distribution);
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

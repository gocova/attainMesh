import type { Draft, TableId } from '../model/project.ts';
import { generatorVariableErrors } from '../model/generator.ts';
import { captureProjectExecution, planProjectExecution } from '../compiler/table-compiler.ts';
import { hasDraftErrors, type JobId } from './run.ts';
import {
  executionVersion, keyEncodingVersion, simulationLimits, streamVersion, validateSimulationBounds,
  type SimulationManifest,
} from './simulation-protocol.ts';

export interface ManifestOptions {
  readonly makeJobId?: () => JobId;
}

const randomJobId = () => crypto.randomUUID() as JobId;

export function makeManifest(draft: Draft, table: TableId, revision: string, count: number, batchSize = 256, options: ManifestOptions = {}): SimulationManifest {
  validateSimulationBounds(count, batchSize);
  if (hasDraftErrors(draft)) throw new Error('Resolve project errors before running.');
  for (const program of draft.project.programs) for (const node of program.nodes) {
    const [error] = generatorVariableErrors(draft.project, node);
    if (error) throw new Error(error);
  }
  const snapshot = captureProjectExecution(draft.project, table, revision);
  if (snapshot.sourceTable.rows.length > simulationLimits.tableRows) {
    throw new Error(`Simulation tables are limited to ${simulationLimits.tableRows} rows.`);
  }
  const nodes = snapshot.programs.flatMap(program => program.nodes);
  const generated = new Set([...snapshot.nodes, ...snapshot.related.flatMap(item => item.nodes)]
    .filter(node => node.operator === 'table.generate-column').map(node => node.id));
  if (generated.size) {
    const { plan } = planProjectExecution(snapshot, {
      seed: 'simulation-v1', worlds: { id: 'simulation-worlds', keys: ['world:0'] },
    });
    const failure = plan.diagnostics.find(item => item.severity === 'error' && generated.has(item.node));
    if (failure) throw new Error(failure.message);
  }
  const defaultNode = snapshot.nodes.some(node => generated.has(node.id))
    ? snapshot.outputNode : (nodes.find(node => node.operation === 'generator.draw') ?? nodes.at(-1))?.id;
  if (!defaultNode) throw new Error('Add a simulation program for this table before running.');
  return {
    snapshot: structuredClone(snapshot), projectId: draft.project.id, projectRevision: draft.revision, jobId: (options.makeJobId ?? randomJobId)(),
    table, revision, defaultNode, seed: 'simulation-v1', count, batchSize, executionVersion, streamVersion, keyEncodingVersion,
  };
}

export function makeTablePreviewManifest(draft: Draft, table: TableId, revision: string, count: number, options: ManifestOptions = {}): SimulationManifest {
  validateSimulationBounds(count, 1);
  const snapshot = captureProjectExecution({ ...draft.project, programs: [] }, table, revision);
  return {
    snapshot, projectId: draft.project.id, projectRevision: draft.revision, jobId: (options.makeJobId ?? randomJobId)(),
    table, revision, defaultNode: snapshot.outputNode, seed: 'simulation-v1', count, batchSize: 1,
    executionVersion, streamVersion, keyEncodingVersion,
  };
}

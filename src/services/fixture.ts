import { defaultDistribution } from '../core/generators.ts';
import type { ColumnId, Draft, GeneratorId, InputTable, NodeId, PortId, ProgramId, Project, ProjectId, Revision, RowKey, ScenarioId, TableId } from '../model/project.ts';
import { hasDraftErrors, matchesDraft, type JobId, type RunIdentity, type RunRequest, type RunService } from './run.ts';

export const quickGeneratorId = 'quick-gaussian' as GeneratorId;
export const quickGeneratorNode = 'sample-attainment' as NodeId;
const sourcePort = 'source-table' as PortId;
const scenarioId = 'synthetic-base' as ScenarioId;
const tableId = 'synthetic-roster' as TableId;
const idColumn = 'source-id' as ColumnId;
const quotaColumn = 'quota' as ColumnId;

export function createSampleDraft(): Draft {
  return {
    revision: 1 as Revision,
    diagnostics: [],
    project: {
      id: 'synthetic-sample' as ProjectId,
      label: 'Synthetic sample',
      scenarios: [{ id: scenarioId, label: 'Synthetic base' }],
      policies: [],
      generators: [{ id: quickGeneratorId, label: 'Quick Gaussian starter', distribution: defaultDistribution('gaussian') }],
      tables: [{
        id: tableId,
        label: 'Sample sources',
        columns: [
          { id: idColumn, label: 'Source ID', type: 'text' },
          { id: quotaColumn, label: 'Quota', type: 'money', currency: 'USD' },
        ],
        keyColumn: idColumn,
        rows: [
          { key: '001' as RowKey, cells: { [idColumn]: '001', [quotaColumn]: 500 } },
          { key: '002' as RowKey, cells: { [idColumn]: '002', [quotaColumn]: 750 } },
        ],
      }],
      programs: [{
        id: 'sample-commercial' as ProgramId,
        kind: 'commercial',
        nodes: [{
          id: 'sample-source' as NodeId,
          label: 'Quota source',
          operation: 'table.column',
          ports: [
            { id: sourcePort, label: 'Sources', type: 'table', direction: 'input' },
            { id: 'quota-value' as PortId, label: 'Quota', type: 'money', direction: 'output' },
          ],
          references: [{ kind: 'table', id: tableId }],
          execution: { params: { column: quotaColumn }, tableInput: { port: sourcePort, table: tableId } },
        }],
        edges: [],
      }, {
        id: 'sample-stochastic' as ProgramId,
        kind: 'stochastic',
        nodes: [{
          id: quickGeneratorNode,
          label: 'Attainment generator',
          operation: 'generator.draw',
          ports: [
            { id: sourcePort, label: 'Sources', type: 'table', direction: 'input' },
            { id: 'attainment-value' as PortId, label: 'Attainment', type: 'ratio', direction: 'output' },
          ],
          references: [{ kind: 'generator', id: quickGeneratorId }],
          execution: { generator: { stream: 'attainment' }, tableInput: { port: sourcePort, table: tableId } },
        }],
        edges: [],
      }],
    },
  };
}

function withoutLabel<T extends { readonly label: string }>({ label, ...data }: T): Omit<T, 'label'> {
  return data;
}

const tableContent = (table: InputTable) => ({ ...withoutLabel(table), columns: table.columns.map(withoutLabel) });

function canonicalJson(content: unknown): string {
  return JSON.stringify(content, (_, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, (value as Record<string, unknown>)[key]]));
  });
}

function fixtureSignature(project: Project): string {
  const { tableGraph: _tableGraph, nodeNumbering: _nodeNumbering, ...fixtureProject } = withoutLabel(project);
  const content = {
    ...fixtureProject,
    generators: project.generators?.map(withoutLabel),
    tables: project.tables.map(tableContent),
    scenarios: project.scenarios.map(withoutLabel),
    programs: project.programs.map(program => ({
      ...program,
      nodes: program.nodes.map(node => ({ ...withoutLabel(node), ports: node.ports.map(withoutLabel) })),
    })),
  };
  return canonicalJson(content);
}

function isSourceOnlyGraph(project: Project): boolean {
  const graph = project.tableGraph;
  if (!graph) return true;
  return graph.nodes.length === project.tables.length && graph.revisions.length === project.tables.length &&
    project.tables.every(table => {
      const node = graph.nodes.find(item => item.tableId === table.id);
      const revision = graph.revisions.find(item => item.tableId === table.id);
      return node?.operation === 'source' && node.input === undefined && node.command === undefined && revision !== undefined &&
        revision.parent === undefined && node.output === revision.id && revision.nodeId === node.id &&
        graph.heads[table.id] === revision.id && canonicalJson(tableContent(revision.table)) === canonicalJson(tableContent(table));
    });
}

const fixture = createSampleDraft();
const suppliedProject = fixtureSignature(fixture.project);

export function sampleRequest(draft: Draft, jobId: JobId): RunRequest {
  return {
    jobId, projectId: draft.project.id, projectRevision: draft.revision,
    scenarioId, policyIds: [], sources: { kind: 'all' }, worlds: { kind: 'single', id: 'example-world' },
  };
}

export const fixtureService: RunService = {
  async run(request, draft, signal) {
    const identity: RunIdentity = {
      jobId: request.jobId, projectId: request.projectId, projectRevision: request.projectRevision,
    };
    await Promise.resolve();
    if (signal.aborted) return { ...identity, status: 'cancelled' };
    if (hasDraftErrors(draft)) return { ...identity, status: 'blocked', diagnostics: draft.diagnostics };
    if (!matchesDraft(request, draft)) {
      return { ...identity, status: 'blocked', diagnostics: [{
        severity: 'error', code: 'revision-mismatch', message: 'The request does not match this draft.',
      }] };
    }
    if (draft.revision !== fixture.revision || !isSourceOnlyGraph(draft.project) || fixtureSignature(draft.project) !== suppliedProject ||
        request.scenarioId !== scenarioId || request.policyIds.length !== 0 ||
        request.sources.kind !== 'all' || request.worlds.kind !== 'single' || request.worlds.id !== 'example-world') {
      return { ...identity, status: 'blocked', diagnostics: [{
        severity: 'error', code: 'fixture-unavailable', message: 'Only the unchanged synthetic sample has a fixture result.',
      }] };
    }
    return {
      ...identity, status: 'completed',
      result: {
        kind: 'fixture', label: 'Illustrative fixture result',
        description: 'This fixed example represents the synthetic base scenario. No simulation ran.',
      },
    };
  },
};

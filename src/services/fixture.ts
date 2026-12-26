import type { ColumnId, Draft, NodeId, PortId, ProgramId, Project, ProjectId, Revision, RowKey, ScenarioId, TableId } from '../model/project.ts';
import { hasDraftErrors, matchesDraft, type JobId, type RunIdentity, type RunRequest, type RunService } from './run.ts';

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
          operation: 'source',
          ports: [{ id: 'quota-value' as PortId, label: 'Quota', type: 'money', direction: 'output' }],
          references: [{ kind: 'table', id: tableId }],
        }],
        edges: [],
      }],
    },
  };
}

function withoutLabel<T extends { readonly label: string }>({ label, ...data }: T): Omit<T, 'label'> {
  return data;
}

function fixtureSignature(project: Project): string {
  const content = {
    ...withoutLabel(project),
    tables: project.tables.map(table => ({ ...withoutLabel(table), columns: table.columns.map(withoutLabel) })),
    scenarios: project.scenarios.map(withoutLabel),
    programs: project.programs.map(program => ({
      ...program,
      nodes: program.nodes.map(node => ({ ...withoutLabel(node), ports: node.ports.map(withoutLabel) })),
    })),
  };
  return JSON.stringify(content, (_, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, (value as Record<string, unknown>)[key]]));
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
    if (draft.revision !== fixture.revision || fixtureSignature(draft.project) !== suppliedProject ||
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

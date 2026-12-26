import type { Diagnostic, Draft, PolicyId, ProjectId, Revision, RowKey, ScenarioId } from '../model/project.ts';

declare const jobBrand: unique symbol;
export type JobId = string & { readonly [jobBrand]: true };
export type SourceScope = { readonly kind: 'all' } | { readonly kind: 'selected'; readonly keys: readonly RowKey[] };
export type WorldScope = { readonly kind: 'single'; readonly id: string } | { readonly kind: 'sample'; readonly count: number };
export interface RunIdentity {
  readonly jobId: JobId;
  readonly projectId: ProjectId;
  readonly projectRevision: Revision;
}
export interface RunRequest extends RunIdentity {
  readonly scenarioId: ScenarioId;
  readonly policyIds: readonly PolicyId[];
  readonly sources: SourceScope;
  readonly worlds: WorldScope;
}
export interface FixtureResult {
  readonly kind: 'fixture';
  readonly label: 'Illustrative fixture result';
  readonly description: string;
}
export type RunResponse = RunIdentity & (
  | { readonly status: 'completed'; readonly result: FixtureResult }
  | { readonly status: 'blocked' | 'failed'; readonly diagnostics: readonly Diagnostic[] }
  | { readonly status: 'cancelled' }
);
export interface RunService {
  run(request: RunRequest, draft: Draft, signal: AbortSignal): Promise<RunResponse>;
}
export type CompletedRun = Extract<RunResponse, { status: 'completed' }>;

export function matchesDraft(run: RunIdentity, draft: Draft): boolean {
  return run.projectId === draft.project.id && run.projectRevision === draft.revision;
}

export function hasDraftErrors(draft: Draft): boolean {
  return draft.diagnostics.some(diagnostic => diagnostic.severity === 'error');
}

export function acceptsResponse(response: RunResponse, active: RunIdentity | undefined, draft: Draft): boolean {
  return active !== undefined && response.jobId === active.jobId &&
    response.projectId === active.projectId && response.projectRevision === active.projectRevision &&
    matchesDraft(response, draft) && (response.status !== 'completed' || !hasDraftErrors(draft));
}

export function resultAge(result: CompletedRun, draft: Draft): 'current' | 'stale' {
  return matchesDraft(result, draft) && !hasDraftErrors(draft) ? 'current' : 'stale';
}

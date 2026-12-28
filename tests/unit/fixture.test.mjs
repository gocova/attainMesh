import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSampleDraft, fixtureService, sampleRequest } from '../../src/services/fixture.ts';
import { acceptsResponse, resultAge } from '../../src/services/run.ts';

const signal = () => new AbortController().signal;

test('sample keeps leading zero keys and returns only the labeled fixture result', async () => {
  const draft = createSampleDraft();
  assert.deepEqual(draft.project.tables[0].rows.map(row => row.key), ['001', '002']);
  assert.deepEqual(draft.project.programs[0].nodes[0].references, [{ kind: 'table', id: 'synthetic-roster' }]);
  const request = sampleRequest(draft, 'sample-job');
  assert.deepEqual(await fixtureService.run(request, draft, signal()), {
    jobId: 'sample-job', projectId: 'synthetic-sample', projectRevision: 1, status: 'completed',
    result: {
      kind: 'fixture', label: 'Illustrative fixture result',
      description: 'This fixed example represents the synthetic base scenario. No simulation ran.',
    },
  });
});

test('invalid draft preserves diagnostics and a mismatched request is blocked', async () => {
  const draft = createSampleDraft();
  const request = sampleRequest(draft, 'blocked-job');
  const diagnostics = [{ severity: 'error', code: 'missing-key', message: 'A source key is missing.' }];
  const invalid = await fixtureService.run(request, { ...draft, diagnostics }, signal());
  assert.equal(invalid.status, 'blocked');
  assert.deepEqual(invalid.diagnostics, diagnostics);
  const mismatch = await fixtureService.run(request, { ...draft, revision: 2 }, signal());
  assert.equal(mismatch.status, 'blocked');
  assert.equal(mismatch.diagnostics[0].code, 'revision-mismatch');
});

test('edited input and unsupported world scope never receive fixture results', async () => {
  const draft = createSampleDraft();
  const request = sampleRequest(draft, 'edited-job');
  const [table] = draft.project.tables;
  const [first, second] = table.rows;
  const edited = {
    ...draft,
    project: { ...draft.project, tables: [{ ...table, rows: [{ ...first, cells: { ...first.cells, quota: 501 } }, second] }] },
  };
  const revised = { ...draft, revision: 2 };
  const requests = [
    [request, edited],
    [sampleRequest(revised, 'revised-job'), revised],
    [{ ...request, worlds: { kind: 'sample', count: 10 } }, draft],
    [{ ...request, worlds: { kind: 'single', id: 'another-world' } }, draft],
    [{ ...request, sources: { kind: 'selected', keys: ['001'] } }, draft],
    [{ ...request, scenarioId: 'different-scenario' }, draft],
    [{ ...request, policyIds: ['another-policy'] }, draft],
  ];
  for (const [candidate, input] of requests) {
    const response = await fixtureService.run(candidate, input, signal());
    assert.equal(response.status, 'blocked');
    assert.equal(response.diagnostics[0].code, 'fixture-unavailable');
  }
});

test('display names and object key order leave the synthetic fixture eligible', async () => {
  const draft = createSampleDraft();
  const [table] = draft.project.tables;
  const [first, second] = table.rows;
  const renamed = {
    ...draft,
    project: {
      ...draft.project,
      label: 'Renamed sample',
      generators: draft.project.generators.map(asset => ({ ...asset, label: 'Renamed generator' })),
      tables: [{
        ...table,
        label: 'Renamed roster',
        rows: [{ cells: { quota: 500, 'source-id': '001' }, key: first.key }, second],
      }],
    },
  };
  const request = sampleRequest(draft, 'presentation-job');
  const original = await fixtureService.run(request, draft, signal());
  assert.equal(original.status, 'completed');
  assert.deepEqual(await fixtureService.run(request, renamed, signal()), original);
});

test('cancellation before the fixture resolves yields a matched cancellation only', async () => {
  const draft = createSampleDraft();
  const request = sampleRequest(draft, 'cancelled-job');
  const cancellation = new AbortController();
  const response = fixtureService.run(request, draft, cancellation.signal);
  cancellation.abort();
  assert.deepEqual(await response, {
    jobId: request.jobId, projectId: request.projectId, projectRevision: request.projectRevision, status: 'cancelled',
  });
});

test('late response cannot replace the active job and older results are stale', async () => {
  const draft = createSampleDraft();
  const request = sampleRequest(draft, 'finished-job');
  const response = await fixtureService.run(request, draft, signal());
  assert.equal(response.status, 'completed');
  assert.equal(acceptsResponse(response, request, draft), true);
  assert.equal(acceptsResponse(response, undefined, draft), false);
  assert.equal(acceptsResponse(response, sampleRequest(draft, 'new-job'), draft), false);
  const revised = { ...draft, revision: 2 };
  assert.equal(acceptsResponse(response, request, revised), false);
  const otherProject = { ...draft, project: { ...draft.project, id: 'another' } };
  assert.equal(acceptsResponse(response, request, otherProject), false);
  assert.equal(acceptsResponse(response, { ...request, projectId: otherProject.project.id }, draft), false);
  assert.equal(resultAge(response, draft), 'current');
  assert.equal(resultAge(response, revised), 'stale');
  assert.equal(resultAge(response, otherProject), 'stale');
});

test('an invalid current draft rejects a late completion and still accepts its diagnostics', async () => {
  const draft = createSampleDraft();
  const request = sampleRequest(draft, 'validation-job');
  const response = await fixtureService.run(request, draft, signal());
  assert.equal(response.status, 'completed');
  const diagnostics = [{ severity: 'error', code: 'missing-key', message: 'A source key is missing.' }];
  const invalid = { ...draft, diagnostics };
  const blocked = await fixtureService.run(request, invalid, signal());
  assert.equal(blocked.status, 'blocked');
  assert.equal(acceptsResponse(blocked, request, invalid), true);
  assert.equal(acceptsResponse(response, request, invalid), false);
  assert.equal(resultAge(response, invalid), 'stale');
  const warningOnly = { ...draft, diagnostics: [{ ...diagnostics[0], severity: 'warning' }] };
  assert.equal(acceptsResponse(response, request, warningOnly), true);
  assert.equal(resultAge(response, warningOnly), 'current');
});

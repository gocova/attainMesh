import { expect, test } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { createSampleDraft } from '../../src/services/fixture.ts';
import { seedTableGraph, getTableRevision } from '../../src/model/table-graph.ts';
import { makeManifest } from '../../src/services/simulation-manifest.ts';

test('commercial worker batches and replay agree on published amount and allocation', async ({ page }) => {
  const draft = createSampleDraft() as any;
  draft.project.tables[0].rows[0].cells.quota = 100;
  draft.project.tables[0].rows[1].cells.quota = 200;
  draft.project.generators[0].distribution = { kind: 'fixed', parameters: { value: 0.8 } };
  draft.project.tables.push({ id: 'estimates', label: 'Estimates', keyColumn: 'estimate-id', columns: [
    { id: 'estimate-id', label: 'ID', type: 'text' }, { id: 'estimate-value', label: 'Estimate', type: 'money', currency: 'USD' },
  ], rows: [
    { key: 'one', cells: { 'estimate-id': '001', 'estimate-value': 12 } },
    { key: 'two', cells: { 'estimate-id': '002', 'estimate-value': 0 } },
  ] });
  draft.project.tables.push({ id: 'portfolio-estimates', label: 'Portfolio estimates', keyColumn: 'portfolio',
    columns: [{ id: 'portfolio', label: 'Portfolio', type: 'text' }, { id: 'estimate', label: 'Estimate', type: 'money', currency: 'USD' }],
    rows: [{ key: 'A', cells: { portfolio: 'A', estimate: 50 } },
      { key: 'B', cells: { portfolio: 'B', estimate: 90 } }, { key: 'C', cells: { portfolio: 'C', estimate: 170 } }],
  });
  const quota = draft.project.programs[0].nodes[0];
  const ratio = draft.project.programs[1].nodes[0];
  ratio.execution.generator.overrides = [{ source: '002', fields: [{ path: [], kind: 'fixed', parameters: { value: 1.1 } }] }];
  const port = (id: string, direction: string, type: string) => ({ id, label: id, direction, type });
  const node = (id: string, operation: string, inputs: string[], output: string, params = {}) => ({
    id, label: id, operation, ports: [...inputs.map(type => port(type, 'input', type)), port('out', 'output', output)], references: [], execution: { params },
  });
  const published = node('amount-published', 'publish', ['money'], 'money', { publicationName: 'revenue', publicationScope: 'source' });
  const ratioPublished = node('ratio-published', 'publish', ['ratio'], 'ratio');
  const multiply = node('realized', 'multiply', ['money', 'ratio'], 'money');
  draft.project.tables.push({ id: 'links', label: 'Links', keyColumn: 'link-id', columns: [
    { id: 'link-id', label: 'ID', type: 'text' }, { id: 'from', label: 'From', type: 'text' },
    { id: 'to', label: 'To', type: 'text' }, { id: 'weight', label: 'Weight', type: 'ratio' },
  ], rows: [
    { key: '1', cells: { 'link-id': '1', from: '001', to: 'A', weight: 0.5 } },
    { key: '2', cells: { 'link-id': '2', from: '001', to: 'B', weight: 0.5 } },
    { key: '3', cells: { 'link-id': '3', from: '002', to: 'B', weight: 0.25 } },
    { key: '4', cells: { 'link-id': '4', from: '002', to: 'C', weight: 0.75 } },
  ] });
  const links = { id: 'links-view', label: 'Relationships', operation: 'table.view',
    ports: [port('input', 'input', 'table'), port('out', 'output', 'table')], references: [],
    execution: { tableInput: { port: 'input', table: 'links' } } };
  const allocate = node('attributed', 'allocate.table', ['money', 'table'], 'money', { tableRelationship: {
    target: { id: 'portfolio', keys: ['A', 'B', 'C'] }, sourceKey: 'from', targetKey: 'to', weight: 'weight', missing: 'error',
  } });
  const edge = (id: string, from: string, fromPort: string, to: string, toPort: string) =>
    ({ id, from: { node: from, port: fromPort }, to: { node: to, port: toPort } });
  const tableId = draft.project.tables[0].id;
  const estimateView = { id: 'estimate-view', label: 'Estimates', operation: 'table.view',
    ports: [port('input', 'input', 'table'), port('out', 'output', 'table')], references: [],
    execution: { tableInput: { port: 'input', table: 'estimates' } } };
  const joined = { id: 'joined', label: 'Join', operation: 'table.lookup',
    ports: [port('left', 'input', 'table'), port('right', 'input', 'table'), port('out', 'output', 'table')],
    references: [], execution: { tableInput: { port: 'left', table: tableId }, params: { tableLookup: {
      leftKey: 'source-id', rightKey: 'estimate-id', columns: [{ source: 'estimate-value', output: 'estimate', label: 'Estimate' }], missing: 'null',
    } } } };
  const projection = { id: 'joined-value', label: 'Joined value', operation: 'table.column',
    ports: [port('table', 'input', 'table'), port('out', 'output', 'money')], references: [], execution: { params: { column: 'estimate' } } };
  const portfolio = { id: 'portfolio-source', label: 'Portfolio estimates', operation: 'table.column',
    ports: [port('table', 'input', 'table'), port('out', 'output', 'money')], references: [],
    execution: { tableInput: { port: 'table', table: 'portfolio-estimates' }, params: { column: 'estimate' } } };
  const align = node('aligned-estimate', 'lookup', ['money'], 'money', { lookup: {
    target: { id: 'portfolio', keys: ['A', 'B', 'C'] }, missing: 'error',
    keys: ['A', 'B', 'C'].map(key => ({ source: key, target: key })),
  } });
  const maximum = { id: 'credited', label: 'Credited', operation: 'max',
    ports: [port('allocated', 'input', 'money'), port('estimated', 'input', 'money'), port('out', 'output', 'money')],
    references: [], execution: {} };
  const group = node('rollup', 'group.sum', ['money'], 'money', { relationship: {
    target: { id: 'regions', keys: ['north', 'south'] }, missing: 'error', links: [
      { source: 'A', target: 'north', weight: 1 }, { source: 'B', target: 'north', weight: 1 },
      { source: 'C', target: 'south', weight: 1 },
    ],
  } });
  draft.project.programs = [{ id: 'commercial-fixture', kind: 'stochastic',
    nodes: [quota, ratio, ratioPublished, multiply, published, links, allocate, estimateView, joined, projection, portfolio, align, maximum, group],
    edges: [
      edge('r', ratio.id, 'attainment-value', ratioPublished.id, 'ratio'),
      edge('q', quota.id, 'quota-value', multiply.id, 'money'),
      edge('m', ratioPublished.id, 'out', multiply.id, 'ratio'),
      edge('a', multiply.id, 'out', published.id, 'money'),
      edge('b', published.id, 'out', allocate.id, 'money'),
      edge('links', links.id, 'out', allocate.id, 'table'),
      edge('view', estimateView.id, 'out', joined.id, 'right'),
      edge('join', joined.id, 'out', projection.id, 'table'),
      edge('portfolio', portfolio.id, 'out', align.id, 'money'),
      edge('allocated', allocate.id, 'out', maximum.id, 'allocated'),
      edge('estimated', align.id, 'out', maximum.id, 'estimated'),
      edge('group', maximum.id, 'out', group.id, 'money'),
    ],
  }, { id: 'policy', kind: 'policy', nodes: [{
    id: 'consume', label: 'Published amount', operation: 'consume',
    ports: [port('out', 'output', 'money')], references: [], execution: { params: { publicationName: 'revenue', publicationScope: 'source' } },
  }, {
    id: 'rate', label: 'Rate', operation: 'constant', ports: [port('out', 'output', 'ratio')], references: [],
    execution: { params: { constant: { value: 0.1, unit: 'ratio' } } },
  }, {
    id: 'policy-amount', label: 'Policy amount', operation: 'multiply',
    ports: [port('amount', 'input', 'money'), port('rate', 'input', 'ratio'), port('out', 'output', 'money')], references: [], execution: {},
  }], edges: [
    edge('policy-source', 'consume', 'out', 'policy-amount', 'amount'),
    edge('policy-rate', 'rate', 'out', 'policy-amount', 'rate'),
  ] }, { id: 'policy-disabled', kind: 'policy', nodes: [{
    id: 'consume-disabled', label: 'Published amount', operation: 'consume',
    ports: [port('out', 'output', 'money')], references: [], execution: { params: { publicationName: 'revenue', publicationScope: 'source' } },
  }, {
    id: 'disabled-rate', label: 'Disabled rate', operation: 'constant',
    ports: [port('out', 'output', 'ratio')], references: [], execution: { params: { constant: { value: 0, unit: 'ratio' } } },
  }, {
    id: 'disabled-amount', label: 'Disabled policy', operation: 'multiply',
    ports: [port('amount', 'input', 'money'), port('rate', 'input', 'ratio'), port('out', 'output', 'money')], references: [], execution: {},
  }], edges: [
    edge('disabled-source', 'consume-disabled', 'out', 'disabled-amount', 'amount'),
    edge('disabled-rate-edge', 'disabled-rate', 'out', 'disabled-amount', 'rate'),
  ] }];
  let id = 0;
  const seeded = seedTableGraph(draft, () => `fixture-${++id}`);
  const table = seeded.project.tables[0].id;
  const revision = getTableRevision(seeded, table)!;
  const manifest = makeManifest(seeded, table, revision.id, 2, 2);
  const workerPath = '/assets/' + readdirSync('dist/assets').find(name => /^simulation-worker-.*\.js$/.test(name));
  await page.goto('/');
  const result = await page.evaluate(async ({ workerPath, manifest }) => {
    const call = (request: unknown) => new Promise<any>((resolve, reject) => {
      const worker = new Worker(workerPath, { type: 'module' });
      worker.onerror = event => reject(new Error(event.message));
      worker.onmessage = event => {
        if (event.data.kind === 'progress') return;
        worker.terminate();
        if (event.data.kind === 'error') reject(new Error(event.data.message));
        else resolve(event.data);
      };
      worker.postMessage(request);
    });
    const run = await call({ kind: 'run', manifest });
    const replay = await call({ kind: 'replay', manifest, world: 1, target: 'attributed' });
    const partitioned = await call({ kind: 'run', manifest: { ...manifest, batchSize: 1 } });
    const joined = await call({ kind: 'replay', manifest, world: 1, target: 'joined-value' });
    const consumed = await call({ kind: 'replay', manifest, world: 1, target: 'consume' });
    const policy = await call({ kind: 'replay', manifest, world: 1, target: 'policy-amount' });
    const disabled = await call({ kind: 'replay', manifest, world: 1, target: 'disabled-amount' });
    return { run, replay, partitioned, joined, consumed, policy, disabled };
  }, { workerPath, manifest });
  const output = result.run.lastWorld.find((entry: any) => entry.node === 'attributed');
  expect(output.values[0]).toBeCloseTo(40);
  expect(output.values[1]).toBeCloseTo(95);
  expect(output.values[2]).toBeCloseTo(165);
  expect(result.replay.value).toEqual(output);
  expect(result.partitioned.lastWorld.find((entry: any) => entry.node === 'attributed')).toEqual(output);
  expect(result.joined.value.values).toEqual([12, 0]);
  expect(result.consumed.value.values[0]).toBeCloseTo(80);
  expect(result.consumed.value.values[1]).toBeCloseTo(220);
  expect(result.policy.value.values[0]).toBeCloseTo(8);
  expect(result.policy.value.values[1]).toBeCloseTo(22);
  expect(result.disabled.value.values).toEqual([0, 0]);
  expect(result.run.lastWorld.find((entry: any) => entry.node === 'policy-amount')).toEqual(result.policy.value);
  expect(result.run.lastWorld.find((entry: any) => entry.node === 'disabled-amount')).toEqual(result.disabled.value);
  const rollup = result.run.lastWorld.find((entry: any) => entry.node === 'rollup');
  expect(rollup.values[0]).toBeCloseTo(145);
  expect(rollup.values[1]).toBeCloseTo(170);
  const amounts = result.run.lastWorld.find((entry: any) => entry.node === 'amount-published');
  expect(amounts.values[0]).toBeCloseTo(80);
  expect(amounts.values[1]).toBeCloseTo(220);
  console.log(JSON.stringify({ elapsed: result.run.elapsed, peakBytes: result.run.peakBytes }));
});

test('integrated v0.4 policy golden agrees across browser batch and replay', async ({ page }) => {
  const { pairedPolicyFixture } = await import('../fixtures/paired-policy-0a.mjs');
  const { seeded, table, revision } = pairedPolicyFixture();
  const manifest = makeManifest(seeded, table.id, revision.id, 2, 2);
  const workerPath = '/assets/' + readdirSync('dist/assets').find(name => /^simulation-worker-.*\.js$/.test(name));
  await page.goto('/');
  const result = await page.evaluate(async ({ manifest, workerPath }) => {
    function call(request: unknown) {
      return new Promise<any>((resolve, reject) => {
        const worker = new Worker(workerPath, { type: 'module' });
        worker.onerror = event => { worker.terminate(); reject(new Error(event.message)); };
        worker.onmessage = event => {
          if (event.data.kind === 'progress') return;
          worker.terminate();
          if (event.data.kind === 'error') reject(new Error(event.data.message));
          else resolve(event.data);
        };
        worker.postMessage(request);
      });
    }
    const targets = ['total-payout', 'variant-without-team', 'standard-exposure', 'variant-disabled-exposure'];
    return Promise.all(targets.map(async target => {
      const requested = { ...manifest, defaultNode: target };
      const run = await call({ kind: 'run', manifest: requested });
      const partitioned = await call({ kind: 'run', manifest: { ...requested, batchSize: 1 } });
      const replay = await call({ kind: 'replay', manifest: requested, world: 1, target });
      const firstWorld = await call({ kind: 'replay', manifest: requested, world: 0, target });
      return { run, partitioned, replay, firstWorld };
    }));
  }, { manifest, workerPath });
  const expected = [35.15, 29.55, 0.05, -5.55];
  result.forEach(({ run, partitioned, replay, firstWorld }, index) => {
    const value = replay.value;
    expect(value.values[0]).toBeCloseTo(expected[index], 9);
    expect(run.lastWorld[0]).toEqual(value);
    expect(partitioned.lastWorld[0]).toEqual(value);
    expect(firstWorld.value).toEqual(value);
  });
  expect(result[1].replay.value.values[0] - result[0].replay.value.values[0]).toBeCloseTo(-5.60, 9);
  expect(result[3].replay.value.values[0] - result[2].replay.value.values[0]).toBeCloseTo(-5.60, 9);
  console.log(JSON.stringify({ policyWorkerMs: result[0].run.elapsed, peakNumericBytes: result[0].run.peakBytes }));
});

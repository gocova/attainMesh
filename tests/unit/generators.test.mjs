import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compileDistribution, defaultDistribution, gaussianTheory, keyEncodingVersion, previewDistribution,
  previewSeed, resolveDistribution, routeBranch, routingBoundaries, streamVersion, validateDistribution,
} from '../../src/core/generators.ts';
import { executeUnified } from '../../src/core/unified.ts';
import { commitGeneratorCommand, resolveGenerator } from '../../src/model/generator.ts';
import { compileProjectExecution, commitTableCommand, getTableRevision, seedTableGraph } from '../../src/model/table-graph.ts';
import { createSampleDraft, quickGeneratorId, quickGeneratorNode } from '../../src/services/fixture.ts';

const address = { seed: 'acceptance-v1', binding: 'draw', source: '001', stream: 'attainment' };
const near = (actual, expected, tolerance) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected} by more than ${tolerance}`);
const withParameters = (distribution, parameters) => ({ ...distribution, parameters: { ...distribution.parameters, ...parameters } });
const fixture = kind => defaultDistribution(kind);
const sample = (configuration, count = 40000) => {
  const draw = compileDistribution(configuration, address);
  const routes = { under: 0, core: 0, over: 0 };
  const values = Array.from({ length: count }, (_, i) => draw(`world:${i}`, 0, (branch, depth) => {
    if (depth === 0) routes[branch]++;
  }));
  const mean = values.reduce((sum, x) => sum + x, 0) / count;
  return {
    values, mean, variance: values.reduce((sum, x) => sum + (x - mean) ** 2, 0) / count,
    geOne: values.filter(x => x >= 1).length / count, zeros: values.filter(x => x === 0).length / count, routes,
  };
};

test('versioned key encoding preserves golden uniform addresses and distinguishes each identity coordinate', () => {
  assert.equal(streamVersion, 'addressed-u52-v1');
  assert.equal(keyEncodingVersion, 'json-utf16-v1');
  const config = fixture('uniform');
  const uniform = compileDistribution(config, address);
  assert.deepEqual([0, 1, 2].map(i => uniform(`world:${i}`, 0)), [0.14177906724481393, 0.43056141481640064, 0.9911547301881719]);
  const draw = uniform('world:0', 0);
  for (const key of Object.keys(address)) assert.notEqual(compileDistribution(config, { ...address, [key]: address[key] + '!' })('world:0', 0), draw);
  assert.notEqual(uniform('world:1', 0), draw);
  assert.notEqual(uniform('world:0', 2 ** 32), draw);
  assert.notEqual(uniform('world:0', 1), draw);
  assert.notEqual(compileDistribution(config, { ...address, source: 'a:b', stream: 'c' })('x', 0),
    compileDistribution(config, { ...address, source: 'a', stream: 'b:c' })('x', 0));
  assert.notEqual(uniform('\ud800', 0), uniform('\ufffd', 0));
  for (const index of [-1, 0.1, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => uniform('world', index), /index/);
  assert.throws(() => uniform('', 0), /world/);
});

test('fixed, Gaussian, scaled Beta, shifted Lognormal and Uniform meet independent distribution checks', () => {
  const fixed = withParameters(fixture('fixed'), { value: -2 });
  assert.deepEqual(sample(fixed, 4).values, [-2, -2, -2, -2]);
  const raw = withParameters(fixture('gaussian'), { center: 0, sd: 1, clampZero: false });
  const clamped = withParameters(raw, { clampZero: true });
  const gaussian = sample(raw);
  // Roughly five standard errors for 40,000 independent observations.
  near(gaussian.mean, 0, 0.025);
  near(gaussian.variance, 1, 0.036);
  const floor = sample(clamped);
  assert.deepEqual(floor.values, gaussian.values.map(x => Math.max(0, x)));
  near(floor.zeros, 0.5, 0.013);
  near(floor.mean, 1 / Math.sqrt(2 * Math.PI), 0.015);
  near(floor.variance, 0.5 - 1 / (2 * Math.PI), 0.022);
  for (const center of [-1, 0, 1]) {
    assert.equal(sample(withParameters(raw, { center, sd: 0 }), 1).values[0], center);
    assert.equal(sample(withParameters(clamped, { center, sd: 0 }), 1).values[0], Math.max(0, center));
  }
  const theory = gaussianTheory(fixture('gaussian').parameters);
  assert.equal(theory.atLeastOne, 0.5);
  near(theory.zeroMass, 2.8665157188e-7, 5e-14);
  near(theory.mean, 1.000000010692331, 1e-12);
  near(theory.p10, 0.7436896868910799, 1e-12);
  assert.equal(theory.median, 1);
  near(theory.p90, 1.2563103131089201, 1e-12);
  assert.equal(gaussianTheory(clamped.parameters).p10, 0);
  near(gaussianTheory(clamped.parameters).sd, Math.sqrt(0.5 - 1 / (2 * Math.PI)), 1e-12);

  for (const [alpha, beta, lower, upper] of [[2, 2, 0.6, 0.9], [0.5, 3, -2, 5]]) {
    const result = sample(withParameters(fixture('beta'), { alpha, beta, lower, upper }));
    const variance = (upper - lower) ** 2 * alpha * beta / ((alpha + beta) ** 2 * (alpha + beta + 1));
    near(result.mean, lower + (upper - lower) * alpha / (alpha + beta), 6 * Math.sqrt(variance / 40000));
    near(result.variance, variance, 0.04 * variance);
    assert.ok(result.values.every(x => x >= lower && x <= upper));
  }
  const lognormal = sample(fixture('lognormal'));
  near(lognormal.mean, 1.2, 0.003);
  near(lognormal.variance, 0.01, 0.00075);
  assert.ok(lognormal.values.every(x => x > 1.05));
  assert.deepEqual(sample(withParameters(fixture('lognormal'), { lower: 2, mean: 3, sd: 0 }), 3).values, [5, 5, 5]);
  const uniform = sample(withParameters(fixture('uniform'), { lower: 2, upper: 8 }));
  near(uniform.mean, 5, 0.045);
  near(uniform.variance, 3, 0.07);
  assert.ok(uniform.values.every(x => x > 2 && x < 8));
});

test('routing uses half-open boundaries, skips zero shares and isolates nested branch streams', () => {
  const router = fixture('router');
  const limits = routingBoundaries(router.parameters);
  assert.deepEqual([0, 0.149999, 0.15, 0.899999, 0.9, 1 - Number.EPSILON].map(u => routeBranch(limits, u)),
    ['under', 'under', 'core', 'core', 'over', 'over']);
  for (const [pUnder, pOver, expected] of [[0, 0, 'core'], [0, 1, 'over'], [1, 0, 'under']]) {
    const edges = routingBoundaries({ pUnder, pOver });
    assert.equal(routeBranch(edges, 0), expected);
    assert.equal(routeBranch(edges, 1 - Number.EPSILON), expected);
  }
  assert.equal(routeBranch(routingBoundaries({ pUnder: 0.15, pOver: 0.85 }), 0.15), 'over');
  for (const u of [-0.1, 1, NaN]) assert.throws(() => routeBranch(limits, u), /uniform/);
  const result = sample(router);
  const expectedMean = 0.15 * 0.75 + 0.75 * 0.975 + 0.1 * 1.2;
  // The core Beta(2,2) CDF at normalized attainment 2/3 is 20/27.
  near(result.geOne, 0.1 + 0.75 * 7 / 27, 0.012);
  near(result.mean, expectedMean, 0.004);
  near(result.routes.under / 40000, 0.15, 0.009);
  near(result.routes.core / 40000, 0.75, 0.011);
  near(result.routes.over / 40000, 0.1, 0.008);

  const nested = { ...router, branches: { ...router.branches, under: router } };
  const singleBranch = withParameters(nested, { pUnder: 1, pOver: 0 });
  const base = compileDistribution(nested, address), changed = compileDistribution(singleBranch, address);
  for (let i = 0; i < 256; i++) {
    const visited = [];
    const world = `world:${i}`;
    const value = base(world, 0, branch => visited.push(branch));
    if (visited[0] === 'under') {
      const after = [];
      assert.equal(changed(world, 0, branch => after.push(branch)), value);
      assert.deepEqual(after, visited);
      assert.equal(visited.length, 2);
    }
  }
});

test('invalid parameters and incompatible overrides fail without mutating the asset', () => {
  for (const [kind, fields] of [
    ['fixed', { value: Infinity }], ['gaussian', { sd: -1 }], ['gaussian', { clampZero: 1 }],
    ['beta', { alpha: 0 }], ['beta', { upper: 0.6 }], ['uniform', { lower: 9 }],
    ['lognormal', { mean: 0 }], ['lognormal', { sd: -1 }], ['router', { pUnder: 0.8, pOver: 0.3 }],
  ]) assert.throws(() => validateDistribution(withParameters(fixture(kind), fields)));
  const router = fixture('router');
  const override = { path: ['under'], kind: 'beta', parameters: { alpha: 3 } };
  const resolved = resolveDistribution(router, [override]);
  assert.deepEqual(resolved.branches.under.parameters, { alpha: 3, beta: 2, lower: 0.6, upper: 0.9 });
  assert.equal(router.branches.under.parameters.alpha, 2);
  assert.throws(() => resolveDistribution(router, [override, override]), /one source override/);
  assert.throws(() => resolveDistribution(router, [{ ...override, path: ['under', 'core'] }]), /missing branch/);
  const nested = { ...router, branches: { ...router.branches, under: router } };
  assert.throws(() => resolveDistribution(nested, [{ ...override, path: ['under/core'] }]), /branch names/);
  assert.throws(() => resolveDistribution(router, [{ ...override, kind: 'uniform', parameters: { lower: 0 } }]), /must match/);
  assert.throws(() => resolveDistribution(router, [{ ...override, parameters: { typo: 2 } }]), /parameters/);
  const overflow = withParameters(fixture('uniform'), { lower: -Number.MAX_VALUE, upper: Number.MAX_VALUE });
  assert.throws(() => validateDistribution(overflow), /finite span/);
  const extreme = withParameters(fixture('lognormal'), { lower: Number.MAX_VALUE, mean: Number.MAX_VALUE, sd: 0 });
  assert.throws(() => validateDistribution(extreme), /finite/);
});

let sequence = 0;
const makeId = () => `generator-fixture-${++sequence}`;
const seeded = (rows = createSampleDraft().project.tables[0].rows, project = createSampleDraft().project) =>
  seedTableGraph({ ...createSampleDraft(), project: { ...project, tables: [{ ...project.tables[0], rows }] } }, makeId);
function run(draft, keys, seed = previewSeed) {
  const table = draft.project.tables[0].id;
  const revision = getTableRevision(draft, table);
  const compiled = compileProjectExecution(draft.project, table, revision.id, { seed, worlds: { id: 'worlds', keys } });
  return executeUnified(compiled.plan, new Map([[compiled.sourceId, { kind: 'table', table: compiled.sourceTable }]]));
}
function draws(draft, worlds) {
  const result = run(draft, worlds);
  assert.deepEqual(result.diagnostics, []);
  const output = result.outputs.get(quickGeneratorNode).column;
  assert.ok(output.validity.every(valid => valid === 1));
  const keys = output.schema.entity.keys;
  return Object.fromEntries(worlds.flatMap((world, w) => keys.map((source, s) => [JSON.stringify([world, source]), output.values[w * keys.length + s]])));
}

test('canonical generator output is invariant by world and source across reordering, insertion, filtering and batches', () => {
  const starter = seeded();
  const rows = starter.project.tables[0].rows;
  const worlds = ['preview:0', 'preview:1', 'preview:2', 'preview:3'];
  const full = draws(starter, worlds);
  assert.deepEqual({ ...draws(starter, worlds.slice(0, 1)), ...draws(starter, worlds.slice(1)) }, full);
  const inserted = seeded([rows[1], { key: 'unrelated', cells: { 'source-id': 'unrelated', quota: 5 } }, rows[0]]);
  const reordered = draws(inserted, worlds.toReversed());
  for (const [address, value] of Object.entries(full)) assert.equal(reordered[address], value);
  const table = getTableRevision(starter, starter.project.tables[0].id);
  const filtered = commitTableCommand(starter, table.tableId, table.id, { kind: 'filter', column: 'source-id', operator: 'eq', value: '001' }, makeId);
  const reduced = draws(filtered, worlds);
  assert.equal(Object.keys(reduced).length, worlds.length);
  for (const [address, value] of Object.entries(reduced)) assert.equal(value, full[address]);
});

test('fixed source overrides feed world-major money arithmetic through the project compiler', () => {
  const initial = seeded();
  const [commercial, stochastic] = initial.project.programs;
  const [quota] = commercial.nodes;
  const [draw] = stochastic.nodes;
  const revenue = {
    id: 'revenue', label: 'Revenue', operation: 'multiply', references: [], execution: {},
    ports: [
      { id: 'quota-in', type: 'money', direction: 'input' },
      { id: 'draw-in', type: 'ratio', direction: 'input' },
      { id: 'revenue-out', type: 'money', direction: 'output' },
    ],
  };
  const configured = { ...initial, project: { ...initial.project, programs: [{
    ...stochastic,
    nodes: [quota, draw, revenue],
    edges: [
      { id: 'quota-edge', from: { node: quota.id, port: 'quota-value' }, to: { node: revenue.id, port: 'quota-in' } },
      { id: 'draw-edge', from: { node: draw.id, port: 'attainment-value' }, to: { node: revenue.id, port: 'draw-in' } },
    ],
  }] } };
  const fixed = commitGeneratorCommand(configured, { kind: 'save-generator', asset: {
    id: quickGeneratorId, label: 'Fixed attainment', distribution: fixture('fixed'),
  } });
  const overridden = commitGeneratorCommand(fixed, { kind: 'source-override', node: draw.id, override: {
    source: '002', fields: [{ path: [], kind: 'fixed', parameters: { value: 1.5 } }],
  } });
  const result = run(overridden, ['first', 'second']);
  assert.deepEqual(result.diagnostics, []);
  const output = result.outputs.get(revenue.id).column;
  assert.equal(output.schema.unit, 'USD');
  assert.deepEqual(output.schema.entity.keys, ['001', '002']);
  assert.deepEqual(output.schema.world.keys, ['first', 'second']);
  assert.deepEqual([...output.values], [500, 1125, 500, 1125]);
  assert.deepEqual([...output.validity], [1, 1, 1, 1]);
});

test('asset assignment, fieldwise overrides, and reproducible preview share the canonical draw path', () => {
  const initial = seeded();
  const worlds = ['preview:0', 'preview:1', 'preview:2', 'preview:3', 'preview:4'];
  const before = draws(initial, worlds);
  const alternate = { id: 'another-asset', label: 'Another asset', distribution: fixture('gaussian') };
  const withAsset = commitGeneratorCommand(initial, { kind: 'save-generator', asset: alternate });
  assert.deepEqual(draws(withAsset, worlds), before);
  const assigned = commitGeneratorCommand(withAsset, { kind: 'assign-generator', node: quickGeneratorNode, asset: alternate.id });
  assert.deepEqual(draws(assigned, worlds), before);
  const overridden = commitGeneratorCommand(assigned, {
    kind: 'source-override', node: quickGeneratorNode, override: { source: '001', fields: [
      { path: [], kind: 'gaussian', parameters: { center: 0.5, sd: 0 } },
    ] },
  });
  assert.equal(overridden.project.tableGraph, initial.project.tableGraph);
  assert.equal(overridden.revision, initial.revision + 3);
  const live = draws(overridden, worlds);
  for (const world of worlds) {
    assert.equal(live[JSON.stringify([world, '001'])], 0.5);
    assert.equal(live[JSON.stringify([world, '002'])], before[JSON.stringify([world, '002'])]);
  }
  const node = overridden.project.programs.find(program => program.kind === 'stochastic').nodes[0];
  const resolved = resolveGenerator(overridden.project, node);
  assert.equal(resolved.bySource.get('001').parameters.clampZero, true);
  const previewAddress = { seed: previewSeed, binding: node.id, stream: resolved.stream, source: '002' };
  const preview = previewDistribution(resolved.asset.distribution, previewAddress);
  assert.deepEqual(preview.first, worlds.map(world => live[JSON.stringify([world, '002'])]));
  assert.deepEqual(previewDistribution(resolved.asset.distribution, previewAddress), preview);
  assert.deepEqual(draws(JSON.parse(JSON.stringify(overridden)), worlds), live);
  assert.throws(() => commitGeneratorCommand(overridden, { kind: 'save-generator', asset: {
    ...alternate, distribution: fixture('uniform'),
  } }), /override must match/);
  assert.deepEqual(draws(overridden, worlds), live);
  const updated = commitGeneratorCommand(overridden, { kind: 'save-generator', asset: {
    ...alternate, distribution: withParameters(fixture('gaussian'), { center: 1.5, sd: 0 }),
  } });
  assert.equal(draws(updated, worlds)['["preview:0","002"]'], 1.5);
  assert.equal(draws(updated, worlds)['["preview:0","001"]'], 0.5);
});

test('missing assets, policy draws and invalid world scopes block publication', () => {
  const initial = seeded();
  const missing = { ...initial, project: { ...initial.project, generators: initial.project.generators.filter(asset => asset.id !== quickGeneratorId) } };
  assert.equal(run(missing, ['one']).outputs.size, 0);
  assert.match(run(missing, ['one']).diagnostics[0].message, /missing/);
  const policy = { ...initial, project: { ...initial.project, programs: initial.project.programs.map(item =>
    item.kind === 'stochastic' ? { ...item, kind: 'policy' } : item) } };
  assert.match(run(policy, ['one']).diagnostics[0].message, /Only stochastic/);
  const badPort = { ...initial, project: { ...initial.project, programs: initial.project.programs.map(item =>
    item.kind === 'stochastic' ? { ...item, nodes: item.nodes.map(node => ({
      ...node, ports: node.ports.map(port => port.direction === 'output' ? { ...port, type: 'money' } : port),
    })) } : item) } };
  assert.match(run(badPort, ['one']).diagnostics[0].message, /ratio output port/);
  assert.equal(run(initial, ['repeat', 'repeat']).outputs.size, 0);
  assert.equal(run(initial, ['one'], '').outputs.size, 0);
  const rows = initial.project.tables[0].rows;
  const duplicateEntity = seeded([rows[0], { ...rows[1], key: rows[0].key }]);
  const invalid = run(duplicateEntity, ['one']);
  assert.equal(invalid.outputs.size, 0);
  assert.equal(invalid.diagnostics[0].code, 'invalid-generator-source');
});

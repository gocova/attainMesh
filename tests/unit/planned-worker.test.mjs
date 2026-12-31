import assert from 'node:assert/strict';
import test from 'node:test';
import { readColumnValue } from '../../src/core/columnar.ts';
import { createPlannedWorker } from '../../src/core/planned-worker.ts';
import { createPlannedWorker as createAllocatorExperiment } from '../../scripts/allocator-experiments/planned-worker.ts';
import { executeUnified, planUnified, schemaForTable } from '../../src/core/unified.ts';
import { commitTableCommand, getTableRevision, planProjectExecution, seedTableGraph, tableExecutionSources } from '../../src/model/table-graph.ts';
import { createSimulationHandler } from '../../src/services/simulation-handler.ts';
import { makeManifest } from '../../src/services/simulation-manifest.ts';
import { simulationLimits } from '../../src/services/simulation-protocol.ts';
import { summarizeOutput } from '../../src/services/tiled-simulation.ts';

const MODES = ['pool', 'slabs', 'arena', 'hybrid', 'fusion'];

function fixtureTable(rows = 15) {
  return {
    id: 'source', label: 'Source', keyColumn: 'id',
    columns: [
      { id: 'id', label: 'ID', type: 'text' },
      { id: 'base', label: 'Base', type: 'ratio' },
      { id: 'factor', label: 'Factor', type: 'ratio' },
      { id: 'denom', label: 'Denominator', type: 'ratio' },
    ],
    rows: Array.from({ length: rows }, (_, index) => ({
      key: `row-${index}`,
      cells: {
        id: `R${index}`,
        base: index === 2 ? null : (index * 7) % 23 + 1,
        factor: index % 5 === 0 ? null : (index % 7) / 10,
        denom: index % 4 === 0 ? 0 : index % 3 + 1,
      },
    })),
  };
}

function tableFixture({ rows = 15, worlds = 9, extended = false } = {}) {
  const table = fixtureTable(rows);
  const worldKeys = Array.from({ length: worlds }, (_, index) => `world:${index}`);
  const generation = (id, distribution) => ({
    command: { kind: 'generate-column', id, label: id, bindings: [], distribution },
    generation: { seed: 'planned-worker-test', worlds: { id: 'simulation-worlds', keys: worldKeys }, variables: [] },
  });
  const nodes = [
    { id: 'source', operator: 'table.source', inputs: [], params: { source: 'root', tableSchema: schemaForTable(table) } },
    { id: 'gen-fixed', operator: 'table.generate-column', inputs: ['source'],
      params: generation('fixed', { kind: 'fixed', parameters: { value: 2 } }) },
    { id: 'gen-stoch', operator: 'table.generate-column', inputs: ['gen-fixed'],
      params: generation('stoch', { kind: 'uniform', parameters: { lower: 0.25, upper: 0.75 } }) },
    { id: 'base', operator: 'table.column', inputs: ['gen-stoch'], params: { column: 'base' } },
    { id: 'factor', operator: 'table.column', inputs: ['gen-stoch'], params: { column: 'factor' } },
    { id: 'fixed', operator: 'table.column', inputs: ['gen-stoch'], params: { column: 'fixed' } },
    { id: 'stoch', operator: 'table.column', inputs: ['gen-stoch'], params: { column: 'stoch' } },
    { id: 'pre', operator: 'add', inputs: ['base', 'factor'] },
    { id: 'shared', operator: 'multiply', inputs: ['fixed', 'pre'] },
    { id: 'fan', operator: 'add', inputs: ['shared', 'stoch'] },
    { id: 'summary', operator: 'add', inputs: ['fan', 'pre'] },
  ];
  if (extended) {
    nodes.push(
      { id: 'denom', operator: 'table.column', inputs: ['gen-stoch'], params: { column: 'denom' } },
      { id: 'ratio', operator: 'divide', inputs: ['base', 'denom'] },
      { id: 'condition', operator: 'gt', inputs: ['base', 'fixed'] },
      { id: 'selected', operator: 'select', inputs: ['condition', 'stoch', 'ratio'] },
      { id: 'published', operator: 'publish', inputs: ['selected'] },
      { id: 'combined', operator: 'add', inputs: ['published', 'pre'] },
    );
  }
  const plan = planUnified(nodes);
  assert.deepEqual(plan.diagnostics, []);
  const sources = new Map([['root', { kind: 'table', table }]]);
  return { nodes, plan, sources, worlds: worldKeys, table };
}

const denseNodes = ['base', 'factor', 'fixed', 'stoch', 'pre', 'shared', 'fan', 'summary'];

function referenceOutputs(fixture) {
  const result = executeUnified(fixture.plan, fixture.sources, simulationLimits);
  assert.deepEqual(result.diagnostics, []);
  return result.outputs;
}

function executeInBatches(worker, worlds, batch, keys) {
  let peak = 0;
  for (let offset = 0; offset < worlds.length; offset += batch) {
    const count = Math.min(batch, worlds.length - offset);
    keys.length = count;
    for (let index = 0; index < count; index++) keys[index] = worlds[offset + index];
    const finalWorld = offset + count === worlds.length ? count - 1 : undefined;
    peak = worker.execute(finalWorld);
  }
  return peak;
}

test('allocator experiments match reference execution across all variants with batches, tails and dense outputs', () => {
  const fixture = tableFixture({ rows: 15, worlds: 9 });
  const outputs = referenceOutputs(fixture);
  const wanted = new Set(fixture.nodes.map(node => node.id));
  const denseOutputs = new Set(denseNodes);
  const referencePeaks = new Map();
  for (const mode of MODES) {
    const keys = fixture.worlds.slice(0, 4);
    const worker = createAllocatorExperiment(fixture.plan, fixture.sources, simulationLimits, keys, {
      wanted, mode, denseOutputs, denseWorldKeys: fixture.worlds,
    });
    assert.ok(worker, `${mode} plan is eligible`);
    const peak = executeInBatches(worker, fixture.worlds, 4, keys);
    for (const node of fixture.nodes) {
      const expected = summarizeOutput(node.id, outputs.get(node.id), fixture.worlds.length - 1);
      assert.deepEqual(worker.summaries.get(node.id), expected, `${mode} summary ${node.id}`);
    }
    for (const id of denseNodes) {
      const dense = worker.denseOutputs.get(id);
      assert.ok(dense, `${mode} dense ${id}`);
      for (let world = 0; world < fixture.worlds.length; world++) {
        for (let row = 0; row < 15; row++) {
          const expected = readColumnValue(outputs.get(id).column, world, row);
          const index = world * 15 + row;
          const actual = dense.validity[index] ? dense.values[index] : null;
          assert.ok(Object.is(actual, expected), `${mode} ${id} world ${world} row ${row}: ${actual} != ${expected}`);
        }
      }
    }
    const stats = worker.stats();
    assert.equal(stats.mode, mode);
    assert.equal(stats.eligible, true);
    assert.equal(stats.arena.copyOutBytes, stats.summaryBytes + stats.denseOutputBytes);
    assert.ok(peak >= stats.arena.peakBytes);
    assert.ok(stats.arena.peakBytes >= stats.summaryBytes + stats.denseOutputBytes);
    referencePeaks.set(mode, stats.arena.peakBytes);
    if (mode === 'fusion') {
      assert.equal(stats.fallback, undefined);
      assert.ok(stats.arena.plannedSlots > 0);
      assert.ok(stats.arena.plannedSlots < 16);
    } else if (mode === 'arena' || mode === 'hybrid') {
      assert.ok(stats.arena.plannedSlots >= 16);
      assert.ok(stats.arena.arenaBytes > 0);
      assert.equal(stats.fallback, mode === 'arena' ? 'size-class-pool' : 'runtime-slabs');
    } else {
      assert.equal(stats.arena.plannedSlots, 0);
      assert.equal(stats.arena.arenaBytes, 0);
      assert.equal(stats.fallback, mode === 'pool' ? 'size-class-pool' : 'runtime-slabs');
    }
  }
  assert.ok(referencePeaks.get('fusion') < referencePeaks.get('arena'), 'fusion avoids dense world slots');
  assert.ok(referencePeaks.get('fusion') < referencePeaks.get('pool'), 'fusion lowers peak charged backing');
});

test('allocator experiments preserve nulls, division by zero, select, publish aliases and empty tables', () => {
  const fixture = tableFixture({ rows: 15, worlds: 9, extended: true });
  const outputs = referenceOutputs(fixture);
  const wanted = new Set(fixture.nodes.map(node => node.id));
  const selectedNodes = [...denseNodes, 'denom', 'ratio', 'condition', 'selected', 'published', 'combined'];
  const denseOutputs = new Set(selectedNodes);
  for (const mode of MODES) {
    const keys = fixture.worlds.slice(0, 5);
    const worker = createAllocatorExperiment(fixture.plan, fixture.sources, simulationLimits, keys, {
      wanted, mode, denseOutputs, denseWorldKeys: fixture.worlds,
    });
    assert.ok(worker, `${mode} extended plan is eligible`);
    executeInBatches(worker, fixture.worlds, 5, keys);
    for (const node of fixture.nodes) {
      const expected = summarizeOutput(node.id, outputs.get(node.id), fixture.worlds.length - 1);
      assert.deepEqual(worker.summaries.get(node.id), expected, `${mode} extended summary ${node.id}`);
    }
    for (const id of selectedNodes) {
      const dense = worker.denseOutputs.get(id);
      for (let world = 0; world < fixture.worlds.length; world++) {
        for (let row = 0; row < 15; row++) {
          const expected = readColumnValue(outputs.get(id).column, world, row);
          const index = world * 15 + row;
          const actual = dense.validity[index] ? dense.values[index] : null;
          assert.ok(Object.is(actual, expected), `${mode} ${id} world ${world} row ${row}`);
        }
      }
    }
    const publishedSummary = worker.summaries.get('published');
    assert.equal(publishedSummary.values.length, 15);
    assert.ok(publishedSummary.values.some(value => value !== null));
  }

  const emptyFixture = tableFixture({ rows: 0, worlds: 4 });
  const emptyOutputs = referenceOutputs(emptyFixture);
  for (const mode of MODES) {
    const emptyKeys = emptyFixture.worlds.slice(0, 2);
    const worker = createAllocatorExperiment(emptyFixture.plan, emptyFixture.sources, simulationLimits, emptyKeys, {
      wanted: new Set(emptyFixture.nodes.map(node => node.id)), mode,
    });
    assert.ok(worker);
    const peak = executeInBatches(worker, emptyFixture.worlds, 2, emptyKeys);
    assert.ok(peak > 0, `${mode} still reserves planned capacity for an empty table`);
    assert.deepEqual(worker.summaries.get('summary'),
      summarizeOutput('summary', emptyOutputs.get('summary'), emptyFixture.worlds.length - 1));
    assert.equal(worker.summaries.get('summary').rows, 0);
    assert.deepEqual(worker.summaries.get('summary').values, []);
  }
});

test('allocator fusion experiment reports individual arithmetic and select failures', () => {
  const table = {
    id: 'source', label: 'Source', keyColumn: 'id',
    columns: [{ id: 'id', label: 'ID', type: 'text' }, { id: 'huge', label: 'Huge', type: 'ratio' }],
    rows: [
      { key: 'r0', cells: { id: 'A', huge: 1e308 } },
      { key: 'r1', cells: { id: 'B', huge: 2 } },
    ],
  };
  const worlds = ['world:0', 'world:1'];
  const source = { id: 'source', operator: 'table.source', inputs: [], params: { source: 'root', tableSchema: schemaForTable(table) } };
  const generate = (id, input, distribution) => ({
    id, operator: 'table.generate-column', inputs: [input],
    params: {
      command: { kind: 'generate-column', id, label: id, bindings: [], distribution },
      generation: { seed: 'error-test', worlds: { id: 'simulation-worlds', keys: worlds }, variables: [] },
    },
  });
  const fixedDistribution = { kind: 'fixed', parameters: { value: 1e308 } };
  const uniform = { kind: 'uniform', parameters: { lower: 0.25, upper: 0.75 } };
  const sources = new Map([['root', { kind: 'table', table }]]);

  const overflowPlan = planUnified([
    source,
    generate('gen-fixed', 'source', fixedDistribution),
    generate('gen-stoch', 'gen-fixed', uniform),
    { id: 'huge', operator: 'table.column', inputs: ['gen-stoch'], params: { column: 'huge' } },
    { id: 'fixed', operator: 'table.column', inputs: ['gen-stoch'], params: { column: 'gen-fixed' } },
    { id: 'stoch', operator: 'table.column', inputs: ['gen-stoch'], params: { column: 'gen-stoch' } },
    { id: 'scaled', operator: 'multiply', inputs: ['huge', 'stoch'] },
    { id: 'overflow', operator: 'multiply', inputs: ['scaled', 'fixed'] },
  ]);
  assert.deepEqual(overflowPlan.diagnostics, []);
  const reference = executeUnified(overflowPlan, sources, simulationLimits);
  const expectedError = reference.diagnostics.find(item => item.severity === 'error');
  assert.ok(expectedError);
  assert.match(expectedError.message, /non-finite/);
  const worker = createAllocatorExperiment(overflowPlan, sources, simulationLimits, worlds, {
    wanted: new Set(['overflow']), mode: 'fusion',
  });
  assert.ok(worker);
  assert.throws(() => worker.execute(1), error => {
    assert.equal(error.message, expectedError.message);
    return true;
  });

  const selectTable = {
    id: 'select-source', label: 'Select', keyColumn: 'id',
    columns: [{ id: 'id', label: 'ID', type: 'text' }, { id: 'flag', label: 'Flag', type: 'ratio' }],
    rows: [{ key: 'r0', cells: { id: 'A', flag: 2 } }],
  };
  const selectSource = { id: 'select-source-node', operator: 'table.source', inputs: [], params: { source: 'root', tableSchema: schemaForTable(selectTable) } };
  const invalidSelect = planUnified([
    selectSource,
    generate('gen-stoch', 'select-source-node', uniform),
    { id: 'stoch', operator: 'table.column', inputs: ['gen-stoch'], params: { column: 'gen-stoch' } },
    { id: 'always', operator: 'constant', inputs: [], params: { constant: { value: 3, unit: 'ratio' } } },
    { id: 'selected', operator: 'select', inputs: ['stoch', 'always', 'always'] },
  ]);
  assert.deepEqual(invalidSelect.diagnostics, []);
  const selectSources = new Map([['root', { kind: 'table', table: selectTable }]]);
  const selectReference = executeUnified(invalidSelect, selectSources, simulationLimits);
  const selectError = selectReference.diagnostics.find(item => item.severity === 'error');
  assert.ok(selectError);
  assert.match(selectError.message, /Select condition must be 0 or 1/);
  const selectWorker = createAllocatorExperiment(invalidSelect, selectSources, simulationLimits, worlds, {
    wanted: new Set(['selected']), mode: 'fusion',
  });
  assert.ok(selectWorker);
  assert.throws(() => selectWorker.execute(1), error => {
    assert.equal(error.message, selectError.message);
    return true;
  });
});

test('planned worker declines dynamic filter and join graphs and falls back to the checked executor', () => {
  const fixture = tableFixture({ rows: 8, worlds: 4 });
  const filterNode = {
    id: 'filtered', operator: 'table.filter', inputs: ['gen-stoch'],
    params: { command: { kind: 'filter', column: 'base', operator: 'gte', value: 5 } },
  };
  const filterPlan = planUnified([...fixture.nodes, filterNode]);
  assert.deepEqual(filterPlan.diagnostics, []);
  const wanted = new Set([...fixture.nodes, filterNode].map(node => node.id));
  assert.equal(createPlannedWorker(filterPlan, fixture.sources, simulationLimits, fixture.worlds, wanted), undefined);
  const filterReference = executeUnified(filterPlan, fixture.sources, simulationLimits);
  assert.deepEqual(filterReference.diagnostics, []);
  assert.ok(filterReference.outputs.get('filtered').table.rows.length < 8);

  const right = {
    id: 'right', label: 'Right', keyColumn: 'id',
    columns: [{ id: 'id', label: 'ID', type: 'text' }, { id: 'extra', label: 'Extra', type: 'ratio' }],
    rows: Array.from({ length: 3 }, (_, index) => ({ key: `right-${index}`, cells: { id: `R${index}`, extra: index + 10 } })),
  };
  const joinNodes = [
    ...fixture.nodes,
    { id: 'right-source', operator: 'table.source', inputs: [], params: { source: 'right', tableSchema: schemaForTable(right) } },
    { id: 'joined', operator: 'table.join', inputs: ['gen-stoch', 'right-source'],
      params: { command: { kind: 'join', rules: [{ left: 'id', right: 'id' }], columns: ['extra'] } } },
  ];
  const joinPlan = planUnified(joinNodes);
  assert.deepEqual(joinPlan.diagnostics, []);
  assert.equal(createPlannedWorker(joinPlan, new Map([
    ['root', { kind: 'table', table: fixture.table }], ['right', { kind: 'table', table: right }],
  ]), simulationLimits, fixture.worlds, new Set(joinNodes.map(node => node.id))), undefined);
});

function fixtureAProject({ rows = 64, worlds = 37, addOperators } = {}) {
  let serial = 0;
  const nextId = () => `fixture-a-${++serial}`;
  let draft = seedTableGraph({
    revision: 0, diagnostics: [],
    project: {
      id: 'fixture-a', label: 'Fixture A', tables: [fixtureTable(rows)], programs: [],
      scenarios: [], policies: [], variables: [], generators: [],
    },
  }, nextId);
  const tableId = 'source';
  const apply = command => {
    draft = commitTableCommand(draft, tableId, getTableRevision(draft, tableId).id, command, nextId);
  };
  apply({ kind: 'generate-column', id: 'fixed', label: 'Fixed', bindings: [], distribution: { kind: 'fixed', parameters: { value: 2 } } });
  apply({ kind: 'generate-column', id: 'stoch', label: 'Stoch', bindings: [], distribution: { kind: 'uniform', parameters: { lower: 0.25, upper: 0.75 } } });
  const port = (id, direction, type) => ({ id, label: id, direction, type });
  const program = { id: 'model', kind: 'commercial', nodes: [], edges: [] };
  const op = (id, operation, inputs, params, tableInput) => {
    program.nodes.push({
      id, label: id, operation, references: [], execution: { params, ...(tableInput ? { tableInput } : {}) },
      ports: [
        ...(tableInput ? [port('table', 'input', 'table')] : inputs.map((_, index) => port(`in${index}`, 'input', 'ratio'))),
        port('out', 'output', 'ratio'),
      ],
    });
    inputs.forEach((from, index) => program.edges.push({
      id: `${id}-${index}`, from: { node: from, port: 'out' }, to: { node: id, port: `in${index}` },
    }));
    return id;
  };
  const bind = { table: tableId, port: 'table' };
  const base = op('base', 'table.column', [], { column: 'base' }, bind);
  const factor = op('factor', 'table.column', [], { column: 'factor' }, bind);
  const fixed = op('fixed', 'table.column', [], { column: 'fixed' }, bind);
  const stoch = op('stoch', 'table.column', [], { column: 'stoch' }, bind);
  const pre = op('pre', 'add', [base, factor], {});
  const shared = op('shared', 'multiply', [fixed, pre], {});
  const fan = op('fan', 'add', [shared, stoch], {});
  const summary = op('summary', 'add', [fan, pre], {});
  addOperators?.(op);
  draft = { ...draft, project: { ...draft.project, programs: [program] } };
  const revision = getTableRevision(draft, tableId);
  const manifest = { ...makeManifest(draft, tableId, revision.id, worlds, 16, { makeJobId: () => 'fixture-a' }), defaultNode: summary };
  return { draft, tableId, revision, manifest, summary };
}

test('simulation handler runs the planned fused path for fixture A with exact summaries, replay, batches and captured replay', () => {
  const fixture = fixtureAProject({ rows: 64, worlds: 37 });
  const { manifest } = fixture;
  const keys = Array.from({ length: 16 }, (_, index) => `world:${index}`);
  const compiled = planProjectExecution(manifest.snapshot, { seed: manifest.seed, worlds: { id: 'simulation-worlds', keys } });
  const planned = createPlannedWorker(compiled.plan, tableExecutionSources(compiled), simulationLimits, keys,
    new Set(compiled.plan.nodes.map(node => node.id)));
  assert.ok(planned);

  const replies = Array.from(createSimulationHandler().handle({ kind: 'run', manifest }));
  assert.deepEqual(replies.map(reply => reply.kind), ['progress', 'progress', 'progress', 'complete']);
  const complete = replies.at(-1);
  assert.equal(complete.kind, 'complete');
  assert.equal(complete.peakBytes, planned.peakBytes);
  const finalWorld = `world:${manifest.count - 1}`;
  const finalPlan = planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: [finalWorld] },
  });
  const finalResult = executeUnified(finalPlan.plan, tableExecutionSources(finalPlan), simulationLimits);
  assert.deepEqual(finalResult.diagnostics, []);
  for (const summary of complete.lastWorld) {
    assert.deepEqual(summary, summarizeOutput(summary.node, finalResult.outputs.get(summary.node), 0), `summary ${summary.node}`);
  }

  for (const world of [0, 15, 31, 37 - 1]) {
    const replay = Array.from(createSimulationHandler().handle({
      kind: 'replay', manifest, world, target: manifest.defaultNode,
    })).at(-1);
    assert.equal(replay.kind, 'replay');
    const replayPlan = planProjectExecution(manifest.snapshot, {
      seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: [`world:${world}`] },
    }, manifest.defaultNode);
    const replayResult = executeUnified(replayPlan.plan, tableExecutionSources(replayPlan), simulationLimits);
    assert.deepEqual(replay.value, summarizeOutput(manifest.defaultNode, replayResult.outputs.get(manifest.defaultNode), 0));
  }

  // A different batch width and a cloned manifest reach identical final summaries.
  for (const batchSize of [9, 37]) {
    const cloned = structuredClone({ ...manifest, batchSize });
    const batchComplete = Array.from(createSimulationHandler().handle({ kind: 'run', manifest: cloned })).at(-1);
    assert.equal(batchComplete.kind, 'complete');
    assert.deepEqual(batchComplete.lastWorld, complete.lastWorld);
  }

  // Captured replay keeps the original values after the draft changes; a fresh run sees the edit.
  const edited = commitTableCommand(fixture.draft, fixture.tableId, fixture.revision.id, {
    kind: 'range', row: 1, column: 1, values: [['99']],
  }, () => 'fixture-a-edit');
  const editedRevision = getTableRevision(edited, fixture.tableId);
  const editedManifest = {
    ...makeManifest(edited, fixture.tableId, editedRevision.id, manifest.count, manifest.batchSize, { makeJobId: () => 'fixture-a' }),
    defaultNode: fixture.summary,
  };
  const fresh = Array.from(createSimulationHandler().handle({ kind: 'run', manifest: editedManifest })).at(-1);
  assert.equal(fresh.kind, 'complete');
  assert.notDeepEqual(fresh.lastWorld, complete.lastWorld);
  const capturedReplay = Array.from(createSimulationHandler().handle({
    kind: 'replay', manifest: structuredClone(manifest), world: manifest.count - 1, target: manifest.defaultNode,
  })).at(-1);
  assert.equal(capturedReplay.kind, 'replay');
  assert.deepEqual(capturedReplay.value, complete.lastWorld.find(item => item.node === manifest.defaultNode));
});

test('simulation handler falls back for a dynamic filter without changing replies', () => {
  const fixture = fixtureAProject({ rows: 12, worlds: 7 });
  let serial = 100;
  const nextId = () => `filter-fallback-${++serial}`;
  const filteredDraft = commitTableCommand(
    fixture.draft, fixture.tableId, fixture.revision.id,
    { kind: 'filter', column: 'base', operator: 'gte', value: 4 }, nextId,
  );
  const revision = getTableRevision(filteredDraft, fixture.tableId);
  const manifest = {
    ...makeManifest(filteredDraft, fixture.tableId, revision.id, 7, 3, { makeJobId: () => 'filter-fallback' }),
    defaultNode: fixture.summary,
  };
  const keys = ['world:0', 'world:1', 'world:2'];
  const compiled = planProjectExecution(manifest.snapshot, { seed: manifest.seed, worlds: { id: 'simulation-worlds', keys } });
  assert.equal(createPlannedWorker(compiled.plan, tableExecutionSources(compiled), simulationLimits, keys,
    new Set(compiled.plan.nodes.map(node => node.id))), undefined);
  const complete = Array.from(createSimulationHandler().handle({ kind: 'run', manifest })).at(-1);
  assert.equal(complete.kind, 'complete');
  const finalWorld = `world:${manifest.count - 1}`;
  const finalPlan = planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys: [finalWorld] },
  });
  const finalResult = executeUnified(finalPlan.plan, tableExecutionSources(finalPlan), simulationLimits);
  assert.deepEqual(finalResult.diagnostics, []);
  for (const summary of complete.lastWorld) {
    assert.deepEqual(summary, summarizeOutput(summary.node, finalResult.outputs.get(summary.node), 0));
  }
});

test('planned worker declines plans whose reservation exceeds the budget so the executor reports the budget error', () => {
  const fixture = tableFixture({ rows: 15, worlds: 9 });
  const wanted = new Set(fixture.nodes.map(node => node.id));
  assert.equal(createPlannedWorker(fixture.plan, fixture.sources, { ...simulationLimits, columnBytes: 1 }, fixture.worlds, wanted), undefined);
  const reference = executeUnified(fixture.plan, fixture.sources, { columnBytes: 1, tableRows: 1000 });
  assert.equal(reference.outputs.size, 0);
  assert.match(reference.diagnostics.at(-1).message, /buffer budget/);
});

test('production fusion preserves every final-world summary across worlds and through aliases', () => {
  const fixture = tableFixture({ rows: 137, worlds: 9, extended: true });
  fixture.table.rows[0].cells.base = -0;
  const nodes = [...fixture.nodes,
    { id: 'view', operator: 'table.view', inputs: ['gen-stoch'] },
    { id: 'consumed', operator: 'consume', inputs: ['published'] },
  ];
  const wanted = new Set(nodes.map(node => node.id));
  const plan = planUnified(nodes);
  const outputs = referenceOutputs({ ...fixture, plan });
  const keys = [...fixture.worlds];
  fixture.worlds.length = 1;
  const worker = createPlannedWorker(plan, fixture.sources, simulationLimits, fixture.worlds, wanted);
  assert.ok(worker);
  for (const [world, key] of keys.entries()) {
    fixture.worlds[0] = key;
    worker.execute(0);
    for (const id of wanted) {
      assert.deepEqual(worker.summaries.get(id), summarizeOutput(id, outputs.get(id), world), `${id}, ${key}`);
    }
  }
  assert.ok(Object.is(worker.summaries.get('base').values[0], -0));
});

test('production peak and budget account for alias-deduplicated invariant backing, cell scratch and reply values', () => {
  const fixture = tableFixture({ rows: 8, worlds: 3 });
  const plan = planUnified([
    ...fixture.nodes.slice(0, 3),
    { id: 'numeric', operator: 'constant', inputs: [], params: { constant: { value: 4, unit: 'ratio' } } },
    { id: 'alias', operator: 'publish', inputs: ['numeric'] },
  ]);
  const wanted = new Set(['gen-stoch', 'alias']);
  const backing = (8 + 1) * 8; // Eight draw summaries and one scalar summary.
  const expected = backing + 9 + 9; // One invariant scalar and one fused cell (values and validity).
  const worker = createPlannedWorker(plan, fixture.sources, { ...simulationLimits, columnBytes: expected }, fixture.worlds, wanted);
  assert.ok(worker);
  assert.equal(worker.peakBytes, expected);
  assert.equal(createPlannedWorker(plan, fixture.sources, { ...simulationLimits, columnBytes: expected - 1 }, fixture.worlds, wanted), undefined);
});

test('simulation handler reports the checked operator order when a later fused operator can fail on an earlier row', () => {
  const { manifest } = fixtureAProject({ rows: 3, worlds: 2, addOperators(op) {
    op('huge', 'constant', [], { constant: { value: 1e308, unit: 'ratio' } });
    op('scaled', 'multiply', ['base', 'stoch'], {});
    op('overflow', 'multiply', ['scaled', 'huge'], {});
    op('invalid-condition', 'select', ['stoch', 'base', 'factor'], {});
  } });
  const keys = ['world:0', 'world:1'];
  const { plan, ...compiled } = planProjectExecution(manifest.snapshot, {
    seed: manifest.seed, worlds: { id: 'simulation-worlds', keys },
  });
  const sources = tableExecutionSources(compiled);
  const checked = executeUnified(plan, sources, simulationLimits);
  const message = checked.diagnostics.find(item => item.severity === 'error')?.message;
  assert.equal(message, 'Arithmetic produced a non-finite value.');
  const worker = createPlannedWorker(plan, sources, simulationLimits, keys, new Set(['overflow']));
  assert.ok(worker);
  assert.throws(() => worker.execute(), /Select condition must be 0 or 1/);
  assert.deepEqual(Array.from(createSimulationHandler().handle({ kind: 'run', manifest })), [{ kind: 'error', message }]);
});

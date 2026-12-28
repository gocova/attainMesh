import test from 'node:test';
import assert from 'node:assert/strict';
import { executeDag, operators, planDag, worldView } from '../../src/core/columnar.ts';

const entity = { id: 'employees', keys: ['001', '002'] };
const world = { id: 'worlds', keys: ['w0', 'w1'] };
const numeric = { type: 'number', storage: 'float64' };
const quota = { ...numeric, unit: 'USD', entity, nullable: false };
const attainment = { ...numeric, unit: 'ratio', entity, world, nullable: false };
const source = (id, schema) => ({ id, operator: 'source', inputs: [], params: { source: id, schema } });
const graph = (q = quota, a = attainment) => [
  { id: 'total', operator: 'add', inputs: ['revenue', 'quota'] },
  { id: 'revenue', operator: 'multiply', inputs: ['quota', 'attainment'] },
  source('quota', q), source('attainment', a),
];
const view = (schema, values, validity = values.map(() => 1)) => ({ schema, values: Float64Array.from(values), validity: Uint8Array.from(validity), ownership: 'inherited' });
const sources = () => new Map([['quota', view(quota, [100, 200])], ['attainment', view(attainment, [0.5, 1.5, 2, 0.25])]]);

test('schema-only planning and two-world arithmetic share quota and match previews', () => {
  const plan = planDag(graph());
  assert.deepEqual(plan.diagnostics, []);
  assert.deepEqual(plan.nodes.map(n => n.id), ['quota', 'attainment', 'revenue', 'total']);
  assert.deepEqual(plan.schemas.get('revenue'), { ...numeric, unit: 'USD', entity, world, nullable: false });
  const input = sources(), batch = executeDag(plan, input);
  assert.deepEqual(batch.diagnostics, []);
  assert.equal(batch.columns.get('quota').values, input.get('quota').values);
  assert.equal(batch.columns.get('quota').validity, input.get('quota').validity);
  assert.equal(batch.columns.get('quota').ownership, 'inherited');
  assert.equal(batch.columns.get('revenue').ownership, 'produced');
  assert.deepEqual([...batch.columns.get('revenue').values], [50, 300, 200, 50]);
  assert.deepEqual([...batch.columns.get('total').values], [150, 500, 300, 250]);
  for (const [id, column] of batch.columns) assert.deepEqual(column.schema, plan.schemas.get(id));
  for (const id of world.keys) {
    const preview = executeDag(plan, input, id);
    assert.deepEqual(preview.diagnostics, []);
    for (const name of ['revenue', 'total']) {
      const actual = preview.columns.get(name);
      const expected = worldView(batch.columns.get(name), id);
      assert.deepEqual(actual.schema, expected.schema);
      assert.deepEqual(actual.values, expected.values);
      assert.deepEqual(actual.validity, expected.validity);
    }
    assert.equal(preview.columns.get('quota').values, input.get('quota').values);
    assert.equal(preview.columns.get('attainment').values.buffer, input.get('attainment').values.buffer);
    assert.equal(preview.columns.get('attainment').validity.buffer, input.get('attainment').validity.buffer);
  }
  const missingWorld = executeDag(plan, input, 'missing');
  assert.equal(missingWorld.columns.size, 0);
  assert.match(missingWorld.diagnostics[0].message, /Unknown world missing/);
});

test('incomplete input exposes known partial axes but blocks execution', () => {
  const p = planDag([source('quota', quota), { id: 'calc', operator: 'multiply', inputs: ['quota', 'missing'] }, { id: 'next', operator: 'add', inputs: ['calc', 'missing'] }]);
  assert.deepEqual(p.partialSchemas.get('calc').entity, entity);
  assert.deepEqual(p.partialSchemas.get('next').entity, entity);
  assert.ok(p.diagnostics.some(d => d.code === 'missing-node'));
  assert.ok(p.diagnostics.some(d => d.code === 'unresolved-input'));
  assert.equal(executeDag(p, new Map()).columns.size, 0);

  const missingBinding = planDag([
    { id: 'quota', operator: 'source', inputs: [], params: { schema: quota } },
    source('attainment', attainment), graph()[1],
  ]);
  assert.equal(missingBinding.diagnostics[0].code, 'incomplete-source');
  assert.equal(missingBinding.schemas.get('revenue'), undefined);
  assert.equal(missingBinding.partialSchemas.get('revenue').unit, 'USD');

  const registry = new Map(operators);
  registry.set('pending', {
    infer: () => ({ partial: numeric }),
    validate: () => [],
    execute: () => assert.fail('Unresolved operator must not execute'),
  });
  const pending = planDag([{ id: 'pending', operator: 'pending', inputs: [] }], registry);
  assert.deepEqual(pending.partialSchemas.get('pending'), numeric);
  assert.equal(pending.diagnostics[0].code, 'unresolved-schema');
  assert.equal(executeDag(pending, new Map()).columns.size, 0);
});

test('arithmetic lifecycle independently infers and validates axis, type and unit contracts', () => {
  const node = graph()[1];
  const multiply = operators.get('multiply');
  assert.deepEqual(multiply.validate(node, [quota, attainment]), []);
  const incompatible = { ...attainment, unit: 'USD', entity: { ...entity, id: 'other-employees' } };
  assert.deepEqual(multiply.validate(node, [quota, incompatible]).map(d => d.code), ['axis-mismatch', 'unit-mismatch']);
  assert.equal(multiply.infer(node, [quota, incompatible], []).schema, undefined);
  assert.equal(multiply.validate(node, [quota, { ...attainment, storage: 'int64' }])[0].code, 'invalid-schema');
  const add = operators.get('add');
  assert.equal(add.validate(graph()[0], [quota, attainment])[0].code, 'unit-mismatch');
  const otherWorld = { ...attainment, world: { ...world, keys: ['w1', 'w0'] } };
  assert.equal(add.validate(graph()[0], [attainment, otherWorld])[0].code, 'axis-mismatch');
});

test('invalid graph, equal-length identity mismatch, units and axes are diagnosed', () => {
  const bad = planDag(graph(quota, { ...attainment, entity: { id: 'employees', keys: ['002', '001'] } }));
  assert.ok(bad.diagnostics.some(d => d.code === 'axis-mismatch' && d.node === 'revenue'));
  assert.equal(executeDag(bad, sources()).columns.size, 0);
  assert.ok(planDag(graph(quota, { ...attainment, unit: 'USD' })).diagnostics.some(d => d.code === 'unit-mismatch'));
  assert.ok(planDag([source('q', { ...quota, entity: { id: 'x', keys: ['a', 'a'] } })]).diagnostics.some(d => d.code === 'invalid-axis'));
  assert.ok(planDag([{ id: 'a', operator: 'add', inputs: ['b', 'b'] }, { id: 'b', operator: 'multiply', inputs: ['a', 'a'] }]).diagnostics.some(d => d.code === 'cycle'));
  assert.ok(planDag([source('a', quota), source('a', quota)]).diagnostics.some(d => d.code === 'duplicate-node'));
  assert.ok(planDag([{ id: 'x', operator: 'unknown', inputs: [] }]).diagnostics.some(d => d.code === 'unknown-operator'));
});

test('null propagation, scalar and world broadcast, invalid buffers and overflow', () => {
  const scalar = { ...numeric, unit: 'ratio', nullable: true };
  const perWorld = { ...numeric, unit: 'USD', world, nullable: false };
  const nodes = [source('a', scalar), source('b', perWorld), { id: 'c', operator: 'multiply', inputs: ['a', 'b'] }];
  const plan = planDag(nodes);
  let result = executeDag(plan, new Map([['a', view(scalar, [0], [0])], ['b', view(perWorld, [10, 20])]]));
  assert.deepEqual([...result.columns.get('c').validity], [0, 0]);
  result = executeDag(plan, new Map([['a', view(scalar, [0])], ['b', view(perWorld, [10, 20])]]));
  assert.deepEqual([...result.columns.get('c').values], [0, 0]);
  assert.deepEqual([...result.columns.get('c').validity], [1, 1]);
  result = executeDag(plan, new Map([['a', view(scalar, [2])], ['b', view(perWorld, [10, 20])]]));
  assert.deepEqual([...result.columns.get('c').values], [20, 40]);
  result = executeDag(plan, new Map([['a', view(scalar, [1e308])], ['b', view(perWorld, [10, 20])]]));
  assert.equal(result.columns.size, 0); assert.equal(result.diagnostics[0].code, 'execution-failed');
  result = executeDag(plan, new Map([['a', view(scalar, [2])], ['b', view(perWorld, [10])]]));
  assert.equal(result.columns.size, 0); assert.match(result.diagnostics[0].message, /length/);

  const invalidWorld = new Map([['a', view(scalar, [2])], ['b', view(perWorld, [10, Infinity])]]);
  assert.equal(executeDag(plan, invalidWorld).columns.size, 0);
  assert.deepEqual([...executeDag(plan, invalidWorld, 'w0').columns.get('c').values], [20]);
  assert.equal(executeDag(plan, invalidWorld, 'w1').columns.size, 0);
});

test('required source preflight runs before kernels and warning diagnostics permit execution', () => {
  const registry = new Map(operators);
  const multiply = registry.get('multiply');
  let executions = 0;
  registry.set('multiply', {
    ...multiply,
    validate(node, inputs) {
      return [...multiply.validate(node, inputs), { severity: 'warning', code: 'review-input', message: 'Review input.', node: node.id }];
    },
    execute(...args) {
      executions++;
      return multiply.execute(...args);
    },
  });
  const plan = planDag([...graph(), source('later', quota)], registry);
  assert.equal(executions, 0);
  const inputs = sources();
  inputs.set('later', view(quota, [100, 200], [1, 2]));
  const invalid = executeDag(plan, inputs);
  assert.equal(executions, 0);
  assert.equal(invalid.columns.size, 0);
  assert.deepEqual(invalid.diagnostics.map(d => [d.node, d.severity, d.code]), [
    ['revenue', 'warning', 'review-input'], ['later', 'error', 'execution-failed'],
  ]);
  inputs.set('later', view(quota, [100, 200]));
  const valid = executeDag(plan, inputs);
  assert.equal(executions, 1);
  assert.deepEqual(valid.diagnostics, plan.diagnostics);
  assert.deepEqual([...valid.columns.get('total').values], [150, 500, 300, 250]);
});

test('broadcast preserves a valid empty entity row set in each world', () => {
  const emptyQuota = { ...quota, entity: { ...entity, keys: [] } };
  const perWorld = { ...numeric, unit: 'ratio', world, nullable: false };
  const plan = planDag(graph(emptyQuota, perWorld));
  const inputs = new Map([['quota', view(emptyQuota, [])], ['attainment', view(perWorld, [1, 2])]]);
  const result = executeDag(plan, inputs);
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.columns.get('total').schema.entity.keys, []);
  assert.deepEqual(result.columns.get('total').schema.world, world);
  assert.equal(result.columns.get('total').values.length, 0);
  assert.equal(result.columns.get('total').validity.length, 0);
});

test('MAX preserves units, broadcasts across worlds and propagates nulls', () => {
  const entity = { id: 'portfolio', keys: ['A', 'B', 'C'] };
  const world = { id: 'worlds', keys: ['w0', 'w1'] };
  const input = (id, schema) => ({ id, operator: 'source', inputs: [], params: { source: id, schema } });
  const estimatedSchema = { type: 'number', storage: 'float64', unit: 'USD', nullable: true, entity };
  const allocatedSchema = { ...estimatedSchema, world };
  const nodes = [input('estimated', estimatedSchema), input('allocated', allocatedSchema), { id: 'credit', operator: 'max', inputs: ['estimated', 'allocated'] }];
  const source = (schema, values, validity) => ({ schema, values: Float64Array.from(values), validity: Uint8Array.from(validity), ownership: 'inherited' });
  const result = executeDag(planDag(nodes), new Map([
    ['estimated', source(estimatedSchema, [50, 90, 170], [1, 1, 1])],
    ['allocated', source(allocatedSchema, [40, 95, 165, 60, 80, 0], [1, 1, 1, 1, 1, 0])],
  ]));
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual([...result.columns.get('credit').values], [50, 95, 170, 60, 90, 0]);
  assert.deepEqual([...result.columns.get('credit').validity], [1, 1, 1, 1, 1, 0]);
  const incompatible = nodes.map(node => node.id === 'estimated' ? input('estimated', { ...estimatedSchema, unit: 'EUR' }) : node);
  assert.ok(planDag(incompatible).diagnostics.some(diagnostic => diagnostic.code === 'unit-mismatch'));
});

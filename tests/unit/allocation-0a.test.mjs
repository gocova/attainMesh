import test from 'node:test';
import assert from 'node:assert/strict';
import { planUnified, executeUnified } from '../../src/core/unified.ts';

const schema = { type: 'number', storage: 'float64', unit: 'USD', nullable: true,
  entity: { id: 'source', keys: ['N', 'S'] }, world: { id: 'world', keys: ['w0', 'w1'] } };
const relationship = { target: { id: 'portfolio', keys: ['A', 'B', 'C'] }, missing: 'error', links: [
  { source: 'N', target: 'A', weight: 0.5 }, { source: 'N', target: 'B', weight: 0.5 },
  { source: 'S', target: 'B', weight: 0.25 }, { source: 'S', target: 'C', weight: 0.75 },
] };
const nodes = relation => [
  { id: 'amount', operator: 'source', inputs: [], params: { source: 'amount', schema } },
  { id: 'allocate', operator: 'allocate', inputs: ['amount'], params: { relationship: relation } },
];
const input = validity => new Map([['amount', { kind: 'column', column: {
  schema, values: Float64Array.from([80, 220, 100, 200]), validity: Uint8Array.from(validity), ownership: 'inherited',
} }]]);
test('allocation conserves amounts across worlds and propagates missing contributions', () => {
  const plan = planUnified(nodes(relationship));
  assert.deepEqual(plan.diagnostics, []);
  const result = executeUnified(plan, input([1, 1, 1, 1]));
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual([...result.outputs.get('allocate').column.values], [40, 95, 165, 50, 100, 150]);
  assert.deepEqual([...result.outputs.get('allocate').column.validity], [1, 1, 1, 1, 1, 1]);
  const missing = executeUnified(plan, input([1, 0, 1, 1]));
  assert.deepEqual([...missing.outputs.get('allocate').column.validity], [1, 0, 0, 1, 1, 1]);
});
test('allocation rejects duplicate pairs, unknown keys, bad weights and missing sources', () => {
  for (const links of [
    [...relationship.links, relationship.links[0]],
    [{ source: 'bad', target: 'A', weight: 1 }],
    [{ source: 'N', target: 'A', weight: -1 }],
    [{ source: 'N', target: 'A', weight: 0.5 }],
    relationship.links.slice(0, 2),
  ]) {
    const plan = planUnified(nodes({ ...relationship, links }));
    assert.ok(plan.diagnostics.some(item => item.severity === 'error'));
    assert.equal(executeUnified(plan, input([1, 1, 1, 1])).outputs.size, 0);
  }
});

test('sparse keyed lookup distinguishes zero and absent rows across worlds', () => {
  const sparseSchema = { ...schema, entity: { id: 'sparse', keys: ['001', '002'] } };
  const definition = { target: { id: 'roster', keys: ['003', '001', '002'] }, missing: 'null', keys: [
    { source: '001', target: '001' }, { source: '002', target: '002' },
  ] };
  const plan = planUnified([
    { id: 'sparse', operator: 'source', inputs: [], params: { source: 'sparse', schema: sparseSchema } },
    { id: 'joined', operator: 'lookup', inputs: ['sparse'], params: { lookup: definition } },
  ]);
  const values = { kind: 'column', column: { schema: sparseSchema, values: Float64Array.from([12, 0, 15, 0]), validity: Uint8Array.from([1, 1, 1, 1]), ownership: 'inherited' } };
  const result = executeUnified(plan, new Map([['sparse', values]]));
  assert.deepEqual([...result.outputs.get('joined').column.values], [0, 12, 0, 0, 15, 0]);
  assert.deepEqual([...result.outputs.get('joined').column.validity], [0, 1, 1, 0, 1, 1]);
  const duplicate = { ...definition, keys: [...definition.keys, { source: '002', target: '001' }] };
  assert.ok(planUnified([
    { id: 'sparse', operator: 'source', inputs: [], params: { source: 'sparse', schema: sparseSchema } },
    { id: 'joined', operator: 'lookup', inputs: ['sparse'], params: { lookup: duplicate } },
  ]).diagnostics.some(d => d.code === 'invalid-lookup'));
});

test('commercial DAG publishes source amounts and ratios, allocates, and applies MAX over two worlds', () => {
  const entity = schema.entity, world = schema.world;
  const quota = { ...schema, nullable: false, world: undefined };
  const ratio = { ...schema, unit: 'ratio', nullable: false };
  const estimates = { ...quota, entity: relationship.target };
  const definitions = [
    { id: 'quota', operator: 'source', inputs: [], params: { source: 'quota', schema: quota } },
    { id: 'ratio', operator: 'source', inputs: [], params: { source: 'ratio', schema: ratio } },
    { id: 'estimate', operator: 'source', inputs: [], params: { source: 'estimate', schema: estimates } },
    { id: 'published-ratio', operator: 'publish', inputs: ['ratio'] },
    { id: 'amount', operator: 'multiply', inputs: ['quota', 'ratio'] },
    { id: 'published-amount', operator: 'publish', inputs: ['amount'] },
    { id: 'attributed', operator: 'allocate', inputs: ['published-amount'], params: { relationship } },
    { id: 'credited', operator: 'max', inputs: ['attributed', 'estimate'] },
    { id: 'rollup', operator: 'group.sum', inputs: ['credited'], params: { relationship: {
      target: { id: 'regions', keys: ['N', 'S'] }, missing: 'error', links: [
        { source: 'A', target: 'N', weight: 1 }, { source: 'B', target: 'N', weight: 1 },
        { source: 'C', target: 'S', weight: 1 },
      ],
    } } },
    { id: 'regional-quota', operator: 'source', inputs: [], params: { source: 'regional-quota',
      schema: { ...quota, entity: { id: 'regions', keys: ['N', 'S'] } } } },
    { id: 'regional-ratio', operator: 'divide', inputs: ['rollup', 'regional-quota'] },
    { id: 'published-credit', operator: 'publish', inputs: ['rollup'] },
    { id: 'published-regional-ratio', operator: 'publish', inputs: ['regional-ratio'] },
  ];
  const column = (schema, values) => ({ kind: 'column', column: { schema, values: Float64Array.from(values), validity: Uint8Array.from(values.map(() => 1)), ownership: 'inherited' } });
  const sources = new Map([
    ['quota', column(quota, [100, 200])],
    ['ratio', column(ratio, [0.8, 1.1, 1, 1])],
    ['estimate', column(estimates, [50, 90, 170])],
    ['regional-quota', column({ ...quota, entity: { id: 'regions', keys: ['N', 'S'] } }, [150, 150])],
  ]);
  const plan = planUnified(definitions);
  assert.deepEqual(plan.diagnostics, []);
  const result = executeUnified(plan, sources);
  assert.deepEqual(result.diagnostics, []);
  const values = id => [...result.outputs.get(id).column.values];
  assert.deepEqual(values('published-ratio'), [0.8, 1.1, 1, 1]);
  assert.deepEqual(values('published-amount'), [80, 220.00000000000003, 100, 200]);
  const expected = [40, 95, 165, 50, 100, 150];
  values('attributed').forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < 1e-10));
  const credits = [50, 95, 170, 50, 100, 170];
  values('credited').forEach((value, index) => assert.ok(Math.abs(value - credits[index]) < 1e-10));
  const rollup = [145, 170, 150, 170];
  values('published-credit').forEach((value, index) => assert.ok(Math.abs(value - rollup[index]) < 1e-10));
  values('published-regional-ratio').forEach((value, index) => assert.ok(Math.abs(value - rollup[index] / 150) < 1e-10));
  assert.deepEqual(entity.keys, ['N', 'S']);
  assert.deepEqual(world.keys, ['w0', 'w1']);
});

test('division yields null for zero denominators and validates units', () => {
  const numeric = { ...schema, nullable: false };
  const plan = planUnified([
    { id: 'a', operator: 'source', inputs: [], params: { source: 'a', schema: numeric } },
    { id: 'b', operator: 'source', inputs: [], params: { source: 'b', schema: numeric } },
    { id: 'divide', operator: 'divide', inputs: ['a', 'b'] },
  ]);
  assert.equal(plan.schemas.get('divide').column.unit, 'ratio');
  const col = values => ({ kind: 'column', column: { schema: numeric, values: Float64Array.from(values), validity: Uint8Array.from([1, 1, 1, 1]), ownership: 'inherited' } });
  const result = executeUnified(plan, new Map([['a', col([80, 220, 100, 200])], ['b', col([100, 200, 0, 200])]]));
  assert.deepEqual([...result.outputs.get('divide').column.values], [0.8, 1.1, 0, 1]);
  assert.deepEqual([...result.outputs.get('divide').column.validity], [1, 1, 0, 1]);
});

test('conditional selection broadcasts and propagates only the selected branch null', () => {
  const condition = { ...schema, unit: 'ratio' };
  const nodes = [
    { id: 'condition', operator: 'source', inputs: [], params: { source: 'condition', schema: condition } },
    { id: 'yes', operator: 'source', inputs: [], params: { source: 'yes', schema } },
    { id: 'no', operator: 'source', inputs: [], params: { source: 'no', schema } },
    { id: 'choice', operator: 'select', inputs: ['condition', 'yes', 'no'] },
  ];
  const value = (schema, numbers, validity) => ({ kind: 'column', column: { schema, values: Float64Array.from(numbers), validity: Uint8Array.from(validity), ownership: 'inherited' } });
  const sources = new Map([
    ['condition', value(condition, [1, 0, 1, 0], [1, 1, 1, 0])],
    ['yes', value(schema, [10, 20, 30, 40], [1, 0, 0, 1])],
    ['no', value(schema, [5, 6, 7, 8], [0, 1, 1, 1])],
  ]);
  const plan = planUnified(nodes);
  const result = executeUnified(plan, sources);
  assert.deepEqual([...result.outputs.get('choice').column.values], [10, 6, 0, 0]);
  assert.deepEqual([...result.outputs.get('choice').column.validity], [1, 1, 0, 0]);
  sources.set('condition', value(condition, [2, 0, 1, 0], [1, 1, 1, 1]));
  assert.equal(executeUnified(plan, sources).outputs.size, 0);
});

test('table lookup joins sparse values by typed key and rejects ambiguous keys atomically', async () => {
  const { schemaForTable } = await import('../../src/core/unified.ts');
  const left = { id: 'roster', label: 'Roster', keyColumn: 'id',
    columns: [{ id: 'id', label: 'ID', type: 'text' }],
    rows: ['003', '001', '002'].map(key => ({ key, cells: { id: key } })) };
  const right = { id: 'fixed', label: 'Fixed', keyColumn: 'id',
    columns: [{ id: 'id', label: 'ID', type: 'text' }, { id: 'amount', label: 'Amount', type: 'money', currency: 'USD' }],
    rows: [{ key: 'a', cells: { id: '001', amount: 12 } }, { key: 'b', cells: { id: '002', amount: 0 } }] };
  const definitions = [
    { id: 'left', operator: 'table.source', inputs: [], params: { source: 'left', tableSchema: schemaForTable(left) } },
    { id: 'right', operator: 'table.source', inputs: [], params: { source: 'right', tableSchema: schemaForTable(right) } },
    { id: 'joined', operator: 'table.lookup', inputs: ['left', 'right'], params: { tableLookup: {
      leftKey: 'id', rightKey: 'id', columns: [{ source: 'amount', output: 'joined-amount', label: 'Amount' }], missing: 'null',
    } } },
  ];
  const sources = table => new Map([['left', { kind: 'table', table: left }], ['right', { kind: 'table', table }]]);
  const result = executeUnified(planUnified(definitions), sources(right));
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.outputs.get('joined').table.rows.map(row => row.key), ['003', '001', '002']);
  assert.deepEqual(result.outputs.get('joined').table.rows.map(row => row.cells['joined-amount']), [null, 12, 0]);
  assert.equal(right.rows.length, 2);
  const updated = { ...right, rows: [{ ...right.rows[0], cells: { ...right.rows[0].cells, amount: 15 } }, right.rows[1]] };
  const reordered = { ...left, rows: [left.rows[2], left.rows[0], left.rows[1]] };
  const roundTrip = JSON.parse(JSON.stringify(definitions));
  roundTrip[0].params.tableSchema = schemaForTable(reordered);
  const replay = executeUnified(planUnified(roundTrip), new Map([...sources(updated), ['left', { kind: 'table', table: reordered }]]));
  assert.deepEqual(replay.outputs.get('joined').table.rows.map(row => [row.key, row.cells['joined-amount']]),
    [['002', 0], ['003', null], ['001', 15]]);
  const bad = { ...right, rows: [right.rows[0], { ...right.rows[1], cells: { ...right.rows[1].cells, id: '001' } }] };
  const failed = executeUnified(planUnified(definitions), sources(bad));
  assert.equal(failed.outputs.size, 0);
  assert.match(failed.diagnostics.at(-1).message, /duplicate keys/i);
  for (const invalid of [null, 1]) {
    const malformed = { ...right, rows: [{ ...right.rows[0], cells: { ...right.rows[0].cells, id: invalid } }, right.rows[1]] };
    const result = executeUnified(planUnified(definitions), sources(malformed));
    assert.equal(result.outputs.size, 0);
    assert.match(result.diagnostics.at(-1).message, /lookup keys.*match their column types/i);
  }
  const strict = JSON.parse(JSON.stringify(definitions));
  strict[2].params.tableLookup.missing = 'error';
  const missing = executeUnified(planUnified(strict), sources(right));
  assert.equal(missing.outputs.size, 0);
  assert.match(missing.diagnostics.at(-1).message, /no match/i);
  for (const mapping of [null, { source: 'amount', output: 12, label: 'Invalid' }]) {
    strict[2].params.tableLookup.columns = [mapping];
    assert.equal(planUnified(strict).diagnostics.at(-1).code, 'invalid-table-lookup');
  }
});

test('world-aware grouped sum preserves separate target grain', () => {
  const grouped = { target: { id: 'region', keys: ['north', 'south'] }, missing: 'error', links: [
    { source: 'A', target: 'north', weight: 1 }, { source: 'B', target: 'north', weight: 1 },
    { source: 'C', target: 'south', weight: 1 },
  ] };
  const inputSchema = { ...schema, entity: relationship.target };
  const plan = planUnified([
    { id: 'credited', operator: 'source', inputs: [], params: { source: 'credited', schema: inputSchema } },
    { id: 'grouped', operator: 'group.sum', inputs: ['credited'], params: { relationship: grouped } },
  ]);
  const column = { schema: inputSchema, values: Float64Array.from([50, 95, 170, 50, 100, 170]), validity: Uint8Array.from([1, 1, 1, 1, 1, 1]), ownership: 'inherited' };
  const result = executeUnified(plan, new Map([['credited', { kind: 'column', column }]]));
  assert.deepEqual([...result.outputs.get('grouped').column.values], [145, 170, 150, 170]);
  assert.equal(result.outputs.get('grouped').column.schema.entity.id, 'region');
});

test('policy consume only accepts a compatible published node', async () => {
  const { createSampleDraft } = await import('../../src/services/fixture.ts');
  const { seedTableGraph, getTableRevision, compileProjectExecution } = await import('../../src/model/table-graph.ts');
  const draft = createSampleDraft();
  const port = (id, direction, type) => ({ id, label: id, direction, type });
  const base = draft.project.programs[0];
  const published = { id: 'published', label: 'Published', operation: 'publish',
    ports: [port('input', 'input', 'money'), port('output', 'output', 'money')], references: [], execution: { params: { publicationName: 'revenue', publicationScope: 'source' } } };
  const program = { ...base, nodes: [...base.nodes, published], edges: [{
    id: 'publication-edge', from: { node: base.nodes[0].id, port: 'quota-value' }, to: { node: published.id, port: 'input' },
  }] };
  const consumed = { id: 'consume', label: 'Consumed', operation: 'consume', ports: [port('output', 'output', 'money')], references: [], execution: { params: { publication: published.id, publicationScope: 'source' } } };
  const policy = { id: 'policy', kind: 'policy', nodes: [consumed], edges: [] };
  const project = { ...draft.project, programs: [program, policy] };
  let id = 0;
  const seeded = seedTableGraph({ ...draft, project }, () => `id-${++id}`);
  const table = seeded.project.tables[0].id, revision = getTableRevision(seeded, table);
  const compiled = compileProjectExecution(seeded.project, table, revision.id);
  const result = executeUnified(compiled.plan, new Map([[compiled.sourceId, { kind: 'table', table: compiled.sourceTable }]]));
  assert.deepEqual([...result.outputs.get('consume').column.values], [500, 750]);
  const named = { ...seeded.project, programs: [program, { ...policy, nodes: [{ ...consumed, execution: { params: { publicationName: 'revenue', publicationScope: 'source' } } }] }] };
  const namedPlan = compileProjectExecution(named, table, revision.id);
  const namedResult = executeUnified(namedPlan.plan, new Map([[namedPlan.sourceId, { kind: 'table', table: namedPlan.sourceTable }]]));
  assert.deepEqual([...namedResult.outputs.get('consume').column.values], [500, 750]);
  const duplicate = { ...published, id: 'duplicate' };
  const ambiguous = { ...seeded.project, programs: [{ ...program, nodes: [...program.nodes, duplicate] }, policy] };
  assert.ok(compileProjectExecution(ambiguous, table, revision.id).plan.diagnostics.some(item => item.code === 'duplicate-publication'));
  const wrongScope = { ...seeded.project, programs: [program, { ...policy, nodes: [{ ...consumed, execution: { params: { publication: published.id, publicationScope: 'region' } } }] }] };
  assert.ok(compileProjectExecution(wrongScope, table, revision.id).plan.diagnostics.some(item => item.code === 'invalid-publication'));
  for (const reference of ['missing', base.nodes[0].id]) {
    const bad = { ...seeded.project, programs: [program, { ...policy, nodes: [{ ...consumed, execution: { params: { publication: reference } } }] }] };
    assert.ok(compileProjectExecution(bad, table, revision.id).plan.diagnostics.some(item => item.code === 'invalid-publication'));
  }
  const mistyped = { ...published, ports: [published.ports[0], port('output', 'output', 'ratio')] };
  const mistypedConsumer = { ...consumed, ports: [port('output', 'output', 'ratio')] };
  const invalidTypes = { ...seeded.project, programs: [{ ...program, nodes: [...base.nodes, mistyped] },
    { ...policy, nodes: [mistypedConsumer] }] };
  const rejected = compileProjectExecution(invalidTypes, table, revision.id);
  assert.ok(rejected.plan.diagnostics.some(item => item.code === 'invalid-output-port' && item.node === published.id));
  assert.equal(executeUnified(rejected.plan, new Map()).outputs.size, 0);
});

test('relationship table prepares indexed allocation and cache changes when weights change', async () => {
  const { schemaForTable } = await import('../../src/core/unified.ts');
  const table = { id: 'links', label: 'Links', keyColumn: 'id',
    columns: [{ id: 'id', label: 'ID', type: 'text' }, { id: 'from', label: 'From', type: 'text' },
      { id: 'to', label: 'To', type: 'text' }, { id: 'weight', label: 'Weight', type: 'ratio' }],
    rows: relationship.links.map((link, index) => ({ key: String(index), cells: { id: String(index), from: link.source, to: link.target, weight: link.weight } })),
  };
  const config = { target: relationship.target, sourceKey: 'from', targetKey: 'to', weight: 'weight', missing: 'error' };
  const definitions = [
    { id: 'amount', operator: 'source', inputs: [], params: { source: 'amount', schema } },
    { id: 'links', operator: 'table.source', inputs: [], params: { source: 'links', tableSchema: schemaForTable(table) } },
    { id: 'allocation', operator: 'allocate.table', inputs: ['amount', 'links'], params: { tableRelationship: config } },
  ];
  const cache = { relationships: new Map() };
  const run = table => executeUnified(planUnified(definitions), new Map([...input([1, 1, 1, 1]), ['links', { kind: 'table', table }]]), undefined, cache);
  assert.deepEqual([...run(table).outputs.get('allocation').column.values], [40, 95, 165, 50, 100, 150]);
  assert.equal(cache.relationships.size, 1);
  assert.deepEqual([...run(table).outputs.get('allocation').column.values], [40, 95, 165, 50, 100, 150]);
  assert.equal(cache.relationships.size, 1);
  const altered = { ...table, rows: table.rows.map((row, index) => index === 0 ? { ...row, cells: { ...row.cells, weight: 0.25 } } : row) };
  const failed = run(altered);
  assert.equal(failed.outputs.size, 0);
  assert.match(failed.diagnostics.at(-1).message, /sum to one/i);
  assert.equal(cache.relationships.size, 1);
});

test('deterministic golden commercial revenue and quota rollups match independent expectations', () => {
  const entity = { id: 'employees', keys: ['E1', 'E2', 'E3'] };
  const worlds = { id: 'world', keys: ['baseline', 'test'] };
  const quotaSchema = { type: 'number', storage: 'float64', unit: 'USD', nullable: false, entity };
  const ratioSchema = { ...quotaSchema, unit: 'ratio', world: worlds };
  const team = { target: { id: 'team', keys: ['A', 'B'] }, missing: 'error', links: [
    { source: 'E1', target: 'A', weight: 1 }, { source: 'E2', target: 'A', weight: 1 }, { source: 'E3', target: 'B', weight: 1 },
  ] };
  const region = { target: { id: 'region', keys: ['all'] }, missing: 'error', links: entity.keys.map(source => ({ source, target: 'all', weight: 1 })) };
  const definitions = [
    { id: 'quota', operator: 'source', inputs: [], params: { source: 'quota', schema: quotaSchema } },
    { id: 'ratio', operator: 'source', inputs: [], params: { source: 'ratio', schema: ratioSchema } },
    { id: 'amount', operator: 'multiply', inputs: ['quota', 'ratio'] },
    { id: 'team-quota', operator: 'group.sum', inputs: ['quota'], params: { relationship: team } },
    { id: 'team-amount', operator: 'group.sum', inputs: ['amount'], params: { relationship: team } },
    { id: 'team-ratio', operator: 'divide', inputs: ['team-amount', 'team-quota'] },
    { id: 'region-quota', operator: 'group.sum', inputs: ['quota'], params: { relationship: region } },
    { id: 'region-amount', operator: 'group.sum', inputs: ['amount'], params: { relationship: region } },
    { id: 'region-ratio', operator: 'divide', inputs: ['region-amount', 'region-quota'] },
  ];
  const column = (schema, values) => ({ kind: 'column', column: { schema, values: Float64Array.from(values), validity: Uint8Array.from(values.map(() => 1)), ownership: 'inherited' } });
  const sources = new Map([['quota', column(quotaSchema, [100, 200, 100])], ['ratio', column(ratioSchema, [1, 1, 1, 0.5, 1.2, 1])]]);
  const result = executeUnified(planUnified(definitions), sources);
  assert.deepEqual(result.diagnostics, []);
  const values = id => [...result.outputs.get(id).column.values];
  assert.deepEqual(values('amount'), [100, 200, 100, 50, 240, 100]);
  assert.deepEqual(values('team-quota'), [300, 100]);
  assert.deepEqual(values('team-amount'), [300, 100, 290, 100]);
  assert.deepEqual(values('region-quota'), [400]);
  assert.deepEqual(values('region-amount'), [400, 390]);
  assert.deepEqual(values('region-ratio'), [1, 0.975]);
  assert.equal(values('team-ratio')[2], 290 / 300);
});

test('comparisons preserve nulls and provide dimensionless conditional inputs', () => {
  const numeric = { ...schema, nullable: true };
  const nodes = [
    { id: 'a', operator: 'source', inputs: [], params: { source: 'a', schema: numeric } },
    { id: 'b', operator: 'source', inputs: [], params: { source: 'b', schema: numeric } },
    ...['gt', 'gte', 'lt', 'lte', 'eq'].map(operator => ({ id: operator, operator, inputs: ['a', 'b'] })),
  ];
  const col = values => ({ kind: 'column', column: { schema: numeric, values: Float64Array.from(values), validity: Uint8Array.from([1, 1, 0, 1]), ownership: 'inherited' } });
  const plan = planUnified(nodes);
  assert.equal(plan.schemas.get('gt').column.unit, 'ratio');
  const result = executeUnified(plan, new Map([['a', col([1, 2, 3, 4])], ['b', col([2, 2, 2, 3])]]));
  const output = id => [...result.outputs.get(id).column.values];
  assert.deepEqual(output('gt'), [0, 0, 0, 1]);
  assert.deepEqual(output('gte'), [0, 1, 0, 1]);
  assert.deepEqual(output('lt'), [1, 0, 0, 0]);
  assert.deepEqual(output('lte'), [1, 1, 0, 0]);
  assert.deepEqual(output('eq'), [0, 1, 0, 0]);
  assert.deepEqual([...result.outputs.get('gt').column.validity], [1, 1, 0, 1]);
});

test('golden policy arithmetic uses shared conditional operators over published commercial worlds', () => {
  const worlds = { id: 'world', keys: ['baseline', 'test'] };
  const scalar = { type: 'number', storage: 'float64', unit: 'ratio', nullable: false };
  const schemaFor = (id, keys, unit, world) => ({ ...scalar, unit, entity: { id, keys }, ...(world ? { world: worlds } : {}) });
  const employees = schemaFor('employees', ['E1', 'E2', 'E3'], 'ratio', true);
  const employeeTargets = schemaFor('employees', ['E1', 'E2', 'E3'], 'USD', false);
  const team = schemaFor('team', ['A'], 'ratio', true);
  const teamTarget = schemaFor('team', ['A'], 'USD', false);
  const region = schemaFor('region', ['all'], 'ratio', true);
  const regionTarget = schemaFor('region', ['all'], 'USD', false);
  const definitions = [], sources = new Map();
  function source(id, schema, values) {
    definitions.push({ id, operator: 'source', inputs: [], params: { source: id, schema } });
    sources.set(id, { kind: 'column', column: { schema, values: Float64Array.from(values), validity: Uint8Array.from(values.map(() => 1)), ownership: 'inherited' } });
  }
  function op(id, operator, ...inputs) { definitions.push({ id, operator, inputs }); return id; }
  source('zero', scalar, [0]); source('gate', scalar, [0.8]); source('one', scalar, [1]);
  source('slope-low', scalar, [0.75]); source('slope-middle', scalar, [2]); source('slope-high', scalar, [1.5]);
  source('offset-middle', scalar, [1]); source('offset-high', scalar, [0.5]);
  source('employee-ratio', employees, [1, 1, 1, 0.5, 1.2, 1]);
  source('employee-target', employeeTargets, [6, 12, 6]);
  source('team-ratio', team, [1, 290 / 300]); source('team-target', teamTarget, [6]);
  source('region-ratio', region, [1, 0.975]); source('region-target', regionTarget, [6]);
  function payout(prefix, ratio, target) {
    const lower = op(prefix + '-lower', 'multiply', ratio, 'slope-low');
    const middle = op(prefix + '-middle', 'subtract', op(prefix + '-middle-product', 'multiply', ratio, 'slope-middle'), 'offset-middle');
    const upper = op(prefix + '-upper', 'subtract', op(prefix + '-upper-product', 'multiply', ratio, 'slope-high'), 'offset-high');
    const midOrHigh = op(prefix + '-mid-high', 'select', op(prefix + '-at-one', 'lte', ratio, 'one'), middle, upper);
    const factor = op(prefix + '-factor', 'select', op(prefix + '-at-gate', 'lte', ratio, 'gate'), lower, midOrHigh);
    return op(prefix + '-payout', 'multiply', factor, target);
  }
  payout('employee', 'employee-ratio', 'employee-target');
  payout('team', 'team-ratio', 'team-target');
  payout('region', 'region-ratio', 'region-target');
  const result = executeUnified(planUnified(definitions), sources);
  assert.deepEqual(result.diagnostics, []);
  const numbers = id => [...result.outputs.get(id).column.values];
  const expected = [6, 12, 6, 2.25, 15.6, 6];
  numbers('employee-payout').forEach((actual, index) => assert.ok(Math.abs(actual - expected[index]) < 1e-9));
  assert.ok(Math.abs(numbers('team-payout')[1] - 5.6) < 1e-9);
  assert.ok(Math.abs(numbers('region-payout')[1] - 5.7) < 1e-9);
  const total = numbers('employee-payout').slice(3).reduce((sum, value) => sum + value, 0) + numbers('team-payout')[1] + numbers('region-payout')[1];
  assert.ok(Math.abs(total - 35.15) < 1e-9);
  assert.ok(Math.abs((total - numbers('team-payout')[1]) - 29.55) < 1e-9);
});

test('independent policies consume the same compiled publications across worlds and replay', async () => {
  const { pairedPolicyFixture } = await import('../fixtures/paired-policy-0a.mjs');
  const { compileProjectExecution } = await import('../../src/model/table-graph.ts');
  const { seeded, table, revision } = pairedPolicyFixture();
  const compiled = compileProjectExecution(seeded.project, table.id, revision.id, { seed: 'test', worlds: { id: 'world', keys: ['w0', 'w1'] } });
  assert.deepEqual(compiled.plan.diagnostics, []);
  const result = executeUnified(compiled.plan, new Map([[compiled.sourceId, { kind: 'table', table: compiled.sourceTable }]]));
  assert.deepEqual(result.diagnostics, []);
  const values = [...result.outputs.get('payout').column.values];
  [2.25, 15.6, 6, 2.25, 15.6, 6].forEach((expected, i) => assert.ok(Math.abs(values[i] - expected) < 1e-9));
  const outputs = {
    'region-published-quota': 400, 'region-published-revenue': 390, 'team-published-revenue': 290,
    'team-published-attainment': 290 / 300, 'region-published-attainment': 0.975,
    'team-payout': 5.6, 'region-payout': 5.7, 'total-payout': 35.15,
    'standard-ratio': 35.15 / 390, 'standard-exposure': 0.05, 'variant-without-team': 29.55,
    'variant-disabled-ratio': 29.55 / 390, 'variant-disabled-exposure': -5.55,
  };
  for (const [node, expected] of Object.entries(outputs)) {
    const { values, validity } = result.outputs.get(node).column;
    assert.ok(validity.every(value => value === 1), node);
    for (const value of values) assert.ok(Math.abs(value - expected) < 1e-9, node);
  }
  const column = id => result.outputs.get(id).column;
  assert.deepEqual([...column('employee-published-quota').values], [100, 200, 100]);
  assert.deepEqual([...column('employee-published-revenue').values], [50, 240, 100, 50, 240, 100]);
  assert.equal(column('import-region-revenue').values, column('region-published-revenue').values);
  assert.equal(column('variant-import-region-revenue').values, column('region-published-revenue').values);
  for (const [world, standard] of column('total-payout').values.entries()) {
    assert.ok(Math.abs(column('variant-without-team').values[world] - standard + 5.6) < 1e-9);
    assert.ok(Math.abs(column('variant-disabled-exposure').values[world] - column('standard-exposure').values[world] + 5.6) < 1e-9);
  }
  const replay = compileProjectExecution(seeded.project, table.id, revision.id, { seed: 'test', worlds: { id: 'world', keys: ['w1'] } });
  const replayed = executeUnified(replay.plan, new Map([[replay.sourceId, { kind: 'table', table: replay.sourceTable }]]));
  assert.deepEqual([...replayed.outputs.get('payout').column.values], values.slice(3));
  for (const node of Object.keys(outputs)) {
    assert.equal(replayed.outputs.get(node).column.values[0], result.outputs.get(node).column.values.at(-1), node);
  }
  const baseline = pairedPolicyFixture('baseline');
  const baselinePlan = compileProjectExecution(baseline.seeded.project, baseline.table.id, baseline.revision.id, {
    seed: 'test', worlds: { id: 'world', keys: ['w0'] },
  });
  const baselineResult = executeUnified(baselinePlan.plan, new Map([[baselinePlan.sourceId, { kind: 'table', table: baselinePlan.sourceTable }]]));
  assert.deepEqual(baselineResult.diagnostics, []);
  for (const [node, expected] of Object.entries({
    'region-published-quota': 400, 'region-published-revenue': 400, 'team-published-revenue': 300,
    'team-published-attainment': 1, 'region-published-attainment': 1, 'team-payout': 6, 'region-payout': 6,
    'total-payout': 36, 'standard-ratio': 0.09, 'standard-exposure': 0,
  })) assert.ok(Math.abs(baselineResult.outputs.get(node).column.values[0] - expected) < 1e-9, node);
  const zero = pairedPolicyFixture('zero-revenue');
  const zeroPlan = compileProjectExecution(zero.seeded.project, zero.table.id, zero.revision.id, {
    seed: 'test', worlds: { id: 'world', keys: ['w0'] },
  });
  const zeroResult = executeUnified(zeroPlan.plan, new Map([[zeroPlan.sourceId, { kind: 'table', table: zeroPlan.sourceTable }]]));
  assert.deepEqual(zeroResult.diagnostics, []);
  for (const id of ['standard-ratio', 'variant-disabled-ratio']) {
    assert.deepEqual([...zeroResult.outputs.get(id).column.validity], [0]);
  }
  for (const id of ['total-payout', 'variant-without-team', 'standard-exposure', 'variant-disabled-exposure']) {
    const output = zeroResult.outputs.get(id).column;
    assert.deepEqual([...output.validity], [1]);
    assert.deepEqual([...output.values], [0]);
  }
});

test('constant validation rejects nonfinite values and retains scalar broadcast', () => {
  const bad = planUnified([{ id: 'constant', operator: 'constant', inputs: [], params: { constant: { value: Infinity, unit: 'ratio' } } }]);
  assert.equal(bad.diagnostics[0].code, 'invalid-constant');
  const plan = planUnified([
    { id: 'constant', operator: 'constant', inputs: [], params: { constant: { value: 0.5, unit: 'ratio' } } },
    { id: 'input', operator: 'source', inputs: [], params: { source: 'amount', schema } },
    { id: 'scaled', operator: 'multiply', inputs: ['input', 'constant'] },
  ]);
  const result = executeUnified(plan, input([1, 1, 1, 1]));
  assert.deepEqual([...result.outputs.get('scaled').column.values], [40, 110, 50, 100]);
});

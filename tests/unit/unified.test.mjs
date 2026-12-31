import test from 'node:test';
import assert from 'node:assert/strict';
import { defineExtensionOperator, executeUnified, planUnified, schemaForTable, unifiedOperators } from '../../src/core/unified.ts';
import { seedTableGraph, commitTableCommand, getTableRevision, compileTableLineage, compileProjectExecution } from '../../src/model/table-graph.ts';
import { createSampleDraft } from '../../src/services/fixture.ts';

const table = createSampleDraft().project.tables[0];
const axis = { id: table.id, keys: ['001', '002'] };
const ratioSchema = { type: 'number', storage: 'float64', unit: 'ratio', nullable: false, entity: axis };
const ratio = { kind: 'column', column: { schema: ratioSchema, values: Float64Array.from([0.5, 2]), validity: Uint8Array.from([1, 1]), ownership: 'inherited' } };
const graph = () => [
  { id: 'revenue', operator: 'multiply', inputs: ['quota', 'ratio'] },
  { id: 'quota', operator: 'table.column', inputs: ['edit'], params: { column: 'quota' } },
  { id: 'ratio', operator: 'source', inputs: [], params: { source: 'ratio', schema: ratioSchema } },
  { id: 'edit', operator: 'table.range', inputs: ['roster'], params: { command: { kind: 'range', row: 0, column: 1, values: [['100'], ['200']] } } },
  { id: 'roster', operator: 'table.source', inputs: [], params: { source: 'roster', tableSchema: schemaForTable(table) } },
];
const sources = () => new Map([['roster', { kind: 'table', table }], ['ratio', ratio]]);

test('table revisions and numeric operators infer and execute in one dependency plan', () => {
  const plan = planUnified(graph()); assert.deepEqual(plan.diagnostics, []);
  assert.deepEqual(plan.nodes.map(node => node.id), ['roster', 'edit', 'quota', 'ratio', 'revenue']);
  assert.equal(plan.schemas.get('revenue').column.unit, 'USD');
  const result = executeUnified(plan, sources()); assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.outputs.get('edit').table.rows.map(row => row.cells.quota), [100, 200]);
  assert.deepEqual([...result.outputs.get('revenue').column.values], [50, 400]);
  assert.equal(table.rows[0].cells.quota, 500);
});

test('unified execution charges source backing once across publications and before allocating an output', () => {
  const input = graph().find(node => node.id === 'ratio');
  const alias = { id: 'alias', operator: 'publish', inputs: ['ratio'] };
  const plan = planUnified([input, alias, { id: 'product', operator: 'multiply', inputs: ['ratio', 'alias'] }]);
  const run = columnBytes => executeUnified(plan, sources(), { tableRows: 2, columnBytes });
  for (const [bytes, node] of [[17, 'ratio'], [35, 'product']]) {
    const result = run(bytes);
    assert.equal(result.outputs.size, 0);
    assert.equal(result.diagnostics.at(-1).node, node);
    assert.match(result.diagnostics.at(-1).message, /buffer budget/);
  }
  const result = run(36);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.outputs.get('alias').column.values, ratio.column.values);
  assert.deepEqual([...result.outputs.get('product').column.values], [0.25, 4]);
});

test('unified planner blocks bad dependencies, projections, cycles and invalid commands', () => {
  const bad = graph(); bad[1] = { ...bad[1], params: { column: 'source-id' } };
  assert.ok(planUnified(bad).diagnostics.some(d => d.code === 'invalid-projection'));
  assert.equal(executeUnified(planUnified(bad), sources()).outputs.size, 0);
  const invalid = graph(); invalid[3] = { ...invalid[3], params: { command: { kind: 'range', row: 0, column: 1, values: [['bad']] } } };
  const result = executeUnified(planUnified(invalid), sources());
  assert.equal(result.outputs.size, 0); assert.match(result.diagnostics.at(-1).message, /finite/);
  assert.ok(planUnified([{ id: 'a', operator: 'multiply', inputs: ['a', 'missing'] }]).diagnostics.some(d => d.code === 'cycle'));
  assert.ok(planUnified([{ id: 'a', operator: 'unknown', inputs: [] }]).diagnostics.some(d => d.code === 'unknown-operator'));
});

test('persisted table lineage compiles with downstream numerical dependencies', () => {
  let n = 0; const makeId = () => `id-${++n}`;
  const draft = seedTableGraph(createSampleDraft(), makeId), root = getTableRevision(draft, table.id);
  const updated = commitTableCommand(draft, table.id, root.id, { kind: 'range', row: 0, column: 1, values: [['100'], ['200']] }, makeId);
  const selected = getTableRevision(updated, table.id);
  const downstream = [
    { id: 'projected', operator: 'table.column', inputs: [selected.nodeId], params: { column: 'quota' } },
    { id: 'ratio', operator: 'source', inputs: [], params: { source: 'ratio', schema: ratioSchema } },
    { id: 'revenue', operator: 'multiply', inputs: ['projected', 'ratio'] },
  ];
  const compiled = compileTableLineage(updated.project.tableGraph, table.id, selected.id, downstream);
  const result = executeUnified(compiled.plan, new Map([[compiled.sourceId, { kind: 'table', table: compiled.sourceTable }], ['ratio', ratio]]));
  assert.deepEqual(result.diagnostics, []); assert.deepEqual([...result.outputs.get('revenue').column.values], [50, 400]);
  assert.ok(compiled.plan.nodes.find(node => node.id === selected.nodeId).inputs.includes(root.nodeId));
});

test('project program operator bindings depend on the selected table lineage', () => {
  let n = 0; const makeId = () => `project-${++n}`;
  const draft = seedTableGraph(createSampleDraft(), makeId), root = getTableRevision(draft, table.id);
  const edited = commitTableCommand(draft, table.id, root.id, { kind: 'range', row: 0, column: 1, values: [['100'], ['200']] }, makeId);
  const selected = getTableRevision(edited, table.id);
  const port = (id, direction, type) => ({ id, label: id, direction, type });
  const nodes = [
    { id: 'view', label: 'Table view', operation: 'table.source',
      ports: [port('table', 'input', 'table'), port('value', 'output', 'table')], references: [],
      execution: { tableInput: { port: 'table', table: table.id }, params: { source: 'previous-source', tableSchema: schemaForTable(table) } } },
    { id: 'projected', label: 'Quota', operation: 'table.column', ports: [port('table', 'input', 'table'), port('value', 'output', 'money')], references: [],
      execution: { tableInput: { port: 'table', table: table.id }, params: { column: 'quota' } } },
    { id: 'ratio', label: 'Rate', operation: 'source', ports: [port('value', 'output', 'ratio')], references: [],
      execution: { params: { source: 'ratio', schema: ratioSchema } } },
    { id: 'revenue', label: 'Revenue', operation: 'multiply', ports: [port('quota', 'input', 'money'), port('ratio', 'input', 'ratio')], references: [], execution: {} },
  ];
  const edges = [
    { id: 'rate', from: { node: 'ratio', port: 'value' }, to: { node: 'revenue', port: 'ratio' } },
    { id: 'money', from: { node: 'projected', port: 'value' }, to: { node: 'revenue', port: 'quota' } },
  ];
  const project = { ...edited.project, programs: [{ id: 'model', kind: 'commercial', nodes, edges }] };
  const execute = revision => {
    const compiled = compileProjectExecution(project, table.id, revision);
    return executeUnified(compiled.plan, new Map([[compiled.sourceId, { kind: 'table', table: compiled.sourceTable }], ['ratio', ratio]]));
  };
  const result = execute(selected.id);
  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.outputs.get('view').table, result.outputs.get(selected.nodeId).table);
  assert.deepEqual([...result.outputs.get('revenue').column.values], [50, 400]);
  assert.deepEqual([...execute(root.id).outputs.get('revenue').column.values], [250, 1500]);

  const pinnedNodes = nodes.map(node => node.id === 'projected' ? {
    ...node, execution: { ...node.execution, tableInput: { ...node.execution.tableInput, revision: selected.id } },
  } : node);
  const pinned = { ...project, programs: [{ ...project.programs[0], nodes: pinnedNodes }] };
  const pinnedPlan = compileProjectExecution(pinned, table.id, root.id);
  assert.deepEqual(pinnedPlan.plan.diagnostics, []);
  assert.equal(pinnedPlan.plan.nodes.filter(node => node.id === root.nodeId).length, 1);
  const pinnedResult = executeUnified(pinnedPlan.plan, new Map([[pinnedPlan.sourceId, { kind: 'table', table: pinnedPlan.sourceTable }], ['ratio', ratio]]));
  assert.deepEqual([...pinnedResult.outputs.get('revenue').column.values], [50, 400]);

  const disconnected = { ...project, programs: [{ ...project.programs[0], edges: edges.slice(0, 1) }] };
  assert.ok(compileProjectExecution(disconnected, table.id, selected.id).plan.diagnostics.some(d => d.code === 'invalid-input-binding'));
  const incompatible = { ...project, programs: [{ ...project.programs[0], edges: [
    edges[0], { ...edges[1], from: edges[0].from },
  ] }] };
  assert.ok(compileProjectExecution(incompatible, table.id, selected.id).plan.diagnostics.some(d => d.code === 'invalid-program-edge'));
  const legacy = { id: 'legacy', kind: 'commercial', nodes: [
    { id: 'legacy-source', operation: 'source', label: 'Legacy source', ports: [], references: [] },
  ], edges: [] };
  const unsupported = { ...project, programs: [...project.programs, legacy] };
  assert.ok(compileProjectExecution(unsupported, table.id, selected.id).plan.diagnostics.some(d => d.code === 'unsupported-program-node'));
  assert.equal(unsupported.programs[1].nodes[0].operation, 'source');
});

test('persisted payloads with valid operator discriminants fail during planning', () => {
  const roster = graph().find(node => node.id === 'roster');
  const invalid = [
    [{ ...roster, params: { ...roster.params, tableSchema: { kind: 'table' } } }, 'invalid-table-source'],
    [{ id: 'rename', operator: 'table.rename-column', inputs: ['roster'], params: {
      command: { kind: 'rename-column', id: 'quota', label: 17 },
    } }, 'invalid-table-command'],
    [{ id: 'range', operator: 'table.range', inputs: ['roster'], params: {
      command: { kind: 'range', row: 0, column: 1, values: [[125]] },
    } }, 'invalid-table-command'],
    [{ id: 'draw', operator: 'generator.draw', inputs: ['roster'], params: {
      generator: { resolved: {}, seed: 'fixed', worlds: { id: 'worlds', keys: ['world:0'] } },
    } }, 'invalid-generator-binding'],
  ];
  for (const [node, code] of invalid) {
    const plan = planUnified(node.id === roster.id ? [node] : [roster, node]);
    assert.deepEqual(plan.diagnostics.map(item => [item.node, item.code]), [[node.id, code]]);
    assert.equal(plan.schemas.has(node.id), false);
    const result = executeUnified(plan, { get() { assert.fail('invalid plan attempted source preparation'); } });
    assert.deepEqual(result.diagnostics, plan.diagnostics);
    assert.equal(result.outputs.size, 0);
  }
});

test('an extension parses once and receives its normalized parameters until execution', () => {
  let parses = 0;
  const extension = defineExtensionOperator({
    id: 'example.constant', capabilities: {},
    parseParams(raw) {
      parses++;
      return typeof raw === 'number'
        ? { ok: true, value: { value: raw } }
        : { ok: false, code: 'invalid-example-constant', message: 'Expected a number.' };
    },
    validate() { return []; },
    infer() { return { kind: 'column', column: { type: 'number', storage: 'float64', unit: 'ratio', nullable: false } }; },
    execute(node, _inputs, schema) {
      return { kind: 'column', column: { schema: schema.column, values: Float64Array.of(node.params.value),
        validity: Uint8Array.of(1), ownership: 'produced' } };
    },
  });
  const registry = new Map([[extension.id, extension]]);
  const node = { id: 'out', operator: extension.id, inputs: [], params: 12 };
  const plan = planUnified([node], registry);
  for (let run = 0; run < 2; run++) {
    const result = executeUnified(plan, new Map());
    assert.deepEqual(result.diagnostics, []);
    assert.deepEqual([...result.outputs.get('out').column.values], [12]);
  }
  assert.equal(parses, 1);
  assert.equal(node.params, 12);
  assert.match(executeUnified(plan, new Map(), { tableRows: 0, columnBytes: 8 }).diagnostics[0].message, /buffer budget/);
  assert.equal(planUnified([{ ...node, params: '12' }], registry).diagnostics[0].code, 'invalid-example-constant');
});

test('structural command errors block inference and missing sources block kernels before execution', () => {
  const invalid = graph();
  invalid[3] = { ...invalid[3], params: { command: { kind: 'range', row: 0, column: 1, values: [['1'], ['2', '3']] } } };
  const invalidPlan = planUnified(invalid);
  assert.equal(invalidPlan.diagnostics[0].code, 'invalid-table-command');
  assert.equal(invalidPlan.schemas.has('edit'), false);

  const registry = new Map(unifiedOperators);
  const edit = registry.get('table.range');
  let edits = 0;
  registry.set('table.range', { ...edit, execute(...args) { edits++; return edit.execute(...args); } });
  const plan = planUnified(graph(), registry);
  const incomplete = sources();
  incomplete.delete('ratio');
  const failed = executeUnified(plan, incomplete);
  assert.equal(failed.outputs.size, 0);
  assert.equal(failed.diagnostics.at(-1).node, 'ratio');
  assert.equal(edits, 0);

  const reordered = { ...table, columns: table.columns.map(({ type, ...column }) => ({ type, ...column })) };
  const valid = executeUnified(plan, new Map([...sources(), ['roster', { kind: 'table', table: reordered }]]));
  assert.deepEqual(valid.diagnostics, []);
  assert.equal(edits, 1);
});

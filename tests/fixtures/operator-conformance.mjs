import assert from 'node:assert/strict';
import { columnLayout, columnOffset } from '../../src/core/columnar.ts';
import { schemaForTable } from '../../src/core/unified.ts';
import { resolveGenerator } from '../../src/model/generator.ts';

export const defaultWorlds = ['world:0', 'world:1', 'world:2', 'world:3', 'world:4'];
const entityKeys = ['A', 'B', 'C'];
const entity = { id: 'entity', keys: entityKeys };
const worldNum = world => Number(world.split(':')[1]);
const worldAxis = worlds => ({ id: 'worlds', keys: [...worlds] });
const numSchema = ({ unit = 'USD', worlds, nullable = false, entity: axis = entity, entityId } = {}) => ({
  type: 'number', storage: 'float64', unit, nullable,
  entity: entityId ? { id: entityId, keys: [...axis.keys] } : axis,
  ...(worlds ? { world: worldAxis(worlds) } : {}),
});
const columnValue = (schema, values, validity = values.map(() => 1), ownership = 'inherited') => ({
  kind: 'column',
  column: { schema, values: Float64Array.from(values), validity: Uint8Array.from(validity), ownership },
});
const sourceNode = (id, schema) => ({ id, operator: 'source', inputs: [], params: { source: id, schema } });
const tableSourceNode = (id, table) => ({ id, operator: 'table.source', inputs: [], params: { source: id, tableSchema: schemaForTable(table) } });
const tableValue = (table, worldColumns) => ({ kind: 'table', table, ...(worldColumns ? { worldColumns } : {}) });
const eachWorld = (worlds, fn) => worlds.flatMap((world, worldIndex) => entityKeys.map((key, index) => fn(world, worldIndex, index, key)));
const flatValues = (worlds, fn) => worlds.flatMap((world, worldIndex) => entityKeys.map((key, index) => fn(world, worldIndex, index, key)));

function expectedColumn(schema, values, validity) {
  return { schema, values: Float64Array.from(values), validity: Uint8Array.from(validity) };
}
function assertColumnOutput(output, expected, ownership = 'produced') {
  assert.equal(output.kind, 'column');
  const { column } = output;
  assert.deepEqual(column.schema, expected.schema);
  if (ownership) assert.equal(column.ownership, ownership);
  if (columnLayout(column) === 'dense' && !column.rows) {
    assert.deepEqual(Array.from(column.values), Array.from(expected.values));
    assert.deepEqual(Array.from(column.validity), Array.from(expected.validity));
    return;
  }
  const entities = expected.schema.entity?.keys.length ?? 1;
  const worlds = expected.schema.world?.keys.length ?? 1;
  for (let world = 0; world < worlds; world++) {
    for (let entity = 0; entity < entities; entity++) {
      const logical = world * entities + entity;
      const offset = columnOffset(column, world, entity);
      assert.equal(column.values[offset], expected.values[logical]);
      assert.equal(column.validity[offset], expected.validity[logical]);
    }
  }
}
function columnValues(output) {
  return Array.from(output.column.values);
}
function columnValidity(output) {
  return Array.from(output.column.validity);
}
function worldColumn(output, id, worldIndex, rowCount) {
  const column = output.worldColumns?.get(id);
  assert.ok(column, `world column ${id}`);
  const values = [], validity = [];
  for (let row = 0; row < rowCount; row++) {
    const offset = columnOffset(column, worldIndex, row);
    values.push(column.validity[offset] ? column.values[offset] : null);
    validity.push(column.validity[offset]);
  }
  return { column, values, validity };
}

function sourceCase({ worlds, nodes, sources, target }) {
  return { worlds, nodes, sources: new Map(sources), target };
}
function arithmeticFixture(id, config) {
  const combine = config.combine;
  const sourceData = worlds => {
    const schemaA = numSchema({ unit: config.unitA, worlds });
    const schemaB = numSchema({ unit: config.unitB, worlds, nullable: true });
    const valuesA = flatValues(worlds, (world, w, r) => 10 + r * 5 + worldNum(world) * 10);
    const validityA = valuesA.map(() => 1);
    const valuesB = flatValues(worlds, (world, w, r) => id === 'divide' && worldNum(world) === 1 && r === 1 ? 0 : 2 + r + worldNum(world));
    const validityB = flatValues(worlds, (world, w, r) => r === 2 && worldNum(world) === 4 ? 0 : 1);
    const resultUnit = config.resultUnit ?? config.unitA;
    const resultNullable = config.nullable ?? true;
    const resultSchema = numSchema({ unit: resultUnit, worlds, nullable: resultNullable });
    const values = [], validity = [];
    for (let index = 0; index < valuesA.length; index++) {
      if (validityA[index] !== 1 || validityB[index] !== 1) { values.push(0); validity.push(0); continue; }
      const value = combine(valuesA[index], valuesB[index]);
      if (value === null) { values.push(0); validity.push(0); continue; }
      values.push(value); validity.push(1);
    }
    return {
      schemaA, schemaB, resultSchema, valuesA, validityA, valuesB, validityB, target: 'out',
      expected: expectedColumn(resultSchema, values, validity),
      nodes: [sourceNode('a', schemaA), sourceNode('b', schemaB), { id: 'out', operator: id, inputs: ['a', 'b'] }],
      sources: [['a', columnValue(schemaA, valuesA, validityA)], ['b', columnValue(schemaB, valuesB, validityB)]],
    };
  };
  const broadcast = (worlds) => {
    if (id === 'select') return selectBroadcast(worlds);
    if (id === 'divide') {
      const invariant = numSchema({ unit: config.unitA });
      const worldSchema = numSchema({ unit: config.unitB, worlds });
      const left = [10, 20, 30];
      const right = flatValues(worlds, (world, w, r) => 2 + worldNum(world) + r);
      const resultSchema = numSchema({ unit: 'ratio', worlds, nullable: true });
      const values = right.map((value, index) => left[index % 3] / value);
      const validity = values.map(() => 1);
      return {
        nodes: [sourceNode('a', invariant), sourceNode('b', worldSchema), { id: 'out', operator: 'divide', inputs: ['a', 'b'] }],
        sources: [['a', columnValue(invariant, left)], ['b', columnValue(worldSchema, right)]],
        target: 'out', expected: expectedColumn(resultSchema, values, validity),
      };
    }
    if (id === 'multiply') {
      const invariant = numSchema({ unit: config.unitA });
      const worldSchema = numSchema({ unit: 'ratio', worlds });
      const left = [10, 20, 30];
      const right = flatValues(worlds, (world, w, r) => 0.5 + worldNum(world) * 0.25 + r * 0.1);
      const resultSchema = numSchema({ unit: config.unitA, worlds });
      const values = right.map((value, index) => left[index % 3] * value);
      const validity = values.map(() => 1);
      return {
        nodes: [sourceNode('a', invariant), sourceNode('b', worldSchema), { id: 'out', operator: 'multiply', inputs: ['a', 'b'] }],
        sources: [['a', columnValue(invariant, left)], ['b', columnValue(worldSchema, right)]],
        target: 'out', expected: expectedColumn(resultSchema, values, validity),
      };
    }
    const invariant = numSchema({ unit: config.unitA });
    const worldSchema = numSchema({ unit: config.unitB, worlds });
    const left = [10, 20, 30];
    const right = flatValues(worlds, (world, w, r) => 2 + worldNum(world) + r);
    const resultSchema = numSchema({ unit: config.resultUnit ?? config.unitA, worlds, nullable: false });
    const values = right.map((value, index) => combine(left[index % 3], value));
    const validity = values.map(() => 1);
    return {
      nodes: [sourceNode('a', invariant), sourceNode('b', worldSchema), { id: 'out', operator: id, inputs: ['a', 'b'] }],
      sources: [['a', columnValue(invariant, left)], ['b', columnValue(worldSchema, right)]],
      target: 'out', expected: expectedColumn(resultSchema, values, validity),
    };
  };
  const boundary = (worlds) => {
    const schemaA = numSchema({ unit: config.unitA, worlds, entity: { id: 'entity', keys: [] } });
    const schemaB = numSchema({ unit: config.unitB, worlds, entity: { id: 'entity', keys: [] } });
    const resultSchema = numSchema({ unit: config.resultUnit ?? config.unitA, worlds, nullable: id === 'divide', entity: { id: 'entity', keys: [] } });
    return {
      nodes: [sourceNode('a', schemaA), sourceNode('b', schemaB), { id: 'out', operator: id, inputs: ['a', 'b'] }],
      sources: [['a', columnValue(schemaA, [])], ['b', columnValue(schemaB, [])]],
      target: 'out', expected: expectedColumn(resultSchema, [], []),
    };
  };
  return {
    valid: worlds => sourceCase({ worlds, ...sourceData(worlds) }),
    checkSchema(schema, { worlds }) {
      assert.equal(schema.kind, 'column');
      assert.equal(schema.column.unit, config.resultUnit ?? config.unitA);
      assert.equal(schema.column.nullable, config.nullable ?? true);
      assert.deepEqual(schema.column.world, worldAxis(worlds));
    },
    assertOutput(output, { worlds }) { assertColumnOutput(output, sourceData(worlds).expected); },
    ownership: 'produced',
    invalid: {
      kind: 'plan', code: 'unit-mismatch',
      build: () => {
        const schemaA = numSchema({ unit: config.unitA });
        const schemaB = numSchema({ unit: config.badUnitB ?? 'EUR' });
        return {
          nodes: [sourceNode('a', schemaA), sourceNode('b', schemaB), { id: 'out', operator: id, inputs: ['a', 'b'] }],
          sources: new Map([['a', columnValue(schemaA, [10, 20, 30])], ['b', columnValue(schemaB, [1, 2, 3])]]),
        };
      },
    },
    broadcast: {
      build: worlds => broadcast(worlds),
      check(output, { worlds }) { assertColumnOutput(output, broadcast(worlds).expected); },
    },
    boundary: {
      build: worlds => boundary(worlds),
      check(output, { worlds }) { assertColumnOutput(output, boundary(worlds).expected); },
    },
  };
}

function selectBroadcast(worlds) {
  const conditionSchema = numSchema({ unit: 'ratio', worlds });
  const yesSchema = numSchema({ unit: 'USD' });
  const noSchema = numSchema({ unit: 'USD', worlds });
  const condition = flatValues(worlds, (world, w, r) => (worldNum(world) + r) % 2);
  const conditionValidity = condition.map(() => 1);
  const yes = [100, 200, 300];
  const no = flatValues(worlds, (world, w, r) => worldNum(world) * 10 + r);
  const resultSchema = numSchema({ unit: 'USD', worlds });
  const values = condition.map((value, index) => value === 1 ? yes[index % 3] : no[index]);
  const validity = values.map(() => 1);
  return {
    nodes: [sourceNode('c', conditionSchema), sourceNode('y', yesSchema), sourceNode('n', noSchema),
      { id: 'out', operator: 'select', inputs: ['c', 'y', 'n'] }],
    sources: [['c', columnValue(conditionSchema, condition, conditionValidity)],
      ['y', columnValue(yesSchema, yes)], ['n', columnValue(noSchema, no)]],
    target: 'out', expected: expectedColumn(resultSchema, values, validity),
  };
}

const numericFixture = (id, config) => arithmeticFixture(id, config);

const selectFixture = (() => {
  const schemaCase = worlds => {
    const condition = numSchema({ unit: 'ratio', worlds, nullable: true });
    const yes = numSchema({ unit: 'USD', worlds, nullable: true });
    const no = numSchema({ unit: 'USD', worlds, nullable: true });
    const conditionValues = flatValues(worlds, (world, w, r) => (r + worldNum(world)) % 2);
    const conditionValidity = flatValues(worlds, (world, w, r) => (r === 2 && worldNum(world) === 0) ? 0 : 1);
    const yesValues = flatValues(worlds, (world, w, r) => 10 + r + worldNum(world));
    const yesValidity = flatValues(worlds, (world, w, r) => (r === 1 && worldNum(world) === 1) ? 0 : 1);
    const noValues = flatValues(worlds, (world, w, r) => 100 + r + worldNum(world));
    const noValidity = flatValues(worlds, (world, w, r) => (r === 0 && worldNum(world) === 0) ? 0 : 1);
    const resultSchema = numSchema({ unit: 'USD', worlds, nullable: true });
    const values = [], validity = [];
    for (let index = 0; index < conditionValues.length; index++) {
      if (conditionValidity[index] !== 1) { values.push(0); validity.push(0); continue; }
      const branch = conditionValues[index] === 1 ? yesValidity : noValidity;
      const branchValues = conditionValues[index] === 1 ? yesValues : noValues;
      if (branch[index] !== 1) { values.push(0); validity.push(0); continue; }
      values.push(branchValues[index]); validity.push(1);
    }
    return {
      condition, yes, no, resultSchema, target: 'out',
      expected: expectedColumn(resultSchema, values, validity),
      nodes: [sourceNode('c', condition), sourceNode('y', yes), sourceNode('n', no), { id: 'out', operator: 'select', inputs: ['c', 'y', 'n'] }],
      sources: [['c', columnValue(condition, conditionValues, conditionValidity)],
        ['y', columnValue(yes, yesValues, yesValidity)], ['n', columnValue(no, noValues, noValidity)]],
    };
  };
  let boundaryExpected;
  return {
    valid(worlds) { return sourceCase({ worlds, ...schemaCase(worlds) }); },
    checkSchema(schema, { worlds }) {
      assert.equal(schema.kind, 'column');
      assert.equal(schema.column.unit, 'USD');
      assert.equal(schema.column.nullable, true);
      assert.deepEqual(schema.column.world, worldAxis(worlds));
    },
    assertOutput(output, { worlds }) { assertColumnOutput(output, schemaCase(worlds).expected); },
    ownership: 'produced',
    invalid: {
      kind: 'plan', code: 'input-count',
      build: () => {
        const condition = numSchema({ unit: 'ratio' });
        return { nodes: [sourceNode('c', condition), { id: 'out', operator: 'select', inputs: ['c'] }],
          sources: new Map([['c', columnValue(condition, [1, 0, 1])]]) };
      },
    },
    broadcast: {
      build: worlds => selectBroadcast(worlds),
      check(output, { worlds }) { assertColumnOutput(output, selectBroadcast(worlds).expected); },
    },
    boundary: {
      build: () => {
        const condition = numSchema({ unit: 'ratio', entity: { id: 'entity', keys: [] } });
        const value = numSchema({ unit: 'USD', entity: { id: 'entity', keys: [] } });
        const result = { ...numSchema({ unit: 'USD', entity: { id: 'entity', keys: [] } }), world: undefined };
        boundaryExpected = expectedColumn(result, [], []);
        return {
          nodes: [sourceNode('c', condition), sourceNode('y', value), sourceNode('n', value), { id: 'out', operator: 'select', inputs: ['c', 'y', 'n'] }],
          sources: [['c', columnValue(condition, [])], ['y', columnValue(value, [])], ['n', columnValue(value, [])]],
          target: 'out',
        };
      },
      check(output) { assertColumnOutput(output, boundaryExpected); },
    },
  };
})();


const numericFixtures = {
  source: {
    valid(worlds) {
      const schema = numSchema({ unit: 'USD', worlds });
      const values = flatValues(worlds, (world, w, r) => 10 + worldNum(world) * 3 + r);
      return {
        worlds,
        nodes: [sourceNode('s', schema)],
        sources: new Map([['s', columnValue(schema, values)]]),
        target: 's',
        expectedSchema: schema,
        expected: values,
      };
    },
    checkSchema(schema) { assert.equal(schema.kind, 'column'); },
    assertOutput(output, { worlds }) {
      const schema = numSchema({ unit: 'USD', worlds });
      const values = flatValues(worlds, (world, w, r) => 10 + worldNum(world) * 3 + r);
      assertColumnOutput(output, { schema, values, validity: values.map(() => 1) }, 'inherited');
    },
    ownership: 'inherited',
    invalid: {
      kind: 'plan', code: 'incomplete-source',
      build: () => ({ nodes: [{ id: 'bad', operator: 'source', inputs: [], params: { source: 's' } }], sources: new Map() }),
    },
    broadcast: null,
    exceptions: { broadcast: 'A numeric source supplies its own axis-bearing column; broadcasting is exercised by arithmetic fixtures.' },
    boundary: {
      build() {
        const schema = numSchema({ unit: 'USD', entity: { id: 'entity', keys: [] } });
        return { nodes: [sourceNode('s', schema)], sources: new Map([['s', columnValue(schema, [])]]), target: 's',
          expected: expectedColumn(schema, [], []) };
      },
      check(output, { plan, result }) {
        const built = plan.nodes[0];
        assert.equal(built.operator, 'source');
        assertColumnOutput(output, expectedColumn(numSchema({ unit: 'USD', entity: { id: 'entity', keys: [] } }), [], []), 'inherited');
      },
    },
  },
  add: numericFixture('add', { unitA: 'USD', unitB: 'USD', combine: (a, b) => a + b, badUnitB: 'ratio' }),
  subtract: numericFixture('subtract', { unitA: 'USD', unitB: 'USD', combine: (a, b) => a - b, badUnitB: 'ratio' }),
  multiply: numericFixture('multiply', { unitA: 'USD', unitB: 'ratio', combine: (a, b) => a * b, badUnitB: 'USD', resultUnit: 'USD' }),
  divide: numericFixture('divide', { unitA: 'USD', unitB: 'USD', combine: (a, b) => b === 0 ? null : a / b, badUnitB: 'EUR', resultUnit: 'ratio', nullable: true }),
  max: numericFixture('max', { unitA: 'USD', unitB: 'USD', combine: (a, b) => Math.max(a, b), badUnitB: 'ratio' }),
  gt: numericFixture('gt', { unitA: 'USD', unitB: 'USD', combine: (a, b) => Number(a > b), badUnitB: 'ratio', resultUnit: 'ratio' }),
  gte: numericFixture('gte', { unitA: 'USD', unitB: 'USD', combine: (a, b) => Number(a >= b), badUnitB: 'ratio', resultUnit: 'ratio' }),
  lt: numericFixture('lt', { unitA: 'USD', unitB: 'USD', combine: (a, b) => Number(a < b), badUnitB: 'ratio', resultUnit: 'ratio' }),
  lte: numericFixture('lte', { unitA: 'USD', unitB: 'USD', combine: (a, b) => Number(a <= b), badUnitB: 'ratio', resultUnit: 'ratio' }),
  eq: numericFixture('eq', { unitA: 'USD', unitB: 'USD', combine: (a, b) => Number(a === b), badUnitB: 'ratio', resultUnit: 'ratio' }),
  select: selectFixture,
};

const constantFixture = {
  valid(worlds) {
    return {
      worlds, nodes: [{ id: 'out', operator: 'constant', inputs: [], params: { constant: { value: 2.5, unit: 'USD' } } }],
      sources: new Map(), target: 'out',
      expectedSchema: { kind: 'column', column: { type: 'number', storage: 'float64', unit: 'USD', nullable: false } },
      expected: expectedColumn({ type: 'number', storage: 'float64', unit: 'USD', nullable: false }, [2.5], [1]),
    };
  },
  checkSchema(schema) {
    assert.deepEqual(schema, { kind: 'column', column: { type: 'number', storage: 'float64', unit: 'USD', nullable: false } });
  },
  assertOutput(output) {
    assertColumnOutput(output, { schema: { type: 'number', storage: 'float64', unit: 'USD', nullable: false }, values: [2.5], validity: [1] });
  },
  ownership: 'produced',
  invalid: {
    kind: 'plan', code: 'invalid-constant',
    build: () => ({ nodes: [{ id: 'out', operator: 'constant', inputs: [], params: { constant: { value: Infinity, unit: 'ratio' } } }], sources: new Map() }),
  },
  broadcast: null,
  exceptions: { broadcast: 'A constant is an invariant scalar with no inputs; its broadcast into world arithmetic is verified by the multiply and comparison fixtures.' },
  boundary: {
    build: () => ({ nodes: [{ id: 'out', operator: 'constant', inputs: [], params: { constant: { value: 0, unit: 'ratio' } } }], sources: new Map(), target: 'out',
      expected: expectedColumn({ type: 'number', storage: 'float64', unit: 'ratio', nullable: false }, [0], [1]) }),
    check(output) { assertColumnOutput(output, { schema: { type: 'number', storage: 'float64', unit: 'ratio', nullable: false }, values: [0], validity: [1] }); },
  },
};

function basicTable(rows = null, columns = null, extra = {}) {
  return {
    id: 'base', label: 'Base',
    columns: columns ?? [
      { id: 'id', label: 'ID', type: 'text' },
      { id: 'qty', label: 'Qty', type: 'ratio' },
      { id: 'note', label: 'Note', type: 'text' },
    ],
    keyColumn: 'id',
    rows: rows ?? [
      { key: 'r1', cells: { id: 'A', qty: 10, note: 'alpha' } },
      { key: 'r2', cells: { id: 'B', qty: 20, note: 'beta' } },
      { key: 'r3', cells: { id: 'C', qty: null, note: '' } },
    ],
    ...extra,
  };
}

const tableSourceFixture = {
  valid() {
    const table = basicTable();
    return { nodes: [tableSourceNode('base', table)], sources: new Map([['base', tableValue(table)]]), target: 'base' };
  },
  checkSchema(schema) { assert.equal(schema.kind, 'table'); assert.equal(schema.tableId, 'base'); },
  assertOutput(output, { worlds }) {
    assert.equal(output.kind, 'table');
    assert.deepEqual(output.table, basicTable());
    assert.equal(output.worldColumns, undefined);
  },
  ownership: output => { assert.equal(output.kind, 'table'); assert.equal(output.worldColumns, undefined); },
  invalid: {
    kind: 'plan', code: 'invalid-table-source',
    build: () => ({ nodes: [{ id: 'bad', operator: 'table.source', inputs: [], params: { source: 'missing' } }], sources: new Map() }),
  },
  broadcast: null,
  exceptions: { broadcast: 'A table source supplies a materialized table value rather than numeric column broadcasting.' },
  boundary: {
    build: () => {
      const table = basicTable([]);
      return { nodes: [tableSourceNode('base', table)], sources: new Map([['base', tableValue(table)]]), target: 'base' };
    },
    check(output) { assert.equal(output.kind, 'table'); assert.deepEqual(output.table.rows, []); },
  },
};

const tableViewFixture = {
  valid() {
    const table = basicTable();
    return { nodes: [tableSourceNode('base', table), { id: 'out', operator: 'table.view', inputs: ['base'] }],
      sources: new Map([['base', tableValue(table)]]), target: 'out' };
  },
  checkSchema(schema) { assert.equal(schema.kind, 'table'); },
  assertOutput(output) { assert.equal(output.kind, 'table'); assert.deepEqual(output.table, basicTable()); },
  ownership: output => { assert.equal(output.kind, 'table'); assert.equal(output.worldColumns, undefined); },
  invalid: {
    kind: 'plan', code: 'invalid-table-view',
    build: () => ({ nodes: [{ id: 'out', operator: 'table.view', inputs: [] }], sources: new Map() }),
  },
  broadcast: null,
  exceptions: { broadcast: 'A table view forwards a table input and has no numeric column broadcast semantics.' },
  boundary: {
    build: () => {
      const base = basicTable([]);
      return { nodes: [tableSourceNode('base', base), { id: 'out', operator: 'table.view', inputs: ['base'] }],
        sources: new Map([['base', tableValue(base)]]), target: 'out' };
    },
    check(output) { assert.equal(output.kind, 'table'); assert.deepEqual(output.table.rows, []); },
  },
};

const projectionFixture = {
  valid(worlds) {
    const base = basicTable();
    const generation = { seed: 'projection', worlds: worldAxis(worlds), variables: [] };
    const recipe = { kind: 'generate-column', id: 'draw', label: 'Draw', distribution: { kind: 'fixed', parameters: { value: 7 } }, bindings: [] };
    return {
      worlds,
      nodes: [tableSourceNode('base', base),
        { id: 'gen', operator: 'table.generate-column', inputs: ['base'], params: { command: recipe, generation } },
        { id: 'out', operator: 'table.column', inputs: ['gen'], params: { column: 'draw' } }],
      sources: new Map([['base', tableValue(base)]]), target: 'out',
    };
  },
  checkSchema(schema, { worlds }) {
    assert.equal(schema.kind, 'column');
    assert.equal(schema.column.unit, 'ratio');
    assert.equal(schema.column.nullable, false);
    assert.deepEqual(schema.column.entity, { id: 'base', keys: ['r1', 'r2', 'r3'] });
    assert.deepEqual(schema.column.world, worldAxis(worlds));
  },
  assertOutput(output, { worlds, result }) {
    const expectedSchema = numSchema({ unit: 'ratio', worlds, nullable: false, entity: { id: 'base', keys: ['r1', 'r2', 'r3'] } });
    const count = 3 * worlds.length;
    assertColumnOutput(output, { schema: expectedSchema, values: new Array(count).fill(7), validity: new Array(count).fill(1) });
    const generated = result.outputs.get('gen').worldColumns.get('draw');
    assert.equal(output.column.values, generated.values);
    assert.equal(output.column.validity, generated.validity);
  },
  ownership: 'produced',
  invalid: {
    kind: 'plan', code: 'invalid-projection',
    build: () => {
      const base = basicTable();
      return { nodes: [tableSourceNode('base', base), { id: 'out', operator: 'table.column', inputs: ['base'], params: { column: 'name' } }],
        sources: new Map([['base', tableValue(base)]]) };
    },
  },
  broadcast: null,
  exceptions: { broadcast: 'Column projection preserves its input table axes; table-column broadcasting is covered by generated-column projection and arithmetic fixtures.' },
  boundary: {
    build: () => {
      const base = basicTable([]);
      return { nodes: [tableSourceNode('base', base), { id: 'out', operator: 'table.column', inputs: ['base'], params: { column: 'qty' } }],
        sources: new Map([['base', tableValue(base)]]), target: 'out' };
    },
    check(output) {
      const expected = numSchema({ unit: 'ratio', nullable: true, entity: { id: 'base', keys: [] } });
      assertColumnOutput(output, { schema: expected, values: [], validity: [] });
    },
  },
};

const generatorDrawFixture = {
  valid(worlds) {
    const base = basicTable();
    const resolved = resolveGenerator(
      { generators: [{ id: 'g', label: 'G', distribution: { kind: 'fixed', parameters: { value: 4 } } }] },
      { id: 'draw', operation: 'generator.draw', references: [{ kind: 'generator', id: 'g' }], execution: { generator: { stream: 'draw-stream' } } },
    );
    const generator = { seed: 'draw-seed', worlds: worldAxis(worlds), resolved };
    return {
      worlds,
      nodes: [tableSourceNode('base', base), { id: 'out', operator: 'generator.draw', inputs: ['base'], params: { generator } }],
      sources: new Map([['base', tableValue(base)]]), target: 'out',
    };
  },
  checkSchema(schema, { worlds }) {
    assert.equal(schema.kind, 'column');
    assert.equal(schema.column.unit, 'ratio');
    assert.equal(schema.column.nullable, false);
    assert.deepEqual(schema.column.entity, { id: 'base', keys: ['r1', 'r2', 'r3'] });
    assert.deepEqual(schema.column.world, worldAxis(worlds));
  },
  assertOutput(output, { worlds }) {
    const schema = numSchema({ unit: 'ratio', worlds, nullable: false, entity: { id: 'base', keys: ['r1', 'r2', 'r3'] } });
    const count = 3 * worlds.length;
    assertColumnOutput(output, { schema, values: new Array(count).fill(4), validity: new Array(count).fill(1) });
  },
  ownership: 'produced',
  invalid: {
    kind: 'plan', code: 'invalid-generator-binding',
    build: () => {
      const base = basicTable();
      return { nodes: [tableSourceNode('base', base),
        { id: 'out', operator: 'generator.draw', inputs: ['base'], params: { generator: { seed: 's', worlds: worldAxis(['world:0']) } } }],
        sources: new Map([['base', tableValue(base)]]) };
    },
  },
  broadcast: null,
  exceptions: { broadcast: 'Generator draws produce entity-by-world numeric columns; static scalar broadcast is covered by arithmetic fixtures.' },
  boundary: {
    build: () => {
      const base = basicTable([]);
      const resolved = resolveGenerator(
        { generators: [{ id: 'g', label: 'G', distribution: { kind: 'fixed', parameters: { value: 4 } } }] },
        { id: 'draw', operation: 'generator.draw', references: [{ kind: 'generator', id: 'g' }], execution: { generator: { stream: 'draw-stream' } } },
      );
      return { nodes: [tableSourceNode('base', base),
        { id: 'out', operator: 'generator.draw', inputs: ['base'], params: { generator: { seed: 'draw-seed', worlds: worldAxis(['world:0']), resolved } } }],
        sources: new Map([['base', tableValue(base)]]), target: 'out' };
    },
    check(output) {
      const schema = numSchema({ unit: 'ratio', worlds: ['world:0'], nullable: false, entity: { id: 'base', keys: [] } });
      assertColumnOutput(output, { schema, values: [], validity: [] });
    },
  },
};

const generateColumnFixture = {
  valid(worlds) {
    const base = basicTable([
      { key: 'r1', cells: { id: 'A', qty: 10, note: 'alpha' } },
      { key: 'r2', cells: { id: 'B', qty: 20, note: 'beta' } },
      { key: 'r3', cells: { id: 'C', qty: 30, note: '' } },
    ]);
    const command = { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [{ kind: 'column', path: [], field: 'value', column: 'qty' }],
      distribution: { kind: 'fixed', parameters: { value: 0 } } };
    const generation = { seed: 'generate', worlds: worldAxis(worlds), variables: [] };
    return {
      worlds,
      nodes: [tableSourceNode('base', base), { id: 'out', operator: 'table.generate-column', inputs: ['base'], params: { command, generation } }],
      sources: new Map([['base', tableValue(base)]]), target: 'out',
    };
  },
  checkSchema(schema, { worlds }) {
    assert.equal(schema.kind, 'table');
    assert.deepEqual(schema.world, worldAxis(worlds));
    assert.equal(schema.columns.at(-1).id, 'draw');
    assert.equal(schema.columns.at(-1).worldVarying, true);
  },
  assertOutput(output, { worlds }) {
    assert.equal(output.kind, 'table');
    assert.deepEqual(output.table.rows.map(row => row.key), ['r1', 'r2', 'r3']);
    const column = output.worldColumns?.get('draw');
    assert.ok(column);
    assert.equal(column.ownership, 'produced');
    worlds.forEach((world, worldIndex) => {
      assert.deepEqual(worldColumn(output, 'draw', worldIndex, 3).values, [10, 20, 30]);
    });
  },
  ownership: output => { assert.equal(output.worldColumns.get('draw').ownership, 'produced'); },
  invalid: [
    {
      kind: 'plan', code: 'invalid-generate-column',
      build: () => {
        const base = basicTable();
        return { nodes: [tableSourceNode('base', base), { id: 'out', operator: 'table.generate-column', inputs: ['base'], params: {
          command: { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [{ kind: 'column', path: [], field: 'value', column: 'id' }],
            distribution: { kind: 'fixed', parameters: { value: 0 } } },
          generation: { seed: 's', worlds: worldAxis(['world:0']), variables: [] } } }],
          sources: new Map([['base', tableValue(base)]]) };
      },
    },
    {
      kind: 'plan', code: 'invalid-generate-column',
      build: () => {
        const base = basicTable();
        return { nodes: [tableSourceNode('base', base), { id: 'out', operator: 'table.generate-column', inputs: ['base'], params: {
          command: { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [], distribution: { kind: 'uniform', parameters: { lower: 2, upper: 1 } } },
          generation: { seed: 's', worlds: worldAxis(['world:0']), variables: [] } } }],
          sources: new Map([['base', tableValue(base)]]) };
      },
    },
    {
      kind: 'execution', message: /row r2.*Parameter value/,
      build: () => {
        const base = basicTable();
        const rows = base.rows.map(row => row.key === 'r2' ? { ...row, cells: { ...row.cells, qty: null } } : row);
        const table = { ...base, rows };
        return { nodes: [tableSourceNode('base', table), { id: 'out', operator: 'table.generate-column', inputs: ['base'], params: {
          command: { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [{ kind: 'column', path: [], field: 'value', column: 'qty' }],
            distribution: { kind: 'fixed', parameters: { value: 0 } } },
          generation: { seed: 's', worlds: worldAxis(['world:0']), variables: [] } } }],
          sources: new Map([['base', tableValue(table)]]) };
      },
    },
    {
      kind: 'plan', code: 'invalid-generate-column',
      build: () => {
        const base = basicTable([]);
        return { nodes: [tableSourceNode('base', base), { id: 'out', operator: 'table.generate-column', inputs: ['base'], params: {
          command: { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [], distribution: { kind: 'gaussian', parameters: { center: 1, sd: -1, clampZero: true } } },
          generation: { seed: 's', worlds: worldAxis(['world:0']), variables: [] } } }],
          sources: new Map([['base', tableValue(base)]]) };
      },
    },
  ],
  broadcast: null,
  exceptions: { broadcast: 'Generate column consumes table rows and column bindings; scalar scalar broadcast is covered by arithmetic fixtures.' },
  boundary: {
    build: () => {
      const base = basicTable([]);
      const command = { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [], distribution: { kind: 'fixed', parameters: { value: 0 } } };
      return { nodes: [tableSourceNode('base', base), { id: 'out', operator: 'table.generate-column', inputs: ['base'], params: {
        command, generation: { seed: 's', worlds: worldAxis(['world:0']), variables: [] } } }],
        sources: new Map([['base', tableValue(base)]]), target: 'out' };
    },
    check(output) {
      assert.equal(output.kind, 'table');
      assert.deepEqual(output.table.rows, []);
      const column = output.worldColumns.get('draw');
      assert.equal(column.values.length, 0);
      assert.equal(column.validity.length, 0);
    },
  },
};

// Table command fixtures share a small keyed table and assert command-specific outcomes.
function tableCommandCase(kind, command, { table = basicTable(), worlds } = {}) {
  return {
    nodes: [tableSourceNode('base', table), { id: 'out', operator: `table.${kind}`, inputs: ['base'], params: { command } }],
    sources: new Map([['base', tableValue(table)]]), target: 'out', worlds,
  };
}
function tableCommandFixture(kind, { command, check, invalid, boundary, broadcastReason, ownership }) {
  const build = (cmd = command, table = basicTable()) => tableCommandCase(kind, cmd, { table });
  return {
    valid: () => build(),
    checkSchema(schema) { assert.equal(schema.kind, 'table'); },
    assertOutput(output, context) {
      assert.equal(output.kind, 'table');
      check(output.table, context);
    },
    ownership: ownership ?? (output => { assert.equal(output.worldColumns, undefined); }),
    invalid,
    ...(boundary ? { boundary } : {}),
    broadcast: null,
    exceptions: { broadcast: broadcastReason ?? 'This table operator transforms table rows or columns rather than broadcasting numeric columns.' },
  };
}

const editCellsFixture = (() => {
  const command = { kind: 'edit-cells', edits: [
    { rowId: 'r1', columnId: 'id', value: 'B' }, { rowId: 'r2', columnId: 'id', value: 'A' },
    { rowId: 'r1', columnId: 'qty', value: '99' }, { rowId: 'r2', columnId: 'note', value: 'changed' },
  ] };
  const build = (worlds = ['world:0', 'world:1']) => {
    const base = basicTable();
    const generation = { seed: 'edit-sibling', worlds: worldAxis(worlds), variables: [] };
    return {
      nodes: [tableSourceNode('base', base),
        { id: 'gen', operator: 'table.generate-column', inputs: ['base'], params: {
          command: { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [], distribution: { kind: 'fixed', parameters: { value: 5 } } },
          generation } },
        { id: 'out', operator: 'table.edit-cells', inputs: ['gen'], params: { command } }],
      sources: new Map([['base', tableValue(base)]]), target: 'out',
    };
  };
  return {
    valid: worlds => build(worlds),
    checkSchema(schema) { assert.equal(schema.kind, 'table'); },
    assertOutput(output, { worlds, result }) {
      assert.equal(output.kind, 'table');
      assert.deepEqual(output.table.rows.map(row => row.key), ['r1', 'r2', 'r3']);
      assert.deepEqual(output.table.rows.map(row => row.cells.id), ['B', 'A', 'C']);
      assert.deepEqual(output.table.rows.map(row => row.cells.qty), [99, 20, null]);
      assert.deepEqual(output.table.rows.map(row => row.cells.note), ['alpha', 'changed', '']);
      assert.equal(output.worldColumns.get('draw'), result.outputs.get('gen').worldColumns.get('draw'));
      worlds.forEach((_, worldIndex) => assert.deepEqual(worldColumn(output, 'draw', worldIndex, 3).values, [5, 5, 5]));
    },
    ownership: output => { assert.equal(output.worldColumns.get('draw').ownership, 'produced'); },
    invalid: [
      {
        kind: 'plan', code: 'invalid-table-command',
        build: () => tableCommandCase('edit-cells', { kind: 'edit-cells', edits: [
          { rowId: 'r1', columnId: 'qty', value: '1' }, { rowId: 'r1', columnId: 'qty', value: '2' },
        ] }),
      },
      {
        kind: 'plan', code: 'invalid-table-command',
        build: () => tableCommandCase('edit-cells', { kind: 'edit-cells', edits: [{ rowId: 'r1', columnId: 'missing', value: '1' }] }),
      },
    ],
    broadcast: null,
    exceptions: { broadcast: 'Edit cells updates typed table cells and preserves generated sibling world columns rather than broadcasting columns.' },
    boundary: {
      build: () => tableCommandCase('edit-cells', { kind: 'edit-cells', edits: [] }, { table: basicTable([]) }),
      check(output) { assert.equal(output.kind, 'table'); assert.deepEqual(output.table.rows, []); },
    },
  };
})();

const rangeFixture = tableCommandFixture('range', {
  command: { kind: 'range', row: 0, column: 1, values: [['15'], [null]] },
  check(table) {
    assert.deepEqual(table.rows.map(row => row.cells.qty), [15, null, null]);
    assert.deepEqual(table.rows.map(row => row.key), ['r1', 'r2', 'r3']);
  },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('range', { kind: 'range', row: 2, column: 1, values: [['1'], ['2']] }) },
  boundary: {
    build: () => tableCommandCase('range', { kind: 'range', row: 0, column: 1, values: [['0'], [null], [null]] }),
    check(output) { assert.deepEqual(output.table.rows.map(row => row.cells.qty), [0, null, null]); },
  },
});
const resizeFixture = tableCommandFixture('resize', {
  command: { kind: 'resize', id: 'resize-1', rows: 4, columns: 4 },
  check(table) {
    assert.equal(table.rows.length, 4);
    assert.deepEqual(table.rows.slice(0, 3).map(row => row.key), ['r1', 'r2', 'r3']);
    assert.deepEqual(table.columns.map(column => column.id), ['id', 'qty', 'note', 'resize-1:column:4']);
  },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('resize', { kind: 'resize', id: 'bad', rows: -1, columns: 3 }) },
  boundary: {
    build: () => tableCommandCase('resize', { kind: 'resize', id: 'trim', rows: 0, columns: 1 }, { table: basicTable() }),
    check(output) { assert.equal(output.table.rows.length, 0); assert.deepEqual(output.table.columns.map(column => column.id), ['id']); },
  },
});
const addRowFixture = tableCommandFixture('add-row', {
  command: { kind: 'add-row', rowId: 'r4', key: 'D', values: { qty: '30', note: 'delta' } },
  check(table) {
    assert.deepEqual(table.rows.map(row => row.key), ['r1', 'r2', 'r3', 'r4']);
    assert.deepEqual(table.rows.at(-1).cells, { id: 'D', qty: 30, note: 'delta' });
  },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('add-row', { kind: 'add-row', rowId: '', key: 'D' }) },
  boundary: {
    build: () => tableCommandCase('add-row', { kind: 'add-row', rowId: 'first', key: 'A' }, { table: basicTable([]) }),
    check(output) { assert.equal(output.table.rows.length, 1); assert.deepEqual(output.table.rows[0].cells, { id: 'A' }); },
  },
});
const removeRowFixture = tableCommandFixture('remove-row', {
  command: { kind: 'remove-row', rowId: 'r2' },
  check(table) { assert.deepEqual(table.rows.map(row => row.key), ['r1', 'r3']); },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('remove-row', { kind: 'remove-row', rowId: 'missing' }) },
  boundary: {
    build: () => tableCommandCase('remove-row', { kind: 'remove-row', rowIds: ['r1', 'r2', 'r3'] }),
    check(output) { assert.deepEqual(output.table.rows, []); },
  },
});
const selectFixture2 = tableCommandFixture('select', {
  command: { kind: 'select', columns: ['note', 'id', 'qty'] },
  check(table) {
    assert.deepEqual(table.columns.map(column => column.id), ['note', 'id', 'qty']);
    assert.deepEqual(table.rows.map(row => row.key), ['r1', 'r2', 'r3']);
  },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('select', { kind: 'select', columns: ['id', 'id', 'qty'] }) },
  boundary: {
    build: () => tableCommandCase('select', { kind: 'select', columns: ['note', 'id', 'qty'] }, { table: basicTable([]) }),
    check(output) { assert.deepEqual(output.table.columns.map(column => column.id), ['note', 'id', 'qty']); assert.deepEqual(output.table.rows, []); },
  },
});
const filterFixture = tableCommandFixture('filter', {
  command: { kind: 'filter', column: 'qty', operator: 'gt', value: 15 },
  check(table) { assert.deepEqual(table.rows.map(row => row.key), ['r2']); },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('filter', { kind: 'filter', column: 'missing', operator: 'eq', value: 'x' }) },
  boundary: {
    build: () => tableCommandCase('filter', { kind: 'filter', column: 'qty', operator: 'gt', value: 100 }),
    check(output) { assert.deepEqual(output.table.rows, []); },
  },
});
const sortRowsFixture = tableCommandFixture('sort-rows', {
  command: { kind: 'sort-rows', keys: [{ column: 'qty', direction: 'descending' }] },
  check(table) { assert.deepEqual(table.rows.map(row => row.key), ['r2', 'r1', 'r3']); },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('sort-rows', { kind: 'sort-rows', keys: [] }) },
  boundary: {
    build: () => tableCommandCase('sort-rows', { kind: 'sort-rows', keys: [{ column: 'qty', direction: 'ascending' }] }, { table: basicTable([]) }),
    check(output) { assert.deepEqual(output.table.rows, []); },
  },
});
const groupByFixture = tableCommandFixture('group-by', {
  command: { kind: 'group-by', keys: ['note'], keyColumn: 'group-key', keyLabel: 'Group', aggregates: [
    { id: 'count', label: 'Count', operation: 'count' },
    { id: 'total', label: 'Total', operation: 'sum', column: 'qty' },
    { id: 'avg', label: 'Average', operation: 'average', column: 'qty' },
    { id: 'min', label: 'Minimum', operation: 'min', column: 'qty' },
    { id: 'max', label: 'Maximum', operation: 'max', column: 'qty' },
  ] },
  check(table) {
    assert.equal(table.grain, 'group');
    assert.equal(table.rows.length, 3);
    assert.deepEqual(table.columns.map(column => column.id), ['group-key', 'note', 'count', 'total', 'avg', 'min', 'max']);
    const byNote = new Map(table.rows.map(row => [row.cells.note, row.cells]));
    assert.deepEqual([byNote.get('alpha').count, byNote.get('alpha').total, byNote.get('alpha').avg, byNote.get('alpha').min, byNote.get('alpha').max], [1, 10, 10, 10, 10]);
    assert.deepEqual([byNote.get('beta').count, byNote.get('beta').total, byNote.get('beta').avg, byNote.get('beta').min, byNote.get('beta').max], [1, 20, 20, 20, 20]);
    assert.deepEqual([byNote.get('').count, byNote.get('').total, byNote.get('').avg, byNote.get('').min, byNote.get('').max], [1, null, null, null, null]);
  },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('group-by', { kind: 'group-by', keys: [], keyColumn: 'group-key', keyLabel: 'Group', aggregates: [{ id: 'count', label: 'Count', operation: 'count' }] }) },
  boundary: {
    build: () => tableCommandCase('group-by', { kind: 'group-by', keys: ['note'], keyColumn: 'group-key', keyLabel: 'Group', aggregates: [{ id: 'count', label: 'Count', operation: 'count' }] }, { table: basicTable([]) }),
    check(output) { assert.deepEqual(output.table.rows, []); assert.equal(output.table.grain, 'group'); },
  },
});
const addColumnFixture = tableCommandFixture('add-column', {
  command: { kind: 'add-column', id: 'extra', label: 'Extra', type: 'ratio', initializeNulls: true },
  check(table) {
    assert.deepEqual(table.columns.map(column => column.id), ['id', 'qty', 'note', 'extra']);
    assert.deepEqual(table.rows.map(row => row.cells.extra), [null, null, null]);
  },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('add-column', { kind: 'add-column', id: 'qty', label: 'Dup', type: 'text' }) },
  boundary: {
    build: () => tableCommandCase('add-column', { kind: 'add-column', id: 'extra', label: 'Extra', type: 'ratio', initializeNulls: true }, { table: basicTable([]) }),
    check(output) { assert.deepEqual(output.table.columns.map(column => column.id), ['id', 'qty', 'note', 'extra']); assert.deepEqual(output.table.rows, []); },
  },
});
const calculationTable = (rows = null) => ({
  id: 'base', label: 'Base',
  columns: [
    { id: 'id', label: 'ID', type: 'text' },
    { id: 'qty', label: 'Qty', type: 'ratio' },
    { id: 'note', label: 'Note', type: 'text' },
    { id: 'approved', label: 'Approved', type: 'boolean' },
  ],
  keyColumn: 'id',
  rows: rows ?? [
    { key: 'r1', cells: { id: 'A', qty: 10, note: 'alpha', approved: true } },
    { key: 'r2', cells: { id: 'B', qty: 20, note: 'beta', approved: false } },
    { key: 'r3', cells: { id: 'C', qty: null, note: '', approved: true } },
  ],
});
const calculationVariables = [
  { id: 'rate', name: 'Rate', type: 'number', value: 0.5 },
  { id: 'limit', name: 'Limit', type: 'number', value: 5 },
];
const calculationNodes = (table = calculationTable(), worlds = ['world:0']) => {
  const node = (id, input, command) => ({ id, operator: 'table.calculate-column', inputs: [input],
    params: { command, variables: calculationVariables } });
  return [
    tableSourceNode('base', table),
    { id: 'generated', operator: 'table.generate-column', inputs: ['base'], params: {
      command: { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
        distribution: { kind: 'fixed', parameters: { value: 1 } } },
      generation: { seed: 'formula-fixture', worlds: { id: 'worlds', keys: [...worlds] }, variables: calculationVariables },
    } },
    node('double', 'generated', { kind: 'calculate-column', id: 'double', label: 'Double', left: 'qty', right: 'qty', operation: 'add' }),
    node('expr', 'double', { kind: 'calculate-column', id: 'expr', label: 'Expression', formula: { version: 1,
      expression: { kind: 'binary', operation: 'add', left: { kind: 'binary', operation: 'multiply',
        left: { kind: 'column', column: 'qty' }, right: { kind: 'global', variable: 'rate' } },
        right: { kind: 'fixed', type: 'ratio', value: 1 } } } }),
    node('choice', 'expr', { kind: 'calculate-column', id: 'choice', label: 'Choice', formula: { version: 1,
      expression: { kind: 'conditional',
        condition: { kind: 'binary', operation: 'and', left: { kind: 'column', column: 'approved' },
          right: { kind: 'binary', operation: 'gte', left: { kind: 'column', column: 'qty' }, right: { kind: 'global', variable: 'limit' } } },
        then: { kind: 'column', column: 'expr' }, else: { kind: 'column', column: 'double' } } } }),
    node('out', 'choice', { kind: 'calculate-column', id: 'out', label: 'Output', formula: { version: 1,
      expression: { kind: 'range', selector: { kind: 'column', column: 'qty' },
        branches: [
          { cutoff: { kind: 'global', variable: 'limit' }, result: { kind: 'fixed', type: 'ratio', value: 0 } },
          { cutoff: { kind: 'fixed', type: 'ratio', value: 15 }, result: { kind: 'column', column: 'double' } },
        ],
        otherwise: { kind: 'column', column: 'choice' } } } }),
  ];
};
const calculateColumnFixture = (() => {
  const invalidCase = (command, { table = calculationTable(), variables = calculationVariables } = {}) => ({
    nodes: [tableSourceNode('base', table), { id: 'out', operator: 'table.calculate-column', inputs: ['base'],
      params: { command, variables } }],
    sources: new Map([['base', tableValue(table)]]),
  });
  return {
    valid: (worlds) => ({ nodes: calculationNodes(calculationTable(), worlds), sources: new Map([['base', tableValue(calculationTable())]]), target: 'out' }),
    checkSchema(schema, { worlds }) {
      assert.equal(schema.kind, 'table');
      assert.deepEqual(schema.columns.map(column => column.id), ['id', 'qty', 'note', 'approved', 'draw', 'double', 'expr', 'choice', 'out']);
      assert.equal(schema.columns.find(column => column.id === 'out').type, 'ratio');
      assert.deepEqual(schema.columns.find(column => column.id === 'draw'),
        { id: 'draw', label: 'Draw', type: 'ratio', worldVarying: true });
      assert.deepEqual(schema.world, { id: 'worlds', keys: [...worlds] });
    },
    assertOutput(output, { result }) {
      assert.equal(output.kind, 'table');
      const table = output.table;
      assert.deepEqual(table.rows.map(row => row.key), ['r1', 'r2', 'r3']);
      assert.deepEqual(table.rows.map(row => row.cells.double), [20, 40, null]);
      assert.deepEqual(table.rows.map(row => row.cells.expr), [6, 11, null]);
      assert.deepEqual(table.rows.map(row => row.cells.choice), [6, 40, null]);
      assert.deepEqual(table.rows.map(row => row.cells.out), [20, 40, null]);
      assert.deepEqual(table.columns.find(column => column.id === 'draw'),
        { id: 'draw', label: 'Draw', type: 'ratio', worldVarying: true });
      assert.equal(output.worldColumns.get('draw').ownership, 'produced');
      assert.deepEqual(table.columns.find(column => column.id === 'double').calculation,
        { left: 'qty', right: 'qty', operation: 'add' });
      assert.equal(table.columns.find(column => column.id === 'out').formula.version, 1);
      assert.deepEqual(table.columns.find(column => column.id === 'out').formulaVariables,
        [{ id: 'limit', name: 'Limit', type: 'number', value: 5 }]);
    },
    ownership: (output) => { assert.equal(output.kind, 'table'); assert.deepEqual([...output.worldColumns.keys()], ['draw']); assert.equal(output.worldColumns.get('draw').ownership, 'produced'); },
    invalid: [
      { kind: 'plan', code: 'invalid-table-command', build: () => invalidCase({ kind: 'calculate-column', id: 'out', label: 'Bad',
        left: 'qty', right: 'note', operation: 'add' }) },
      { kind: 'plan', code: 'formula-payload', build: () => invalidCase({ kind: 'calculate-column', id: 'out', label: 'Bad',
        formula: { version: 2, expression: { kind: 'fixed', type: 'ratio', value: 1 } } }) },
      { kind: 'plan', code: 'invalid-table-command', build: () => invalidCase({ kind: 'calculate-column', id: 'out', label: 'Bad',
        formula: { version: 1, expression: { kind: 'fixed', type: 'ratio', value: 1 } }, left: 'qty', right: 'qty', operation: 'add' }) },
      { kind: 'plan', code: 'formula-payload', build: () => invalidCase({ kind: 'calculate-column', id: 'out', label: 'Bad',
        formula: { version: 1, expression: { kind: 'binary', operation: 'fake', left: { kind: 'column', column: 'qty' }, right: { kind: 'column', column: 'qty' } } } }) },
      { kind: 'plan', code: 'formula-payload', build: () => invalidCase({ kind: 'calculate-column', id: 'out', label: 'Bad',
        formula: { version: 1, expression: { kind: 'fixed', type: 'ratio', value: 1 }, extra: true } }) },
      { kind: 'plan', code: 'invalid-table-command', build: () => invalidCase({ kind: 'calculate-column', id: 'out', label: 'Bad',
        formula: { version: 1, expression: { kind: 'binary', operation: 'add', left: { kind: 'column', column: 'qty' }, right: { kind: 'column', column: 'note' } } } }) },
      { kind: 'plan', code: 'invalid-table-command', build: () => invalidCase({ kind: 'calculate-column', id: 'out', label: 'Bad',
        formula: { version: 1, expression: { kind: 'column', column: 'missing' } } }) },
      { kind: 'plan', code: 'invalid-table-command', build: () => invalidCase({ kind: 'calculate-column', id: 'out', label: 'Bad',
        formula: { version: 1, expression: { kind: 'global', variable: 'missing' } } }) },
      { kind: 'plan', code: 'invalid-table-command', build: () => ({ nodes: [
        ...calculationNodes().slice(0, 2),
        { id: 'out', operator: 'table.calculate-column', inputs: ['generated'], params: { variables: calculationVariables,
          command: { kind: 'calculate-column', id: 'out', label: 'Bad', formula: { version: 1,
            expression: { kind: 'binary', operation: 'min', left: { kind: 'column', column: 'draw' }, right: { kind: 'fixed', type: 'money', currency: 'USD', value: 1 } } } } } },
      ], sources: new Map([['base', tableValue(calculationTable())]]) }) },
      { kind: 'plan', code: 'invalid-table-command', build: () => invalidCase({ kind: 'calculate-column', id: 'out', label: 'Bad',
        formula: { version: 1, expression: { kind: 'range', selector: { kind: 'column', column: 'qty' },
          branches: [{ cutoff: { kind: 'fixed', type: 'ratio', value: 2 }, result: { kind: 'fixed', type: 'ratio', value: 0 } },
            { cutoff: { kind: 'fixed', type: 'ratio', value: 1 }, result: { kind: 'fixed', type: 'ratio', value: 1 } }],
          otherwise: { kind: 'fixed', type: 'ratio', value: 2 } } } }) },
    ],
    broadcast: null,
    exceptions: { broadcast: 'Calculated columns append invariant table cells rather than broadcasting numeric columns.' },
    boundary: {
      build: () => {
        const table = calculationTable([]);
        return { nodes: calculationNodes(table), sources: new Map([['base', tableValue(table)]]), target: 'out' };
      },
      check(output) {
        assert.equal(output.kind, 'table');
        assert.deepEqual(output.table.rows, []);
        assert.deepEqual(output.table.columns.map(column => column.id), ['id', 'qty', 'note', 'approved', 'draw', 'double', 'expr', 'choice', 'out']);
        assert.deepEqual(output.table.columns.at(-1).formulaVariables, [{ id: 'limit', name: 'Limit', type: 'number', value: 5 }]);
        assert.deepEqual([...output.worldColumns.get('draw').values], []);
      },
    },
  };
})();
const renameColumnFixture = tableCommandFixture('rename-column', {
  command: { kind: 'rename-column', id: 'note', label: 'Comment' },
  check(table) { assert.equal(table.columns.find(column => column.id === 'note').label, 'Comment'); assert.deepEqual(table.rows.map(row => row.cells.note), ['alpha', 'beta', '']); },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('rename-column', { kind: 'rename-column', id: 'missing', label: 'X' }) },
  boundary: {
    build: () => tableCommandCase('rename-column', { kind: 'rename-column', id: 'note', label: 'Comment' }, { table: basicTable([]) }),
    check(output) { assert.equal(output.table.columns.find(column => column.id === 'note').label, 'Comment'); assert.deepEqual(output.table.rows, []); },
  },
});
const removeColumnFixture = tableCommandFixture('remove-column', {
  command: { kind: 'remove-column', id: 'note' },
  check(table) { assert.deepEqual(table.columns.map(column => column.id), ['id', 'qty']); assert.ok(table.rows.every(row => !Object.hasOwn(row.cells, 'note'))); },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('remove-column', { kind: 'remove-column', id: 'id' }) },
  boundary: {
    build: () => tableCommandCase('remove-column', { kind: 'remove-column', id: 'note' }, { table: basicTable([], [
      { id: 'id', label: 'ID', type: 'text' }, { id: 'note', label: 'Note', type: 'text' },
    ]) }),
    check(output) { assert.deepEqual(output.table.columns.map(column => column.id), ['id']); assert.deepEqual(output.table.rows, []); },
  },
});
const changeTypeFixture = tableCommandFixture('change-type', {
  command: { kind: 'change-type', id: 'note', type: 'ratio' },
  table: null,
  check(table) {
    assert.equal(table.columns.find(column => column.id === 'note').type, 'ratio');
    assert.deepEqual(table.rows.map(row => row.cells.note), [12, 3.5, null]);
  },
  invalid: { kind: 'plan', code: 'invalid-table-command', build: () => tableCommandCase('change-type', { kind: 'change-type', id: 'id', type: 'ratio' }) },
  boundary: {
    build: () => tableCommandCase('change-type', { kind: 'change-type', id: 'note', type: 'ratio' }, { table: basicTable([], [
      { id: 'id', label: 'ID', type: 'text' }, { id: 'qty', label: 'Qty', type: 'ratio' }, { id: 'note', label: 'Note', type: 'text' },
    ]) }),
    check(output) { assert.equal(output.table.columns.find(column => column.id === 'note').type, 'ratio'); assert.deepEqual(output.table.rows, []); },
  },
});
// Change-type uses numeric text to convert cleanly in the golden.
const numericTextTable = basicTable([
  { key: 'r1', cells: { id: 'A', qty: 10, note: '12' } },
  { key: 'r2', cells: { id: 'B', qty: 20, note: '3.5' } },
  { key: 'r3', cells: { id: 'C', qty: null, note: null } },
]);
changeTypeFixture.valid = () => tableCommandCase('change-type', { kind: 'change-type', id: 'note', type: 'ratio' }, { table: numericTextTable });

function generatedRightCase(worlds, { left, right, seed }) {
  const generation = { seed, worlds: worldAxis(worlds), variables: [] };
  const recipe = { kind: 'generate-column', id: 'draw', label: 'Draw', bindings: [],
    distribution: { kind: 'gaussian', parameters: { center: 1, sd: 0.2, clampZero: true } } };
  return {
    generation, recipe,
    nodes: [tableSourceNode('left', left), tableSourceNode('right', right),
      { id: 'gen', operator: 'table.generate-column', inputs: ['right'], params: { command: recipe, generation } }],
    sources: new Map([['left', tableValue(left)], ['right', tableValue(right)]]),
  };
}

const joinFixture = (() => {
  const left = {
    id: 'left', label: 'Left', keyColumn: 'id',
    columns: [{ id: 'id', label: 'ID', type: 'text' }],
    rows: [{ key: 'a-row', cells: { id: 'A' } }, { key: 'b-row', cells: { id: 'B' } }],
  };
  const right = {
    id: 'right', label: 'Right', keyColumn: 'id',
    columns: [{ id: 'id', label: 'ID', type: 'text' }, { id: 'amount', label: 'Amount', type: 'money', currency: 'USD' }],
    rows: [{ key: 'r1', cells: { id: 'A', amount: 3 } }, { key: 'r2', cells: { id: 'A', amount: 4 } }],
  };
  const command = { kind: 'join', rules: [{ left: 'id', right: 'id' }], columns: ['amount', 'draw'] };
  const build = worlds => {
    const base = generatedRightCase(worlds, { left, right, seed: 'join-seed' });
    return {
      worlds,
      nodes: [...base.nodes, { id: 'out', operator: 'table.join', inputs: ['left', 'gen'], params: { command } }],
      sources: base.sources, target: 'out',
    };
  };
  return {
    valid: worlds => build(worlds),
    checkSchema(schema, { worlds }) {
      assert.equal(schema.kind, 'table');
      assert.equal(schema.rowSetKind, 'joined');
      assert.deepEqual(schema.world, worldAxis(worlds));
      assert.equal(schema.keyColumn, undefined);
    },
    assertOutput(output, { worlds, result }) {
      assert.equal(output.kind, 'table');
      assert.deepEqual(output.table.rows.map(row => row.key), ['a-row', '["a-row","r2"]', 'b-row']);
      assert.deepEqual(output.table.rows.map(row => row.cells.amount), [3, 4, null]);
      const generated = result.outputs.get('gen').worldColumns.get('draw');
      worlds.forEach((world, worldIndex) => {
        const first = columnOffset(generated, worldIndex, 0);
        const second = columnOffset(generated, worldIndex, 1);
        assert.deepEqual(worldColumn(output, 'draw', worldIndex, 3).values,
          [generated.validity[first] ? generated.values[first] : null, generated.validity[second] ? generated.values[second] : null, null]);
        assert.deepEqual(worldColumn(output, 'draw', worldIndex, 3).validity, [1, 1, 0]);
      });
    },
    ownership: output => { assert.equal(output.worldColumns.get('draw').ownership, 'produced'); },
    invalid: [
      {
        kind: 'plan', code: 'invalid-table-join',
        build: () => {
          const base = generatedRightCase(['world:0'], { left, right, seed: 'join-seed' });
          return {
            nodes: [...base.nodes, { id: 'out', operator: 'table.join', inputs: ['left', 'gen'],
              params: { command: { kind: 'join', rules: [{ left: 'id', right: 'draw' }], columns: ['draw'] } } }],
            sources: base.sources,
          };
        },
      },
      {
        kind: 'plan', code: 'invalid-table-join',
        build: () => {
          const base = generatedRightCase(['world:0'], { left, right, seed: 'join-seed' });
          return {
            nodes: [...base.nodes, { id: 'out', operator: 'table.join', inputs: ['left', 'gen'],
              params: { command: { kind: 'join', rules: [], columns: ['amount'] } } }],
            sources: base.sources,
          };
        },
      },
    ],
    broadcast: null,
    exceptions: { broadcast: 'Join combines two table relations and remaps generated world columns; numeric column broadcasting is verified by arithmetic fixtures.' },
    boundary: {
      build: () => {
        const emptyLeft = { ...left, rows: [] };
        const emptyRight = { ...right, rows: [] };
        const base = generatedRightCase(['world:0'], { left: emptyLeft, right: emptyRight, seed: 'join-seed' });
        return {
          nodes: [...base.nodes, { id: 'out', operator: 'table.join', inputs: ['left', 'gen'], params: { command } }],
          sources: base.sources, target: 'out',
        };
      },
      check(output) {
        assert.equal(output.kind, 'table');
        assert.deepEqual(output.table.rows, []);
        assert.equal(output.worldColumns.get('draw').values.length, 0);
      },
    },
  };
})();

const concatFixture = (() => {
  const left = {
    id: 'left', label: 'Left', keyColumn: 'name',
    columns: [{ id: 'name', label: 'Name', type: 'text' }],
    rows: [{ key: 'l1', cells: { name: 'Z' } }, { key: 'l2', cells: { name: 'A' } }],
  };
  const right = {
    id: 'right', label: 'Right', keyColumn: 'who',
    columns: [{ id: 'who', label: 'Who', type: 'text' }],
    rows: [{ key: 'r1', cells: { who: 'B' } }, { key: 'r2', cells: { who: 'C' } }],
  };
  const command = { kind: 'concat', mode: 'append', includeUnmatched: true,
    mappings: [{ left: 'name', right: 'who' }], columns: [{ source: 'draw', output: 'draw', label: 'Draw' }] };
  const build = worlds => {
    const base = generatedRightCase(worlds, { left, right, seed: 'concat-seed' });
    return {
      worlds,
      nodes: [...base.nodes, { id: 'out', operator: 'table.concat', inputs: ['left', 'gen'], params: { command } }],
      sources: base.sources, target: 'out',
    };
  };
  return {
    valid: worlds => build(worlds),
    checkSchema(schema, { worlds }) {
      assert.equal(schema.kind, 'table');
      assert.equal(schema.rowSetKind, 'joined');
      assert.deepEqual(schema.world, worldAxis(worlds));
    },
    assertOutput(output, { worlds, result }) {
      assert.equal(output.kind, 'table');
      assert.deepEqual(output.table.rows.map(row => row.cells.name), ['Z', 'A', 'B', 'C']);
      const generated = result.outputs.get('gen').worldColumns.get('draw');
      worlds.forEach((world, worldIndex) => {
        const first = columnOffset(generated, worldIndex, 0);
        const second = columnOffset(generated, worldIndex, 1);
        assert.deepEqual(worldColumn(output, 'draw', worldIndex, 4).values,
          [null, null, generated.validity[first] ? generated.values[first] : null, generated.validity[second] ? generated.values[second] : null]);
        assert.deepEqual(worldColumn(output, 'draw', worldIndex, 4).validity, [0, 0, 1, 1]);
      });
    },
    ownership: output => { assert.equal(output.worldColumns.get('draw').ownership, 'produced'); },
    invalid: {
      kind: 'plan', code: 'invalid-table-concat',
      build: () => {
        const base = generatedRightCase(['world:0'], { left, right, seed: 'concat-seed' });
        return {
          nodes: [...base.nodes, { id: 'out', operator: 'table.concat', inputs: ['left', 'gen'],
            params: { command: { ...command, mappings: [{ left: 'name', right: 'draw' }], columns: [] } } }],
          sources: base.sources,
        };
      },
    },
    broadcast: null,
    exceptions: { broadcast: 'Concat combines table relations and remaps generated world columns; numeric column broadcasting is verified by arithmetic fixtures.' },
    boundary: {
      build: () => {
        const emptyLeft = { ...left, rows: [] };
        const emptyRight = { ...right, rows: [] };
        const base = generatedRightCase(['world:0'], { left: emptyLeft, right: emptyRight, seed: 'concat-seed' });
        return {
          nodes: [...base.nodes, { id: 'out', operator: 'table.concat', inputs: ['left', 'gen'], params: { command } }],
          sources: base.sources, target: 'out',
        };
      },
      check(output) {
        assert.equal(output.kind, 'table');
        assert.deepEqual(output.table.rows, []);
        assert.equal(output.worldColumns.get('draw').values.length, 0);
      },
    },
  };
})();

// Table lookup, commercial allocation/lookup, publication, and generator aliases.
const tableLookupFixture = (() => {
  const left = { id: 'left', label: 'Left', keyColumn: 'id', columns: [{ id: 'id', label: 'ID', type: 'text' }],
    rows: [{ key: 'l1', cells: { id: 'K1' } }, { key: 'l2', cells: { id: 'K2' } }, { key: 'l3', cells: { id: 'K3' } }] };
  const right = { id: 'right', label: 'Right', keyColumn: 'id', columns: [{ id: 'id', label: 'ID', type: 'text' }, { id: 'amount', label: 'Amount', type: 'money', currency: 'USD' }],
    rows: [{ key: 'r1', cells: { id: 'K1', amount: 12 } }, { key: 'r2', cells: { id: 'K2', amount: 0 } }] };
  const config = { leftKey: 'id', rightKey: 'id', columns: [{ source: 'amount', output: 'joined-amount', label: 'Amount' }], missing: 'null' };
  const build = () => ({ nodes: [tableSourceNode('left', left), tableSourceNode('right', right),
    { id: 'out', operator: 'table.lookup', inputs: ['left', 'right'], params: { tableLookup: config } }],
    sources: new Map([['left', tableValue(left)], ['right', tableValue(right)]]), target: 'out' });
  return {
    valid() { return build(); },
    checkSchema(schema) { assert.equal(schema.kind, 'table'); assert.deepEqual(schema.columns.map(column => column.id), ['id', 'joined-amount']); },
    assertOutput(output) {
      assert.equal(output.kind, 'table');
      assert.deepEqual(output.table.rows.map(row => [row.key, row.cells.id, row.cells['joined-amount']]), [['l1', 'K1', 12], ['l2', 'K2', 0], ['l3', 'K3', null]]);
    },
    ownership: output => { assert.equal(output.kind, 'table'); },
    invalid: {
      kind: 'execution', message: /duplicate keys/,
      build: () => {
        const duplicate = { ...right, rows: [right.rows[0], { ...right.rows[1], cells: { ...right.rows[1].cells, id: 'K1' } }] };
        return { nodes: [tableSourceNode('left', left), tableSourceNode('right', duplicate),
          { id: 'out', operator: 'table.lookup', inputs: ['left', 'right'], params: { tableLookup: config } }],
          sources: new Map([['left', tableValue(left)], ['right', tableValue(duplicate)]]) };
      },
    },
    broadcast: null,
    exceptions: { broadcast: 'Table lookup extends rows by typed keys in another table; numeric column broadcasting is verified by arithmetic fixtures.' },
    boundary: {
      build: () => {
        const emptyLeft = { ...left, rows: [] };
        return { nodes: [tableSourceNode('left', emptyLeft), tableSourceNode('right', right),
          { id: 'out', operator: 'table.lookup', inputs: ['left', 'right'], params: { tableLookup: config } }],
          sources: new Map([['left', tableValue(emptyLeft)], ['right', tableValue(right)]]), target: 'out' };
      },
      check(output) { assert.equal(output.kind, 'table'); assert.deepEqual(output.table.rows, []); },
    },
  };
})();

const allocationRelationship = {
  target: { id: 'portfolio', keys: ['A', 'B', 'C'] },
  missing: 'error',
  links: [
    { source: 'N', target: 'A', weight: 0.5 }, { source: 'N', target: 'B', weight: 0.5 },
    { source: 'S', target: 'B', weight: 0.25 }, { source: 'S', target: 'C', weight: 0.75 },
  ],
};
const groupedRelationship = {
  target: { id: 'region', keys: ['north', 'south'] },
  missing: 'error',
  links: [{ source: 'N', target: 'north', weight: 1 }, { source: 'S', target: 'south', weight: 1 }],
};
function allocationSchema(worlds) {
  return numSchema({ unit: 'USD', worlds, nullable: true, entity: { id: 'source', keys: ['N', 'S'] }, entityId: 'source' });
}
function allocationFixture(id) {
  const grouped = id === 'group.sum';
  const relationship = grouped ? groupedRelationship : allocationRelationship;
  const build = (worlds, relation = relationship) => {
    const schema = allocationSchema(worlds);
    const values = worlds.flatMap(world => [80 + worldNum(world), 220 + worldNum(world)]);
    const validity = values.map(() => 1);
    const resultSchema = numSchema({ unit: 'USD', worlds, nullable: true, entity: { id: relation.target.id, keys: relation.target.keys }, entityId: relation.target.id });
    return {
      worlds,
      nodes: [sourceNode('amount', schema), { id: 'out', operator: id, inputs: ['amount'], params: { relationship: relation } }],
      sources: new Map([['amount', columnValue(schema, values, validity)]]),
      target: 'out', schema, values, validity, resultSchema,
    };
  };
  const expected = (worlds, relation = relationship) => {
    const built = build(worlds, relation);
    const target = relation.target.keys;
    const targetIndex = new Map(target.map((key, index) => [key, index]));
    const values = new Array(worlds.length * target.length).fill(0);
    const validity = new Uint8Array(worlds.length * target.length);
    worlds.forEach((world, worldIndex) => {
      const sourceValues = [80 + worldNum(world), 220 + worldNum(world)];
      for (const link of relation.links) {
        const sourceIndex = link.source === 'N' ? 0 : 1;
        values[worldIndex * target.length + targetIndex.get(link.target)] += sourceValues[sourceIndex] * link.weight;
        validity[worldIndex * target.length + targetIndex.get(link.target)] = 1;
      }
    });
    return expectedColumn(built.resultSchema, values, Array.from(validity));
  };
  return {
    valid: worlds => { const built = build(worlds); return sourceCase({ worlds, nodes: built.nodes, sources: built.sources, target: built.target }); },
    checkSchema(schema, { worlds }) {
      assert.equal(schema.kind, 'column');
      assert.deepEqual(schema.column.world, worldAxis(worlds));
      assert.deepEqual(schema.column.entity, { id: relationship.target.id, keys: relationship.target.keys });
      assert.equal(schema.column.nullable, true);
    },
    assertOutput(output, { worlds }) { assertColumnOutput(output, expected(worlds)); },
    ownership: 'produced',
    invalid: {
      kind: 'plan', code: grouped ? 'invalid-group' : 'invalid-weights',
      build: () => {
        const badRelation = grouped
          ? { ...relationship, links: [{ source: 'N', target: 'north', weight: 0.5 }] }
          : { ...relationship, links: [{ source: 'N', target: 'A', weight: 0.5 }] };
        const built = build(['world:0'], badRelation);
        return { nodes: built.nodes, sources: built.sources };
      },
    },
    broadcast: null,
    exceptions: { broadcast: 'Allocation consumes one entity column and a static relationship; its valid fixture already runs the invariant target relationship against world-varying source values.' },
    boundary: {
      build: () => {
        const emptyEntity = { id: 'source', keys: [] };
        const schema = numSchema({ unit: 'USD', worlds: ['world:0'], nullable: true, entity: emptyEntity, entityId: 'source' });
        return { nodes: [sourceNode('amount', schema), { id: 'out', operator: id, inputs: ['amount'], params: { relationship: { target: relationship.target, missing: 'null', links: [] } } }],
          sources: new Map([['amount', columnValue(schema, [])]]), target: 'out',
          expected: expectedColumn(numSchema({ unit: 'USD', worlds: ['world:0'], nullable: true, entity: { id: relationship.target.id, keys: relationship.target.keys }, entityId: relationship.target.id }), new Array(relationship.target.keys.length).fill(0), new Array(relationship.target.keys.length).fill(0)) };
      },
      check(output) {
        const width = relationship.target.keys.length;
        assert.deepEqual(columnValues(output), new Array(width).fill(0));
        assert.deepEqual(columnValidity(output), new Array(width).fill(0));
      },
    },
  };
}

const lookupFixture = (() => {
  const definition = { target: { id: 'roster', keys: ['003', '001', '002'] }, missing: 'null', keys: [
    { source: '001', target: '001' }, { source: '002', target: '002' },
  ] };
  const schema = numSchema({ unit: 'USD', worlds: null, nullable: true, entity: { id: 'sparse', keys: ['001', '002'] }, entityId: 'sparse' });
  const build = (worlds = defaultWorlds) => {
    const inputSchema = worlds ? { ...schema, world: worldAxis(worlds) } : schema;
    const values = worlds ? worlds.flatMap(world => [12 + worldNum(world), 0]) : [12, 0];
    const validity = worlds ? worlds.flatMap(() => [1, 1]) : [1, 1];
    const resultSchema = { ...inputSchema, entity: definition.target, nullable: true };
    return { inputSchema, values, validity, resultSchema };
  };
  return {
    valid(worlds) {
      const built = build(worlds);
      return { worlds, nodes: [sourceNode('sparse', built.inputSchema), { id: 'out', operator: 'lookup', inputs: ['sparse'], params: { lookup: definition } }],
        sources: new Map([['sparse', columnValue(built.inputSchema, built.values, built.validity)]]), target: 'out' };
    },
    checkSchema(schemaCheck, { worlds }) {
      assert.equal(schemaCheck.kind, 'column');
      assert.deepEqual(schemaCheck.column.entity, definition.target);
      assert.deepEqual(schemaCheck.column.world, worldAxis(worlds));
      assert.equal(schemaCheck.column.nullable, true);
    },
    assertOutput(output, { worlds }) {
      const built = build(worlds);
      const values = worlds.flatMap(world => [0, 12 + worldNum(world), 0]);
      const validity = worlds.flatMap(() => [0, 1, 1]);
      assertColumnOutput(output, expectedColumn(built.resultSchema, values, validity));
    },
    ownership: 'produced',
    invalid: {
      kind: 'plan', code: 'invalid-lookup',
      build: () => ({ nodes: [sourceNode('sparse', schema), { id: 'out', operator: 'lookup', inputs: ['sparse'], params: { lookup: { ...definition, keys: [{ source: '001', target: 'missing' }] } } }],
        sources: new Map([['sparse', columnValue(schema, [12, 0])]]) }),
    },
    broadcast: null,
    exceptions: { broadcast: 'Lookup reindexes values onto a target entity axis; static column broadcasting is covered by arithmetic fixtures.' },
    boundary: {
      build: () => {
        const empty = numSchema({ unit: 'USD', nullable: true, entity: { id: 'sparse', keys: [] }, entityId: 'sparse' });
        return { nodes: [sourceNode('sparse', empty), { id: 'out', operator: 'lookup', inputs: ['sparse'], params: { lookup: { ...definition, keys: [] } } }],
          sources: new Map([['sparse', columnValue(empty, [])]]), target: 'out' };
      },
      check(output) { assert.deepEqual(columnValidity(output), [0, 0, 0]); assert.deepEqual(columnValues(output), [0, 0, 0]); },
    },
  };
})();

const tableRelationship = {
  target: { id: 'portfolio', keys: ['A', 'B', 'C'] },
  sourceKey: 'from', targetKey: 'to', weight: 'weight', missing: 'error',
};
const tableAllocationFixture = (id) => {
  const grouped = id === 'group.sum.table';
  const relation = grouped
    ? { target: { id: 'region', keys: ['north', 'south'] }, missing: 'error', links: [
      { source: 'N', target: 'north', weight: 1 }, { source: 'S', target: 'south', weight: 1 },
    ] }
    : allocationRelationship;
  const table = { id: 'links', label: 'Links', keyColumn: 'id', columns: [
    { id: 'id', label: 'ID', type: 'text' }, { id: 'from', label: 'From', type: 'text' },
    { id: 'to', label: 'To', type: 'text' }, { id: 'weight', label: 'Weight', type: 'ratio' },
  ], rows: relation.links.map((link, index) => ({ key: `l${index}`, cells: { id: `l${index}`, from: link.source, to: link.target, weight: link.weight } })) };
  const config = { target: relation.target, sourceKey: 'from', targetKey: 'to', ...(grouped ? {} : { weight: 'weight' }), missing: relation.missing };
  const schema = worlds => numSchema({ unit: 'USD', worlds, nullable: true, entity: { id: 'source', keys: ['N', 'S'] }, entityId: 'source' });
  const build = worlds => {
    const inputSchema = schema(worlds);
    const values = worlds.flatMap(world => [80 + worldNum(world), 220 + worldNum(world)]);
    return {
      worlds,
      nodes: [sourceNode('amount', inputSchema), tableSourceNode('links', table),
        { id: 'out', operator: id, inputs: ['amount', 'links'], params: { tableRelationship: config } }],
      sources: new Map([['amount', columnValue(inputSchema, values)], ['links', tableValue(table)]]), target: 'out',
    };
  };
  const expected = worlds => {
    const outputSchema = numSchema({ unit: 'USD', worlds, nullable: true, entity: config.target, entityId: config.target.id });
    const width = config.target.keys.length;
    const values = new Array(worlds.length * width).fill(0);
    const validity = new Uint8Array(worlds.length * width);
    worlds.forEach((world, worldIndex) => {
      const sourceValues = { N: 80 + worldNum(world), S: 220 + worldNum(world) };
      for (const link of relation.links) {
        const targetIndex = config.target.keys.indexOf(link.target);
        values[worldIndex * width + targetIndex] += sourceValues[link.source] * link.weight;
        validity[worldIndex * width + targetIndex] = 1;
      }
    });
    return expectedColumn(outputSchema, values, Array.from(validity));
  };
  return {
    valid: worlds => build(worlds),
    checkSchema(schemaCheck, { worlds }) {
      assert.equal(schemaCheck.kind, 'column');
      assert.deepEqual(schemaCheck.column.entity, config.target);
      assert.deepEqual(schemaCheck.column.world, worldAxis(worlds));
      assert.equal(schemaCheck.column.nullable, true);
    },
    assertOutput(output, { worlds }) {
      assertColumnOutput(output, expected(worlds));
    },
    ownership: 'produced',
    invalid: {
      kind: 'plan', code: 'invalid-relationship-table',
      build: () => {
        const badConfig = { ...config, sourceKey: 'missing' };
        const inputSchema = schema(['world:0']);
        return { nodes: [sourceNode('amount', inputSchema), tableSourceNode('links', table),
          { id: 'out', operator: id, inputs: ['amount', 'links'], params: { tableRelationship: badConfig } }],
          sources: new Map([['amount', columnValue(inputSchema, [80, 220])], ['links', tableValue(table)]]) };
      },
    },
    broadcast: null,
    exceptions: { broadcast: 'Table allocation mixes world-varying source columns with an invariant relationship table in its valid case; there is no scalar second column operand.' },
    boundary: {
      build: () => {
        const emptyTable = { ...table, rows: [] };
        const emptySchema = numSchema({ unit: 'USD', nullable: true, entity: { id: 'source', keys: [] }, entityId: 'source' });
        return { nodes: [sourceNode('amount', emptySchema), tableSourceNode('links', emptyTable),
          { id: 'out', operator: id, inputs: ['amount', 'links'], params: { tableRelationship: { ...config, missing: 'null' } } }],
          sources: new Map([['amount', columnValue(emptySchema, [])], ['links', tableValue(emptyTable)]]), target: 'out' };
      },
      check(output) {
        assert.equal(output.kind, 'column');
        assert.equal(columnValidity(output).length, config.target.keys.length);
        assert.ok(columnValidity(output).every(value => value === 0));
        assert.ok(columnValues(output).every(value => value === 0));
      },
    },
  };
};

const publicationFixture = id => {
  const schema = numSchema({ unit: 'USD', worlds: null });
  const values = [10, 20, 30];
  const build = (params) => ({
    nodes: [sourceNode('a', schema), { id: 'out', operator: id, inputs: ['a'], ...(params !== undefined ? { params } : {}) }],
    sources: new Map([['a', columnValue(schema, values)]]), target: 'out',
  });
  return {
    valid: () => build(undefined),
    checkSchema(check, { worlds }) {
      assert.equal(check.kind, 'column');
      assert.equal(check.column.unit, 'USD');
      assert.equal(check.column.entity.id, 'entity');
      // A plain source column is invariant; publication preserves its schema exactly.
    },
    assertOutput(output) {
      assert.equal(output.kind, 'column');
      assert.deepEqual(columnValues(output), values);
      assert.deepEqual(columnValidity(output), [1, 1, 1]);
      assert.equal(output.column.ownership, 'inherited');
    },
    ownership: 'inherited',
    invalid: {
      kind: 'plan', code: 'invalid-publication',
      build: () => {
        const table = basicTable();
        return { nodes: [tableSourceNode('base', table), { id: 'out', operator: id, inputs: ['base'] }],
          sources: new Map([['base', tableValue(table)]]) };
      },
    },
    broadcast: null,
    exceptions: { broadcast: 'Publication forwards a numeric column and changes only ownership; column broadcasting is verified by arithmetic fixtures.' },
    boundary: {
      build: () => {
        const empty = numSchema({ unit: 'USD', entity: { id: 'entity', keys: [] } });
        return { nodes: [sourceNode('a', empty), { id: 'out', operator: id, inputs: ['a'] }],
          sources: new Map([['a', columnValue(empty, [])]]), target: 'out' };
      },
      check(output) { assert.equal(output.kind, 'column'); assert.deepEqual(columnValues(output), []); assert.deepEqual(columnValidity(output), []); assert.equal(output.column.ownership, 'inherited'); },
    },
  };
};

const tableCommandFixtures = {
  'table.range': rangeFixture,
  'table.resize': resizeFixture,
  'table.edit-cells': editCellsFixture,
  'table.add-row': addRowFixture,
  'table.remove-row': removeRowFixture,
  'table.select': selectFixture2,
  'table.filter': filterFixture,
  'table.sort-rows': sortRowsFixture,
  'table.group-by': groupByFixture,
  'table.add-column': addColumnFixture,
  'table.calculate-column': calculateColumnFixture,
  'table.rename-column': renameColumnFixture,
  'table.remove-column': removeColumnFixture,
  'table.change-type': changeTypeFixture,
};

const allocateTable = tableAllocationFixture('allocate.table');
const groupSumTable = tableAllocationFixture('group.sum.table');

export const operatorFixtures = {
  ...numericFixtures,
  constant: constantFixture,
  'table.source': tableSourceFixture,
  'table.column': projectionFixture,
  'generator.draw': generatorDrawFixture,
  allocate: allocationFixture('allocate'),
  'group.sum': allocationFixture('group.sum'),
  'allocate.table': allocateTable,
  'group.sum.table': groupSumTable,
  lookup: lookupFixture,
  'table.lookup': tableLookupFixture,
  'table.view': tableViewFixture,
  publish: publicationFixture('publish'),
  consume: publicationFixture('consume'),
  'table.join': joinFixture,
  'table.concat': concatFixture,
  'table.generate-column': generateColumnFixture,
  ...tableCommandFixtures,
};
// Silence intentional unused helper in generated fixture scaffolding.

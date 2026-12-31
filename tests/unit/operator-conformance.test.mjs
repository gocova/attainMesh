import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { columnOffset } from '../../src/core/columnar.ts';
import { unifiedOperators } from '../../src/core/operator-registry.ts';
import { createUnifiedBatchExecutor, createUnifiedBatchResources, executeUnified, planUnified } from '../../src/core/unified.ts';
import { defaultWorlds, operatorFixtures } from '../fixtures/operator-conformance.mjs';

const registryIds = [...unifiedOperators.keys()].sort();
const fixtureIds = Object.keys(operatorFixtures).sort();

function snapshotColumn(column) {
  return {
    schema: structuredClone(column.schema),
    values: Array.from(column.values),
    validity: Array.from(column.validity),
    ...(column.layout ? { layout: column.layout } : {}),
    ownership: column.ownership,
    ...(column.rows ? { rows: { indices: Array.from(column.rows.indices), stride: column.rows.stride } } : {}),
  };
}
function snapshotValue(value) {
  if (value.kind === 'column') return { kind: 'column', column: snapshotColumn(value.column) };
  return {
    kind: 'table',
    table: structuredClone(value.table),
    ...(value.worldColumns ? { worldColumns: [...value.worldColumns].map(([id, column]) => [id, snapshotColumn(column)]) } : {}),
  };
}
function snapshotSources(sources) {
  return Object.fromEntries([...sources].map(([id, value]) => [id, snapshotValue(value)]));
}
function errorDiagnostics(diagnostics) {
  return diagnostics.filter(item => item.severity === 'error');
}
function assertColumnMatchesWorld(full, single, world, fullWorlds, subsetWorlds = fullWorlds) {
  const worldIndex = fullWorlds.indexOf(world);
  const singleWorldIndex = subsetWorlds.indexOf(world);
  assert.notEqual(worldIndex, -1);
  assert.notEqual(singleWorldIndex, -1);
  assert.equal(single.schema.unit, full.schema.unit);
  assert.equal(single.schema.type, full.schema.type);
  assert.equal(single.schema.nullable, full.schema.nullable);
  assert.deepEqual(single.schema.entity, full.schema.entity);
  const width = full.schema.entity?.keys.length ?? 1;
  if (full.schema.world) {
    assert.equal(single.schema.world.id, full.schema.world.id);
    assert.deepEqual(single.schema.world.keys, [...subsetWorlds]);
    assert.equal(single.schema.entity?.keys.length ?? 1, width);
    for (let row = 0; row < width; row++) {
      const fullOffset = columnOffset(full, worldIndex, row);
      const singleOffset = columnOffset(single, singleWorldIndex, row);
      assert.equal(single.values[singleOffset], full.values[fullOffset]);
      assert.equal(single.validity[singleOffset], full.validity[fullOffset]);
    }
  } else {
    assert.equal(single.schema.world, undefined);
    assert.deepEqual([...single.values], [...full.values]);
    assert.deepEqual([...single.validity], [...full.validity]);
  }
}
function assertWorldMatches(full, single, world, worlds, subsetWorlds = worlds) {
  if (full.kind === 'column' && single.kind === 'column') {
    assertColumnMatchesWorld(full.column, single.column, world, worlds, subsetWorlds);
    assert.equal(single.column.ownership, full.column.ownership);
    if (full.column.rows) {
      assert.deepEqual(Array.from(single.column.rows.indices), Array.from(full.column.rows.indices));
      assert.equal(single.column.rows.stride, full.column.rows.stride);
    } else {
      assert.equal(single.column.rows, undefined);
    }
    return;
  }
  assert.equal(full.kind, 'table');
  assert.equal(single.kind, 'table');
  assert.deepEqual(single.table, full.table);
  const fullColumns = full.worldColumns ?? new Map();
  const singleColumns = single.worldColumns ?? new Map();
  assert.deepEqual([...singleColumns.keys()], [...fullColumns.keys()]);
  for (const [id, fullColumn] of fullColumns) {
    const singleColumn = singleColumns.get(id);
    assert.ok(singleColumn, `world column ${id}`);
    assertColumnMatchesWorld(fullColumn, singleColumn, world, worlds, subsetWorlds);
    assert.equal(singleColumn.ownership, fullColumn.ownership);
    if (fullColumn.rows) {
      assert.deepEqual(Array.from(singleColumn.rows.indices), Array.from(fullColumn.rows.indices));
      assert.equal(singleColumn.rows.stride, fullColumn.rows.stride);
    } else {
      assert.equal(singleColumn.rows, undefined);
    }
  }
}
function checkOwnership(fixture, output) {
  if (!fixture.ownership) return;
  if (typeof fixture.ownership === 'function') { fixture.ownership(output); return; }
  if (output.kind === 'column') {
    assert.equal(output.column.ownership, fixture.ownership);
    return;
  }
  for (const column of output.worldColumns?.values() ?? []) assert.equal(column.ownership, fixture.ownership);
}
function executeValid(fixture, worlds, check = true) {
  const built = fixture.valid(worlds);
  const before = snapshotSources(built.sources);
  const authored = structuredClone(built.nodes);
  const plan = planUnified(built.nodes);
  const planErrors = errorDiagnostics(plan.diagnostics);
  assert.deepEqual(planErrors, [], `valid plan diagnostics for ${built.target}`);
  const schema = plan.schemas.get(built.target);
  assert.ok(schema, `schema for ${built.target}`);
  if (fixture.schema) assert.deepEqual(schema, fixture.schema);
  if (fixture.checkSchema) fixture.checkSchema(schema, { worlds, plan });
  const result = executeUnified(plan, built.sources);
  const resultErrors = errorDiagnostics(result.diagnostics);
  assert.deepEqual(resultErrors, []);
  const output = result.outputs.get(built.target);
  assert.ok(output, `output for ${built.target}`);
  if (check) {
    fixture.assertOutput(output, { worlds, plan, result });
    checkOwnership(fixture, output);
  }
  assert.deepEqual(built.nodes, authored, 'node configuration stays immutable');
  assert.deepEqual(snapshotSources(built.sources), before, 'inputs stay immutable after execution');
  return { built, plan, result, output };
}

test('registry IDs, definitions, and conformance fixtures cover every operator in both directions', () => {
  const missingFixtures = registryIds.filter(id => !Object.hasOwn(operatorFixtures, id));
  const orphanedFixtures = fixtureIds.filter(id => !unifiedOperators.has(id));
  assert.deepEqual(missingFixtures, [], `missing conformance fixtures: ${missingFixtures.join(', ')}`);
  assert.deepEqual(orphanedFixtures, [], `orphaned conformance fixtures: ${orphanedFixtures.join(', ')}`);
  assert.equal(fixtureIds.length, registryIds.length);
  for (const id of registryIds) {
    const definition = unifiedOperators.get(id);
    assert.equal(definition.id, id);
    assert.equal(typeof definition.capabilities, 'object');
    assert.equal(typeof definition.parseParams, 'function');
    assert.equal(typeof definition.infer, 'function');
    assert.equal(typeof definition.validate, 'function');
    assert.equal(typeof definition.execute, 'function');
  }
});

const parameterDiagnostics = {
  source: 'incomplete-source', constant: 'invalid-constant',
  'table.source': 'invalid-table-source', 'table.view': 'invalid-table-view', 'table.column': 'invalid-projection',
  'generator.draw': 'invalid-generator-binding', 'table.generate-column': 'invalid-generate-column',
  'table.join': 'invalid-table-join', 'table.concat': 'invalid-table-concat',
  lookup: 'invalid-lookup', 'table.lookup': 'invalid-table-lookup',
  allocate: 'invalid-relationship', 'group.sum': 'invalid-relationship',
  'allocate.table': 'invalid-relationship-table', 'group.sum.table': 'invalid-relationship-table',
  publish: 'invalid-publication', consume: 'invalid-publication',
};

function malformedCode(id) {
  return parameterDiagnostics[id] ?? (id.startsWith('table.') ? 'invalid-table-command' : 'invalid-parameters');
}

for (const id of fixtureIds) {
  test(`operator conformance: ${id}`, () => {
    const fixture = operatorFixtures[id];
    assert.ok(fixture, id);
    assert.equal(typeof fixture.valid, 'function');
    assert.ok(fixture.invalid, 'invalid case is required');
    assert.equal(typeof fixture.checkSchema, 'function', 'schema assertion is required');
    assert.ok(fixture.assertOutput, 'output assertion is required');
    assert.ok(fixture.ownership, 'ownership assertion is required');

    // Positive case, schema, output golden, determinism, and input immutability.
    const first = executeValid(fixture, defaultWorlds);
    const target = first.built.nodes.find(node => node.id === first.built.target);
    assert.equal(target?.operator, id, 'the fixture must execute the registered ID');
    const second = executeValid(fixture, defaultWorlds);
    assert.deepEqual(snapshotValue(second.output), snapshotValue(first.output));
    assert.deepEqual(second.plan.diagnostics, first.plan.diagnostics);
    assert.deepEqual(second.result.diagnostics, first.result.diagnostics);

    // Single-world and batch-partition replay equivalence with a short final batch.
    if (fixture.exceptions?.world) {
      assert.ok(typeof fixture.exceptions.world === 'string' && fixture.exceptions.world.length > 0, `${id}: world exception needs a reason`);
    } else {
      for (const world of defaultWorlds) {
        const single = executeValid(fixture, [world], false);
        assertWorldMatches(first.output, single.output, world, defaultWorlds, [world]);
      }
      const partitions = [defaultWorlds.slice(0, 2), defaultWorlds.slice(2, 4), defaultWorlds.slice(4)];
      const limits = { columnBytes: 1024 * 1024, tableRows: 1000 };
      const resources = createUnifiedBatchResources(limits);
      for (const partition of partitions) {
        const partial = executeValid(fixture, partition, false);
        for (const world of partition) assertWorldMatches(first.output, partial.output, world, defaultWorlds, partition);
        let observed = false;
        const pooled = createUnifiedBatchExecutor(partial.plan, partial.built.sources, limits, resources).execute((node, output) => {
          if (node !== partial.built.target) return;
          observed = true;
          // The observer owns the comparison before the executor can recycle these buffers.
          assert.deepEqual(snapshotValue(output), snapshotValue(partial.output));
        });
        assert.deepEqual(errorDiagnostics(pooled.diagnostics), []);
        assert.ok(observed, 'batch executor exposes the target output');
      }
    }

    // Static-column broadcasting where supported; otherwise an explicit reason is required.
    if (fixture.broadcast) {
      const built = fixture.broadcast.build(defaultWorlds);
      const before = snapshotSources(built.sources);
      const plan = planUnified(built.nodes);
      assert.deepEqual(errorDiagnostics(plan.diagnostics), []);
      const result = executeUnified(plan, built.sources);
      assert.deepEqual(errorDiagnostics(result.diagnostics), []);
      const output = result.outputs.get(built.target);
      assert.ok(output);
      fixture.broadcast.check(output, { worlds: defaultWorlds, plan, result });
      assert.deepEqual(snapshotSources(built.sources), before);
    } else {
      assert.ok(typeof fixture.exceptions?.broadcast === 'string' && fixture.exceptions.broadcast.length > 0,
        `${id}: broadcast exception requires a reason`);
    }

    // Empty/boundary cases where applicable; otherwise an explicit reason is required.
    if (fixture.boundary) {
      const built = fixture.boundary.build(defaultWorlds);
      const before = snapshotSources(built.sources);
      const plan = planUnified(built.nodes);
      assert.deepEqual(errorDiagnostics(plan.diagnostics), []);
      const result = executeUnified(plan, built.sources);
      assert.deepEqual(errorDiagnostics(result.diagnostics), []);
      const output = result.outputs.get(built.target);
      assert.ok(output);
      fixture.boundary.check(output, { worlds: defaultWorlds, plan, result });
      assert.deepEqual(snapshotSources(built.sources), before);
    } else {
      assert.ok(typeof fixture.exceptions?.boundary === 'string' && fixture.exceptions.boundary.length > 0,
        `${id}: boundary exception requires a reason`);
    }

    // Keep the valid inputs. A missing-input diagnostic would hide a broken parser.
    const malformed = planUnified(first.built.nodes.map(node => node.id === first.built.target
      ? { ...node, params: null } : node));
    const planErrors = errorDiagnostics(malformed.diagnostics);
    assert.equal(planErrors.length, 1);
    assert.equal(planErrors[0].node, first.built.target);
    assert.equal(planErrors[0].code, malformedCode(id));
    assert.equal(malformed.schemas.has(first.built.target), false);
    const blocked = executeUnified(malformed, first.built.sources);
    assert.equal(blocked.outputs.size, 0);
    assert.deepEqual(blocked.diagnostics, malformed.diagnostics);

    // Negative fixture(s): plan diagnostics or pre-result runtime failure, with inputs preserved.
    for (const invalid of Array.isArray(fixture.invalid) ? fixture.invalid : [fixture.invalid]) {
      const built = invalid.build(defaultWorlds);
      const before = snapshotSources(built.sources ?? new Map());
      const plan = planUnified(built.nodes);
      const planErrors = errorDiagnostics(plan.diagnostics);
      if (planErrors.length) {
        assert.notEqual(invalid.kind, 'execution', `${id}: expected execution failure but plan failed: ${planErrors.map(item => item.message).join('; ')}`);
        if (invalid.code) assert.ok(planErrors.some(item => item.code === invalid.code),
          `${id}: expected code ${invalid.code}, got ${planErrors.map(item => item.code).join(', ')}`);
        const target = invalid.node ?? built.nodes.findLast(node => node.operator === id)?.id;
        assert.ok(target, `${id}: invalid fixture must identify its diagnostic node`);
        assert.ok(planErrors.some(item => item.node === target && (!invalid.code || item.code === invalid.code)),
          `${id}: expected the diagnostic on ${target}`);
        if (invalid.message) assert.match(planErrors.map(item => item.message).join(' '), invalid.message);
        const result = executeUnified(plan, built.sources ?? new Map());
        assert.equal(result.outputs.size, 0, `${id}: failed plan must not publish outputs`);
      } else {
        assert.notEqual(invalid.kind, 'plan', `${id}: expected plan diagnostic but plan succeeded`);
        const result = executeUnified(plan, built.sources ?? new Map());
        const failures = errorDiagnostics(result.diagnostics);
        assert.ok(failures.length > 0, `${id}: invalid runtime case produced no error diagnostic`);
        if (invalid.code) assert.ok(failures.some(item => item.code === invalid.code), `${id}: expected runtime code ${invalid.code}`);
        if (invalid.message) assert.match(failures.map(item => item.message).join(' '), invalid.message);
        assert.equal(result.outputs.size, 0, `${id}: failed execution must not publish outputs`);
      }
      assert.deepEqual(snapshotSources(built.sources ?? new Map()), before, `${id}: invalid case preserves inputs`);
    }
  });
}


test('D4 operator definitions stay behind generic contracts and registry composition', () => {
  const root = fileURLToPath(new URL('../../src/', import.meta.url));
  const operatorsDir = resolve(root, 'core/operators');
  const compilerOptions = { allowImportingTsExtensions: true, moduleResolution: ts.ModuleResolutionKind.Bundler };
  const specs = (file, runtimeOnly = false) => {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const found = [];
    function walk(node) {
      let spec;
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const typeOnly = ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly : node.isTypeOnly;
        if (!runtimeOnly || !typeOnly) spec = node.moduleSpecifier.text;
      }
      if (!runtimeOnly && ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) spec = node.argument.literal.text;
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length > 0 && ts.isStringLiteral(node.arguments[0])) spec = node.arguments[0].text;
      if (spec) found.push(spec);
      ts.forEachChild(node, walk);
    }
    walk(source);
    return found;
  };
  const resolveLocal = (from, spec) => {
    return ts.resolveModuleName(spec, from, compilerOptions, ts.sys).resolvedModule?.resolvedFileName;
  };
  const forbidden = [
    /[/\\]src[/\\]ui[/\\]/, /[/\\]src[/\\]services[/\\]/, /[/\\]src[/\\]application[/\\]/, /[/\\]src[/\\]compiler[/\\]/,
    /[/\\]src[/\\]model[/\\]table-graph\.ts$/, /[/\\]src[/\\]model[/\\]table-history\.ts$/,
    /[/\\]src[/\\]core[/\\]unified\.ts$/, /[/\\]src[/\\]core[/\\]operator-registry\.ts$/,
  ];
  const operatorFiles = readdirSync(operatorsDir).filter(name => name.endsWith('.ts')).map(name => resolve(operatorsDir, name));
  assert.ok(operatorFiles.length > 0);
  const contractFile = resolve(root, 'core/operator-contract.ts');
  const checkEdge = (file, spec) => {
    const target = resolveLocal(file, spec);
    for (const pattern of forbidden) assert.doesNotMatch(target ?? spec, pattern, `${file} imports forbidden ${spec}`);
    if (file === contractFile) assert.ok(!target?.startsWith(operatorsDir + sep), `contract imports ${spec}`);
    return target;
  };
  for (const file of [...operatorFiles, contractFile]) {
    for (const spec of specs(file)) checkEdge(file, spec);
  }
  // Follow runtime barrels from the operator layer. Shared authored types have
  // their own dependency checks and can reference other persisted model types.
  const seen = new Set();
  function checkRuntimeClosure(file) {
    if (seen.has(file)) return;
    seen.add(file);
    for (const spec of specs(file, true)) {
      const target = checkEdge(file, spec);
      if (target?.startsWith(root)) checkRuntimeClosure(target);
    }
  }
  for (const file of [...operatorFiles, contractFile]) checkRuntimeClosure(file);
  const registryFile = resolve(root, 'core/operator-registry.ts');
  for (const spec of specs(registryFile)) {
    const target = resolveLocal(registryFile, spec);
    assert.ok(target === contractFile || target?.startsWith(operatorsDir + sep),
      `registry imports ${spec}`);
  }
  const plannerFile = resolve(root, 'core/unified.ts');
  for (const spec of specs(plannerFile)) {
    const target = resolveLocal(plannerFile, spec);
    if (target) assert.doesNotMatch(target, /[/\\]src[/\\]core[/\\]operators[/\\]/, `generic planner imports operator module ${spec}`);
  }
});

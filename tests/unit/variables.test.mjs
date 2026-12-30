import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultDistribution } from '../../src/core/generators.ts';
import { createSampleDraft, quickGeneratorId, quickGeneratorNode } from '../../src/services/fixture.ts';
import { editVariables } from '../../src/model/variables.ts';
import { commitGeneratorCommand, compileGeneratorSource, generatorVariableErrors, resolveGenerator } from '../../src/model/generator.ts';
import { makeManifest } from '../../src/services/simulation-manifest.ts';
import { seedTableGraph } from '../../src/model/table-graph.ts';

function seededSample() {
  let n = 0;
  return seedTableGraph(createSampleDraft(), () => `id-${++n}`);
}
const saveVariable = (draft, id, name, type, raw) => editVariables(draft, [{ id, name, type, raw }]);
const drawNode = draft => draft.project.programs.flatMap(program => program.nodes).find(node => node.id === quickGeneratorNode);
const bind = (draft, bindings) => commitGeneratorCommand(draft, { kind: 'variable-bindings', node: quickGeneratorNode, bindings });

test('settings edits validate the final rows and advance only the draft and settings revisions', () => {
  const original = seededSample();
  let draft = saveVariable(original, 'v1', ' Zero ', 'number', '0');
  draft = saveVariable(draft, 'v2', 'Flag', 'boolean', 'false');
  draft = saveVariable(draft, 'v3', 'Text', 'text', '');
  draft = saveVariable(draft, 'v4', 'Rate', 'percentage', '25%');
  assert.deepEqual(draft.project.variables.map(v => v.value), [0, false, '', 0.25]);
  assert.equal(draft.project.variables[0].name, 'Zero');
  assert.equal(draft.project.settingsRevision, 4);
  assert.equal(draft.revision, original.revision + 4);
  assert.equal(draft.project.tableGraph, original.project.tableGraph);
  assert.equal(draft.project.tables, original.project.tables);
  assert.equal(draft.project.programs, original.project.programs);
  assert.equal(saveVariable(draft, 'v4', 'Rate', 'percentage', '0.25'), draft);
  assert.throws(() => saveVariable(draft, 'v1', 'Flag', 'number', '1'), /unique/);
  assert.throws(() => saveVariable(draft, 'v1', ' ', 'number', '1'), /required/);
  assert.throws(() => saveVariable(draft, 'v1', 'Zero', 'unknown', '1'), /Choose Number/);
  const saved = structuredClone(draft);
  assert.throws(() => editVariables(draft, [
    { id: 'v1', name: 'Changed', type: 'number', raw: '9' },
    { id: 'v4', name: 'Rate', type: 'percentage', raw: 'oops' },
  ], ['v2']), /finite/);
  assert.deepEqual(draft, saved);
  assert.equal(original.project.variables, undefined);
});

test('run manifests clone only referenced typed settings and keep earlier values after edits', () => {
  const original = seededSample();
  let draft = editVariables(original, [
    { id: 'v1', name: 'Volatility', type: 'number', raw: '0' },
    { id: 'v2', name: 'Flag', type: 'boolean', raw: 'false' },
    { id: 'v3', name: 'Note', type: 'text', raw: '' },
  ]);
  const table = draft.project.tables[0].id;
  const revision = draft.project.tableGraph.heads[table];
  assert.deepEqual(makeManifest(original, table, revision, 1).snapshot.variables, []);
  draft = bind(draft, [
    { path: [], field: 'sd', variable: 'v1', type: 'number' },
    { path: [], field: 'clampZero', variable: 'v2', type: 'boolean' },
  ]);
  const manifest = makeManifest(draft, table, revision, 1);
  assert.notEqual(manifest.snapshot.variables[0], draft.project.variables[0]);
  const edited = saveVariable(draft, 'v1', 'Renamed', 'number', '7');
  assert.deepEqual(manifest.snapshot.variables.map(({ id, type, value }) => [id, type, value]), [
    ['v1', 'number', 0], ['v2', 'boolean', false],
  ]);
  assert.equal(makeManifest(edited, table, revision, 1).snapshot.variables[0].value, 7);
  assert.equal(edited.project.variables[0].id, 'v1');
  const broken = editVariables(edited, [{ id: 'v2', name: 'Flag', type: 'text', raw: 'false' }], ['v1']);
  assert.match(generatorVariableErrors(broken.project, drawNode(broken)).join('\n'), /sd is missing.*\n.*clampZero is missing/);
  assert.throws(() => makeManifest(broken, table, revision, 1), /Attainment generator.*sd is missing/);
});

test('nested bindings validate exact paths and source overrides win over node defaults', () => {
  const original = seededSample();
  const router = {
    kind: 'router', parameters: { pUnder: 1, pOver: 0 },
    branches: { under: { ...defaultDistribution('gaussian'), parameters: { center: 1, sd: 0, clampZero: false } },
      core: defaultDistribution('fixed'), over: defaultDistribution('fixed') },
  };
  const nested = { ...router, branches: { ...router.branches, under: router } };
  let draft = commitGeneratorCommand(original, { kind: 'save-generator',
    asset: { id: quickGeneratorId, label: 'Nested asset', distribution: nested },
  });
  draft = saveVariable(draft, 'v1', 'Center', 'number', '-2');
  const binding = { path: ['under', 'under'], field: 'center', variable: 'v1', type: 'number' };
  assert.throws(() => bind(draft, [{ ...binding, path: ['under.under'] }]), /valid branch names/);
  assert.throws(() => bind(draft, [{ ...binding, path: [], field: 'under.under.center' }]), /no longer exists/);
  draft = bind(draft, [binding]);
  const [first, second] = draft.project.tables[0].rows;
  draft = commitGeneratorCommand(draft, { kind: 'source-override', node: quickGeneratorNode,
    override: { source: first.key, fields: [{ path: binding.path, kind: 'gaussian', parameters: { center: 3 } }] },
  });
  const resolved = resolveGenerator(draft.project, drawNode(draft));
  assert.equal(compileGeneratorSource(resolved, 'variables', first.key)('world:0', 0), 3);
  assert.equal(compileGeneratorSource(resolved, 'variables', second.key)('world:0', 0), -2);
  assert.equal(nested.branches.under.branches.under.parameters.center, 1);
});

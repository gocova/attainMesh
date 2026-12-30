import test from 'node:test';
import assert from 'node:assert/strict';
import { createSampleDraft } from '../../src/services/fixture.ts';
import { seedTableGraph, getTableRevision, commitTableCommand, updateTableJoin, captureProjectExecution, planProjectExecution, tableExecutionSources } from '../../src/model/table-graph.ts';
import { openCellBatch, stageCellEdits, cellBatchChanged, cellBatchBranches, applyCellBatch } from '../../src/application/cell-batch.ts';
import { executeUnified } from '../../src/core/unified.ts';
import { createSimulationRun } from '../../src/application/simulation-run.ts';
import { sameCellEdits } from '../../src/model/table.ts';
import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

let sequence = 0; const id = () => `workspace-${++sequence}`;
function fixture() {
  const draft = seedTableGraph(createSampleDraft(), id), table = draft.project.tables[0], root = getTableRevision(draft, table.id);
  return { draft, table, root, row: table.rows[0].key, row2: table.rows[1].key };
}
const edit = (rowId, columnId, value) => ({ rowId, columnId, value });
const intent = runs => ({ makeId: id, runs });

test('edit equality rejects duplicate addresses', () => {
  const a = edit('r', 'a', '1'), b = edit('r', 'b', '2');
  assert.equal(sameCellEdits([a, b], [a, a]), false);
  assert.equal(sameCellEdits([a, b], [b, a]), true);
});

test('staging, validation, swaps, reopening and historical branches', () => {
  let { draft, table, root, row, row2 } = fixture();
  let invalidations = 0; const runs = { invalidate: () => invalidations++ };
  let batch = openCellBatch(draft, table.id, root.id);
  batch = stageCellEdits(batch, [edit(row, 'quota', '500.0')]);
  assert.equal(cellBatchChanged(draft, batch), false);
  assert.deepEqual(applyCellBatch(draft, batch, intent(runs)), { kind: 'unchanged', draft });
  batch = stageCellEdits(batch, [edit(row, 'quota', 'bad'), edit(row2, 'source-id', '003')]);
  let result = applyCellBatch(draft, batch, intent(runs));
  assert.equal(result.kind, 'rejected'); assert.equal(result.draft, draft);
  assert.deepEqual(result.diagnostics.map(d => [d.rowId, d.columnId]), [[row, 'quota']]);
  batch = stageCellEdits(batch, [edit(row, 'quota', '125'), edit(row, 'source-id', '002'), edit(row2, 'source-id', '001')]);
  result = applyCellBatch(draft, batch, intent(runs));
  assert.equal(result.kind, 'committed'); assert.equal(result.output.table.rows[0].cells['source-id'], '002');
  draft = result.draft; const saved = result.output;
  batch = openCellBatch(draft, table.id, saved.id, true);
  assert.equal(applyCellBatch(draft, batch, intent(runs)).kind, 'unchanged');
  batch = stageCellEdits(batch, [edit(row, 'quota', '500'), edit(row, 'source-id', '001'), edit(row2, 'source-id', '002')]);
  assert.equal(batch.edits.length, 0);
  result = applyCellBatch(draft, batch, intent(runs)); assert.equal(result.kind, 'committed');
  assert.deepEqual(result.output.table, root.table);
  const descendant = commitTableCommand(draft, table.id, saved.id, { kind: 'add-column', id: 'notes', label: 'Notes', type: 'text' }, id);
  batch = openCellBatch(descendant, table.id, saved.id, true);
  assert.equal(cellBatchBranches(descendant, batch), true);
  batch = stageCellEdits(batch, [edit(row, 'quota', '200')]);
  result = applyCellBatch(descendant, batch, intent(runs));
  assert.equal(result.kind, 'committed'); assert.ok(getTableRevision(result.draft, table.id, saved.id));
  assert.equal(result.output.parent, root.id);
  batch = stageCellEdits(openCellBatch(descendant, table.id, root.id), [edit(row, 'quota', '42')]);
  result = applyCellBatch(descendant, batch, intent(runs));
  assert.equal(result.kind, 'committed');
  assert.equal(result.output.parent, root.id);
  assert.equal(invalidations, 4);
});

test('an invalid batch reports both conversion errors and conflicting final keys', () => {
  const { draft, table, root, row, row2 } = fixture();
  const batch = stageCellEdits(openCellBatch(draft, table.id, root.id), [
    edit(row, 'quota', 'bad'),
    edit(row2, 'source-id', '001'),
  ]);
  const outcome = applyCellBatch(draft, batch, intent({ invalidate() { assert.fail('Rejected batch invalidated the run'); } }));
  assert.equal(outcome.kind, 'rejected');
  assert.equal(outcome.draft, draft);
  assert.deepEqual(outcome.diagnostics.map(({ rowId, columnId }) => [rowId, columnId]), [[row, 'quota'], [row2, 'source-id']]);
  assert.match(outcome.diagnostics[1].message, /Duplicate keys/);
});

test('blank edits at unavailable addresses stay staged and are reported with conversion errors', () => {
  const { draft, table, root, row } = fixture();
  const updates = [edit('missing-row', 'quota', null), edit(row, 'missing-column', null), edit(row, 'quota', 'bad')];
  const batch = stageCellEdits(openCellBatch(draft, table.id, root.id), updates);
  assert.deepEqual(batch.edits, updates);
  const outcome = applyCellBatch(draft, batch, intent({ invalidate() { assert.fail('Rejected batch invalidated the run'); } }));
  assert.equal(outcome.kind, 'rejected');
  assert.equal(outcome.draft, draft);
  assert.deepEqual(outcome.diagnostics.map(({ rowId, columnId }) => [rowId, columnId]), updates.map(({ rowId, columnId }) => [rowId, columnId]));
  assert.match(outcome.diagnostics[0].message, /row is unavailable/);
  assert.match(outcome.diagnostics[1].message, /column is unavailable/);
  assert.match(outcome.diagnostics[2].message, /finite money/);
});

test('sparse revisions share unchanged rows and columns and replay through ordinary arrays', () => {
  const sample = createSampleDraft();
  const table = {
    id: 'sparse', label: 'Sparse', keyColumn: 'key',
    columns: [{ id: 'key', label: 'Key', type: 'text' }, { id: 'value', label: 'Value', type: 'ratio' }],
    rows: Array.from({ length: 1100 }, (_, i) => ({ key: `row-${i}`, cells: { key: `key-${i}`, value: i } })),
  };
  const draft = seedTableGraph({ ...sample, project: { ...sample.project, tables: [table], programs: [] } }, id);
  const root = getTableRevision(draft, table.id);
  const runs = { invalidate() {} };
  function apply(current, base, edits) {
    const batch = stageCellEdits(openCellBatch(current, table.id, base.id), edits);
    return applyCellBatch(current, batch, intent(runs));
  }
  const swap = apply(draft, root, [edit('row-0', 'key', 'key-1099'), edit('row-1099', 'key', 'key-0')]);
  assert.equal(swap.kind, 'committed');
  assert.equal(swap.output.rowSet, root.rowSet);
  assert.equal(swap.output.columns[1], root.columns[1]);
  assert.equal(swap.output.columns[0].values[1099], 'key-0');
  assert.equal(swap.output.table.rows[500], root.table.rows[500]);
  assert.ok(Object.getOwnPropertyDescriptor(swap.output.table, 'rows').get);

  const move = apply(swap.draft, swap.output, [edit('row-1099', 'key', 'replacement')]);
  assert.equal(move.kind, 'committed');
  const reuse = apply(move.draft, move.output, [edit('row-1', 'key', 'key-0')]);
  assert.equal(reuse.kind, 'committed');
  const conflict = apply(reuse.draft, swap.output, [edit('row-1', 'key', 'key-0')]);
  assert.equal(conflict.kind, 'rejected');
  assert.match(conflict.message, /Duplicate keys/);
  assert.equal(root.table.rows[0].cells.key, 'key-0');

  const captured = structuredClone(captureProjectExecution(reuse.draft.project, table.id, reuse.output.id));
  const compiled = planProjectExecution(captured);
  const replay = executeUnified(compiled.plan, tableExecutionSources(compiled));
  assert.deepEqual(replay.diagnostics, []);
  assert.deepEqual(replay.outputs.get(reuse.output.nodeId).table, structuredClone(reuse.output.table));

  let head = reuse;
  for (let i = 0; i < 35; i++) {
    head = apply(head.draft, head.output, [edit('row-500', 'value', String(i))]);
    assert.equal(head.kind, 'committed');
  }
  assert.equal(head.output.table.rows[500].cells.value, 34);
  assert.equal(head.output.table.rows[1099].cells.key, 'replacement');
  assert.equal(apply(head.draft, head.output, [edit('row-2', 'key', 'replacement')]).kind, 'rejected');
});

test('a join refresh rejects an edit opened against the same revision ID before the refresh', () => {
  const sample = createSampleDraft();
  const [table] = sample.project.tables;
  const right = {
    id: 'notes', label: 'Notes',
    columns: [{ id: 'match', label: 'Match', type: 'text' }, { id: 'note', label: 'Note', type: 'text' }],
    rows: [{ key: 'note-1', cells: { match: '001', note: 'original' } }],
  };
  const draft = seedTableGraph({ ...sample, project: { ...sample.project, tables: [table, right] } }, id);
  const leftInput = getTableRevision(draft, table.id);
  const rightInput = getTableRevision(draft, right.id);
  const command = { kind: 'join', rules: [{ left: 'source-id', right: 'match' }], columns: ['note'] };
  const joined = commitTableCommand(draft, table.id, leftInput.id, command, id, { inputB: rightInput.id });
  const join = getTableRevision(joined, table.id);
  const row = join.table.rows[0].key;
  const batch = stageCellEdits(openCellBatch(joined, table.id, join.id), [edit(row, 'note', 'staged')]);
  const updatedRight = commitTableCommand(joined, right.id, rightInput.id, { kind: 'range', row: 0, column: 1, values: [['refreshed']] }, id);
  const refreshed = updateTableJoin(updatedRight, join.nodeId, leftInput.id, getTableRevision(updatedRight, right.id).id, command);
  assert.equal(getTableRevision(refreshed, table.id, join.id).table.rows[0].cells.note, 'refreshed');

  const result = applyCellBatch(refreshed, batch, intent({ invalidate() { assert.fail('Rejected batch invalidated the run'); } }));
  assert.equal(result.kind, 'rejected');
  assert.equal(result.draft, refreshed);
  assert.match(result.message, /changed/);
});

test('committed edit invalidates a deferred completion, unchanged and rejected edits do not', async () => {
  let { draft, table, root, row } = fixture(); let release, complete = 0, signal;
  const run = createSimulationRun((_request, currentSignal) => { signal = currentSignal; return new Promise(resolve => { release = resolve; }); }, () => draft);
  const manifest = { jobId: 'job', projectId: draft.project.id, projectRevision: draft.revision };
  const pending = run.start(manifest, { progress() {}, complete() { complete++; }, failed() {}, settled() {} });
  let batch = openCellBatch(draft, table.id, root.id);
  assert.equal(applyCellBatch(draft, batch, intent(run)).kind, 'unchanged'); assert.equal(signal.aborted, false);
  batch = stageCellEdits(batch, [edit(row, 'quota', 'bad')]);
  assert.equal(applyCellBatch(draft, batch, intent(run)).kind, 'rejected'); assert.equal(signal.aborted, false);
  batch = stageCellEdits(batch, [edit(row, 'quota', '12')]);
  const result = applyCellBatch(draft, batch, intent(run)); assert.equal(result.kind, 'committed'); draft = result.draft;
  assert.equal(signal.aborted, true); release({}); await pending; assert.equal(complete, 0);
});

test('D1 application dependency closure excludes UI, browser clients and globals', () => {
  const root = fileURLToPath(new URL('../../src/', import.meta.url));
  const seen = new Set();
  const browserGlobals = new Set(['window', 'document', 'self', 'navigator', 'localStorage', 'sessionStorage', 'Worker', 'SharedWorker']);
  const browserClient = /[/\\]src[/\\]services[/\\]simulation-(?:client|worker)\.ts$/;
  function visit(file) {
    if (seen.has(file)) return;
    seen.add(file);
    assert.ok(!/[/\\]src[/\\]ui[/\\]/.test(file) && !browserClient.test(file), file);
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    function walk(node) {
      if (ts.isIdentifier(node) && browserGlobals.has(node.text)) assert.fail(`${file}: browser global ${node.text}`);
      let spec;
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) spec = node.moduleSpecifier.text;
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length > 0 && ts.isStringLiteral(node.arguments[0])) spec = node.arguments[0].text;
      if (spec) {
        assert.ok(!/^(solid-js|@solidjs|@revolist)/.test(spec), `${file}: ${spec}`);
        if (spec.startsWith('.')) { const resolved = ts.resolveModuleName(spec, file, { allowImportingTsExtensions: true, moduleResolution: ts.ModuleResolutionKind.Bundler }, ts.sys).resolvedModule; assert.ok(resolved, spec); visit(resolved.resolvedFileName); }
      }
      ts.forEachChild(node, walk);
    }
    walk(source);
  }
  visit(resolve(root, 'application/cell-batch.ts')); visit(resolve(root, 'application/simulation-run.ts'));
  visit(resolve(root, 'application/join-preflight.ts')); visit(resolve(root, 'application/join.ts'));
  visit(resolve(root, 'application/workspace.ts')); visit(resolve(root, 'application/table-preview.ts'));
});

test('D3 protocol and handler stay transport-neutral and worker entry only binds the handler', () => {
  const root = fileURLToPath(new URL('../../src/', import.meta.url));
  const protocol = resolve(root, 'services/simulation-protocol.ts');
  const handler = resolve(root, 'services/simulation-handler.ts');
  const client = resolve(root, 'services/simulation-client.ts');
  const worker = resolve(root, 'services/simulation-worker.ts');
  const facade = resolve(root, 'services/simulation.ts');
  const forbidden = new Set([client, worker, facade]);
  const browserGlobals = new Set(['self', 'Worker', 'window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'postMessage', 'onmessage']);
  const compilerOptions = { allowImportingTsExtensions: true, moduleResolution: ts.ModuleResolutionKind.Bundler };
  const parse = file => ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  function specs(source) {
    const found = [];
    function walk(node) {
      let spec;
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) spec = node.moduleSpecifier.text;
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length > 0 && ts.isStringLiteral(node.arguments[0])) spec = node.arguments[0].text;
      if (spec) found.push(spec);
      ts.forEachChild(node, walk);
    }
    walk(source);
    return found;
  }
  function resolveLocal(from, spec) {
    if (!spec.startsWith('.')) return undefined;
    const resolved = ts.resolveModuleName(spec, from, compilerOptions, ts.sys).resolvedModule;
    assert.ok(resolved, spec);
    return resolved.resolvedFileName;
  }
  const seen = new Set();
  function visitNeutral(file) {
    if (seen.has(file)) return;
    seen.add(file);
    assert.ok(!forbidden.has(file), file);
    assert.ok(!/[/\\]src[/\\]ui[/\\]/.test(file), file);
    const source = parse(file);
    function walk(node) {
      if (ts.isIdentifier(node) && browserGlobals.has(node.text)) assert.fail(`${file}: browser global ${node.text}`);
      ts.forEachChild(node, walk);
    }
    walk(source);
    for (const spec of specs(source)) {
      const target = resolveLocal(file, spec);
      if (target && /\.tsx?$/.test(target)) visitNeutral(target);
    }
  }
  visitNeutral(protocol);
  visitNeutral(handler);
  const clientTargets = specs(parse(client)).map(spec => resolveLocal(client, spec)).filter(target => target && /\.tsx?$/.test(target));
  assert.deepEqual([...new Set(clientTargets)], [protocol], 'browser client imports only the protocol');
  const workerTargets = [...new Set(specs(parse(worker)).map(spec => resolveLocal(worker, spec)).filter(target => target && /\.tsx?$/.test(target)))].sort();
  assert.deepEqual(workerTargets, [handler, protocol].sort(), 'worker entry binds only the handler and protocol');
  assert.match(readFileSync(worker, 'utf8'), /self\.onmessage/);
});

test('every live draft write and head change routes through the application boundary', () => {
  const root = fileURLToPath(new URL('../../src/ui/', import.meta.url));
  const compilerOptions = { allowImportingTsExtensions: true, moduleResolution: ts.ModuleResolutionKind.Bundler };
  // Model entry points that produce a new draft, move a head, or write the graph. The pure
  // per-table kernels (applyTableCommand on an InputTable, join previews) stay available to views.
  const writeImports = new Set(['commitTableCommand', 'seedTableGraph', 'renameTable', 'renameGraphNode',
    'restoreTableRevision', 'updateTableJoin', 'commitGeneratorCommand', 'editVariables', 'replaceTable',
    'applyIndexedCellEdits', 'saveJoin', 'applyCellBatch']);
  const writeModules = /[/\\](model[/\\]table-graph|application[/\\]join)\.ts$/;
  for (const name of readdirSync(root, { recursive: true })) {
    if (!name.endsWith('.tsx') && !name.endsWith('.ts')) continue;
    const file = resolve(root, name);
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    function walk(node) {
      let spec;
      let imported = [];
      if (ts.isImportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        spec = node.moduleSpecifier.text;
        const clause = node.importClause;
        if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
          imported = clause.namedBindings.elements.map(element => (element.propertyName ?? element.name).text);
        }
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length > 0 && ts.isStringLiteral(node.arguments[0])) spec = node.arguments[0].text;
      if (spec) {
        for (const symbol of imported) assert.ok(!writeImports.has(symbol), `${file}: ${symbol} must stay behind a workspace action`);
        if (spec.startsWith('.')) {
          const resolved = ts.resolveModuleName(spec, file, compilerOptions, ts.sys).resolvedModule;
          // Follow only TypeScript modules; style and asset imports are not dependency edges.
          if (resolved && /\.tsx?$/.test(resolved.resolvedFileName)) {
            assert.ok(!writeModules.test(resolved.resolvedFileName), `${file}: ${spec}`);
          }
        }
      }
      ts.forEachChild(node, walk);
    }
    walk(source);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createJoinPreflight } from '../../src/application/join-preflight.ts';
import { saveJoin } from '../../src/application/join.ts';
import { seedTableGraph, getTableRevision, commitTableCommand } from '../../src/model/table-graph.ts';
import { compileTableLineage } from '../../src/compiler/table-compiler.ts';
import { planUnified, schemaForTable, executeUnified } from '../../src/core/unified.ts';

let seq = 0; const id = () => `join-test-${++seq}`;
function fixture() {
  const left = { id:'a',label:'A',columns:[{id:'key',label:'Key',type:'text'}],rows:[{key:'a1',cells:{key:'x'}},{key:'a2',cells:{key:'y'}}] };
  const right = { id:'b',label:'B',columns:[{id:'key',label:'Key',type:'text'},{id:'note',label:'Note',type:'text'}],rows:[{key:'b1',cells:{key:'x',note:'first'}},{key:'b2',cells:{key:'x',note:'second'}}] };
  const command={kind:'join',rules:[{left:'key',right:'key'}],columns:['note']};
  const draft=seedTableGraph({revision:0,diagnostics:[],project:{id:'p',label:'P',tables:[left,right],programs:[],scenarios:[],policies:[]}},id);
  return {left,right,command,draft,a:getTableRevision(draft,'a'),b:getTableRevision(draft,'b')};
}
test('join preflight bounds rows, preserves duplicate and unmatched topology and reports diagnostics', () => {
  const {left,right,command}=fixture();
  const before=structuredClone([left,right,command]);
  const preview = createJoinPreflight();
  const full=preview(left,right,command);
  assert.equal(full.kind,'ready'); assert.equal(full.rowCount,3); assert.equal(full.unmatched,1); assert.equal(full.multiple,1);
  assert.deepEqual(full.table.rows.map(r=>r.key),['a1','["a1","b2"]','a2']);
  assert.deepEqual(full.table.rows.map(r=>r.cells.note),['first','second',null]);
  const repeated = {
    ...right, rows: Array.from({ length: 8 }, (_, i) => ({ key: `r${i}`, cells: { key: 'x', note: `N${i}` } })),
  };
  const reserved = { ...left, rows: [...left.rows, { key: '["a1","r1"]', cells: { key: '' } }] };
  const capped = preview(reserved, repeated, command);
  assert.equal(capped.rowCount, 10);
  assert.equal(capped.unmatched, 2);
  assert.deepEqual(capped.table.rows.map(row => row.cells.note), ['N0', 'N1', 'N2', 'N3', 'N4']);
  assert.deepEqual(capped.table.rows.map(row => row.key), ['a1', '["a1","r1"] (2)', '["a1","r2"]', '["a1","r3"]', '["a1","r4"]']);
  const hidden = preview(reserved, repeated, { ...command, columns: [] });
  assert.equal(hidden.rowCount, capped.rowCount);
  assert.deepEqual(hidden.table.rows.map(row => row.key), capped.table.rows.map(row => row.key));
  assert.ok(hidden.table.rows.every(row => !Object.hasOwn(row.cells, 'note')));
  const refreshed = preview(reserved, right, command);
  assert.equal(refreshed.rowCount, 4);
  assert.deepEqual(refreshed.table.rows.map(row => row.cells.note), ['first', 'second', null, null]);
  const rematched = preview(reserved, right, { ...command, rules: [{ left: 'key', right: 'note' }] });
  assert.equal(rematched.unmatched, 3);
  const bad=preview(left,right,{...command,rules:[]}); assert.equal(bad.kind,'rejected'); assert.equal(bad.diagnostics[0].code,'invalid-table-join');
  assert.deepEqual([left,right,command],before);
});
test('join save keeps no-ops, commits atomically, and checks the observed join basis', () => {
  const {draft,a,b,command}=fixture();
  const joined=commitTableCommand(draft,'a',a.id,command,id,{inputB:b.id,nodeId:'join'});
  const join=getTableRevision(joined,'a');
  const downstream=commitTableCommand(joined,'a',join.id,{kind:'filter',column:'note',operator:'eq',value:'first'},id);
  const child = getTableRevision(downstream, 'a');
  const before = structuredClone(downstream);
  const basisOf=(current,node,inputA,inputB)=>({
    node: current.project.tableGraph.nodes.find(item=>item.id===node),
    left: current.project.tableGraph.revisions.find(item=>item.id===inputA),
    right: current.project.tableGraph.revisions.find(item=>item.id===inputB),
  });
  const unchanged = saveJoin(downstream, basisOf(downstream,'join',a.id,b.id), 'join', a.id, b.id, structuredClone(command));
  assert.equal(unchanged.kind, 'unchanged');
  assert.equal(unchanged.draft, downstream);
  // The old whole-draft check rejected a save after the unrelated downstream filter; the
  // refined basis still matches, so the same save is now a no-op rather than a rejection.
  const unrelated=saveJoin(downstream,basisOf(joined,'join',a.id,b.id),'join',a.id,b.id,structuredClone(command));
  assert.equal(unrelated.kind,'unchanged'); assert.equal(unrelated.draft,downstream);
  const failed=saveJoin(downstream,basisOf(downstream,'join',a.id,b.id),'join',a.id,b.id,{...command,columns:[]}); assert.equal(failed.kind,'rejected'); assert.match(failed.message,/refresh filter/); assert.equal(failed.draft,downstream);
  const cycle=saveJoin(downstream,basisOf(downstream,'join',a.id,join.id),'join',a.id,join.id,command); assert.equal(cycle.kind,'rejected'); assert.match(cycle.message,/depends on it/);
  assert.deepEqual(downstream, before);
  const alternate=commitTableCommand(downstream,'b',b.id,{kind:'range',row:0,column:1,values:[['changed']]},id);
  const updated=saveJoin(alternate,basisOf(alternate,'join',a.id,getTableRevision(alternate,'b').id),'join',a.id,getTableRevision(alternate,'b').id,command);
  assert.equal(updated.kind,'committed'); assert.equal(getTableRevision(updated.draft,'a',join.id).nodeId,'join');
  assert.notEqual(getTableRevision(updated.draft,'a',join.id).table,join.table);
  const refreshedChild = getTableRevision(updated.draft, 'a');
  assert.equal(refreshedChild.id, child.id);
  assert.equal(refreshedChild.nodeId, child.nodeId);
  assert.deepEqual(refreshedChild.table.rows, []);
  assert.equal(getTableRevision(updated.draft, 'b', b.id), b);
  assert.equal(getTableRevision(downstream,'a',join.id).table.rows[0].cells.note,'first');
});
test('a join save rejects a basis the current draft replaced', () => {
  const {draft,a,b,command}=fixture();
  const joined=commitTableCommand(draft,'a',a.id,command,id,{inputB:b.id,nodeId:'join'});
  const join=getTableRevision(joined,'a');
  const basisOf=(current,node,inputA,inputB)=>({
    node: current.project.tableGraph.nodes.find(item=>item.id===node),
    left: current.project.tableGraph.revisions.find(item=>item.id===inputA),
    right: current.project.tableGraph.revisions.find(item=>item.id===inputB),
  });
  // Refresh the join in place; the saved node and output revision objects are replaced.
  const alternate=commitTableCommand(joined,'b',b.id,{kind:'range',row:0,column:1,values:[['changed']]},id);
  const updated=saveJoin(alternate,basisOf(alternate,'join',a.id,getTableRevision(alternate,'b').id),'join',a.id,getTableRevision(alternate,'b').id,command);
  assert.equal(updated.kind,'committed');
  const staleNode=saveJoin(updated.draft,basisOf(joined,'join',a.id,b.id),'join',a.id,b.id,{...command,columns:[]});
  assert.equal(staleNode.kind,'rejected'); assert.match(staleNode.message,/join changed/); assert.equal(staleNode.draft,updated.draft);
  // A stale input materialization under the same revision ID is rejected as well: a second join
  // downstream of the refreshed output observed the pre-refresh object.
  const downstream=commitTableCommand(updated.draft,'a',getTableRevision(updated.draft,'a',join.id).id,{...command,columns:['note']},id,{inputB:join.id,nodeId:'join2'});
  const downstreamJoin=getTableRevision(downstream,'a');
  const observedLeft=getTableRevision(joined,'a',join.id);
  const staleLeft=saveJoin(downstream,{node:downstream.project.tableGraph.nodes.find(item=>item.id==='join2'),left:observedLeft,right:observedLeft},'join2',join.id,join.id,command);
  assert.equal(staleLeft.kind,'rejected'); assert.match(staleLeft.message,/join inputs changed/);
});

test('a saved join lowers pinned revisions to its typed runtime command', () => {
  const { draft, a, b, command } = fixture();
  const joined = commitTableCommand(draft, 'a', a.id, command, id, { inputB: b.id, nodeId: 'saved-join' });
  const stored = getTableRevision(joined, 'a');
  assert.equal(stored.table.rows[0].cells.note, 'first');
  command.columns.length = 0;
  const graph = JSON.parse(JSON.stringify(joined.project.tableGraph));
  const { plan } = compileTableLineage(graph, 'a', stored.id);
  assert.deepEqual(plan.diagnostics, []);
  assert.deepEqual(plan.nodes.find(node => node.id === 'saved-join'), {
    id: 'saved-join', operator: 'table.join', inputs: [a.nodeId, b.nodeId],
    params: { command: { kind: 'join', rules: [{ left: 'key', right: 'key' }], columns: ['note'] } },
  });
});

test('a valid save can replace incomplete join settings stored under the same inputs', () => {
  const { draft, a, b, command } = fixture();
  const joined = commitTableCommand(draft, 'a', a.id, command, id, { inputB: b.id, nodeId: 'join' });
  const stored = structuredClone(joined);
  delete stored.project.tableGraph.nodes.find(node => node.id === 'join').command.rules;

  const basis = (current, inputA, inputB) => ({
    node: current.project.tableGraph.nodes.find(node => node.id === 'join'),
    left: current.project.tableGraph.revisions.find(item => item.id === inputA),
    right: current.project.tableGraph.revisions.find(item => item.id === inputB),
  });
  const repaired = saveJoin(stored, basis(stored, a.id, b.id), 'join', a.id, b.id, command);
  assert.equal(repaired.kind, 'committed');
  assert.equal(getTableRevision(repaired.draft, 'a').id, getTableRevision(joined, 'a').id);
  assert.deepEqual(repaired.draft.project.tableGraph.nodes.find(node => node.id === 'join').command, command);
});
test('malformed persisted join parameters are rejected before execution', () => {
  const {left,right}=fixture();
  const source=(id,table)=>({id,operator:'table.source',inputs:[],params:{source:id,tableSchema:schemaForTable(table)}});
  const nodes=[source('a',left),source('b',right),{id:'broken',operator:'table.join',inputs:['a','b'],params:{command:{kind:'filter'}}}];
  const plan=planUnified(nodes); assert.ok(plan.diagnostics.some(d=>d.node==='broken'&&d.code==='invalid-table-join'));
  const result=executeUnified(plan,new Map([['a',{kind:'table',table:left}],['b',{kind:'table',table:right}]]));
  assert.equal(result.outputs.has('broken'),false);
});
test('D2 authored boundaries and runtime, and D4 join inspector boundary', () => {
  const imports = (file, runtimeOnly = false) => {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const found = [];
    function walk(node) {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const typeOnly = ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly : node.isTypeOnly;
        if (!runtimeOnly || !typeOnly) found.push(node.moduleSpecifier.text);
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && ts.isStringLiteral(node.arguments[0])) found.push(node.arguments[0].text);
      if (!runtimeOnly && ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
        found.push(node.argument.literal.text);
      }
      ts.forEachChild(node, walk);
    }
    walk(source);
    return found;
  };
  for (const file of ['src/model/project.ts', 'src/model/table-history.ts', 'src/model/authored-parameters.ts', 'src/model/value-schema.ts']) {
    for (const path of imports(resolve(file))) assert.doesNotMatch(path, /\/core\/|\/compiler\/|table-graph/, file);
  }
  const compilerOptions = { allowImportingTsExtensions: true, moduleResolution: ts.ModuleResolutionKind.Bundler };
  const visitedRuntime = new Set();
  function visitRuntime(file) {
    if (visitedRuntime.has(file)) return;
    visitedRuntime.add(file);
    for (const path of imports(file)) assert.doesNotMatch(path, /table-history|table-graph|\/compiler\//, file);
    for (const path of imports(file, true).filter(path => path.startsWith('.'))) {
      const target = ts.resolveModuleName(path, file, compilerOptions, ts.sys).resolvedModule?.resolvedFileName;
      assert.ok(target, `${file}: ${path}`);
      visitRuntime(target);
    }
  }
  for (const name of readdirSync('src/core').filter(name => name.endsWith('.ts'))) visitRuntime(resolve('src/core', name));
  const seenUi = new Set();
  function visitUi(file) {
    if (seenUi.has(file)) return; seenUi.add(file);
    for (const path of imports(file)) {
      assert.doesNotMatch(path,/table-join/);
      if (!path.startsWith('.')) continue;
      const target = ts.resolveModuleName(path,file,compilerOptions,ts.sys).resolvedModule?.resolvedFileName;
      if (target?.includes('/src/ui/')) visitUi(target);
    }
  }
  const inspector=imports(resolve('src/ui/table-transform-inspector.tsx'));
  assert.ok(inspector.includes('../application/join-preflight.ts'));
  visitUi(resolve('src/ui/table-transform-inspector.tsx'));
  assert.ok(imports(resolve('src/application/join-preflight.ts')).includes('../model/table-join.ts'));
});

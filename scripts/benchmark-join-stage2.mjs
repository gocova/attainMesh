import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { joinTables } from '../src/model/table-join.ts';
import { seedTableGraph, getTableRevision, commitTableCommand, updateTableJoin, compileTableLineage, tableExecutionSources, captureProjectExecution, planProjectExecution } from '../src/model/table-graph.ts';
import { executeUnified } from '../src/core/unified.ts';
const previewUrl = new URL('../src/application/join-preflight.ts', import.meta.url);
const previewModule = existsSync(previewUrl) ? await import(previewUrl.href) : undefined;
const standalonePreview = previewModule?.preflightJoin ?? ((left, right, command) => joinTables(left, right, command, 5));
const createPreview = previewModule?.createJoinPreflight ?? (() => standalonePreview);
const previewSession = createPreview();
const size = Number(process.env.JOIN_BENCH_ROWS ?? 1000);
const outputRows = size + Math.floor(size / 2);
assert.ok(Number.isSafeInteger(size) && size >= 6 && outputRows <= 10000, 'Choose enough input rows for a five-row preview and stay within the generated table limit.');
const setupStart = performance.now();
let serial = 0; const id = () => `bench-${++serial}`;
const left = { id: 'left', label: 'Left', columns: [{id:'key',label:'Key',type:'text'}], rows: Array.from({length:size}, (_,i) => ({key:`l${i}`,cells:{key:`k${i}`}})) };
const right = { id: 'right', label: 'Right', columns: [{id:'key',label:'Key',type:'text'},{id:'amount',label:'Amount',type:'ratio'}], rows: Array.from({length:size}, (_,i) => ({key:`r${i}`,cells:{key:`k${Math.floor(i/2)}`,amount:i}})) };
let draft=seedTableGraph({revision:0,diagnostics:[],project:{id:'p',label:'P',tables:[left,right],programs:[],scenarios:[],policies:[]}}, id);
const a=getTableRevision(draft,'left'), b=getTableRevision(draft,'right');
const gen={kind:'generate-column',id:'draw',label:'Draw',distribution:{kind:'gaussian',parameters:{center:4,sd:0.3,clampZero:false}},bindings:[]};
draft=commitTableCommand(draft,'right',b.id,gen,id,{nodeId:'gen'}); const generated=getTableRevision(draft,'right');
const command={kind:'join',rules:[{left:'key',right:'key'}],columns:['amount','draw']};
draft=commitTableCommand(draft,'left',a.id,command,id,{inputB:generated.id,nodeId:'join'}); const join=getTableRevision(draft,'left');
draft=commitTableCommand(draft,'left',join.id,{kind:'filter',column:'amount',operator:'not-null'},id,{nodeId:'filter'});
draft=commitTableCommand(draft,'left',join.id,{kind:'sort-rows',keys:[{column:'amount',direction:'ascending'}]},id,{nodeId:'sort'});
const root=draft, graph=draft.project.tableGraph;
console.log(JSON.stringify({case:'setup',rows:size,elapsedMs:performance.now()-setupStart,peakRssBytes:process.resourceUsage().maxRSS*1024}));
const alternate = { ...command, columns: ['draw', 'amount'] };
const cases = {
  preflight: () => createPreview()(a.table, generated.table, command),
  'preflight-payload-toggle': i => previewSession(a.table, generated.table, i % 2 ? command : alternate),
  compile: () => compileTableLineage(graph, 'left', join.id),
  materialize: () => joinTables(a.table, generated.table, command),
  refresh: () => updateTableJoin(root, 'join', a.id, generated.id, alternate),
};
const selected = process.env.JOIN_BENCH_CASE;
assert.ok(selected === undefined || Object.hasOwn(cases, selected), 'Choose a listed benchmark case.');
for (const [name,fn] of Object.entries(cases)) {
  if (selected !== undefined && selected !== name) continue;
  const coldStart = performance.now();
  let output = fn(-1);
  const coldMs = performance.now() - coldStart;
  const samples = [];
  for (let i = 0; i < 7; i++) {
    const start = performance.now();
    output = fn(i);
    samples.push(performance.now() - start);
  }
  const peakRssBytes = process.resourceUsage().maxRSS * 1024;
  if (name.startsWith('preflight') || name === 'materialize') {
    assert.equal(output.rowCount, outputRows);
    assert.equal(output.unmatched, Math.floor(size / 2));
    assert.deepEqual(output.table.rows.slice(0, 3).map(row => [row.key, row.cells.amount]), [['l0', 0], ['["l0","r1"]', 1], ['l1', 2]]);
    assert.equal(output.table.rows.length, name === 'materialize' ? outputRows : 5);
    const columns = name === 'preflight-payload-toggle' ? ['draw', 'amount'] : ['amount', 'draw'];
    assert.deepEqual(output.table.columns.map(column => column.id), ['key', ...columns]);
  }
  if (name === 'compile') {
    assert.deepEqual(output.plan.nodes.find(node => node.id === 'join').inputs, [a.nodeId, generated.nodeId]);
    const plan = planProjectExecution(captureProjectExecution(root.project, 'left', join.id), { seed: 'test', worlds: { id: 'worlds', keys: ['w0'] } }, 'join');
    const replay = executeUnified(plan.plan, tableExecutionSources(plan));
    assert.deepEqual(replay.diagnostics, []);
    const value = replay.outputs.get('join');
    assert.equal(value.table.rows.length, outputRows);
    const draw = value.worldColumns.get('draw');
    assert.equal(draw.validity[0], 1);
    assert.equal(draw.validity.at(-1), 0);
    assert.ok(Number.isFinite(draw.values[0]));
  }
  if (name === 'refresh') {
    const refreshed = getTableRevision(output, 'left', join.id);
    assert.deepEqual(refreshed.table.columns.map(column => column.id), ['key', 'draw', 'amount']);
    for (const [step, rows] of [['sort', outputRows], ['filter', size]]) {
      const node = output.project.tableGraph.nodes.find(item => item.id === step);
      assert.equal(node.input, join.id);
      const result = getTableRevision(output, 'left', node.output);
      assert.deepEqual(result.table.columns, refreshed.table.columns);
      assert.equal(result.table.rows.length, rows);
      assert.deepEqual(result.table.rows[1].cells, { key: 'k0', amount: 1, draw: null });
    }
  }
  samples.sort((a, b) => a - b);
  console.log(JSON.stringify({ case: name, rows: size, coldMs, medianMs: samples[3], minMs: samples[0], maxMs: samples[6], peakRssBytes, samples }));
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateNodeNumber, ensureNodeNumbering, nodeLabelWithNumber, nodeNumber,
} from '../../src/model/node-numbers.ts';
import { commitTableCommand, getTableRevision, restoreTableRevision, seedTableGraph, updateTableJoin } from '../../src/model/table-graph.ts';
import { revisionLabels } from '../../src/model/table-history.ts';
import { renameGraphNode } from '../../src/model/table-graph.ts';
import { createWorkspace } from '../../src/application/workspace.ts';
import { createSampleDraft, fixtureService, sampleRequest } from '../../src/services/fixture.ts';
import { compatibleProgramPorts, programDownstreamNodeIds } from '../../src/ui/graph-picking.ts';

let seq = 0;
const id = () => `numbering-${++seq}`;
const limits = { tableRows: 10000, columnBytes: 64 * 1024 * 1024 };

function workspaceHarness() {
  const workspace = createWorkspace({ makeId: id, runs: { invalidate() {} }, limits });
  workspace.replaceProject(createSampleDraft());
  return workspace;
}

test('legacy projects backfill mixed table and program nodes deterministically and idempotently', async () => {
  const seeded = seedTableGraph(createSampleDraft(), id);
  const legacy = JSON.parse(JSON.stringify({
    ...seeded,
    project: { ...seeded.project, nodeNumbering: undefined },
  }));
  const first = ensureNodeNumbering(legacy.project);
  const second = ensureNodeNumbering(legacy.project);
  assert.deepEqual(first.nodeNumbering, second.nodeNumbering);
  assert.equal(ensureNodeNumbering(first), first);
  const tableNodeIds = legacy.project.tableGraph.nodes.map(node => node.id);
  const programNodeIds = legacy.project.programs.flatMap(program => program.nodes.map(node => node.id));
  const ordered = [...tableNodeIds, ...programNodeIds];
  assert.deepEqual(ordered.map(nodeId => first.nodeNumbering.numbers[nodeId]), ordered.map((_, index) => index + 1));
  assert.equal(new Set(Object.values(first.nodeNumbering.numbers)).size, ordered.length);
  assert.equal(first.nodeNumbering.next, ordered.length + 1);
  assert.ok(Object.values(first.nodeNumbering.numbers).every(value => Number.isSafeInteger(value) && value > 0));
  // Backfill copies metadata only; the legacy table and graph references are unchanged.
  assert.equal(first.tables, legacy.project.tables);
  assert.equal(first.tableGraph, legacy.project.tableGraph);
  assert.equal(first.programs, legacy.project.programs);
  // Adding display metadata does not invalidate the unchanged synthetic fixture.
  const numberedDraft = { ...legacy, project: first };
  const request = sampleRequest(numberedDraft, 'numbered-fixture');
  const response = await fixtureService.run(request, numberedDraft, new AbortController().signal);
  assert.equal(response.status, 'completed');
});

test('committed table and program nodes share project-wide numbers and preserve them across metadata edits and reload', async () => {
  const workspace = workspaceHarness();
  const initial = workspace.snapshot().draft;
  const allIds = () => [
    ...(initial.project.tableGraph?.nodes.map(node => node.id) ?? []),
    ...initial.project.programs.flatMap(program => program.nodes.map(node => node.id)),
  ];
  const initialNumbers = allIds().map(nodeId => nodeNumber(initial.project, nodeId));
  assert.ok(initialNumbers.every(value => Number.isSafeInteger(value) && value > 0));
  assert.equal(new Set(initialNumbers).size, initialNumbers.length);
  const maxInitial = Math.max(...initialNumbers);

  const tableId = initial.project.tables[0].id;
  const root = getTableRevision(initial, tableId);
  const sourceNumber = nodeNumber(initial.project, root.nodeId);
  assert.equal(workspace.renameNode(root.nodeId, 'Renamed source node').kind, 'committed');
  assert.equal(nodeNumber(workspace.snapshot().draft.project, root.nodeId), sourceNumber);
  assert.equal(workspace.renameTable(tableId, 'Renamed table').kind, 'committed');
  assert.equal(nodeNumber(workspace.snapshot().draft.project, root.nodeId), sourceNumber);

  const filtered = workspace.applyTableCommand(tableId, { kind: 'filter', column: 'quota', operator: 'gt', value: 100 });
  assert.equal(filtered.kind, 'committed');
  const filterNumber = nodeNumber(workspace.snapshot().draft.project, filtered.revision.nodeId);
  assert.ok(filterNumber > maxInitial);
  const sibling = workspace.applyTableCommand(tableId, { kind: 'filter', column: 'quota', operator: 'lt', value: 700 }, { inputRevision: root.id });
  assert.equal(sibling.kind, 'committed');
  const siblingNumber = nodeNumber(workspace.snapshot().draft.project, sibling.revision.nodeId);
  assert.ok(siblingNumber > filterNumber);
  // Restoring an earlier head is a selection/head transition, not a new number.
  const restoredDraft = restoreTableRevision(workspace.snapshot().draft, tableId, root.id);
  assert.equal(nodeNumber(restoredDraft.project, filtered.revision.nodeId), filterNumber);
  assert.equal(nodeNumber(restoredDraft.project, root.nodeId), sourceNumber);

  // A pending/aborted operation creates no node number.
  assert.equal(workspace.applyTableCommand(tableId, { kind: 'filter', column: 'missing-column', operator: 'eq', value: 'x' }).kind, 'rejected');
  assert.equal(nodeNumber(workspace.snapshot().draft.project, 'missing-column'), undefined);

  // A new program node gets its own number; editing the same node id keeps it.
  const draft = workspace.snapshot().draft;
  const program = draft.project.programs[0];
  const template = program.nodes[0];
  const newNode = { ...template, id: 'numbering-copy-node', label: 'Copy quota source' };
  const saved = workspace.saveProgram(newNode, program, []);
  assert.equal(saved.kind, 'committed');
  const copyNumber = nodeNumber(workspace.snapshot().draft.project, newNode.id);
  assert.ok(copyNumber > siblingNumber);
  const updated = workspace.saveProgram({ ...newNode, label: 'Copy quota source renamed' },
    workspace.snapshot().draft.project.programs[0], []);
  assert.equal(updated.kind, 'committed');
  assert.equal(nodeNumber(workspace.snapshot().draft.project, newNode.id), copyNumber);

  // Reload (JSON round trip) preserves assignments and the allocator. A retired ID's number is not reused.
  const reloaded = JSON.parse(JSON.stringify(workspace.snapshot().draft));
  const nextNumber = reloaded.project.nodeNumbering.next;
  const afterReload = ensureNodeNumbering(reloaded.project);
  assert.deepEqual(afterReload.nodeNumbering, reloaded.project.nodeNumbering);
  const retired = {
    ...reloaded.project,
    tableGraph: {
      ...reloaded.project.tableGraph,
      nodes: reloaded.project.tableGraph.nodes.filter(node => node.id !== filtered.revision.nodeId),
      revisions: reloaded.project.tableGraph.revisions.filter(revision => revision.nodeId !== filtered.revision.nodeId),
      heads: { ...reloaded.project.tableGraph.heads },
    },
  };
  const afterRetire = allocateNodeNumber(retired, 'brand-new-node');
  assert.equal(afterRetire.nodeNumbering.numbers['brand-new-node'], nextNumber);
  assert.equal(afterRetire.nodeNumbering.numbers[filtered.revision.nodeId], filterNumber);
  assert.ok(afterRetire.nodeNumbering.next > nextNumber);
});

test('in-place join updates and display metadata edits preserve numbers and shared table buffers', () => {
  const sample = createSampleDraft();
  const left = sample.project.tables[0];
  const right = {
    id: 'notes', label: 'Notes',
    columns: [{ id: 'match', label: 'Match', type: 'text' }, { id: 'note', label: 'Note', type: 'text' }],
    rows: [{ key: 'note-1', cells: { match: '001', note: 'original' } }],
  };
  const seeded = seedTableGraph({ ...sample, project: { ...sample.project, tables: [left, right], programs: [] } }, id);
  const leftRev = getTableRevision(seeded, left.id);
  const rightRev = getTableRevision(seeded, right.id);
  const command = { kind: 'join', rules: [{ left: 'source-id', right: 'match' }], columns: ['note'] };
  const joined = commitTableCommand(seeded, left.id, leftRev.id, command, id, { inputB: rightRev.id });
  const joinRev = getTableRevision(joined, left.id);
  const joinNumber = nodeNumber(joined.project, joinRev.nodeId);
  const editedRight = commitTableCommand(joined, right.id, rightRev.id, { kind: 'range', row: 0, column: 1, values: [['changed']] }, id);
  const nextRight = getTableRevision(editedRight, right.id);
  const updated = updateTableJoin(editedRight, joinRev.nodeId, leftRev.id, nextRight.id, command);
  assert.equal(nodeNumber(updated.project, joinRev.nodeId), joinNumber);
  assert.equal(updated.project.tableGraph.nodes.length, editedRight.project.tableGraph.nodes.length);

  const before = updated.project;
  const rows = before.tables[0].rows;
  const columns = before.tables[0].columns;
  const revisions = before.tableGraph.revisions;
  const renamed = renameGraphNode(updated, joinRev.nodeId, 'Renamed join');
  assert.equal(nodeNumber(renamed.project, joinRev.nodeId), joinNumber);
  assert.equal(renamed.project.tables[0].rows, rows);
  assert.equal(renamed.project.tables[0].columns, columns);
  assert.equal(renamed.project.tableGraph.revisions, revisions);
  assert.equal(ensureNodeNumbering(renamed.project), renamed.project);
});

test('revision and program input labels include numbers and disambiguate label collisions', () => {
  const seeded = seedTableGraph(createSampleDraft(), id);
  const tableId = seeded.project.tables[0].id;
  const root = getTableRevision(seeded, tableId);
  const first = commitTableCommand(seeded, tableId, root.id, { kind: 'filter', column: 'quota', operator: 'gt', value: 100 }, id, { label: 'Filtered roster' });
  const second = commitTableCommand(first, tableId, root.id, { kind: 'filter', column: 'quota', operator: 'lt', value: 700 }, id, { label: 'Filtered roster' });
  const numbering = second.project.nodeNumbering;
  const labels = revisionLabels(second.project.tableGraph, numbering);
  const filteredRevisions = second.project.tableGraph.revisions.filter(revision => revision.nodeId !== root.nodeId);
  assert.equal(filteredRevisions.length, 2);
  const [a, b] = filteredRevisions;
  assert.notEqual(numbering.numbers[a.nodeId], numbering.numbers[b.nodeId]);
  assert.match(labels.get(a.id), new RegExp(`^#${numbering.numbers[a.nodeId]} · Sample sources · Filtered roster · Revision`));
  assert.match(labels.get(b.id), new RegExp(`^#${numbering.numbers[b.nodeId]} · Sample sources · Filtered roster · Revision`));
  assert.equal(nodeLabelWithNumber(second.project, a.nodeId, 'Filtered roster'), `#${numbering.numbers[a.nodeId]} · Filtered roster`);
  // Old saved IDs remain the only references; numbering never changes them.
  assert.ok(second.project.tableGraph.revisions.some(revision => revision.id === root.id));
  assert.ok(second.project.programs.every(program => program.nodes.every(node => numbering.numbers[node.id] > 0)));
});

test('program graph picking filters by type, port, self and downstream cycles, including multiple outputs', () => {
  const port = (id, type, direction = 'output', label = id) => ({ id, label, type, direction });
  const input = port('in', 'ratio', 'input', 'Input');
  const a = { id: 'a', label: 'A', operation: 'constant', ports: [port('a-out', 'ratio')], references: [] };
  const b = { id: 'b', label: 'B', operation: 'constant', ports: [port('b-money', 'money'), port('b-ratio', 'ratio')], references: [] };
  const c = { id: 'c', label: 'C', operation: 'constant', ports: [port('c-ratio', 'ratio')], references: [] };
  const nodes = [a, b, c];
  const edges = [
    { id: 'e1', from: { node: 'a', port: 'a-out' }, to: { node: 'c', port: 'in' } },
    { id: 'e2', from: { node: 'c', port: 'c-ratio' }, to: { node: 'b', port: 'in' } },
  ];
  const downstream = programDownstreamNodeIds(nodes, edges, 'a');
  assert.deepEqual([...downstream].sort(), ['b', 'c']);
  assert.equal(programDownstreamNodeIds(nodes, edges, 'missing').size, 0);
  const otherNodes = new Set(['b', 'c']);
  assert.deepEqual(compatibleProgramPorts(a, input, otherNodes), []);
  // Multiple compatible outputs on one node are all returned for the port choice.
  assert.deepEqual(compatibleProgramPorts(b, input, otherNodes).map(item => item.id), ['b-money', 'b-ratio']);
  assert.deepEqual(compatibleProgramPorts(b, port('table', 'table', 'input'), otherNodes), []);
});

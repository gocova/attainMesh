import test from 'node:test';
import assert from 'node:assert/strict';
import { createSampleDraft, quickGeneratorNode } from '../../src/services/fixture.ts';
import { createWorkspace } from '../../src/application/workspace.ts';
import { openCellBatch, stageCellEdits } from '../../src/application/cell-batch.ts';
import { createSimulationRun } from '../../src/application/simulation-run.ts';
import { getTableRevision } from '../../src/model/table-history.ts';

let seq = 0;
const id = () => `workspace-2b-${++seq}`;
const limits = { tableRows: 10000, columnBytes: 64 * 1024 * 1024 };
const edit = (rowId, columnId, value) => ({ rowId, columnId, value });

function harness(sample = createSampleDraft()) {
  const invalidations = [];
  const workspace = createWorkspace({
    makeId: id,
    runs: { invalidate: retain => { invalidations.push(retain ?? null); } },
    limits,
  });
  workspace.replaceProject(sample);
  invalidations.length = 0;
  const tableId = () => workspace.snapshot().draft.project.tables[0].id;
  const base = () => getTableRevision(workspace.snapshot().draft, tableId());
  return { workspace, invalidations, sample, tableId, base };
}

test('the first table creates a project, and the sample replaces the project and resets selection', () => {
  const invalidations = [];
  const workspace = createWorkspace({ makeId: id, runs: { invalidate: () => invalidations.push('all') }, limits });
  assert.equal(workspace.snapshot().draft, undefined);
  const roster = { id: 'roster', label: 'Roster', columns: [{ id: 'name', label: 'Name', type: 'text' }], rows: [] };
  assert.deepEqual(workspace.attachTable(roster), { kind: 'committed' });
  const draft = workspace.snapshot().draft;
  assert.equal(draft.project.tables.length, 1);
  assert.equal(workspace.snapshot().selection.activeTable, 'roster');
  assert.equal(draft.project.tableGraph.nodes[0].operation, 'source');
  assert.equal(invalidations.length, 1);
  assert.equal(workspace.attachTable({ ...roster, id: 'other' }).kind, 'rejected');
  assert.equal(workspace.snapshot().draft, draft);
  assert.equal(invalidations.length, 1);
  assert.equal(workspace.attachTable({ ...roster, id: 'other', label: 'Other' }).kind, 'committed');
  assert.equal(workspace.snapshot().selection.activeTable, 'other');
  // A duplicate label never publishes; the CSV import path reports the same rejection.
  assert.equal(workspace.createTable('Roster').kind, 'rejected');

  // Browse history, then replace the whole project: the logical selection resets.
  const rosterHead = getTableRevision(workspace.snapshot().draft, 'roster');
  workspace.applyTableCommand('roster', { kind: 'add-column', id: 'extra', label: 'Extra', type: 'text' });
  workspace.selectRevision('roster', rosterHead.id);
  const sample = createSampleDraft();
  const sampleTable = sample.project.tables[0].id;
  assert.equal(workspace.replaceProject(sample).kind, 'committed');
  assert.deepEqual(workspace.snapshot().selection, { activeTable: sampleTable, revisions: {}, tips: {} });
  const replaced = workspace.snapshot().draft;
  assert.equal(replaced.project.id, sample.project.id);
  assert.equal(workspace.replaceProject(createSampleDraft()).kind, 'committed');
  assert.notEqual(workspace.snapshot().draft, replaced);
  assert.equal(workspace.replaceProject(workspace.snapshot().draft).kind, 'unchanged');
});

test('browsing history updates the logical selection without invalidating live work', () => {
  const { workspace, invalidations, tableId, base } = harness();
  const root = base();
  const first = workspace.applyTableCommand(tableId(), { kind: 'add-column', id: 'notes', label: 'Notes', type: 'text' });
  assert.equal(first.kind, 'committed');
  invalidations.length = 0;
  const before = workspace.snapshot().draft;
  assert.deepEqual(workspace.selectRevision(tableId(), root.id), { kind: 'selected', hasCommand: false });
  assert.equal(workspace.snapshot().selection.revisions[tableId()], root.id);
  assert.equal(workspace.snapshot().selection.activeTable, tableId());
  assert.equal(workspace.snapshot().draft, before);
  assert.equal(invalidations.length, 0);
  assert.equal(workspace.selectRevision(tableId(), first.revision.id).hasCommand, true);
  assert.equal(invalidations.length, 0);
  // A branch from the root becomes the browsed tip; switching between siblings moves the tip.
  const branch = workspace.applyTableCommand(tableId(), { kind: 'add-column', id: 'branch', label: 'Branch', type: 'text' }, { inputRevision: root.id });
  assert.equal(branch.kind, 'committed');
  invalidations.length = 0;
  assert.equal(workspace.selectRevision(tableId(), root.id).kind, 'selected');
  assert.equal(workspace.snapshot().selection.tips[tableId()], branch.revision.id);
  assert.equal(workspace.selectRevision(tableId(), first.revision.id).kind, 'selected');
  assert.equal(workspace.snapshot().selection.tips[tableId()], first.revision.id);
  assert.equal(workspace.selectRevision(tableId(), branch.revision.id).kind, 'selected');
  assert.equal(workspace.snapshot().selection.tips[tableId()], branch.revision.id);
  assert.equal(invalidations.length, 0);
  assert.equal(workspace.selectRevision(tableId(), 'missing').kind, 'rejected');
});

test('stepping across a deletion moves the committed head once each way', () => {
  const { workspace, invalidations, tableId, base } = harness();
  const root = base();
  const removed = workspace.applyTableCommand(tableId(), { kind: 'remove-row', rowId: root.rowSet.keys[0] });
  assert.equal(removed.kind, 'committed');
  const head = removed.revision;
  assert.equal(workspace.snapshot().selection.revisions[tableId()], head.id);
  invalidations.length = 0;
  const undo = workspace.selectRevision(tableId(), root.id);
  assert.equal(undo.kind, 'committed');
  assert.equal(workspace.snapshot().draft.project.tableGraph.heads[tableId()], root.id);
  assert.equal(workspace.snapshot().selection.revisions[tableId()], root.id);
  assert.equal(invalidations.length, 1);
  const redo = workspace.selectRevision(tableId(), head.id);
  assert.equal(redo.kind, 'committed');
  assert.equal(workspace.snapshot().draft.project.tableGraph.heads[tableId()], head.id);
  assert.equal(invalidations.length, 2);
  // Browsing without crossing a deletion never moves the head.
  const other = workspace.applyTableCommand(tableId(), { kind: 'add-column', id: 'extra', label: 'Extra', type: 'text' }, { inputRevision: root.id });
  assert.equal(other.kind, 'committed');
  invalidations.length = 0;
  assert.equal(workspace.selectRevision(tableId(), root.id).kind, 'selected');
  assert.equal(workspace.snapshot().draft.project.tableGraph.heads[tableId()], other.revision.id);
  assert.equal(invalidations.length, 0);
});

test('editing a historical revision creates a sibling branch and keeps the older child', () => {
  const { workspace, tableId, base } = harness();
  const root = base();
  const first = workspace.applyTableCommand(tableId(), { kind: 'add-column', id: 'a', label: 'A', type: 'text' });
  const second = workspace.applyTableCommand(tableId(), { kind: 'add-column', id: 'b', label: 'B', type: 'text' }, { inputRevision: first.revision.id });
  assert.equal(second.revision.parent, first.revision.id);
  const branch = workspace.applyTableCommand(tableId(), { kind: 'add-column', id: 'c', label: 'C', type: 'text' }, { inputRevision: first.revision.id });
  assert.equal(branch.kind, 'committed');
  assert.equal(branch.revision.parent, first.revision.id);
  assert.notEqual(branch.revision.id, second.revision.id);
  assert.ok(getTableRevision(workspace.snapshot().draft, tableId(), second.revision.id));
  assert.ok(getTableRevision(workspace.snapshot().draft, tableId(), root.id));
});

function joinHarness() {
  const sample = createSampleDraft();
  const left = sample.project.tables[0];
  const right = {
    id: 'notes', label: 'Notes',
    columns: [{ id: 'match', label: 'Match', type: 'text' }, { id: 'note', label: 'Note', type: 'text' }],
    rows: [{ key: 'note-1', cells: { match: '001', note: 'original' } }],
  };
  const workspaceHarness = harness({ ...sample, project: { ...sample.project, tables: [left, right], programs: [] } });
  const { workspace } = workspaceHarness;
  const command = { kind: 'join', rules: [{ left: 'source-id', right: 'match' }], columns: ['note'] };
  const joined = workspace.applyTableCommand(left.id, command, { inputB: getTableRevision(workspace.snapshot().draft, right.id).id });
  assert.equal(joined.kind, 'committed');
  const inputA = joined.revision.parent;
  const joinNodeId = joined.revision.nodeId;
  const basis = (current = workspace.snapshot().draft, inputB = current.project.tableGraph.heads[right.id]) => ({
    node: current.project.tableGraph.nodes.find(node => node.id === joinNodeId),
    left: current.project.tableGraph.revisions.find(item => item.id === inputA),
    right: current.project.tableGraph.revisions.find(item => item.id === inputB),
  });
  return { ...workspaceHarness, left, right, command, joined, inputA, basis };
}

test('an in-place join refresh publishes under stable IDs and invalidates once', () => {
  const { workspace, invalidations, left, right, command, joined, inputA, basis } = joinHarness();
  const downstream = workspace.applyTableCommand(left.id, { kind: 'filter', column: 'note', operator: 'eq', value: 'original' }, { inputRevision: joined.revision.id });
  assert.equal(downstream.kind, 'committed');
  invalidations.length = 0;
  const editedRight = workspace.applyTableCommand(right.id, { kind: 'range', row: 0, column: 1, values: [['refreshed']] });
  assert.equal(editedRight.kind, 'committed');
  assert.equal(invalidations.length, 1);
  const outcome = workspace.saveJoin({ nodeId: joined.revision.nodeId, inputA, inputB: editedRight.revision.id, command, basis: basis() });
  assert.equal(outcome.kind, 'committed');
  assert.equal(invalidations.length, 2);
  const refreshed = getTableRevision(workspace.snapshot().draft, left.id, joined.revision.id);
  assert.equal(refreshed.nodeId, joined.revision.nodeId);
  assert.equal(refreshed.table.rows[0].cells.note, 'refreshed');
  const child = getTableRevision(workspace.snapshot().draft, left.id, downstream.revision.id);
  assert.equal(child.id, downstream.revision.id);
  assert.equal(child.nodeId, downstream.revision.nodeId);
  assert.equal(child.table.rows.length, 0); // the filter kept the previous match value
  // An unchanged save is a no-op that keeps live work.
  assert.equal(workspace.saveJoin({ nodeId: joined.revision.nodeId, inputA, inputB: editedRight.revision.id, command, basis: basis() }).kind, 'unchanged');
  assert.equal(invalidations.length, 2);
});

test('a stale inspector cannot overwrite newer work', () => {
  const { workspace, invalidations, left, right, command, joined, inputA, basis } = joinHarness();
  // The transform editor observed the join output; an in-place refresh replaced that materialization.
  const observed = getTableRevision(workspace.snapshot().draft, left.id, joined.revision.id);
  const editedRight = workspace.applyTableCommand(right.id, { kind: 'range', row: 0, column: 1, values: [['refreshed']] });
  assert.equal(editedRight.kind, 'committed');
  assert.equal(workspace.saveJoin({ nodeId: joined.revision.nodeId, inputA, inputB: editedRight.revision.id, command, basis: basis() }).kind, 'committed');
  const before = workspace.snapshot().draft;
  invalidations.length = 0;
  const stale = workspace.applyTableCommand(left.id, { kind: 'filter', column: 'note', operator: 'eq', value: 'refreshed' }, { inputRevision: observed.id, observed });
  assert.equal(stale.kind, 'rejected');
  assert.match(stale.message, /changed/);
  assert.equal(workspace.snapshot().draft, before);
  assert.equal(invalidations.length, 0);
  // The join editor's own basis is rejected once the node or an input was replaced.
  const oldBasis = basis(before);
  const again = workspace.applyTableCommand(right.id, { kind: 'range', row: 0, column: 1, values: [['newer']] });
  const secondSave = workspace.saveJoin({ nodeId: joined.revision.nodeId, inputA, inputB: again.revision.id, command, basis: { node: oldBasis.node, left: oldBasis.left, right: again.revision } });
  assert.equal(secondSave.kind, 'committed');
  const staleNode = workspace.saveJoin({ nodeId: joined.revision.nodeId, inputA, inputB: again.revision.id, command, basis: oldBasis });
  assert.equal(staleNode.kind, 'rejected');
  assert.match(staleNode.message, /join changed/);
  const current = workspace.snapshot().draft;
  const currentNode = current.project.tableGraph.nodes.find(node => node.id === joined.revision.nodeId);
  const staleInput = workspace.saveJoin({ nodeId: joined.revision.nodeId, inputA, inputB: again.revision.id, command, basis: { node: currentNode, left: oldBasis.left, right: oldBasis.right } });
  assert.equal(staleInput.kind, 'rejected');
  assert.match(staleInput.message, /join inputs changed/);
  assert.equal(invalidations.length, 2); // the second right edit and the successful save invalidated
  invalidations.length = 0;
  // A replace whose selected revision moved is rejected as well.
  const moved = workspace.applyTableCommand(left.id, { kind: 'add-column', id: 'extra', label: 'Extra', type: 'text' }, { inputRevision: observed.id, observed: getTableRevision(workspace.snapshot().draft, left.id, observed.id) });
  assert.equal(moved.kind, 'committed');
  const replace = workspace.applyTableCommand(left.id, { kind: 'filter', column: 'note', operator: 'eq', value: 'x' }, { replacing: observed.id, observed });
  assert.equal(replace.kind, 'rejected');
  assert.match(replace.message, /changed/);
  assert.equal(invalidations.length, 1); // only the sibling add-column invalidated
});

test('a rejected program save leaves the draft and live work untouched', () => {
  const { workspace, invalidations, tableId, base } = harness();
  const draft = workspace.snapshot().draft;
  const program = draft.project.programs[0];
  const node = program.nodes[0];
  const broken = { ...node, execution: undefined };
  const rejected = workspace.saveProgram(broken, program, []);
  assert.equal(rejected.kind, 'rejected');
  assert.match(rejected.message, /executable binding/);
  assert.equal(workspace.snapshot().draft, draft);
  assert.equal(invalidations.length, 0);
  // Another save replaced the program the editor observed.
  const moved = { ...program, nodes: [] };
  const stale = workspace.saveProgram(node, moved, []);
  assert.equal(stale.kind, 'rejected');
  assert.match(stale.message, /program changed/);
  assert.equal(workspace.snapshot().draft, draft);
  assert.equal(invalidations.length, 0);
  // A valid change commits once. Reapplying the exact node and edges leaves it alone.
  const updated = { ...node, label: 'Updated operator' };
  const saved = workspace.saveProgram(updated, program, []);
  assert.equal(saved.kind, 'committed');
  assert.equal(workspace.snapshot().draft.revision, draft.revision + 1);
  assert.equal(invalidations.length, 1);
  const publishedProgram = workspace.snapshot().draft.project.programs[0];
  assert.equal(workspace.saveProgram(updated, publishedProgram, []).kind, 'unchanged');
  assert.equal(workspace.saveProgram(node, program, []).kind, 'rejected');
  assert.equal(invalidations.length, 1);
  const revision = base().id;
  assert.equal(workspace.entityUpstream(tableId(), revision, node.id), node.id);
  assert.equal(workspace.entityUpstream(tableId(), revision, 'missing-node'), undefined);
  assert.equal(workspace.entityUpstream(tableId(), revision, undefined), undefined);
});

test('variable changes retain a captured completed run and reject stale prepared edits', () => {
  const { workspace, invalidations, tableId } = harness();
  const prepared = workspace.prepareVariables([{ id: 'var-1', name: 'Share', type: 'number', raw: '0.5' }], []);
  assert.ok(prepared);
  assert.deepEqual(prepared.impacts, []);
  assert.equal(workspace.commitVariables(prepared).kind, 'committed');
  assert.deepEqual(invalidations, ['captured-completed']);
  // A bound generator parameter reports the impact of a type change.
  assert.equal(workspace.saveGenerator({
    kind: 'variable-bindings', node: quickGeneratorNode,
    bindings: [{ path: [], field: 'center', variable: 'var-1', type: 'number' }],
  }).kind, 'committed');
  invalidations.length = 0;
  const impacted = workspace.prepareVariables([{ id: 'var-1', name: 'Share', type: 'text', raw: 'half' }], []);
  assert.ok(impacted);
  assert.equal(impacted.impacts.length, 1);
  assert.match(impacted.impacts[0], /Attainment generator · center: Share will be incompatible\./);
  // A prepared edit is rejected when the draft moved after it was prepared.
  assert.equal(workspace.applyTableCommand(tableId(), { kind: 'add-column', id: 'extra', label: 'Extra', type: 'text' }).kind, 'committed');
  invalidations.length = 0;
  const stale = workspace.commitVariables(impacted);
  assert.equal(stale.kind, 'rejected');
  assert.match(stale.message, /settings changed/);
  assert.equal(invalidations.length, 0);
  // An unchanged edit prepares nothing, and a removal commits with the retain flag.
  assert.equal(workspace.prepareVariables([{ id: 'var-1', name: 'Share', type: 'number', raw: '0.5' }], []), undefined);
  const removed = workspace.prepareVariables([], ['var-1']);
  assert.ok(removed);
  assert.equal(removed.impacts.length, 1);
  assert.match(removed.impacts[0], /unresolved/);
  assert.equal(workspace.commitVariables(removed).kind, 'committed');
  assert.deepEqual(invalidations, ['captured-completed']);
});

test('renames and generator saves invalidate once and reject invalid input', () => {
  const { workspace, invalidations, tableId } = harness();
  const draft = workspace.snapshot().draft;
  const table = draft.project.tables[0];
  assert.equal(workspace.renameTable(table.id, 'Renamed roster').kind, 'committed');
  assert.equal(invalidations.length, 1);
  assert.equal(workspace.renameTable(table.id, 'Renamed roster').kind, 'unchanged');
  assert.equal(workspace.renameTable(table.id, '').kind, 'rejected');
  assert.equal(workspace.renameTable(table.id, '  ').kind, 'rejected');
  assert.equal(workspace.renameNode('sample-source', 'Quota column').kind, 'committed');
  assert.equal(workspace.renameNode('missing', 'x').kind, 'rejected');
  assert.equal(invalidations.length, 2);
  const asset = draft.project.generators[0];
  assert.equal(workspace.saveGenerator({ kind: 'save-generator', asset: { ...asset, label: 'Renamed generator' } }).kind, 'committed');
  assert.equal(workspace.saveGenerator({ kind: 'save-generator', asset: { ...asset, label: 'Renamed generator' } }).kind, 'unchanged');
  assert.equal(workspace.saveGenerator({ kind: 'save-generator', asset: { ...asset, label: '' } }).kind, 'rejected');
  assert.equal(invalidations.length, 3);
  assert.equal(workspace.snapshot().draft.project.tables[0].label, 'Renamed roster');
  assert.equal(workspace.snapshot().draft.project.programs[0].nodes[0].label, 'Quota column');
});

test('re-applying a selected command is a no-op at the write boundary', () => {
  const { workspace, invalidations, tableId, base } = harness();
  const root = base();
  const applied = workspace.applyTableCommand(tableId(), { kind: 'filter', column: 'quota', operator: 'gt', value: 100 });
  assert.equal(applied.kind, 'committed');
  invalidations.length = 0;
  assert.equal(workspace.applyTableCommand(tableId(), { kind: 'filter', column: 'quota', operator: 'gt', value: 100 }, { replacing: applied.revision.id }).kind, 'unchanged');
  assert.equal(invalidations.length, 0);
  const resized = workspace.applyTableCommand(tableId(), { kind: 'resize', rows: 1, columns: 2, id: 'rz' }, { inputRevision: root.id });
  assert.equal(resized.kind, 'committed');
  invalidations.length = 0;
  // The transform equality: the selected revision's own command against the same input.
  assert.equal(workspace.applyTableCommand(tableId(), { kind: 'resize', rows: 1, columns: 2, id: 'rz' }, { inputRevision: resized.revision.parent, editedOutput: resized.revision }).kind, 'unchanged');
  assert.equal(invalidations.length, 0);
  // A new operator with the same input and settings is still a new revision.
  const fresh = workspace.applyTableCommand(tableId(), { kind: 'resize', rows: 1, columns: 2, id: 'rz' }, {
    inputRevision: root.id, nodeId: 'new-resize',
  });
  assert.equal(fresh.kind, 'committed');
  assert.equal(fresh.revision.nodeId, 'new-resize');
  assert.equal(workspace.applyTableCommand(tableId(), { kind: 'resize', rows: 2, columns: 2, id: 'rz' }, {
    inputRevision: root.id, editedOutput: resized.revision,
  }).kind, 'rejected');
  invalidations.length = 0;
  // An identical deliberate branch still commits.
  const branch = workspace.applyTableCommand(tableId(), { kind: 'resize', rows: 1, columns: 2, id: 'rz' }, { inputRevision: resized.revision.parent, branch: true });
  assert.equal(branch.kind, 'committed');
  assert.equal(invalidations.length, 1);
});

test('a committed cell batch reveals its revision and invalidates exactly once', () => {
  const { workspace, invalidations, tableId, base } = harness();
  const root = base();
  const row = root.rowSet.keys[0];
  const batch = stageCellEdits(openCellBatch(workspace.snapshot().draft, tableId(), root.id), [edit(row, 'quota', '125')]);
  const outcome = workspace.applyCellBatch(batch);
  assert.equal(outcome.kind, 'committed');
  assert.equal(workspace.snapshot().selection.revisions[tableId()], outcome.output.id);
  assert.equal(workspace.snapshot().selection.tips[tableId()], outcome.output.id);
  assert.equal(workspace.snapshot().selection.activeTable, tableId());
  assert.equal(invalidations.length, 1);
  assert.equal(outcome.draft, workspace.snapshot().draft);
  invalidations.length = 0;
  // Reopening and applying the same batch is a no-op.
  const reopened = openCellBatch(workspace.snapshot().draft, tableId(), outcome.output.id, true);
  assert.equal(workspace.applyCellBatch(reopened).kind, 'unchanged');
  assert.equal(invalidations.length, 0);
  // A rejected batch keeps the draft and live work.
  const invalid = stageCellEdits(openCellBatch(workspace.snapshot().draft, tableId(), outcome.output.id), [edit(row, 'quota', 'bad')]);
  const rejected = workspace.applyCellBatch(invalid);
  assert.equal(rejected.kind, 'rejected');
  assert.match(rejected.diagnostics[0].message, /finite money/);
  assert.equal(workspace.snapshot().draft, outcome.draft);
  assert.equal(invalidations.length, 0);
});

test('late run replies cannot publish after commits, variable edits, or replacement', async () => {
  const sample = createSampleDraft();
  let run;
  const workspace = createWorkspace({
    makeId: id,
    runs: { invalidate: () => run?.invalidate() },
    limits,
  });
  workspace.replaceProject(sample);
  const tableId = sample.project.tables[0].id;
  const root = getTableRevision(workspace.snapshot().draft, tableId);
  let release, signal, complete = 0;
  run = createSimulationRun((_request, currentSignal) => {
    signal = currentSignal;
    return new Promise(resolve => { release = resolve; });
  }, () => workspace.snapshot().draft);
  const observer = { progress() {}, complete() { complete++; }, failed() {}, settled() {} };
  const manifest = { jobId: 'job', projectId: sample.project.id, projectRevision: workspace.snapshot().draft.revision };
  const first = run.start(manifest, observer);
  const batch = stageCellEdits(openCellBatch(workspace.snapshot().draft, tableId, root.id), [edit(root.rowSet.keys[0], 'quota', '12')]);
  assert.equal(workspace.applyCellBatch(batch).kind, 'committed');
  assert.equal(signal.aborted, true);
  release({}); await first;
  assert.equal(complete, 0);
  // Retaining a completed capture still cancels in-flight work.
  const variableRun = run.start({ ...manifest, projectRevision: workspace.snapshot().draft.revision }, observer);
  const change = workspace.prepareVariables([{ id: 'rate', name: 'Rate', type: 'number', raw: '0.5' }], []);
  assert.equal(workspace.commitVariables(change).kind, 'committed');
  assert.equal(signal.aborted, true);
  release({}); await variableRun;
  assert.equal(complete, 0);
  // A replacement also blocks a late reply.
  const second = run.start({ ...manifest, projectRevision: workspace.snapshot().draft.revision }, observer);
  assert.equal(signal.aborted, false);
  assert.equal(workspace.replaceProject(createSampleDraft()).kind, 'committed');
  assert.equal(signal.aborted, true);
  release({}); await second;
  assert.equal(complete, 0);
});

test('selection-only transitions and navigation never invalidate live work', () => {
  const { workspace, invalidations, tableId, base } = harness();
  workspace.selectTable(undefined);
  assert.equal(workspace.snapshot().selection.activeTable, undefined);
  workspace.selectTable(tableId());
  assert.equal(workspace.snapshot().selection.activeTable, tableId());
  assert.equal(invalidations.length, 0);
  assert.equal(workspace.selectRevision(tableId(), base().id).kind, 'selected');
  assert.equal(invalidations.length, 0);
  // Restoring the current head is a selection-only no-op.
  assert.equal(workspace.selectRevision(tableId(), workspace.snapshot().draft.project.tableGraph.heads[tableId()]).kind, 'selected');
  assert.equal(invalidations.length, 0);
});

test('starting a cell batch on historical data preserves the current head and path tip', () => {
  const { workspace, invalidations, tableId, base } = harness();
  const root = base();
  const removed = workspace.applyTableCommand(tableId(), { kind: 'remove-row', rowId: root.rowSet.keys[0] });
  assert.equal(removed.kind, 'committed');
  invalidations.length = 0;
  assert.equal(workspace.selectRevision(tableId(), root.id, 'edit').kind, 'selected');
  assert.equal(workspace.snapshot().draft.project.tableGraph.heads[tableId()], removed.revision.id);
  assert.equal(workspace.snapshot().selection.revisions[tableId()], root.id);
  assert.equal(workspace.snapshot().selection.tips[tableId()], removed.revision.id);
  assert.equal(invalidations.length, 0);
});

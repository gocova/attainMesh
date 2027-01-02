import type { Cell, Column, ColumnId, Draft, InputTable, NodeId, ProjectVariable, Revision, RowKey, TableId, VariableId } from './project.ts';
import {
  applyIndexedCellEdits, applyTableCommand, calculationWarnings, CellEditError, cloneTableCommand,
  columnFormulaPayload, decodeCalculateColumnPayload, preserveTableWarnings, sameCalculateColumnCommand, sameCellEdits, isInternalColumn,
  sameColumn, type CalculateColumnCommand, type JoinCommand, type TableCommand,
} from './table.ts';
import { formulaDependencies, prepareFormula } from '../core/formula.ts';
import { canStoreSparseRows, registerRowLayout } from './sparse-rows.ts';
import { joinTables, copyJoinCommand, sameJoinCommand } from './table-join.ts';
import { concatTables } from './table-concat.ts';
import type { RuntimeNodeInput } from '../core/unified.ts';
import { addRevisionInput, executeAuthoring, lowerTableCommand } from '../compiler/table-compiler.ts';
import { getTableRevision, isSourceEditLineage, type TableGraph, type TableNode, type TableRevision } from './table-history.ts';
import { allocateNodeNumber, ensureNodeNumbering } from './node-numbers.ts';
export { getTableRevision, isSourceEditLineage, revisionLabels, tableChildren } from './table-history.ts';
export type { RowSet, ColumnVersion, TableRevision, TableNode, TableGraph } from './table-history.ts';
export { compileTableLineage, captureProjectExecution, compileProjectExecution, planProjectExecution, tableExecutionSources } from '../compiler/table-compiler.ts';

const equalArray = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
const calculationWarningCodes = new Set(['division-by-zero', 'numeric-domain', 'non-finite']);
const isCalculationWarning = (diagnostic: Draft['diagnostics'][number]) => calculationWarningCodes.has(diagnostic.code);
function snapshot(table: InputTable, id: string, nodeId: NodeId, parent?: TableRevision): TableRevision {
  const keys = table.rows.map(row => row.key);
  const rowSet = parent && table.grain === parent.table.grain && equalArray(parent.rowSet.keys, keys) ? parent.rowSet : { keys };
  const columns = table.columns.map(column => {
    const values = table.rows.map(row => row.cells[column.id]);
    const previous = parent?.columns.find(entry => entry.column.id === column.id);
    return previous && rowSet === parent?.rowSet && sameColumn(previous.column, column) && equalArray(previous.values, values)
      ? previous : { id: `${id}:${column.id}`, column, values };
  });
  registerRowLayout(table, rowSet.keys, columns.find(entry => entry.column.id === table.keyColumn)?.values);
  return { id, tableId: table.id, nodeId, parent: parent?.id, rowSet, columns, table };
}

function snapshotCellEdits(table: InputTable, id: string, nodeId: NodeId, parent: TableRevision,
  changedColumns: ReadonlySet<ColumnId>): TableRevision {
  const columns = parent.columns.map(previous => {
    const column = previous.column;
    if (!changedColumns.has(column.id)) return previous;
    let view: WeakRef<readonly (Cell | undefined)[]> | undefined;
    return {
      id: `${id}:${column.id}`, column,
      get values() {
        let values = view?.deref();
        if (!values) {
          values = table.rows.map(row => row.cells[column.id]);
          view = new WeakRef(values);
        }
        return values;
      },
    };
  });
  return { id, tableId: table.id, nodeId, parent: parent.id, rowSet: parent.rowSet, columns, table };
}

function restoreKeyVisibility(graph: TableGraph): TableGraph {
  if (graph.keyVisibilityVersion) return graph;
  const originals = new Map(graph.revisions.map(revision => [revision.id, revision]));
  const nodes = new Map(graph.nodes.map(node => [node.output, node]));
  const restored = new Map<string, TableRevision>();
  const visiting = new Set<string>();
  function visit(id: string): TableRevision | undefined {
    const original = originals.get(id);
    if (!original || visiting.has(id)) return;
    const saved = restored.get(id);
    if (saved) return saved;
    visiting.add(id);
    const node = nodes.get(id), command = node?.command;
    const left = node?.input ? visit(node.input) : undefined;
    const right = node?.inputB ? visit(node.inputB) : undefined;
    let revision = original;
    if (left && command && (
      command.kind === 'group-by' || command.kind === 'resize' ||
      (command.kind === 'join' && [left, right].some(input => input?.table.columns.some(column => isInternalColumn(input.table, column)))) ||
      left !== originals.get(left.id) || (right && right !== originals.get(right.id))
    )) {
      const replay = command.kind === 'join' ? right && joinTables(left.table, right.table, command).table
        : command.kind === 'concat' ? right && concatTables(left.table, right.table, command).table
        : applyTableCommand(left.table, command);
      if (replay) {
        const internal = new Set(replay.columns.filter(column => column.internal).map(column => column.id));
        const generated = new Map(replay.rows.filter(row => row.generatedCells?.length).map(row => [row.key, row]));
        const columns = original.table.columns.map(column => internal.has(column.id) && !column.internal
          ? { ...column, internal: true as const } : column);
        const rows = original.table.rows.map(row => {
          const replayed = generated.get(row.key);
          const generatedCells = replayed?.generatedCells?.filter(id => Object.is(row.cells[id], replayed.cells[id]));
          return generatedCells?.length && !equalArray(generatedCells, row.generatedCells ?? []) ? { ...row, generatedCells } : row;
        });
        if (!equalArray(columns, original.table.columns) || !equalArray(rows, original.table.rows)) {
          const byId = new Map(columns.map(column => [column.id, column]));
          revision = { ...original, table: { ...original.table, columns, rows }, columns: original.columns.map(version => {
            const column = byId.get(version.column.id) ?? version.column;
            return sameColumn(column, version.column) ? version : { ...version, column };
          }) };
        }
      }
    }
    visiting.delete(id);
    restored.set(id, revision);
    return revision;
  }
  return { ...graph, keyVisibilityVersion: 1, revisions: graph.revisions.map(revision => visit(revision.id) ?? revision) };
}

export function validateTableName(tables: readonly InputTable[], name: string, except?: TableId): string {
  const label = name.trim();
  if (!label) throw new Error('Enter a table name.');
  if (tables.some(table => table.id !== except && table.label.toLowerCase() === label.toLowerCase())) {
    throw new Error('A table already uses this name.');
  }
  return label;
}

export function renameTable(draft: Draft, id: TableId, name: string): Draft {
  const table = draft.project.tables.find(item => item.id === id);
  if (!table) throw new Error('The table is unavailable.');
  if (table.label === name.trim()) return draft;
  const label = validateTableName(draft.project.tables, name, id);
  const graph = draft.project.tableGraph;
  return { ...draft, revision: (draft.revision + 1) as Revision, project: {
    ...draft.project,
    tables: draft.project.tables.map(item => item.id === id ? { ...item, label } : item),
    tableGraph: graph && { ...graph, revisions: graph.revisions.map(revision =>
      revision.tableId === id ? { ...revision, table: { ...revision.table, label } } : revision) },
  } };
}

export function renameGraphNode(draft: Draft, id: NodeId, name: string): Draft {
  const label = name.trim();
  if (!label) throw new Error('Enter a node name.');
  const graph = draft.project.tableGraph;
  const node = graph?.nodes.find(item => item.id === id);
  if (node && graph) {
    if (node.label === label) return draft;
    return { ...draft, revision: (draft.revision + 1) as Revision, project: {
      ...draft.project, tableGraph: { ...graph, nodes: graph.nodes.map(item => item.id === id ? { ...item, label } : item) },
    } };
  }
  const program = draft.project.programs.find(item => item.nodes.some(item => item.id === id));
  const programNode = program?.nodes.find(item => item.id === id);
  if (!program || !programNode) throw new Error('The node is unavailable.');
  if (programNode.label === label) return draft;
  return { ...draft, revision: (draft.revision + 1) as Revision, project: {
    ...draft.project, programs: draft.project.programs.map(item => item === program
      ? { ...item, nodes: item.nodes.map(item => item.id === id ? { ...item, label } : item) } : item),
  } };
}

export function seedTableGraph(draft: Draft, makeId: () => string): Draft {
  const original = draft.project.tableGraph;
  let graph = original ? restoreKeyVisibility(original) : { nodes: [], revisions: [], heads: {}, keyVisibilityVersion: 1 as const };
  const addedNodeIds: NodeId[] = [];
  for (const table of draft.project.tables) {
    if (graph.heads[table.id]) continue;
    const revisionId = makeId(), nodeId = makeId() as NodeId;
    const revision = snapshot(table, revisionId, nodeId);
    graph = { ...graph, nodes: [...graph.nodes, { id: nodeId, tableId: table.id, output: revisionId, operation: 'source' }], revisions: [...graph.revisions, revision], heads: { ...graph.heads, [table.id]: revisionId } };
    addedNodeIds.push(nodeId);
  }
  let project = ensureNodeNumbering(draft.project);
  for (const nodeId of addedNodeIds) project = allocateNodeNumber(project, nodeId);
  if (graph === original && project === draft.project) return draft;
  const heads = new Map(graph.revisions.filter(revision => graph.heads[revision.tableId] === revision.id).map(revision => [revision.tableId, revision.table]));
  return { ...draft, project: { ...project, tableGraph: graph, tables: draft.project.tables.map(table => heads.get(table.id) ?? table) } };
}
export function commitTableCommand(draft: Draft, tableId: TableId, selectedId: string, command: TableCommand, makeId: () => string, options?: { nodeId?: NodeId; label?: string; inputB?: string; replaceFilter?: boolean; replaceCalculation?: boolean; replaceGroup?: boolean; replaceCells?: boolean }): Draft {
  const graph = draft.project.tableGraph;
  const selected = graph?.revisions.find(revision => revision.id === selectedId && revision.tableId === tableId);
  if (!graph || !selected) throw new Error('Selected table revision does not exist.');
  const previousNode = graph.nodes.find(node => node.id === selected.nodeId);
  const previous = previousNode?.command;
  let input = selected;
  if (options?.replaceFilter) {
    const parent = graph.revisions.find(revision => revision.id === selected.parent && revision.tableId === tableId);
    if (previous?.kind !== 'filter' || command.kind !== 'filter' || !parent) throw new Error('The selected filter input is unavailable.');
    input = parent;
  }
  if (options?.replaceCalculation) {
    const parent = graph.revisions.find(revision => revision.id === selected.parent && revision.tableId === tableId);
    if (previous?.kind !== 'calculate-column' || command.kind !== 'calculate-column' || !parent || command.id !== previous.id) throw new Error('The selected calculation input is unavailable.');
    input = parent;
    if (sameCalculateColumnCommand(previous as CalculateColumnCommand, command as CalculateColumnCommand)) return draft;
  }
  if (options?.replaceGroup) {
    const parent = graph.revisions.find(revision => revision.id === selected.parent && revision.tableId === tableId);
    if (previous?.kind !== 'group-by' || command.kind !== 'group-by' || !parent) throw new Error('The selected grouping input is unavailable.');
    input = parent;
    if (command.keyColumn === previous.keyColumn && command.keyLabel === previous.keyLabel && command.keys.length === previous.keys.length && command.keys.every((key, index) => key === previous.keys[index]) && command.aggregates.length === previous.aggregates.length && command.aggregates.every((item, index) => {
      const old = previous.aggregates[index];
      return item.id === old.id && item.label === old.label && item.operation === old.operation && item.column === old.column;
    })) return draft;
  }
  if (options?.replaceCells) {
    const parent = graph.revisions.find(revision => revision.id === selected.parent && revision.tableId === tableId);
    if (previous?.kind !== 'edit-cells' || command.kind !== 'edit-cells' || !parent) throw new Error('The selected batch input is unavailable.');
    input = parent;
    if (sameCellEdits(previous.edits, command.edits)) return draft;
  }
  const inputId = input.id;
  const right = command.kind === 'join' || command.kind === 'concat' ? graph.revisions.find(revision => revision.id === options?.inputB) : undefined;
  if ((command.kind === 'join' || command.kind === 'concat') && !right) throw new Error('Select a revision for Table B.');
  if ((command.kind === 'add-row' || command.kind === 'remove-row') && !isSourceEditLineage(graph, tableId, inputId)) throw new Error('Edit rows in the source lineage.');
  if (command.kind === 'filter' && previous?.kind === 'filter' && command.column === previous.column && command.operator === previous.operator && command.value === previous.value) return draft;
  const revisionId = makeId(), nodeId = options?.nodeId ?? makeId() as NodeId;
  if (graph.revisions.some(r => r.id === revisionId) || graph.nodes.some(n => n.id === nodeId) ||
      draft.project.programs.some(program => program.nodes.some(node => node.id === nodeId))) {
    throw new Error('Duplicate graph identity.');
  }
  // The selected immutable output is the input for authoring. Full lineage still compiles for replay.
  const stored: TableCommand = cloneTableCommand(command);
  const inputs = right && right.id !== input.id ? [input, right] : [input];
  const definition = lowerTableCommand(nodeId, stored.kind, right ? [input.nodeId, right.nodeId] : [input.nodeId], stored);
  let table: InputTable;
  let changedColumns: ReadonlySet<ColumnId> | undefined;
  if (stored.kind === 'edit-cells' && canStoreSparseRows(input.table, stored.edits.length)) {
    ({ table, changedColumns } = applyIndexedCellEdits(input.table, stored.edits));
  } else {
    const needsGeneration = stored.kind === 'generate-column' || inputs.some(revision => revision.table.columns.some(column => column.worldVarying));
    const sourceTables = new Map<string, InputTable>();
    const definitions = new Map<NodeId, RuntimeNodeInput>();
    for (const revision of inputs) {
      addRevisionInput(graph, revision, sourceTables, definitions, needsGeneration);
    }
    definitions.set(nodeId, definition);
    const { result, failure } = executeAuthoring(definitions, sourceTables, draft.project.variables ?? [], needsGeneration);
    if (failure) {
      if (failure.node === nodeId && stored.kind === 'edit-cells') {
        if (result.cause instanceof CellEditError) throw result.cause;
        // If planning rejected the addresses, collect all cell errors on the observed input.
        if (failure.code === 'invalid-table-command') applyTableCommand(input.table, stored);
      }
      throw new Error(failure.message);
    }
    const output = result.outputs.get(nodeId);
    if (!output || output.kind !== 'table') throw new Error('Table output is unavailable.');
    table = output.table;
  }
  const clearsReopenedBatch = options?.replaceCells && stored.kind === 'edit-cells' && !stored.edits.length;
  if (changedColumns && table === input.table && !clearsReopenedBatch) return draft;
  const revision = changedColumns
    ? snapshotCellEdits(table, revisionId, nodeId, input, changedColumns)
    : snapshot(table, revisionId, nodeId, input);
  if (!changedColumns && !clearsReopenedBatch && stored.kind !== 'filter' && stored.kind !== 'sort-rows' && stored.kind !== 'group-by' && stored.kind !== 'join' && stored.kind !== 'concat'
      && revision.rowSet === input.rowSet && equalArray(revision.columns, input.columns)
      && table.rows.every((row, index) => equalArray(row.generatedCells ?? [], input.table.rows[index].generatedCells ?? []))) return draft;
  const label = options?.label ?? (input !== selected ? previousNode?.label : undefined);
  const node: TableNode = { id: nodeId, ...(label && { label }), tableId, input: inputId, ...(right ? { inputB: right.id } : {}), output: revisionId, operation: stored.kind, command: stored };
  const otherDiagnostics = draft.diagnostics.filter(d => !isCalculationWarning(d) || !d.location || !('table' in d.location) || d.location.table !== tableId);
  const numbered = allocateNodeNumber(draft.project, nodeId);
  return { ...draft, revision: (draft.revision + 1) as Revision, diagnostics: [...otherDiagnostics, ...calculationWarnings(table)],
    project: { ...numbered, tables: numbered.tables.map(item => item.id === tableId ? table : item),
      tableGraph: { ...graph, nodes: [...graph.nodes, node], revisions: [...graph.revisions, revision], heads: { ...graph.heads, [tableId]: revisionId } } } };
}
export function updateTableJoin(draft: Draft, nodeId: NodeId, inputA: string, inputB: string, command: JoinCommand): Draft {
  const graph = draft.project.tableGraph;
  const join = graph?.nodes.find(node => node.id === nodeId);
  if (!graph || join?.command?.kind !== 'join') throw new Error('The selected join is unavailable.');
  const revisions = new Map(graph.revisions.map(revision => [revision.id, revision]));
  if (revisions.get(inputA)?.tableId !== join.tableId || !revisions.has(inputB)) throw new Error('Select valid input revisions for this join.');
  if (join.input === inputA && join.inputB === inputB && sameJoinCommand(join.command, command)) return draft;

  const replacement: TableNode = {
    ...join, input: inputA, inputB,
    command: copyJoinCommand(command),
  };
  const nodes = graph.nodes.map(node => node.id === nodeId ? replacement : node);
  const consumers = new Map<string, TableNode[]>();
  for (const node of nodes) {
    for (const id of new Set([node.input, node.inputB])) {
      if (id === undefined) continue;
      const dependents = consumers.get(id) ?? [];
      dependents.push(node);
      consumers.set(id, dependents);
    }
  }
  const affected = new Map([[replacement.output, replacement]]);
  for (const output of affected.keys()) {
    for (const node of consumers.get(output) ?? []) affected.set(node.output, node);
  }
  const definitions = new Map<NodeId, RuntimeNodeInput>();
  const sources = new Map<string, InputTable>();
  const needsGeneration = [...affected.values()].some(node => node.operation === 'generate-column' ||
    [node.input, node.inputB].some(id => id !== undefined && revisions.get(id)?.table.columns.some(column => column.worldVarying)));
  for (const node of affected.values()) {
    const inputs = [node.input, node.inputB].flatMap(id => {
      if (id === undefined) return [];
      const revision = revisions.get(id);
      if (!revision) throw new Error('A downstream step has a missing input revision.');
      if (!affected.has(id)) addRevisionInput(graph, revision, sources, definitions, needsGeneration);
      return [revision.nodeId];
    });
    definitions.set(node.id, lowerTableCommand(node.id, node.operation, inputs, node.command));
  }
  const { plan, result, failure } = executeAuthoring(definitions, sources, draft.project.variables ?? [], needsGeneration);
  if (failure) {
    if (failure.code === 'cycle') throw new Error('This join cannot use its own output or a revision that depends on it.');
    const step = nodes.find(node => node.id === failure.node);
    throw new Error(step && step.id !== nodeId ? `Unable to refresh ${step.operation}: ${failure.message}` : failure.message);
  }

  const byNode = new Map([...affected.values()].map(node => [node.id, node]));
  for (const definition of plan.nodes) {
    const node = byNode.get(definition.id);
    if (!node) continue;
    const output = result.outputs.get(node.id);
    if (output?.kind !== 'table' || !node.input) throw new Error('A refreshed table output is unavailable.');
    revisions.set(node.output, snapshot(output.table, node.output, node.id, revisions.get(node.input)));
  }
  const changedHeads = new Map(draft.project.tables.flatMap(table => {
    const head = graph.heads[table.id];
    return head && affected.has(head) ? [[table.id, revisions.get(head)!.table] as const] : [];
  }));
  const diagnostics = draft.diagnostics.filter(item => !isCalculationWarning(item) || !item.location ||
    !('table' in item.location) || !changedHeads.has(item.location.table));
  return {
    ...draft, revision: (draft.revision + 1) as Revision,
    diagnostics: [...diagnostics, ...[...changedHeads.values()].flatMap(table => calculationWarnings(table))],
    project: { ...draft.project, tables: draft.project.tables.map(table => changedHeads.get(table.id) ?? table),
      tableGraph: { ...graph, nodes, revisions: graph.revisions.map(revision => revisions.get(revision.id)!) } },
  };
}

export function restoreTableRevision(draft: Draft, tableId: TableId, revisionId: string): Draft {
  const graph = draft.project.tableGraph;
  const revision = getTableRevision(draft, tableId, revisionId);
  if (!graph || !revision || graph.heads[tableId] === revisionId) return draft;
  const diagnostics = draft.diagnostics.filter(d => !isCalculationWarning(d) || !d.location || !('table' in d.location) || d.location.table !== tableId);
  return { ...draft, revision: (draft.revision + 1) as Revision, diagnostics: [...diagnostics, ...calculationWarnings(revision.table)],
    project: { ...draft.project, tables: draft.project.tables.map(table => table.id === tableId ? revision.table : table),
      tableGraph: { ...graph, heads: { ...graph.heads, [tableId]: revisionId } } } };
}


function commandFormulaVariables(command: TableCommand | undefined): readonly VariableId[] {
  if (command?.kind !== 'calculate-column') return [];
  const decoded = decodeCalculateColumnPayload(command);
  return decoded.ok ? formulaDependencies(decoded.payload.expression).variables : [];
}

function changedVariableIds(before: readonly ProjectVariable[], after: readonly ProjectVariable[]): {
  readonly ids: ReadonlySet<VariableId>; readonly renameOnly: boolean;
} {
  const previous = new Map(before.map(variable => [variable.id, variable]));
  const next = new Map(after.map(variable => [variable.id, variable]));
  const ids = new Set<VariableId>();
  let renameOnly = true;
  for (const id of new Set([...previous.keys(), ...next.keys()])) {
    const old = previous.get(id), updated = next.get(id);
    if (old === updated) continue;
    if (!old || !updated || old.type !== updated.type || !Object.is(old.value, updated.value)) {
      ids.add(id);
      renameOnly = false;
    } else if (old.name !== updated.name) ids.add(id);
  }
  return { ids, renameOnly };
}

function refreshColumnFormulaMetadata(column: Column, columns: readonly Column[], variables: readonly ProjectVariable[]): Column {
  const payload = columnFormulaPayload(column);
  if (!payload) return column;
  const ids = formulaDependencies(payload.expression).variables;
  const resolved = ids.flatMap(id => {
    const variable = variables.find(item => item.id === id);
    return variable ? [{ ...variable }] : [];
  });
  if (resolved.length !== ids.length) {
    const missing = ids.find(id => !variables.some(variable => variable.id === id));
    throw new Error(`${column.label}: Missing formula global binding ${JSON.stringify(missing)}.`);
  }
  const prepared = prepareFormula(payload.expression, { columns, variables: resolved }, { outputColumn: column.id });
  if (!prepared.ok) throw new Error(`${column.label}: ${prepared.diagnostics.map(item => item.message).join(' ')}`);
  const current = column.formulaVariables ?? [];
  if (current.length === resolved.length && current.every((variable, index) => {
    const next = resolved[index];
    return variable.id === next.id && variable.name === next.name && variable.type === next.type && Object.is(variable.value, next.value);
  })) return column;
  const { formulaVariables: _previous, ...metadata } = column;
  return resolved.length ? { ...metadata, formulaVariables: resolved } : metadata as Column;
}

function refreshRenamedFormulaRevisions(after: Draft, graph: NonNullable<Draft['project']['tableGraph']>, affected: ReadonlySet<NodeId>): Draft {
  const variables = after.project.variables ?? [];
  const revisions = new Map(graph.revisions.map(revision => [revision.id, revision]));
  for (const revision of graph.revisions) {
    if (!affected.has(revision.nodeId)) continue;
    const columns = revision.table.columns.map(column => refreshColumnFormulaMetadata(column, revision.table.columns, variables));
    if (columns.every((column, index) => column === revision.table.columns[index])) continue;
    const table = revision.table;
    const nextTable = { id: table.id, label: table.label, columns,
      ...('keyColumn' in table && { keyColumn: table.keyColumn }), ...('grain' in table && { grain: table.grain }),
      get rows() { return table.rows; },
    };
    preserveTableWarnings(revision.table, nextTable);
    const versions = revision.columns.map((previous, index) => {
      const column = columns[index];
      return column === previous.column ? previous : {
        id: `${revision.id}:${column.id}`, column,
        get values() { return previous.values; },
      };
    });
    registerRowLayout(nextTable, revision.rowSet.keys);
    revisions.set(revision.id, { ...revision, table: nextTable, columns: versions });
  }
  const heads = new Map<string, InputTable>();
  for (const table of after.project.tables) {
    const head = graph.heads[table.id];
    if (head && affected.has(revisions.get(head)?.nodeId ?? '' as NodeId)) heads.set(table.id, revisions.get(head)!.table);
  }
  return {
    ...after,
    project: {
      ...after.project,
      tables: after.project.tables.map(table => heads.get(table.id) ?? table),
      tableGraph: { ...graph, revisions: graph.revisions.map(revision => revisions.get(revision.id)!) },
    },
  };
}

/** Refresh retained formula revisions for candidate project settings before publication. */
export function refreshTableGraphForVariables(before: Draft, after: Draft): Draft {
  const graph = after.project.tableGraph;
  if (!graph) return after;
  const changed = changedVariableIds(before.project.variables ?? [], after.project.variables ?? []);
  if (!changed.ids.size) return after;
  const nodesById = new Map(graph.nodes.map(node => [node.id, node]));
  const affected = new Set<NodeId>();
  for (const node of graph.nodes) {
    if (commandFormulaVariables(node.command).some(id => changed.ids.has(id))) affected.add(node.id);
  }
  if (!affected.size) return after;
  const consumers = new Map<string, typeof graph.nodes[number][]>();
  for (const node of graph.nodes) {
    for (const id of new Set([node.input, node.inputB])) {
      if (id === undefined) continue;
      const list = consumers.get(id) ?? [];
      list.push(node);
      consumers.set(id, list);
    }
  }
  const pending = [...affected];
  while (pending.length) {
    const id = pending.pop()!;
    const node = nodesById.get(id);
    if (!node) continue;
    for (const consumer of consumers.get(node.output) ?? []) {
      if (affected.has(consumer.id)) continue;
      affected.add(consumer.id);
      pending.push(consumer.id);
    }
  }
  if (changed.renameOnly) return refreshRenamedFormulaRevisions(after, graph, affected);
  const variables = after.project.variables ?? [];
  const revisions = new Map(graph.revisions.map(revision => [revision.id, revision]));
  const definitions = new Map<NodeId, RuntimeNodeInput>();
  const sources = new Map<string, InputTable>();
  const needsGeneration = graph.nodes.some(node => affected.has(node.id) && (node.operation === 'generate-column' ||
    [node.input, node.inputB].some(id => id !== undefined && revisions.get(id)?.table.columns.some(column => column.worldVarying))));
  for (const node of graph.nodes) {
    if (!affected.has(node.id)) continue;
    const inputs: NodeId[] = [];
    for (const id of [node.input, node.inputB]) {
      if (id === undefined) continue;
      const revision = revisions.get(id);
      if (!revision) throw new Error('A downstream step has a missing input revision.');
      if (!affected.has(revision.nodeId)) addRevisionInput(graph, revision, sources, definitions, needsGeneration);
      inputs.push(revision.nodeId);
    }
    definitions.set(node.id, lowerTableCommand(node.id, node.operation, inputs, node.command));
  }
  let execution: ReturnType<typeof executeAuthoring>;
  try {
    execution = executeAuthoring(definitions, sources, variables, needsGeneration);
  } catch (cause) {
    throw new Error(cause instanceof Error ? cause.message : 'Unable to refresh formulas.');
  }
  const { plan, result, failure } = execution;
  if (failure) {
    const failed = graph.nodes.find(node => node.id === failure.node);
    const command = failed?.command;
    const label = command?.kind === 'calculate-column' ? command.label : failed?.label ?? failed?.operation;
    throw new Error(`${label ? `${label}: ` : ''}${failure.message}`);
  }
  const byNode = new Map(graph.nodes.map(node => [node.id, node]));
  for (const definition of plan.nodes) {
    const node = byNode.get(definition.id);
    if (!node || !affected.has(node.id)) continue;
    const output = result.outputs.get(node.id);
    if (output?.kind !== 'table') throw new Error('A refreshed table output is unavailable.');
    const old = revisions.get(node.output);
    if (!old) throw new Error('A refreshed output revision is unavailable.');
    const parent = node.input ? revisions.get(node.input) : undefined;
    revisions.set(node.output, snapshot(output.table, old.id, node.id, parent));
  }
  const changedHeads = new Map<string, InputTable>();
  for (const table of after.project.tables) {
    const head = graph.heads[table.id];
    if (head && affected.has(revisions.get(head)?.nodeId ?? '' as NodeId)) changedHeads.set(table.id, revisions.get(head)!.table);
  }
  const diagnostics = after.diagnostics.filter(item => !calculationWarningCodes.has(item.code) || !item.location ||
    !('table' in item.location) || !changedHeads.has(item.location.table));
  diagnostics.push(...[...changedHeads.values()].flatMap(table => calculationWarnings(table)));
  return {
    ...after,
    diagnostics,
    project: {
      ...after.project,
      tables: after.project.tables.map(table => changedHeads.get(table.id) ?? table),
      tableGraph: { ...graph, revisions: graph.revisions.map(revision => revisions.get(revision.id)!) },
    },
  };
}

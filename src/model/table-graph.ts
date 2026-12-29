import { resolveGenerator } from './generator.ts';
import type { Cell, Column, ColumnId, Draft, InputTable, NodeId, Port, Project, Revision, RowKey, TableId } from './project.ts';
import { divisionWarnings, sameColumn, type JoinCommand, type TableCommand } from './table.ts';
import type { CoreDiagnostic } from '../core/columnar.ts';
import { executeUnified, planUnified, schemaForTable, type GeneratorScope, type UnifiedNode } from '../core/unified.ts';

export interface RowSet { readonly keys: readonly RowKey[] }
export interface ColumnVersion { readonly id: string; readonly column: Column; readonly values: readonly (Cell | undefined)[] }
export interface TableRevision {
  readonly id: string;
  readonly tableId: TableId;
  readonly nodeId: NodeId;
  readonly parent?: string;
  readonly rowSet: RowSet;
  readonly columns: readonly ColumnVersion[];
  readonly table: InputTable;
}
export interface TableNode {
  readonly id: NodeId;
  readonly tableId: TableId;
  readonly input?: string;
  readonly inputB?: string;
  readonly output: string;
  readonly operation: 'source' | TableCommand['kind'];
  readonly command?: TableCommand;
}
export interface TableGraph { readonly nodes: readonly TableNode[]; readonly revisions: readonly TableRevision[]; readonly heads: Readonly<Partial<Record<TableId, string>>> }
export function isSourceEditLineage(graph: TableGraph, tableId: TableId, revisionId: string): boolean {
  const seen = new Set<string>();
  let revision = graph.revisions.find(item => item.tableId === tableId && item.id === revisionId);
  if (revision?.table.grain === 'group') return false;
  while (revision && !seen.has(revision.id)) {
    seen.add(revision.id);
    const node = graph.nodes.find(item => item.tableId === tableId && item.output === revision!.id);
    if (!node) return false;
    if (!revision.parent) return node.operation === 'source' && !node.input;
    if (!['range', 'resize', 'edit-cells', 'add-row', 'remove-row', 'add-column', 'rename-column', 'remove-column', 'change-type'].includes(node.operation) || node.input !== revision.parent) return false;
    revision = graph.revisions.find(item => item.tableId === tableId && item.id === revision!.parent);
  }
  return false;
}
const equalArray = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
function snapshot(table: InputTable, id: string, nodeId: NodeId, parent?: TableRevision): TableRevision {
  const keys = table.rows.map(row => row.key);
  const rowSet = parent && table.grain === parent.table.grain && equalArray(parent.rowSet.keys, keys) ? parent.rowSet : { keys };
  const columns = table.columns.map(column => {
    const values = table.rows.map(row => row.cells[column.id]);
    const previous = parent?.columns.find(entry => entry.column.id === column.id);
    return previous && rowSet === parent?.rowSet && sameColumn(previous.column, column) && equalArray(previous.values, values)
      ? previous : { id: `${id}:${column.id}`, column, values };
  });
  return { id, tableId: table.id, nodeId, parent: parent?.id, rowSet, columns, table };
}
export function seedTableGraph(draft: Draft, makeId: () => string): Draft {
  let graph: TableGraph = draft.project.tableGraph ?? { nodes: [], revisions: [], heads: {} };
  for (const table of draft.project.tables) {
    if (graph.heads[table.id]) continue;
    const revisionId = makeId(), nodeId = makeId() as NodeId;
    const revision = snapshot(table, revisionId, nodeId);
    graph = { nodes: [...graph.nodes, { id: nodeId, tableId: table.id, output: revisionId, operation: 'source' }], revisions: [...graph.revisions, revision], heads: { ...graph.heads, [table.id]: revisionId } };
  }
  return graph === draft.project.tableGraph ? draft : { ...draft, project: { ...draft.project, tableGraph: graph } };
}
/** Compile the selected persisted lineage and downstream operators as one dependency plan. */
function resolveTableLineage(graph: TableGraph, tableId: TableId, inputId: string) {
  const input = graph.revisions.find(revision => revision.id === inputId && revision.tableId === tableId);
  if (!input) throw new Error('Selected table revision does not exist.');
  const chain: TableRevision[] = [];
  const visited = new Set<string>();
  let cursor: TableRevision | undefined = input;
  while (cursor) {
    if (visited.has(cursor.id)) throw new Error('Table lineage contains a cycle.');
    visited.add(cursor.id); chain.unshift(cursor);
    if (!cursor.parent) break;
    const parentId: string = cursor.parent;
    cursor = graph.revisions.find(revision => revision.id === parentId && revision.tableId === tableId);
    if (!cursor) throw new Error('Table lineage has a missing input revision.');
  }
  const source = chain[0];
  const revisions = new Map(graph.revisions.map(revision => [revision.id, revision]));
  const nodes = new Map<string, UnifiedNode>();
  const sources = new Map<string, InputTable>();
  const pending = [...chain];
  for (let index = 0; index < pending.length; index++) {
    const revision = pending[index];
    if (nodes.has(revision.id)) continue;
    const node = graph.nodes.find(item => item.id === revision.nodeId && item.output === revision.id && item.tableId === revision.tableId);
    const parent = revision.parent ? revisions.get(revision.parent) : undefined;
    if (!node || (revision.parent
      ? !parent || parent.tableId !== revision.tableId || node.input !== parent.id || !node.command || node.command.kind !== node.operation
      : node.operation !== 'source' || node.input !== undefined || node.command !== undefined)) {
      throw new Error('Invalid table lineage node.');
    }
    const right = node.inputB ? revisions.get(node.inputB) : undefined;
    if (node.operation === 'join' ? !right : node.inputB !== undefined) throw new Error('Invalid second table input.');
    if (!parent) {
      sources.set(revision.id, revision.table);
      nodes.set(revision.id, { id: node.id, operator: 'table.source', inputs: [], params: { source: revision.id, tableSchema: schemaForTable(revision.table) } });
      continue;
    }
    pending.push(parent);
    if (right) pending.push(right);
    nodes.set(revision.id, { id: node.id, operator: `table.${node.operation}`,
      inputs: right ? [parent.nodeId, right.nodeId] : [parent.nodeId], params: { command: node.command } });
  }
  return { nodes: [...nodes.values()], sources: [...sources], sourceId: source.id, sourceTable: source.table,
    outputNode: input.nodeId, revisionIds: chain.map(revision => revision.id) };
}

export function tableExecutionSources(lineage: { sources: readonly (readonly [string, InputTable])[]; related?: readonly { sources: readonly (readonly [string, InputTable])[] }[] }) {
  return new Map([...lineage.sources, ...lineage.related?.flatMap(item => item.sources) ?? []]
    .map(([id, table]) => [id, { kind: 'table', table }] as const));
}

/** Compile persisted table operations and downstream operators as one dependency plan. */
export function compileTableLineage(graph: TableGraph, tableId: TableId, inputId: string, downstream: readonly UnifiedNode[] = []) {
  const { nodes, ...lineage } = resolveTableLineage(graph, tableId, inputId);
  return { ...lineage, plan: planUnified([...nodes, ...downstream]) };
}

export function captureProjectExecution(project: Project, tableId: TableId, revisionId: string) {
  const graph = project.tableGraph;
  if (!graph) throw new Error('Project has no table lineage.');
  const lineage = resolveTableLineage(graph, tableId, revisionId);
  const generators = new Set(project.programs.flatMap(program => program.nodes
    .flatMap(node => node.references.flatMap(ref => ref.kind === 'generator' ? [ref.id] : []))));
  const related = new Map<string, ReturnType<typeof resolveTableLineage> & { isHead: boolean }>();
  for (const program of project.programs) for (const node of program.nodes) {
    const binding = node.execution?.tableInput;
    if (!binding) continue;
    const head = graph.heads[binding.table];
    const revision = binding.revision ?? (binding.table === tableId ? revisionId : head);
    if (!revision) throw new Error('A bound table has no current revision.');
    if (binding.table === tableId && revision === revisionId) continue;
    const key = JSON.stringify([binding.table, revision]);
    if (!related.has(key)) related.set(key, { ...resolveTableLineage(graph, binding.table, revision), isHead: revision === head });
  }
  return { ...lineage, related: [...related.values()], programs: project.programs, generators: project.generators?.filter(asset => generators.has(asset.id)) };
}

/** Program edges supply inputs in declared port order. A table port binds to the selected view. */
export function compileProjectExecution(project: Project, tableId: TableId, revisionId: string, scope?: GeneratorScope) {
  return planProjectExecution(captureProjectExecution(project, tableId, revisionId), scope);
}

export function planProjectExecution(snapshot: ReturnType<typeof captureProjectExecution>, scope?: GeneratorScope, target?: NodeId) {
  const { nodes, related, programs, generators, ...lineage } = snapshot;
  const tableId = lineage.sourceTable.id;
  const diagnostics: CoreDiagnostic[] = [];
  const report = (node: NodeId, code: string, message: string) => {
    diagnostics.push({ severity: 'error', code, message, node });
  };
  const downstream: UnifiedNode[] = [];
  const outputPorts = new Map<NodeId, readonly Port[]>();
  const publications = new Map(programs.filter(program => program.kind !== 'policy')
    .flatMap(program => program.nodes.filter(node => node.operation === 'publish').map(node => [node.id, node] as const)));
  const namedPublications = new Map<string, NodeId[]>();
  for (const published of publications.values()) {
    const name = published.execution?.params?.publicationName;
    const scopeName = published.execution?.params?.publicationScope;
    if (typeof name !== 'string' || typeof scopeName !== 'string' || !name.trim() || !scopeName.trim()) continue;
    const key = JSON.stringify([scopeName, name]);
    namedPublications.set(key, [...namedPublications.get(key) ?? [], published.id]);
  }
  for (const ids of namedPublications.values()) {
    if (ids.length > 1) for (const id of ids) report(id, 'duplicate-publication', 'Publication names must be unique within a scope.');
  }
  for (const program of programs) {
    const byId = new Map(program.nodes.map(node => [node.id, node]));
    for (const edge of program.edges) {
      const source = byId.get(edge.from.node)?.ports.find(port => port.id === edge.from.port);
      const target = byId.get(edge.to.node)?.ports.find(port => port.id === edge.to.port);
      if (source?.direction !== 'output' || target?.direction !== 'input' || source.type !== target.type) {
        report(edge.to.node, 'invalid-program-edge', `Edge ${edge.id} must connect compatible output and input ports in the same program.`);
      }
    }
    for (const node of program.nodes) {
      if (!node.execution) {
        report(node.id, 'unsupported-program-node', `No executable binding for ${node.label} (${node.operation}).`);
        continue;
      }
      const binding = node.execution.tableInput;
      const boundLineage = binding?.table === tableId && (!binding.revision || binding.revision === lineage.revisionIds.at(-1))
        ? lineage
        : binding && related.find(item => item.sourceTable.id === binding.table &&
          (binding.revision ? item.revisionIds.at(-1) === binding.revision : item.isHead !== false));
      if (binding && (!boundLineage || !node.ports.some(port =>
        port.id === binding.port && port.direction === 'input' && port.type === 'table'))) {
        report(node.id, 'invalid-table-binding', 'Bind a table input port to the selected table.');
      }
      const inputs: NodeId[] = [];
      for (const port of node.ports) {
        if (port.direction !== 'input') continue;
        const incoming = program.edges.filter(edge => edge.to.node === node.id && edge.to.port === port.id);
        const selectedTable = binding?.port === port.id;
        if (incoming.length + Number(selectedTable) !== 1) {
          report(node.id, 'invalid-input-binding', `Connect exactly one dependency to ${port.label}.`);
        } else if (!selectedTable || boundLineage) {
          inputs.push(selectedTable ? boundLineage!.outputNode : incoming[0].from.node);
        }
      }
      let params: UnifiedNode['params'] = node.execution.params;
      if (node.operation === 'consume') {
        const named = typeof params?.publicationName === 'string' && typeof params.publicationScope === 'string'
          ? namedPublications.get(JSON.stringify([params.publicationScope, params.publicationName])) : undefined;
        const reference = params?.publication ?? (named?.length === 1 ? named[0] : undefined);
        const published = reference && publications.get(reference);
        const output = published?.ports.filter(port => port.direction === 'output');
        const consumer = node.ports.filter(port => port.direction === 'output');
        if (program.kind !== 'policy' || !published || inputs.length !== 0 || output?.length !== 1 ||
            consumer.length !== 1 || consumer[0].type !== output[0].type ||
            (params?.publicationScope !== undefined && params.publicationScope !== published.execution?.params?.publicationScope) ||
            (params?.publicationName !== undefined && params.publicationName !== published.execution?.params?.publicationName) ||
            (named !== undefined && named.length !== 1)) {
          report(node.id, 'invalid-publication', 'Policy consumption requires one compatible published output.');
          continue;
        }
        inputs.push(published.id);
      }
      if (node.operation === 'publish') {
        const name = params?.publicationName, scopeName = params?.publicationScope;
        if (program.kind === 'policy' || (name !== undefined && (typeof name !== 'string' || !name.trim())) ||
            (scopeName !== undefined && (typeof scopeName !== 'string' || !scopeName.trim()))) {
          report(node.id, 'invalid-publication', 'Publication requires a commercial value and valid name and scope.');
          continue;
        }
      }
      if (node.operation === 'generator.draw') {
        try {
          if (program.kind !== 'stochastic') throw new Error('Only stochastic programs can draw fresh generator values.');
          const outputs = node.ports.filter(port => port.direction === 'output');
          if (outputs.length !== 1 || outputs[0].type !== 'ratio') throw new Error('A generator needs one ratio output port.');
          if (!scope) throw new Error('Specify a seed and world axis for stochastic execution.');
          params = { ...params, generator: { ...scope, resolved: resolveGenerator({ generators }, node) } };
        } catch (cause) {
          report(node.id, 'invalid-generator-binding', cause instanceof Error ? cause.message : 'Invalid generator binding.');
          continue;
        }
      }
      const operator = node.operation === 'table.source' && inputs.length ? 'table.view'
        : node.operation === 'source' && inputs.length ? 'table.column' : node.operation;
      downstream.push({ id: node.id, operator, inputs, params });
      outputPorts.set(node.id, node.ports.filter(port => port.direction === 'output'));
    }
  }
  const lineageNodes = new Map([...nodes, ...related.flatMap(item => item.nodes)].map(node => [node.id, node]));
  let definitions = [...lineageNodes.values(), ...downstream];
  let relevant = diagnostics;
  if (target !== undefined) {
    const byId = new Map(definitions.map(node => [node.id, node]));
    if (!byId.has(target)) throw new Error('The selected node is unavailable in this run.');
    const required = new Set<NodeId>();
    const pending = [target];
    while (pending.length) {
      const id = pending.pop()!;
      if (required.has(id)) continue;
      required.add(id);
      pending.push(...byId.get(id)?.inputs ?? []);
    }
    definitions = definitions.filter(node => required.has(node.id));
    relevant = diagnostics.filter(item => required.has(item.node));
  }
  const plan = planUnified(definitions);
  for (const [id, schema] of plan.schemas) {
    const ports = outputPorts.get(id);
    if (!ports?.length) continue;
    const type = schema.kind === 'table' ? 'table' : schema.column.unit === 'ratio' ? 'ratio' : 'money';
    if (ports.length !== 1 || ports[0].type !== type) {
      relevant.push({ severity: 'error', node: id, code: 'invalid-output-port', message: `Declare one ${type} output port.` });
    }
  }
  return { ...lineage, related, plan: { ...plan, diagnostics: [...relevant, ...plan.diagnostics] } };
}
export function commitTableCommand(draft: Draft, tableId: TableId, selectedId: string, command: TableCommand, makeId: () => string, options?: { nodeId?: NodeId; inputB?: string; replaceFilter?: boolean; replaceCalculation?: boolean; replaceGroup?: boolean; replaceCells?: boolean }): Draft {
  const graph = draft.project.tableGraph;
  const selected = graph?.revisions.find(revision => revision.id === selectedId && revision.tableId === tableId);
  if (!graph || !selected) throw new Error('Selected table revision does not exist.');
  const previous = graph.nodes.find(node => node.id === selected.nodeId)?.command;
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
    if (command.label === previous.label && command.left === previous.left && command.right === previous.right && command.operation === previous.operation) return draft;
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
    const values = new Map(previous.edits.map(edit => [JSON.stringify([edit.rowId, edit.columnId]), edit.value]));
    if (values.size === command.edits.length && command.edits.every(edit => values.get(JSON.stringify([edit.rowId, edit.columnId])) === edit.value)) return draft;
  }
  const inputId = input.id;
  const right = command.kind === 'join' ? graph.revisions.find(revision => revision.id === options?.inputB) : undefined;
  if (command.kind === 'join' && !right) throw new Error('Select a revision for Table B.');
  if ((command.kind === 'add-row' || command.kind === 'remove-row') && !isSourceEditLineage(graph, tableId, inputId)) throw new Error('Edit rows in the source lineage.');
  if (command.kind === 'filter' && previous?.kind === 'filter' && command.column === previous.column && command.operator === previous.operator && command.value === previous.value) return draft;
  const revisionId = makeId(), nodeId = options?.nodeId ?? makeId() as NodeId;
  if (graph.revisions.some(r => r.id === revisionId) || graph.nodes.some(n => n.id === nodeId) ||
      draft.project.programs.some(program => program.nodes.some(node => node.id === nodeId))) {
    throw new Error('Duplicate graph identity.');
  }
  // The selected immutable output is the input for authoring. Full lineage still compiles for replay.
  const stored: TableCommand = command.kind === 'join' ? { ...command, rules: command.rules.map(rule => ({ ...rule })), columns: [...command.columns] }
    : command.kind === 'remove-row' && 'rowIds' in command && Array.isArray(command.rowIds)
    ? { ...command, rowIds: [...command.rowIds] }
    : command.kind === 'edit-cells' ? { ...command, edits: command.edits.map(edit => ({ ...edit })) }
    : command.kind === 'range' ? { ...command, values: command.values.map(row => [...row]) } : command.kind === 'add-row' && command.values ? { ...command, values: { ...command.values } } : command.kind === 'select' ? { ...command, columns: [...command.columns] } : command.kind === 'group-by' ? { ...command, keys: [...command.keys], aggregates: command.aggregates.map(item => ({ ...item })) } : { ...command };
  const inputs = right && right.id !== input.id ? [input, right] : [input];
  const sources: UnifiedNode[] = inputs.map(revision => ({
    id: revision.nodeId, operator: 'table.source', inputs: [], params: { source: revision.id, tableSchema: schemaForTable(revision.table) },
  }));
  const plan = planUnified([...sources, { id: nodeId, operator: `table.${stored.kind}`,
    inputs: right ? [input.nodeId, right.nodeId] : [input.nodeId], params: { command: stored } }]);
  const result = executeUnified(plan, tableExecutionSources({ sources: inputs.map(revision => [revision.id, revision.table]) }));
  const failure = result.diagnostics.find(entry => entry.severity === 'error');
  if (failure) throw new Error(failure.message);
  const output = result.outputs.get(nodeId);
  if (!output || output.kind !== 'table') throw new Error('Table output is unavailable.');
  const table = output.table;
  const revision = snapshot(table, revisionId, nodeId, input);
  if (!(options?.replaceCells && stored.kind === 'edit-cells' && !stored.edits.length) && stored.kind !== 'filter' && stored.kind !== 'group-by' && stored.kind !== 'join' && revision.rowSet === input.rowSet && equalArray(revision.columns, input.columns)) return draft;
  const node: TableNode = { id: nodeId, tableId, input: inputId, ...(right ? { inputB: right.id } : {}), output: revisionId, operation: stored.kind, command: stored };
  const otherDiagnostics = draft.diagnostics.filter(d => d.code !== 'division-by-zero' || !d.location || !('table' in d.location) || d.location.table !== tableId);
  return { ...draft, revision: (draft.revision + 1) as Revision, diagnostics: [...otherDiagnostics, ...divisionWarnings(table)],
    project: { ...draft.project, tables: draft.project.tables.map(item => item.id === tableId ? table : item),
      tableGraph: { nodes: [...graph.nodes, node], revisions: [...graph.revisions, revision], heads: { ...graph.heads, [tableId]: revisionId } } } };
}
export function getTableRevision(draft: Draft, tableId: TableId, selected?: string): TableRevision | undefined {
  const graph = draft.project.tableGraph;
  return graph?.revisions.find(revision => revision.tableId === tableId && revision.id === (selected ?? graph.heads[tableId]));
}

export function updateTableJoin(draft: Draft, nodeId: NodeId, inputA: string, inputB: string, command: JoinCommand): Draft {
  const graph = draft.project.tableGraph;
  const join = graph?.nodes.find(node => node.id === nodeId);
  if (!graph || join?.command?.kind !== 'join') throw new Error('The selected join is unavailable.');
  const revisions = new Map(graph.revisions.map(revision => [revision.id, revision]));
  if (revisions.get(inputA)?.tableId !== join.tableId || !revisions.has(inputB)) throw new Error('Select valid input revisions for this join.');
  if (join.input === inputA && join.inputB === inputB && JSON.stringify(join.command) === JSON.stringify(command)) return draft;

  const replacement: TableNode = {
    ...join, input: inputA, inputB,
    command: { ...command, rules: command.rules.map(rule => ({ ...rule })), columns: [...command.columns] },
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
  const definitions: UnifiedNode[] = [];
  const sources = new Map<string, InputTable>();
  for (const node of affected.values()) {
    const inputs = [node.input, node.inputB].flatMap(id => {
      if (id === undefined) return [];
      const revision = revisions.get(id);
      if (!revision) throw new Error('A downstream step has a missing input revision.');
      if (!affected.has(id) && !sources.has(id)) {
        sources.set(id, revision.table);
        definitions.push({ id: revision.nodeId, operator: 'table.source', inputs: [],
          params: { source: id, tableSchema: schemaForTable(revision.table) } });
      }
      return [revision.nodeId];
    });
    definitions.push({ id: node.id, operator: `table.${node.operation}`, inputs, params: { command: node.command } });
  }
  const plan = planUnified(definitions);
  const result = executeUnified(plan, tableExecutionSources({ sources: [...sources] }));
  const failure = result.diagnostics.find(item => item.severity === 'error');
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
  const diagnostics = draft.diagnostics.filter(item => item.code !== 'division-by-zero' || !item.location ||
    !('table' in item.location) || !changedHeads.has(item.location.table));
  return {
    ...draft, revision: (draft.revision + 1) as Revision,
    diagnostics: [...diagnostics, ...[...changedHeads.values()].flatMap(table => divisionWarnings(table))],
    project: { ...draft.project, tables: draft.project.tables.map(table => changedHeads.get(table.id) ?? table),
      tableGraph: { ...graph, nodes, revisions: graph.revisions.map(revision => revisions.get(revision.id)!) } },
  };
}

export function restoreTableRevision(draft: Draft, tableId: TableId, revisionId: string): Draft {
  const graph = draft.project.tableGraph;
  const revision = getTableRevision(draft, tableId, revisionId);
  if (!graph || !revision || graph.heads[tableId] === revisionId) return draft;
  const diagnostics = draft.diagnostics.filter(d => d.code !== 'division-by-zero' || !d.location || !('table' in d.location) || d.location.table !== tableId);
  return { ...draft, revision: (draft.revision + 1) as Revision, diagnostics: [...diagnostics, ...divisionWarnings(revision.table)],
    project: { ...draft.project, tables: draft.project.tables.map(table => table.id === tableId ? revision.table : table),
      tableGraph: { ...graph, heads: { ...graph.heads, [tableId]: revisionId } } } };
}
export function tableChildren(graph: TableGraph, id: string): readonly TableRevision[] {
  return graph.revisions.filter(revision => revision.parent === id);
}

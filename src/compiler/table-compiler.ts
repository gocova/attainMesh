import { resolveGenerator } from '../model/generator.ts';
import { columnFormulaPayload, decodeCalculateColumnPayload } from '../model/table.ts';
import { formulaDependencies } from '../core/formula.ts';
import type { Column, InputTable, NodeId, Port, Project, ProjectVariable, TableId } from '../model/project.ts';
import { revisionLabels, type TableGraph, type TableRevision } from '../model/table-history.ts';
import type { CoreDiagnostic } from '../core/columnar.ts';
import type { TableCommand } from '../model/table.ts';
import type { AuthoredParameters } from '../model/authored-parameters.ts';
import { executeUnified, planUnified, schemaForTable, type DynamicUnifiedNode, type GeneratorScope, type RuntimeNodeInput } from '../core/unified.ts';

/** Lower known authored commands to runtime parameters; unknown persisted shapes stay dynamic for planner diagnostics. */
export function lowerTableCommand(id: NodeId, operation: string, inputs: readonly NodeId[], command: TableCommand | undefined): RuntimeNodeInput {
  if (operation === 'join' && command?.kind === 'join') {
    return { id, operator: 'table.join', inputs, params: { command } };
  }
  return { id, operator: `table.${operation}`, inputs, params: { command } };
}

/** Compile the selected persisted lineage and downstream operators as one dependency plan. */
function resolveTableLineage(graph: TableGraph, tableId: TableId, inputId: string) {
  const revisions = new Map(graph.revisions.map(revision => [revision.id, revision]));
  const nodesById = new Map(graph.nodes.map(node => [node.id, node]));
  const input = revisions.get(inputId);
  if (input?.tableId !== tableId) throw new Error('Selected table revision does not exist.');
  const chain: TableRevision[] = [];
  const visited = new Set<string>();
  let cursor: TableRevision | undefined = input;
  while (cursor) {
    if (visited.has(cursor.id)) throw new Error('Table lineage contains a cycle.');
    visited.add(cursor.id); chain.push(cursor);
    if (!cursor.parent) break;
    const parentId: string = cursor.parent;
    cursor = revisions.get(parentId);
    if (cursor?.tableId !== tableId) cursor = undefined;
    if (!cursor) throw new Error('Table lineage has a missing input revision.');
  }
  chain.reverse();
  const source = chain[0];
  const nodes = new Map<string, RuntimeNodeInput>();
  const sources = new Map<string, InputTable>();
  const pending = [...chain];
  for (let index = 0; index < pending.length; index++) {
    const revision = pending[index];
    if (nodes.has(revision.id)) continue;
    const candidate = nodesById.get(revision.nodeId);
    const node = candidate?.output === revision.id && candidate.tableId === revision.tableId ? candidate : undefined;
    const parent = revision.parent ? revisions.get(revision.parent) : undefined;
    if (!node || (revision.parent
      ? !parent || parent.tableId !== revision.tableId || node.input !== parent.id || !node.command || node.command.kind !== node.operation
      : node.operation !== 'source' || node.input !== undefined || node.command !== undefined)) {
      throw new Error('Invalid table lineage node.');
    }
    const right = node.inputB ? revisions.get(node.inputB) : undefined;
    if (node.operation === 'join' || node.operation === 'concat' ? !right : node.inputB !== undefined) throw new Error('Invalid second table input.');
    if (!parent) {
      sources.set(revision.id, revision.table);
      nodes.set(revision.id, { id: node.id, operator: 'table.source', inputs: [], params: { source: revision.id, tableSchema: schemaForTable(revision.table) } });
      continue;
    }
    pending.push(parent);
    if (right) pending.push(right);
    nodes.set(revision.id, lowerTableCommand(node.id, node.operation, right ? [parent.nodeId, right.nodeId] : [parent.nodeId], node.command));
  }
  return { nodes: [...nodes.values()], sources: [...sources], sourceId: source.id, sourceTable: source.table,
    outputNode: input.nodeId, revisionIds: chain.map(revision => revision.id) };
}

export function tableExecutionSources(lineage: { sources: readonly (readonly [string, InputTable])[]; related?: readonly { sources: readonly (readonly [string, InputTable])[] }[] }) {
  return new Map([...lineage.sources, ...lineage.related?.flatMap(item => item.sources) ?? []]
    .map(([id, table]) => [id, { kind: 'table', table }] as const));
}

export function addRevisionInput(graph: TableGraph, revision: TableRevision, sources: Map<string, InputTable>,
  definitions: Map<NodeId, RuntimeNodeInput>, replay: boolean) {
  if (definitions.has(revision.nodeId)) return;
  if (replay) {
    const lineage = resolveTableLineage(graph, revision.tableId, revision.id);
    for (const [id, table] of lineage.sources) sources.set(id, table);
    for (const node of lineage.nodes) definitions.set(node.id, node);
  } else {
    sources.set(revision.id, revision.table);
    definitions.set(revision.nodeId, { id: revision.nodeId, operator: 'table.source', inputs: [],
      params: { source: revision.id, tableSchema: schemaForTable(revision.table) } });
  }
}

export const authoringTableLimits = { tableRows: 10000, columnBytes: 64 * 1024 * 1024 };
const authoringGeneration = { seed: 'simulation-v1', worlds: { id: 'simulation-worlds', keys: ['world:0'] } };

function bindGeneration(node: RuntimeNodeInput, scope: GeneratorScope | undefined, variables: readonly ProjectVariable[]): RuntimeNodeInput {
  if (node.operator !== 'table.generate-column' || !scope) return node;
  const params = node.params;
  if (!params || typeof params !== 'object' || !('command' in params) || !params.command || typeof params.command !== 'object' ||
      !('kind' in params.command) || params.command.kind !== 'generate-column') return node;
  return { ...node, operator: 'table.generate-column', inputs: node.inputs,
    params: { ...params, generation: { ...scope, variables } } };
}

function bindCalculation(node: RuntimeNodeInput, variables: readonly ProjectVariable[]): RuntimeNodeInput {
  if (node.operator !== 'table.calculate-column') return node;
  const params = node.params;
  if (!params || typeof params !== 'object' || !('command' in params) || !params.command || typeof params.command !== 'object' ||
      !('kind' in params.command) || params.command.kind !== 'calculate-column') return node;
  return { ...node, operator: 'table.calculate-column', inputs: node.inputs, params: { ...params, variables } };
}

function bindExecutionNode(node: RuntimeNodeInput, scope: GeneratorScope | undefined, variables: readonly ProjectVariable[]): RuntimeNodeInput {
  return bindCalculation(bindGeneration(node, scope, variables), variables);
}

function addFormulaVariableDependencies(columns: readonly Column[], variableIds: Set<string>) {
  for (const column of columns) {
    const payload = columnFormulaPayload(column);
    if (!payload) continue;
    for (const id of formulaDependencies(payload.expression).variables) variableIds.add(id);
  }
}

function addCommandFormulaVariables(params: unknown, variableIds: Set<string>): void {
  if (!params || typeof params !== 'object' || !('command' in params)) return;
  const decoded = decodeCalculateColumnPayload(params.command);
  if (decoded.ok) for (const id of formulaDependencies(decoded.payload.expression).variables) variableIds.add(id);
}

/** Plan and execute one authoring transaction before any revision is published. */
export function executeAuthoring(definitions: ReadonlyMap<NodeId, RuntimeNodeInput>, sources: ReadonlyMap<string, InputTable>, variables: readonly ProjectVariable[], needsGeneration: boolean) {
  const plan = planUnified([...definitions.values()].map(node => bindExecutionNode(node, authoringGeneration, variables)));
  const result = executeUnified(plan, tableExecutionSources({ sources: [...sources] }), needsGeneration ? authoringTableLimits : undefined);
  return { plan, result, failure: result.diagnostics.find(item => item.severity === 'error') };
}

/** Compile persisted table operations and downstream operators as one dependency plan. */
export function compileTableLineage(graph: TableGraph, tableId: TableId, inputId: string, downstream: readonly RuntimeNodeInput[] = [],
  variables?: readonly ProjectVariable[]) {
  const { nodes, ...lineage } = resolveTableLineage(graph, tableId, inputId);
  const revisions = variables === undefined ? new Map(graph.revisions.map(revision => [revision.nodeId, revision])) : undefined;
  const bound = nodes.map(node => {
    const generated = bindGeneration(node, authoringGeneration, variables ?? []);
    if (node.operator !== 'table.calculate-column') return generated;
    const resolved = variables ?? revisions?.get(node.id)?.table.columns.at(-1)?.formulaVariables ?? [];
    return bindCalculation(generated, resolved);
  });
  return { ...lineage, plan: planUnified([...bound, ...downstream]) };
}

export function captureProjectExecution(project: Project, tableId: TableId, revisionId: string) {
  const graph = project.tableGraph;
  if (!graph) throw new Error('Project has no table lineage.');
  const lineage = resolveTableLineage(graph, tableId, revisionId);
  const generators = new Set(project.programs.flatMap(program => program.nodes
    .flatMap(node => node.references.flatMap(ref => ref.kind === 'generator' ? [ref.id] : []))));
  const variableIds = new Set(project.programs.flatMap(program => program.nodes
    .flatMap(node => node.execution?.generator?.variables?.map(binding => binding.variable) ?? [])));
  const related = new Map<string, ReturnType<typeof resolveTableLineage> & { isHead: boolean }>();
  for (const program of project.programs) for (const node of program.nodes) {
    if (node.operation === 'table.calculate-column') addCommandFormulaVariables(node.execution?.params, variableIds);
    const binding = node.execution?.tableInput;
    if (!binding) continue;
    const head = graph.heads[binding.table];
    const revision = binding.revision ?? (binding.table === tableId ? revisionId : head);
    if (!revision) throw new Error('A bound table has no current revision.');
    if (binding.table === tableId && revision === revisionId) continue;
    const key = JSON.stringify([binding.table, revision]);
    if (!related.has(key)) related.set(key, { ...resolveTableLineage(graph, binding.table, revision), isHead: revision === head });
  }
  const coveredNodes = new Set<NodeId>();
  const capturedSources = new Map([...lineage.sources, ...[...related.values()].flatMap(item => item.sources)]);
  for (const node of [...lineage.nodes, ...[...related.values()].flatMap(item => item.nodes)]) {
    if (coveredNodes.has(node.id)) continue;
    coveredNodes.add(node.id);
    if (node.operator === 'table.calculate-column') {
      addCommandFormulaVariables(node.params, variableIds);
    } else if (node.operator === 'table.generate-column') {
      const params = node.params;
      if (!params || typeof params !== 'object' || !('command' in params)) continue;
      const command = params.command;
      if (!command || typeof command !== 'object' || !('bindings' in command) || !Array.isArray(command.bindings)) continue;
      for (const binding of command.bindings) if (binding?.kind === 'variable') variableIds.add(binding.variable);
    }
  }
  for (const source of capturedSources.values()) addFormulaVariableDependencies(source.columns, variableIds);
  const labels = revisionLabels(graph);
  const tableTargets = graph.nodes.filter(node => coveredNodes.has(node.id))
    .map(node => ({ node: node.id, table: node.tableId, revision: node.output, label: labels.get(node.output) }));
  return { ...lineage, tableTargets, related: [...related.values()], programs: project.programs,
    variables: (project.variables ?? []).filter(variable => variableIds.has(variable.id)).map(variable => ({ ...variable })),
    generators: project.generators?.filter(asset => generators.has(asset.id)) };
}

/** Program edges supply inputs in declared port order. A table port binds to the selected view. */
export function compileProjectExecution(project: Project, tableId: TableId, revisionId: string, scope?: GeneratorScope) {
  return planProjectExecution(captureProjectExecution(project, tableId, revisionId), scope);
}

export function planProjectExecution(snapshot: ReturnType<typeof captureProjectExecution>, scope?: GeneratorScope, target?: NodeId) {
  const { nodes, tableTargets: _tableTargets, related, programs, generators, variables, ...lineage } = snapshot;
  const tableId = lineage.sourceTable.id;
  const diagnostics: CoreDiagnostic[] = [];
  const report = (node: NodeId, code: string, message: string) => {
    diagnostics.push({ severity: 'error', code, message, node });
  };
  const downstream: RuntimeNodeInput[] = [];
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
      let params: (AuthoredParameters & { readonly generator?: unknown }) | undefined = node.execution.params;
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
          params = { ...params, generator: { ...scope, resolved: resolveGenerator({ generators, variables }, node) } };
        } catch (cause) {
          report(node.id, 'invalid-generator-binding', cause instanceof Error ? cause.message : 'Invalid generator binding.');
          continue;
        }
      }
      // An authored table source with an input is a view. Its stored source metadata
      // belongs to the unbound form and was historically ignored in the bound form.
      if (node.operation === 'table.source' && inputs.length) params = undefined;
      const operator = node.operation === 'table.source' && inputs.length ? 'table.view'
        : node.operation === 'source' && inputs.length ? 'table.column' : node.operation;
      const runtimeNode: DynamicUnifiedNode = { id: node.id, operator, inputs, ...(params !== undefined ? { params } : {}) };
      downstream.push(runtimeNode);
      outputPorts.set(node.id, node.ports.filter(port => port.direction === 'output'));
    }
  }
  const lineageNodes = new Map([...nodes, ...related.flatMap(item => item.nodes)].map(node => [node.id, node]));
  let definitions = [...lineageNodes.values(), ...downstream];
  let relevant = diagnostics;
  if (target !== undefined) {
    const byId = new Map(definitions.map(node => [node.id, node]));
    if (!byId.has(target)) throw new Error(diagnostics.find(item => item.node === target)?.message ?? 'The selected node is unavailable in this run.');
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
  const plan = planUnified(definitions.map(node => bindExecutionNode(node, scope, variables)));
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

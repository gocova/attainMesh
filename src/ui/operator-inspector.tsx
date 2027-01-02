import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import type { Edge, EdgeId, GeneratorId, Node, NodeId, Port, PortId, Program, ProgramId, Project, TableId } from '../model/project.ts';
import { defaultProgramParameters, operatorDetails } from './operator-catalog.ts';
import OperatorInspectorHeader from './operator-inspector-header.tsx';
import { visibleColumns } from '../model/table.ts';
import { revisionLabels } from '../model/table-history.ts';
import { compatibleOutput, compatibleProgramPorts, programDownstreamNodeIds, type GraphPickController } from './graph-picking.ts';
import { nodeLabelWithNumber } from '../model/node-numbers.ts';
import GraphPickButton, { syncGraphInputSelect } from './graph-pick-button.tsx';

type PortType = Port['type'];
const binary = new Set(['add', 'subtract', 'multiply', 'divide', 'max', 'gt', 'gte', 'lt', 'lte', 'eq']);
const numericTypes = ['ratio', 'money'] as const;
const tableOutput = (operation: string) => operation.startsWith('table.') && operation !== 'table.column';
type Connection = { table: TableId; revision?: string } | { node: NodeId; port: PortId };
type Save = (node: Node, program: Program, edges: readonly Edge[]) => Program;

export default function OperatorInspector(props: {
  project: Project;
  operation: string;
  id: NodeId;
  activeTable?: TableId;
  selectedRevision?: string;
  upstream?: NodeId;
  node?: Node;
  save: Save;
  cancel: () => void;
  graphPick?: GraphPickController;
}) {
  const existing = createMemo(() => props.project.programs.find(program => program.nodes.some(node => node.id === props.id)));
  const label = () => operatorDetails(props.operation)?.label ?? props.operation;
  const defaults = createMemo(() => defaultProgramParameters(props.operation));
  const inputPorts = createMemo(() => {
    if (props.node) return props.node.ports.filter(port => port.direction === 'input');
    const operation = props.operation;
    const inputTypes: PortType[] = binary.has(operation) ? ['ratio', 'ratio']
      : operation === 'select' ? ['ratio', 'ratio', 'ratio']
      : operation === 'table.lookup' ? ['table', 'table']
      : operation === 'allocate.table' || operation === 'group.sum.table' ? ['money', 'table']
      : ['allocate', 'lookup', 'group.sum', 'publish'].includes(operation) ? ['money']
      : operation.startsWith('table.') || operation === 'generator.draw' || operation === 'source' ? ['table'] : [];
    return inputTypes.map((type, index): Port => ({
      id: `in-${index + 1}` as PortId, label: `Input ${index + 1}`, type, direction: 'input',
    }));
  });
  const outputPort = () => props.node?.ports.find(port => port.direction === 'output') ??
    { id: 'out' as PortId, label: 'Output', direction: 'output' as const, type: tableOutput(props.operation) ? 'table' as const : 'ratio' as const };
  const upstreamProgram = createMemo(() => props.project.programs.find(program => program.nodes.some(node => node.id === props.upstream) &&
    (props.operation !== 'generator.draw' || program.kind === 'stochastic') &&
    (props.operation !== 'publish' || program.kind !== 'policy') &&
    (props.operation !== 'consume' || program.kind === 'policy')));
  const upstream = () => upstreamProgram()?.nodes.find(node => node.id === props.upstream);
  const matches = createMemo(() => inputPorts().flatMap(input => (upstream()?.ports ?? [])
    .filter(output => compatibleOutput(input, output))
    .map(output => ({ input: input.id, output: output.id }))));
  const defaultKind = () => props.operation === 'generator.draw' ? 'stochastic' : props.operation === 'consume' ? 'policy' : 'commercial';
  const [name, setName] = createSignal(() => props.node?.label ?? label());
  createEffect(() => props.node?.label, saved => { if (saved !== undefined) setName(saved); });
  const [programId, setProgramId] = createSignal<string>(() => existing()?.id ?? (matches().length ? upstreamProgram()?.id : undefined) ??
    props.project.programs.find(program => program.kind === defaultKind())?.id ?? '');
  const [kind, setKind] = createSignal<Program['kind']>(defaultKind);
  const [output, setOutput] = createSignal(() => outputPort().type);
  const [parameters, setParameters] = createSignal(() => JSON.stringify(props.node?.execution?.params ?? defaults() ?? {}, null, 2));
  const [generator, setGenerator] = createSignal<string>(() => props.node?.references.find(ref => ref.kind === 'generator')?.id ?? props.project.generators?.[0]?.id ?? '');
  const [stream, setStream] = createSignal(() => props.node?.execution?.generator?.stream ?? props.id);
  const [message, setMessage] = createSignal('');
  const [bindings, setBindings] = createSignal(() => {
    const ports = inputPorts();
    const upstreamNode = upstream();
    const connections = matches();
    const uniqueMatch = connections.length === 1 ? connections[0] : undefined;
    const singleTablePort = ports.filter(port => port.type === 'table').length === 1;
    return ports.map(port => {
      const tableInput = props.node?.execution?.tableInput;
      if (tableInput?.port === port.id) return JSON.stringify({ table: tableInput.table, revision: tableInput.revision });
      const edge = existing()?.edges.find(edge => edge.to.node === props.id && edge.to.port === port.id);
      if (edge) return JSON.stringify(edge.from);
      if (props.node) return '';
      if (upstreamNode && uniqueMatch?.input === port.id) return JSON.stringify({ node: upstreamNode.id, port: uniqueMatch.output });
      if (connections.length || !singleTablePort || port.type !== 'table' || !props.activeTable) return '';
      return JSON.stringify({ table: props.activeTable, revision: props.selectedRevision });
    });
  });
  const tableRevisions = (table: TableId) => props.project.tableGraph?.revisions.filter(revision => revision.tableId === table) ?? [];
  const inputLabels = createMemo(() => {
    const graph = props.project.tableGraph;
    return graph && revisionLabels(graph, props.project.nodeNumbering);
  });
  const currentProgram = () => props.project.programs.find(program => program.id === programId());
  const downstream = createMemo(() => {
    const program = currentProgram();
    return program ? programDownstreamNodeIds(program.nodes, program.edges, props.id) : new Set<NodeId>();
  });
  const candidateNodes = createMemo(() => (currentProgram()?.nodes ?? [])
    .filter(node => node.id !== props.id && !downstream().has(node.id)));
  const candidateIds = createMemo(() => new Set(candidateNodes().map(node => node.id)));
  let observedProgram = currentProgram();
  const newProgramId = crypto.randomUUID() as ProgramId;
  function changeProgram(id: string) {
    setProgramId(id);
    const program = currentProgram();
    observedProgram = program;
    setBindings(current => current.map(value => {
      if (!value) return value;
      const binding: Connection = JSON.parse(value);
      return 'table' in binding || program?.nodes.some(node => node.id === binding.node) ? value : '';
    }));
  }

  function apply() {
    try {
      const operation = props.operation;
      const params = JSON.parse(parameters()) as NonNullable<Node['execution']>['params'];
      if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error('Parameters must be a JSON object.');
      if (!name().trim()) throw new Error('Enter a node name.');
      const program = observedProgram ?? { id: newProgramId, kind: kind(), nodes: [], edges: [] };
      const edges: Edge[] = [];
      let tableInput: NonNullable<Node['execution']>['tableInput'];
      const ports = inputPorts().map((port, index): Port => {
        if (!bindings()[index]) throw new Error(`Connect ${port.label}.`);
        const binding: Connection = JSON.parse(bindings()[index]);
        if ('table' in binding) {
          if (tableInput) throw new Error('Connect additional tables through a Table view node.');
          tableInput = { port: port.id, table: binding.table, ...(binding.revision ? { revision: binding.revision } : {}) };
          return { ...port, type: 'table' };
        }
        const from = program.nodes.find(node => node.id === binding.node)?.ports.find(item => item.id === binding.port && item.direction === 'output');
        if (!from || !compatibleOutput(port, from)) throw new Error(`Choose a compatible output in this program for ${port.label}.`);
        const previous = program.edges.find(edge => edge.to.node === props.id && edge.to.port === port.id &&
          edge.from.node === binding.node && edge.from.port === binding.port);
        edges.push(previous ?? { id: crypto.randomUUID() as EdgeId, from: binding, to: { node: props.id, port: port.id } });
        return { ...port, type: from.type };
      });
      if (operation === 'generator.draw' && (!generator() || !stream().trim())) throw new Error('Choose a generator and stream.');
      observedProgram = props.save({
        id: props.id, label: name().trim(), operation,
        ports: [...ports, { ...outputPort(), type: output() }],
        references: operation === 'generator.draw'
          ? [...props.node?.references.filter(ref => ref.kind !== 'generator') ?? [], { kind: 'generator', id: generator() as GeneratorId }]
          : props.node?.references ?? [],
        execution: { params, tableInput, ...(operation === 'generator.draw' ? {
          generator: { ...props.node?.execution?.generator, stream: stream() },
        } : {}) },
      }, program, edges);
      setMessage('Operator saved.');
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : 'Unable to save operator.'); }
  }

  return <section class="group-inspector" aria-label="Operator settings">
    <OperatorInspectorHeader title={label()} cancel={props.cancel} applyLabel="Apply operator" apply={apply}
      disabled={!name().trim() || bindings().some(binding => !binding)} />
    <label>Node name <input value={name()} autofocus onInput={event => setName(event.currentTarget.value)} /></label>
    <Show when={!existing()}>
      <label>Program <select value={programId()} onChange={event => changeProgram(event.currentTarget.value)}>
        <option value="">New program</option>
        <For each={props.project.programs}>{program => <option value={program.id}>{program.kind} · {program.nodes[0]?.label ?? program.id}</option>}</For>
      </select></label>
      <Show when={!currentProgram()}><label>Program kind <select value={kind()} onChange={event => setKind(event.currentTarget.value as Program['kind'])}>
        <option value="commercial">Commercial</option><option value="stochastic">Stochastic</option><option value="policy">Policy</option>
      </select></label></Show>
    </Show>
    <Show when={currentProgram()?.id === upstreamProgram()?.id && matches().length > 1 && upstream()}>{node =>
      <p class="muted">Choose a connection from {node().label}.</p>
    }</Show>
    <For each={inputPorts()}>{(port, index) => {
      let select!: HTMLSelectElement;
      const compatiblePorts = (node: Node) => compatibleProgramPorts(node, port, candidateIds());
      syncGraphInputSelect(() => select, () => bindings()[index()] ?? '', () => ({
        nodes: candidateNodes(),
        tables: port.type === 'table' ? props.project.tables : undefined,
        revisions: port.type === 'table' ? props.project.tableGraph?.revisions : undefined,
      }));
      return <div class="input-with-pick">
        <label>{port.label}
          <select ref={select} onChange={event => {
            const value = event.currentTarget.value;
            setBindings(current => current.map((old, position) => position === index() ? value : old));
          }}>
            <option value="">Select input</option>
            <Show when={port.type === 'table'}><For each={props.project.tables}>{table => <>
              <option value={JSON.stringify({ table: table.id })}>{table.label} (table)</option>
              <For each={tableRevisions(table.id)}>{revision =>
                <option value={JSON.stringify({ table: table.id, revision: revision.id })}>{inputLabels()?.get(revision.id) ?? table.label}</option>
              }</For>
            </>
            }</For></Show>
            <For each={candidateNodes()}>{node =>
              <For each={compatiblePorts(node)}>{item =>
                <option value={JSON.stringify({ node: node.id, port: item.id })}>{nodeLabelWithNumber(props.project, node.id, `${node.label} · ${item.label}`)}</option>
              }</For>
            }</For>
          </select>
        </label>
        <GraphPickButton controller={props.graphPick} fieldLabel={port.label}
          acceptsRevision={port.type === 'table' ? () => true : undefined}
          compatiblePorts={compatiblePorts}
          onPickRevision={revision => setBindings(current => current.map((old, position) => position === index()
            ? JSON.stringify({ table: revision.tableId, revision: revision.id }) : old))}
          onPickNode={(node, item) => setBindings(current => current.map((old, position) => position === index()
            ? JSON.stringify({ node: node.id, port: item.id }) : old))}
          returnFocus={() => select} />
      </div>;
    }}</For>
    <label>Output type <select value={output()} onChange={event => setOutput(event.currentTarget.value as PortType)}>
      <For each={tableOutput(props.operation) ? ['table'] : numericTypes}>{type => <option value={type}>{type}</option>}</For>
    </select></label>
    <Show when={props.operation === 'generator.draw'}>
      <label>Generator <select value={generator()} onChange={event => setGenerator(event.currentTarget.value)}>
        <option value="">Select generator</option>
        <For each={props.project.generators}>{asset => <option value={asset.id}>{asset.label}</option>}</For>
      </select></label>
      <label>Stream ID <input value={stream()} onInput={event => setStream(event.currentTarget.value)} /></label>
    </Show>
    <Show when={defaults() || Object.keys(props.node?.execution?.params ?? {}).length > 0}>
      <label>Parameters (JSON) <textarea rows="8" value={parameters()} onInput={event => setParameters(event.currentTarget.value)} /></label>
      <Show when={props.operation.startsWith('table.') || props.operation === 'source'}>
        <details><summary>Table and column IDs</summary><For each={props.project.tables}>{table =>
          <p>{table.label} ({table.id}) · {visibleColumns(table).map(column => `${column.label} (${column.id})`).join(', ')}</p>
        }</For></details>
      </Show>
    </Show>
    <p role="status" aria-label="Operator configuration">{message()}</p>
  </section>;
}

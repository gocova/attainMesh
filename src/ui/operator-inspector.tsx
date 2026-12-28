import { createSignal, For, Show } from 'solid-js';
import type { Edge, EdgeId, GeneratorId, Node, NodeId, Port, PortId, Program, ProgramId, Project, TableId } from '../model/project.ts';
import { operatorCatalog, tableCommandDraft } from './operator-catalog.ts';

type PortType = Port['type'];
const binary = new Set(['add', 'subtract', 'multiply', 'divide', 'max', 'gt', 'gte', 'lt', 'lte', 'eq']);
const numericTypes = ['ratio', 'money'] as const;
const tableOutput = (operation: string) => operation.startsWith('table.') && operation !== 'table.column';
const settings: Record<string, object> = {
  constant: { constant: { value: 0, unit: 'ratio' } },
  source: { column: '' }, 'table.column': { column: '' },
  consume: { publicationName: '', publicationScope: '' },
  lookup: { lookup: { target: { id: '', keys: [] }, keys: [], missing: 'null' } },
  'table.lookup': { tableLookup: { leftKey: '', rightKey: '', columns: [], missing: 'null' } },
};
for (const operation of ['allocate', 'group.sum']) {
  settings[operation] = { relationship: { target: { id: '', keys: [] }, links: [], missing: 'error' } };
  settings[operation + '.table'] = { tableRelationship: { target: { id: '', keys: [] }, sourceKey: '', targetKey: '',
    ...(operation === 'allocate' ? { weight: '' } : {}), missing: 'error' } };
}
type Connection = { table: TableId } | { node: NodeId; port: PortId };
type Save = (node: Node, program: Program, edges: readonly Edge[]) => void;

export default function OperatorInspector(props: {
  project: Project;
  operation: string;
  id: NodeId;
  activeTable?: TableId;
  node?: Node;
  save: Save;
  cancel?: () => void;
}) {
  const existing = props.project.programs.find(program => program.nodes.some(node => node.id === props.id));
  const operation = props.operation;
  const label = operatorCatalog.find(item => item.operation === operation)?.label ?? operation;
  const command = tableCommandDraft(operation);
  const defaults = command ? { command } : settings[operation];
  const inputs = props.node?.ports.filter(port => port.direction === 'input') ?? [];
  const inputTypes: PortType[] = binary.has(operation) ? ['ratio', 'ratio']
    : operation === 'select' ? ['ratio', 'ratio', 'ratio']
    : operation === 'table.lookup' ? ['table', 'table']
    : operation === 'allocate.table' || operation === 'group.sum.table' ? ['money', 'table']
    : ['allocate', 'lookup', 'group.sum', 'publish'].includes(operation) ? ['money']
    : operation.startsWith('table.') || operation === 'generator.draw' || operation === 'source' ? ['table'] : [];
  const inputPorts = props.node ? inputs : inputTypes.map((type, index): Port => ({
    id: `in-${index + 1}` as PortId, label: `Input ${index + 1}`, type, direction: 'input',
  }));
  const outputPort = props.node?.ports.find(port => port.direction === 'output') ??
    { id: 'out' as PortId, label: 'Output', direction: 'output' as const, type: tableOutput(operation) ? 'table' as const : 'ratio' as const };
  const [name, setName] = createSignal(props.node?.label ?? label);
  const [programId, setProgramId] = createSignal(existing?.id ?? props.project.programs.find(program =>
    program.kind === (operation === 'generator.draw' ? 'stochastic' : operation === 'consume' ? 'policy' : 'commercial'))?.id ?? '');
  const [kind, setKind] = createSignal<Program['kind']>(operation === 'generator.draw' ? 'stochastic' : operation === 'consume' ? 'policy' : 'commercial');
  const [output, setOutput] = createSignal(outputPort.type);
  const [parameters, setParameters] = createSignal(JSON.stringify(props.node?.execution?.params ?? defaults ?? {}, null, 2));
  const [generator, setGenerator] = createSignal(props.node?.references.find(ref => ref.kind === 'generator')?.id ?? props.project.generators?.[0]?.id ?? '');
  const [stream, setStream] = createSignal(props.node?.execution?.generator?.stream ?? props.id);
  const [message, setMessage] = createSignal('');
  const [bindings, setBindings] = createSignal(inputPorts.map(port => {
    if (props.node?.execution?.tableInput?.port === port.id) return JSON.stringify({ table: props.node.execution.tableInput.table });
    const edge = existing?.edges.find(edge => edge.to.node === props.id && edge.to.port === port.id);
    if (edge) return JSON.stringify(edge.from);
    return !props.node && port.type === 'table' && props.activeTable ? JSON.stringify({ table: props.activeTable }) : '';
  }));
  const currentProgram = () => props.project.programs.find(program => program.id === programId());
  const newProgramId = crypto.randomUUID() as ProgramId;
  function apply() {
    try {
      const params = JSON.parse(parameters()) as NonNullable<Node['execution']>['params'];
      if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error('Parameters must be a JSON object.');
      if (!name().trim()) throw new Error('Enter a node name.');
      const program = currentProgram() ?? { id: newProgramId, kind: kind(), nodes: [], edges: [] };
      const edges: Edge[] = [];
      let tableInput: NonNullable<Node['execution']>['tableInput'];
      const ports = inputPorts.map((port, index): Port => {
        if (!bindings()[index]) throw new Error(`Connect ${port.label}.`);
        const binding: Connection = JSON.parse(bindings()[index]);
        if ('table' in binding) {
          if (tableInput) throw new Error('Connect additional tables through a Table view node.');
          tableInput = { port: port.id, table: binding.table };
          return { ...port, type: 'table' };
        }
        const from = program.nodes.find(node => node.id === binding.node)?.ports.find(item => item.id === binding.port && item.direction === 'output');
        if (!from) throw new Error('Select an output in this program.');
        const previous = program.edges.find(edge => edge.to.node === props.id && edge.to.port === port.id &&
          edge.from.node === binding.node && edge.from.port === binding.port);
        edges.push(previous ?? { id: crypto.randomUUID() as EdgeId, from: binding, to: { node: props.id, port: port.id } });
        return { ...port, type: from.type };
      });
      if (operation === 'generator.draw' && (!generator() || !stream().trim())) throw new Error('Choose a generator and stream.');
      props.save({
        id: props.id, label: name().trim(), operation,
        ports: [...ports, { ...outputPort, type: output() }],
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
    <h2>{label}</h2>
    <label>Node name <input value={name()} autofocus onInput={event => setName(event.currentTarget.value)} /></label>
    <Show when={!existing}>
      <label>Program <select value={programId()} onChange={event => setProgramId(event.currentTarget.value)}>
        <option value="">New program</option>
        <For each={props.project.programs}>{program => <option value={program.id}>{program.kind} · {program.nodes[0]?.label ?? program.id}</option>}</For>
      </select></label>
      <Show when={!currentProgram()}><label>Program kind <select value={kind()} onChange={event => setKind(event.currentTarget.value as Program['kind'])}>
        <option value="commercial">Commercial</option><option value="stochastic">Stochastic</option><option value="policy">Policy</option>
      </select></label></Show>
    </Show>
    <For each={inputPorts}>{(port, index) => <label>{port.label}
      <select value={bindings()[index()]} onChange={event => {
        const value = event.currentTarget.value;
        setBindings(current => current.map((old, position) => position === index() ? value : old));
      }}>
        <option value="">Select input</option>
        <Show when={port.type === 'table'}><For each={props.project.tables}>{table =>
          <option value={JSON.stringify({ table: table.id })}>{table.label} (table)</option>
        }</For></Show>
        <For each={currentProgram()?.nodes.filter(node => node.id !== props.id)}>{node =>
          <For each={node.ports.filter(item => item.direction === 'output' && (port.type === 'table' ? item.type === 'table' : item.type !== 'table'))}>{item =>
            <option value={JSON.stringify({ node: node.id, port: item.id })}>{node.label} · {item.label}</option>
          }</For>
        }</For>
      </select>
    </label>}</For>
    <label>Output type <select value={output()} onChange={event => setOutput(event.currentTarget.value as PortType)}>
      <For each={tableOutput(operation) ? ['table'] : numericTypes}>{type => <option value={type}>{type}</option>}</For>
    </select></label>
    <Show when={operation === 'generator.draw'}>
      <label>Generator <select value={generator()} onChange={event => setGenerator(event.currentTarget.value)}>
        <option value="">Select generator</option>
        <For each={props.project.generators}>{asset => <option value={asset.id}>{asset.label}</option>}</For>
      </select></label>
      <label>Stream ID <input value={stream()} onInput={event => setStream(event.currentTarget.value)} /></label>
    </Show>
    <Show when={operation === 'publish' || defaults || Object.keys(props.node?.execution?.params ?? {}).length}>
      <label>Parameters (JSON) <textarea rows="8" value={parameters()} onInput={event => setParameters(event.currentTarget.value)} /></label>
      <Show when={operation.startsWith('table.') || operation === 'source'}>
        <details><summary>Table and column IDs</summary><For each={props.project.tables}>{table =>
          <p>{table.label} ({table.id}) · {table.columns.map(column => `${column.label} (${column.id})`).join(', ')}</p>
        }</For></details>
      </Show>
    </Show>
    <p role="status" aria-label="Operator configuration">{message()}</p>
    <button onClick={apply}>Apply operator</button>
    <Show when={props.cancel}><button onClick={props.cancel}>Cancel</button></Show>
  </section>;
}

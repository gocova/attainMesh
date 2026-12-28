import { createSampleDraft } from '../../src/services/fixture.ts';
import { seedTableGraph, getTableRevision } from '../../src/model/table-graph.ts';

export function pairedPolicyFixture(scenario = 'test') {
  const draft = createSampleDraft();
  const roster = draft.project.tables[0];
  const rows = [
    { key: '001', cells: { 'source-id': '001', quota: 100 } },
    { key: '002', cells: { 'source-id': '002', quota: 200 } },
    { key: '003', cells: { 'source-id': '003', quota: 100 } },
  ];
  const ratio = structuredClone(draft.project.programs[1].nodes[0]);
  ratio.execution.generator.overrides = scenario !== 'test' ? [] : [
    { source: '002', fields: [{ path: [], kind: 'fixed', parameters: { value: 1.2 } }] },
    { source: '003', fields: [{ path: [], kind: 'fixed', parameters: { value: 1 } }] },
  ];
  const port = (id, direction, type) => ({ id, label: id, direction, type });
  const node = (id, operation, types, output, params) => ({
    id, label: id, operation, ports: [...types.map((type, i) => port('in' + i, 'input', type)), port('out', 'output', output)],
    references: [], execution: { params },
  });
  const edge = (id, from, output, to, input) => ({ id, from: { node: from, port: output }, to: { node: to, port: input } });
  const quota = draft.project.programs[0].nodes[0];
  const publishRatio = node('published-ratio', 'publish', ['ratio'], 'ratio', { publicationName: 'attainment', publicationScope: 'employee' });
  const commercial = { id: 'commercial', kind: 'stochastic', nodes: [quota, ratio, publishRatio],
    edges: [edge('publish-ratio', ratio.id, 'attainment-value', publishRatio.id, 'in0')] };
  const consume = node('consumed', 'consume', [], 'ratio', { publicationName: 'attainment', publicationScope: 'employee' });
  const policyNodes = [consume], policyEdges = [];
  function constant(id, value) { policyNodes.push(node(id, 'constant', [], 'ratio', { constant: { value, unit: 'ratio' } })); }
  for (const [id, value] of [['gate', 0.8], ['one', 1], ['low-slope', 0.75], ['mid-slope', 2], ['high-slope', 1.5], ['offset-one', 1], ['offset-half', 0.5]]) constant(id, value);
  function operation(id, operation, left, right) {
    const types = right ? ['ratio', 'ratio'] : ['ratio'];
    policyNodes.push(node(id, operation, types, 'ratio'));
    policyEdges.push(edge(id + '-left', left, 'out', id, 'in0'));
    if (right) policyEdges.push(edge(id + '-right', right, 'out', id, 'in1'));
    return id;
  }
  const low = operation('low', 'multiply', consume.id, 'low-slope');
  const middle = operation('middle', 'subtract', operation('middle-product', 'multiply', consume.id, 'mid-slope'), 'offset-one');
  const high = operation('high', 'subtract', operation('high-product', 'multiply', consume.id, 'high-slope'), 'offset-half');
  const atOne = operation('at-one', 'lte', consume.id, 'one');
  const atGate = operation('at-gate', 'lte', consume.id, 'gate');
  function choose(id, condition, yes, no) {
    policyNodes.push(node(id, 'select', ['ratio', 'ratio', 'ratio'], 'ratio'));
    [condition, yes, no].forEach((source, i) => policyEdges.push(edge(id + i, source, 'out', id, 'in' + i)));
    return id;
  }
  const factor = choose('factor', atGate, low, choose('mid-high', atOne, middle, high));
  const target = { id: 'target', label: 'Target', operation: 'table.column',
    ports: [port('table', 'input', 'table'), port('out', 'output', 'money')], references: [],
    execution: { tableInput: { port: 'table', table: roster.id }, params: { column: 'target' } } };
  policyNodes.push(target);
  const payout = node('payout', 'multiply', ['ratio', 'money'], 'money');
  policyNodes.push(payout);
  policyEdges.push(edge('payout-factor', factor, 'out', payout.id, 'in0'), edge('payout-target', target.id, 'out', payout.id, 'in1'));
  function add(nodes, edges, graphNode, sources) {
    nodes.push(graphNode);
    sources.forEach(([from, output], i) => edges.push(edge(graphNode.id + '-' + i, from, output, graphNode.id, 'in' + i)));
    return graphNode.id;
  }
  const commercialOp = (id, operation, types, output, sources, params) =>
    add(commercial.nodes, commercial.edges, node(id, operation, types, output, params), sources);
  const policyOp = (id, operation, types, output, sources, params) =>
    add(policyNodes, policyEdges, node(id, operation, types, output, params), sources.map(source => [source, 'out']));
  const realized = commercialOp('realized', 'multiply', ['money', 'ratio'], 'money',
    [[quota.id, 'quota-value'], [publishRatio.id, 'out']]);
  commercialOp('employee-published-revenue', 'publish', ['money'], 'money', [[realized, 'out']],
    { publicationScope: 'employee', publicationName: 'revenue' });
  commercialOp('employee-published-quota', 'publish', ['money'], 'money', [[quota.id, 'quota-value']],
    { publicationScope: 'employee', publicationName: 'quota' });
  const scopeLinks = (id, keys) => ({ target: { id, keys: ['all'] }, missing: 'null',
    links: keys.map(source => ({ source, target: 'all', weight: 1 })) });
  const all = ['001', '002', '003'];
  function publishScope(scope, keys) {
    const relationship = scopeLinks('payable', keys);
    const amount = commercialOp(scope + '-amount', 'group.sum', ['money'], 'money', [[realized, 'out']], { relationship });
    const capacity = commercialOp(scope + '-quota', 'group.sum', ['money'], 'money', [[quota.id, 'quota-value']], { relationship });
    const attainment = commercialOp(scope + '-ratio', 'divide', ['money', 'money'], 'ratio', [[amount, 'out'], [capacity, 'out']]);
    const publish = (name, type, source) => commercialOp(scope + '-published-' + name, 'publish', [type], type,
      [[source, 'out']], { publicationScope: scope, publicationName: name });
    publish('revenue', 'money', amount);
    publish('quota', 'money', capacity);
    publish('attainment', 'ratio', attainment);
  }
  publishScope('team', all.slice(0, 2));
  publishScope('region', all);
  const consumeMetric = (scope, name, type) => policyOp('import-' + scope + '-' + name, 'consume', [], type, [],
    { publicationScope: scope, publicationName: name });
  const factorFor = (scope) => {
    const metric = consumeMetric(scope, 'attainment', 'ratio');
    const formula = (name, op, x, y) => operation(scope + '-' + name, op, x, y);
    const lower = formula('low', 'multiply', metric, 'low-slope');
    const middle = formula('middle', 'subtract', formula('middle-product', 'multiply', metric, 'mid-slope'), 'offset-one');
    const upper = formula('upper', 'subtract', formula('high-product', 'multiply', metric, 'high-slope'), 'offset-half');
    return choose(scope + '-factor', formula('at-gate', 'lte', metric, 'gate'), lower,
      choose(scope + '-middle-high', formula('at-one', 'lte', metric, 'one'), middle, upper));
  };
  const managerTarget = policyOp('manager-target', 'constant', [], 'money', [], { constant: { value: 6, unit: 'USD' } });
  const financialTarget = policyOp('financial-target', 'constant', [], 'ratio', [], { constant: { value: 0.09, unit: 'ratio' } });
  const employeeTotal = policyOp('employee-total', 'group.sum', ['money'], 'money', [payout.id],
    { relationship: scopeLinks('payable', all) });
  const teamPayout = policyOp('team-payout', 'multiply', ['money', 'ratio'], 'money', [managerTarget, factorFor('team')]);
  const regionPayout = policyOp('region-payout', 'multiply', ['money', 'ratio'], 'money', [managerTarget, factorFor('region')]);
  const revenue = consumeMetric('region', 'revenue', 'money');
  const targetSpend = policyOp('target-spend', 'multiply', ['money', 'ratio'], 'money', [revenue, financialTarget]);
  const withoutTeam = policyOp('without-team', 'add', ['money', 'money'], 'money', [employeeTotal, regionPayout]);
  const total = policyOp('total-payout', 'add', ['money', 'money'], 'money', [withoutTeam, teamPayout]);
  for (const [variant, amount] of [['standard', total], ['disabled', withoutTeam]]) {
    policyOp(variant + '-ratio', 'divide', ['money', 'money'], 'ratio', [amount, revenue]);
    policyOp(variant + '-exposure', 'subtract', ['money', 'money'], 'money', [amount, targetSpend]);
  }
  // The contrasting policy has its own node identities and consumes the same publications.
  const required = new Set(['without-team', 'disabled-ratio', 'disabled-exposure']);
  const pending = [...required];
  while (pending.length) {
    const target = pending.pop();
    for (const edge of policyEdges.filter(edge => edge.to.node === target)) {
      if (required.has(edge.from.node)) continue;
      required.add(edge.from.node);
      pending.push(edge.from.node);
    }
  }
  const variantId = id => 'variant-' + id;
  const alternative = {
    id: 'policy-without-team', kind: 'policy',
    nodes: policyNodes.filter(node => required.has(node.id)).map(node => ({ ...node, id: variantId(node.id) })),
    edges: policyEdges.filter(edge => required.has(edge.to.node)).map(edge => ({
      id: variantId(edge.id), from: { ...edge.from, node: variantId(edge.from.node) },
      to: { ...edge.to, node: variantId(edge.to.node) },
    })),
  };
  const disabledResults = new Set(['disabled-ratio', 'disabled-exposure']);
  const policy = { id: 'policy', kind: 'policy',
    nodes: policyNodes.filter(node => !disabledResults.has(node.id)),
    edges: policyEdges.filter(edge => !disabledResults.has(edge.to.node)),
  };
  const table = { ...roster, columns: [...roster.columns, { id: 'target', label: 'Target', type: 'money', currency: 'USD' }],
    rows: rows.map((row, i) => ({ ...row, cells: { ...row.cells, target: [6, 12, 6][i] } })) };
  const defaultAttainment = scenario === 'baseline' ? 1 : scenario === 'zero-revenue' ? 0 : 0.5;
  const project = { ...draft.project, tables: [table], programs: [commercial, policy, alternative],
    generators: [{ ...draft.project.generators[0], distribution: { kind: 'fixed', parameters: { value: defaultAttainment } } }] };
  let id = 0;
  const seeded = seedTableGraph({ ...draft, project }, () => `policy-fixture-${++id}`);
  const revision = getTableRevision(seeded, table.id);
  return { seeded, table, revision };
}

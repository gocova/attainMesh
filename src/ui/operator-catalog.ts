import type { TableCommand } from '../model/table.ts';

export const tableCommandDrafts = {
  'table.range': { kind: 'range', row: 0, column: 0, values: [] },
  'table.add-row': { kind: 'add-row', rowId: '' },
  'table.remove-row': { kind: 'remove-row', rowId: '' },
  'table.select': { kind: 'select', columns: [] },
  'table.filter': { kind: 'filter', column: '', operator: 'eq' as const, value: '' },
  'table.add-column': { kind: 'add-column', id: '', label: '', type: 'text' },
  'table.calculate-column': { kind: 'calculate-column', id: '', label: '', formula: { version: 1, expression: { kind: 'fixed', type: 'ratio', value: 0 } } },
  'table.rename-column': { kind: 'rename-column', id: '', label: '' },
  'table.remove-column': { kind: 'remove-column', id: '' },
  'table.change-type': { kind: 'change-type', id: '', type: 'text' },
} satisfies Record<string, { kind: TableCommand['kind'] } & Record<string, unknown>>;

export function tableCommandDraft(operation: string) {
  return Object.hasOwn(tableCommandDrafts, operation) ? tableCommandDrafts[operation as keyof typeof tableCommandDrafts] : undefined;
}

export const entityInputOperators = new Set(['allocate', 'allocate.table', 'group.sum', 'group.sum.table', 'lookup']);

const labels: Record<string, string> = {
  source: 'Numeric source', select: 'Conditional select', 'table.select': 'Select columns',
  'table.source': 'Table source', 'table.column': 'Project column', 'generator.draw': 'Generator draw',
  'group.sum': 'Grouped sum', 'group.sum.table': 'Grouped sum from table',
  'allocate.table': 'Allocate from table', 'table.lookup': 'Table lookup',
  'table.group-by': 'Group by', 'table.edit-cells': 'Edit cells', 'table.range': 'Edit range', 'table.view': 'Table view',
  'table.calculate-column': 'Calculated column',
  'table.resize': 'Resize Table', 'table.join': 'Join Tables',
};

export const operatorGroups = [
  { label: 'Sources and output', color: '#0f766e', operations: ['source', 'constant', 'table.column', 'table.source', 'table.view', 'publish'] },
  { label: 'Math', color: '#1d4ed8', operations: ['add', 'subtract', 'multiply', 'divide', 'max'] },
  { label: 'Logic', color: '#7c3aed', operations: ['gt', 'gte', 'lt', 'lte', 'eq', 'select'] },
  { label: 'Allocation and lookup', color: '#b45309', operations: ['generator.draw', 'allocate', 'group.sum', 'allocate.table', 'group.sum.table', 'lookup', 'table.lookup', 'consume'] },
  { label: 'Rows and columns', color: '#be123c', operations: ['table.resize', 'table.join', 'table.concat', 'table.range', 'table.edit-cells', 'table.add-row', 'table.remove-row', 'table.select', 'table.filter', 'table.sort-rows', 'table.group-by', 'table.add-column', 'table.calculate-column', 'table.generate-column', 'table.rename-column', 'table.remove-column', 'table.change-type'] },
].map(group => ({
  label: group.label,
  items: group.operations.map(operation => ({
    operation, color: group.color,
    label: labels[operation] ?? operation.replace(/^table\./, '').replaceAll('-', ' ').replace(/^./, char => char.toUpperCase()),
  })),
}));

export const operatorCatalog = operatorGroups.flatMap(group => group.items);
const operatorsByName = new Map(operatorCatalog.map(item => [item.operation, item]));
export const operatorDetails = (operation: string) => operatorsByName.get(operation);

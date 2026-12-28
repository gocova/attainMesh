import { unifiedOperators } from '../core/unified.ts';
import type { TableCommand } from '../model/table.ts';

export const tableCommandDrafts = {
  'table.range': { kind: 'range', row: 0, column: 0, values: [] },
  'table.add-row': { kind: 'add-row', key: '', rowId: '' },
  'table.remove-row': { kind: 'remove-row', rowId: '' },
  'table.select': { kind: 'select', columns: [] },
  'table.filter': { kind: 'filter', column: '', operator: 'eq' as const, value: '' },
  'table.add-column': { kind: 'add-column', id: '', label: '', type: 'text' },
  'table.calculate-column': { kind: 'calculate-column', id: '', label: '', left: '', right: '', operation: 'add' },
  'table.rename-column': { kind: 'rename-column', id: '', label: '' },
  'table.remove-column': { kind: 'remove-column', id: '' },
  'table.change-type': { kind: 'change-type', id: '', type: 'text' },
} satisfies Record<string, { kind: TableCommand['kind'] } & Record<string, unknown>>;

export function tableCommandDraft(operation: string) {
  return Object.hasOwn(tableCommandDrafts, operation) ? tableCommandDrafts[operation as keyof typeof tableCommandDrafts] : undefined;
}

const icons: Record<string, string> = {
  source: '↧', add: '+', subtract: '−', multiply: '×', divide: '÷', max: '↑',
  gt: '>', gte: '≥', lt: '<', lte: '≤', eq: '=', select: '⑂', constant: '#',
  'table.source': '▦', 'table.column': '▥', 'generator.draw': '⚄',
  allocate: '⇶', 'group.sum': 'Σ', 'allocate.table': '⇉', 'group.sum.table': '∑',
  lookup: '↪', 'table.lookup': '⋈', 'table.view': '▤', publish: '↗', consume: '↙',
  'table.range': '▧', 'table.add-row': '⊞', 'table.remove-row': '⊟', 'table.select': '⇄',
  'table.filter': '▽', 'table.group-by': '∑', 'table.add-column': '⊕',
  'table.calculate-column': 'ƒ', 'table.rename-column': '✎', 'table.remove-column': '⊖', 'table.change-type': 'Aa',
};
const labels: Record<string, string> = {
  source: 'Numeric source', select: 'Conditional select', 'table.select': 'Select columns',
  'table.source': 'Table source', 'table.column': 'Project column', 'generator.draw': 'Generator draw',
  'group.sum': 'Grouped sum', 'group.sum.table': 'Grouped sum from table',
  'allocate.table': 'Allocate from table', 'table.lookup': 'Table lookup',
  'table.group-by': 'Group by', 'table.range': 'Edit range', 'table.view': 'Table view',
};
export const operatorCatalog = [...unifiedOperators.keys()].map(operation => ({
  operation, icon: icons[operation] ?? '◇',
  label: labels[operation] ?? operation.replace(/^table\./, '').replaceAll('-', ' ').replace(/^./, char => char.toUpperCase()),
}));

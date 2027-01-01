import type { Column, InputTable } from '../model/project.ts';
import type { GroupByAggregateOperation } from '../model/table.ts';

/** Shared Group by function labels for the Inspector and inline table editors. */
export const groupByOperationOptions: readonly { readonly value: GroupByAggregateOperation; readonly label: string }[] = [
  { value: 'count', label: 'Row count' },
  { value: 'sum', label: 'Sum' },
  { value: 'average', label: 'Average' },
  { value: 'min', label: 'Minimum' },
  { value: 'max', label: 'Maximum' },
];

/** Sum, Average, Minimum and Maximum all consume ratio or money measures. */
export function groupByMeasureColumns(input: InputTable | undefined): readonly Column[] {
  return input?.columns.filter(column => column.type === 'money' || column.type === 'ratio') ?? [];
}

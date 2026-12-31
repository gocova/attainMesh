import { allocateColumnBuffers, validAxis } from '../columnar.ts';
import { validateFormulaPayload } from '../formula.ts';
import { validateColumnCalculations } from '../../model/table.ts';
import type { Column } from '../../model/project.ts';
import type { TableSchema } from '../../model/value-schema.ts';
import {
  defineOperator, error, getTable, isRecord, parseError, parseNoParams, parseOk, sameSchema, schemaForTable,
  type OperatorDefinition, type ParseResult,
} from '../operator-contract.ts';

function isFormulaVariable(value: unknown): boolean {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id || typeof value.name !== 'string') return false;
  if (value.type === 'number' || value.type === 'percentage') return typeof value.value === 'number' && Number.isFinite(value.value);
  if (value.type === 'boolean') return typeof value.value === 'boolean';
  if (value.type === 'text') return typeof value.value === 'string';
  return false;
}

function formulaColumnPayload(column: Record<string, unknown>): unknown {
  if (Object.hasOwn(column, 'formula')) return column.formula;
  const calculation = column.calculation;
  if (isRecord(calculation) && (Object.hasOwn(calculation, 'version') || Object.hasOwn(calculation, 'expression'))) return calculation;
  return undefined;
}

function isSourceColumn(column: unknown): boolean {
  if (!isRecord(column) || typeof column.id !== 'string' || !column.id || typeof column.label !== 'string') return false;
  const { calculation, formula } = column;
  if (calculation !== undefined && formula !== undefined) return false;
  const payload = formulaColumnPayload(column);
  if (payload !== undefined) {
    if (column.worldVarying || !validateFormulaPayload(payload).ok) return false;
    if (column.formulaVariables !== undefined) {
      if (!Array.isArray(column.formulaVariables) || !column.formulaVariables.every(isFormulaVariable)) return false;
      const ids = column.formulaVariables.map(variable => variable.id);
      if (new Set(ids).size !== ids.length) return false;
    }
  } else if (column.formulaVariables !== undefined) {
    return false;
  }
  return (column.type === 'text' || column.type === 'boolean' || column.type === 'ratio' ||
      (column.type === 'money' && typeof column.currency === 'string')) &&
    (payload !== undefined || calculation === undefined || (isRecord(calculation) && typeof calculation.left === 'string' &&
      typeof calculation.right === 'string' && ['add', 'subtract', 'multiply', 'divide'].some(operation => operation === calculation.operation))) &&
    (column.worldVarying === undefined || column.worldVarying === true) &&
    (column.worldNullable === undefined || column.worldNullable === true) &&
    (column.internal === undefined || column.internal === true);
}

function isTableSchema(schema: unknown): schema is TableSchema {
  return isRecord(schema) && schema.kind === 'table' && typeof schema.tableId === 'string' &&
    Array.isArray(schema.rows) && Array.isArray(schema.columns) &&
    schema.columns.every(isSourceColumn) &&
    (schema.keyColumn === undefined || typeof schema.keyColumn === 'string') &&
    (schema.optionalKeyColumn === undefined || typeof schema.optionalKeyColumn === 'string') &&
    (schema.grain === undefined || schema.grain === 'group') &&
    (schema.world === undefined || validAxis(schema.world)) &&
    (schema.dynamicRows === undefined || typeof schema.dynamicRows === 'boolean') &&
    (schema.rowSetKind === undefined || ['subset', 'grouped', 'joined', 'permutation'].some(kind => kind === schema.rowSetKind));
}

function parseTableSourceParams(raw: unknown): ParseResult<{ readonly source: string; readonly tableSchema: TableSchema }> {
  if (!isRecord(raw) || typeof raw.source !== 'string' || !raw.source || !isTableSchema(raw.tableSchema)) {
    return parseError('invalid-table-source', 'Table source requires a binding and schema and no inputs.');
  }
  const invalidCalculation = validateColumnCalculations(raw.tableSchema.columns as readonly Column[]);
  if (invalidCalculation) return parseError('invalid-table-source', invalidCalculation);
  return parseOk(raw as { readonly source: string; readonly tableSchema: TableSchema });
}

const tableSourceDefinition: OperatorDefinition<'table.source'> = defineOperator({
  id: 'table.source', capabilities: {}, parseParams: parseTableSourceParams,
  infer(node) { return node.params.tableSchema; },
  validate(node) {
    return node.inputs.length ? [error(node, 'invalid-table-source', 'Table source requires a binding and schema and no inputs.')] : [];
  },
  prepare(node, schema, sources) {
    if (schema.kind === 'table' && schema.columns.some(column => column.worldVarying)) {
      throw new Error('A generated column must execute from its lineage.');
    }
    const value = sources.get(node.params.source);
    if (!value || value.kind !== 'table' || !sameSchema(schema, schemaForTable(value.table))) {
      throw new Error('Table source does not match its schema.');
    }
    return value;
  },
  execute(_node, _inputs, _schema, prepared) {
    if (!prepared) throw new Error('Table source has not been prepared.');
    return prepared;
  },
});

const tableViewDefinition: OperatorDefinition<'table.view'> = defineOperator({
  id: 'table.view',
  capabilities: { acceptsWorldTable: true },
  parseParams: raw => parseNoParams(raw, 'invalid-table-view', 'A table view requires one table input.'),
  infer(_node, inputs) { return inputs[0]?.kind === 'table' ? inputs[0] : undefined; },
  validate(node, inputs) {
    return node.inputs.length === 1 && inputs[0]?.kind === 'table'
      ? [] : [error(node, 'invalid-table-view', 'A table view requires one table input.')];
  },
  execute(_node, inputs) {
    const input = inputs[0];
    if (input?.kind !== 'table') throw new Error('Expected a table input.');
    return input;
  },
});

function parseProjectionParams(raw: unknown): ParseResult<{ readonly column: import('../../model/project.ts').ColumnId }> {
  if (!isRecord(raw) || typeof raw.column !== 'string' || !raw.column) {
    return parseError('invalid-projection', 'Select a numeric column from one table input.');
  }
  return parseOk(raw as { readonly column: import('../../model/project.ts').ColumnId });
}

function inferProjection(node: import('../operator-contract.ts').RuntimeNode<'table.column'>, inputs: readonly import('../operator-contract.ts').UnifiedSchema[]) {
  const table = getTable(inputs[0]);
  const column = table?.columns.find(c => c.id === node.params.column);
  if (!table || !column || (column.type !== 'money' && column.type !== 'ratio')) return;
  return {
    kind: 'column' as const,
    column: {
      type: 'number' as const, storage: 'float64' as const,
      unit: column.type === 'money' ? column.currency : 'ratio',
      nullable: !column.worldVarying || !!column.worldNullable,
      entity: { id: table.tableId, keys: table.rows },
      ...(column.worldVarying && { world: table.world }),
    },
  };
}

const projectionDefinition: OperatorDefinition<'table.column'> = defineOperator({
  id: 'table.column',
  capabilities: { acceptsWorldTable: true, borrowsWorldColumn: true },
  parseParams: parseProjectionParams,
  infer: inferProjection,
  validate(node, inputs) {
    return node.inputs.length === 1 && inferProjection(node, inputs)
      ? [] : [error(node, 'invalid-projection', 'Select a numeric column from one table input.')];
  },
  execute(node, inputs, schema, _prepared, _cache, allocate = allocateColumnBuffers) {
    const input = inputs[0];
    if (input?.kind !== 'table' || schema.kind !== 'column') throw new Error('Expected a table and numeric output.');
    if (schema.column.world) {
      const generated = input.worldColumns?.get(node.params.column);
      if (!generated) throw new Error('Generated column buffer is unavailable.');
      return { kind: 'column', column: generated };
    }
    const { values, validity } = allocate(schema.column);
    input.table.rows.forEach((row, index) => {
      const value = row.cells[node.params.column];
      if (value == null) return;
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Table contains an invalid numeric value.');
      values[index] = value;
      validity[index] = 1;
    });
    return { kind: 'column', column: { schema: schema.column, values, validity, ownership: 'produced' } };
  },
});

export const tableSourceDefinitions = {
  'table.source': tableSourceDefinition,
  'table.view': tableViewDefinition,
  'table.column': projectionDefinition,
};

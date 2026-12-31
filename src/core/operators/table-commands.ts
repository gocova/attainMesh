import {
  applyTableCommand, calculationWarnings, decodeCalculateColumnPayload, describeTableCommand, isCalculatedColumn,
  prepareWorldCalculation, prepareWorldRecalculations, preserveTableWarnings, preserveWorldCalculationWarnings, type TableCommand,
} from '../../model/table.ts';
import type { ProjectVariable } from '../../model/project.ts';
import {
  defineOperator, error, getTable, isRecord, parseError, parseOk, retainWorldColumns, tableWork,
  type OperatorDefinition, type OperatorParams, type ParseResult,
} from '../operator-contract.ts';

type CommandKind = Exclude<TableCommand['kind'], 'join' | 'concat' | 'generate-column' | 'calculate-column'>;

const warningKinds = new Set<CommandKind>(['range', 'edit-cells', 'add-row']);

const isCellText = (value: unknown) => value === null || typeof value === 'string';

// The schema validator handles table-dependent rules. Check payload fields that it
// doesn't read, including values that would otherwise be coerced during execution.
function commandPayloadProblem(kind: CommandKind, command: Record<string, unknown>): string | undefined {
  switch (kind) {
    case 'range':
      if (!Array.isArray(command.values) || !command.values.every(row => Array.isArray(row) && row.every(isCellText))) {
        return 'Enter a rectangular range of text or null values.';
      }
      if (command.visibleOnly !== undefined && command.visibleOnly !== true) return 'Invalid range visibility setting.';
      break;
    case 'resize':
      if (typeof command.id !== 'string' ||
          (command.visibleOnly !== undefined && command.visibleOnly !== true) ||
          (command.blankKeys !== undefined && command.blankKeys !== true)) return 'Invalid table resize settings.';
      break;
    case 'add-row':
      if (command.key !== undefined && typeof command.key !== 'string') return 'Every row requires a nonempty text key.';
      if (command.values !== undefined && (!isRecord(command.values) || !Object.values(command.values).every(isCellText))) {
        return 'Row values must be text or null.';
      }
      break;
    case 'add-column':
      if (command.currency !== undefined && typeof command.currency !== 'string') return 'Enter a three-letter currency code.';
      if (command.initializeNulls !== undefined && typeof command.initializeNulls !== 'boolean') return 'Invalid column initialization setting.';
      // The following cases share the authored column label field.
    case 'rename-column':
      if (typeof command.label !== 'string') return 'Column name must be text.';
      break;
  }
}

function parseCommandParams<K extends CommandKind>(kind: K, raw: unknown): ParseResult<{ readonly command: Extract<TableCommand, { readonly kind: K }> }> {
  if (!isRecord(raw) || !isRecord(raw.command)) {
    return parseError('invalid-table-command', 'A table command needs one table input and parameters.');
  }
  if (raw.command.kind !== kind) {
    return parseError('invalid-table-command', 'Operator and command do not match.');
  }
  const problem = commandPayloadProblem(kind, raw.command);
  if (problem) return parseError('invalid-table-command', problem);
  return parseOk(raw as { readonly command: Extract<TableCommand, { readonly kind: K }> });
}

function isProjectVariable(value: unknown): value is ProjectVariable {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id || typeof value.name !== 'string' ||
      !['number', 'percentage', 'boolean', 'text'].includes(String(value.type))) return false;
  if (value.type === 'number' || value.type === 'percentage') return typeof value.value === 'number' && Number.isFinite(value.value);
  if (value.type === 'boolean') return typeof value.value === 'boolean';
  return typeof value.value === 'string';
}

function parseCalculateColumnParams(raw: unknown): ParseResult<{
  readonly command: Extract<TableCommand, { readonly kind: 'calculate-column' }>;
  readonly variables?: readonly ProjectVariable[];
}> {
  if (!isRecord(raw) || !isRecord(raw.command) || raw.command.kind !== 'calculate-column') {
    return parseError('invalid-table-command', 'A calculate-column operator needs one input, a command and optional formula variables.');
  }
  const command = raw.command;
  if (typeof command.id !== 'string' || !command.id || typeof command.label !== 'string') {
    return parseError('invalid-table-command', 'A calculation needs an output identity and name.');
  }
  const decoded = decodeCalculateColumnPayload(command);
  if (!decoded.ok) return parseError(decoded.code, decoded.message);
  if (raw.variables !== undefined && (!Array.isArray(raw.variables) || !raw.variables.every(isProjectVariable) ||
      new Set(raw.variables.map(variable => variable.id)).size !== raw.variables.length)) {
    return parseError('invalid-table-command', 'Formula variables must be typed project settings with unique IDs.');
  }
  return parseOk(raw as {
    readonly command: Extract<TableCommand, { readonly kind: 'calculate-column' }>;
    readonly variables?: readonly ProjectVariable[];
  });
}

function tableCommandDefinition<K extends CommandKind>(kind: K): OperatorDefinition<`table.${K}`> {
  const id = `table.${kind}` as const;
  return defineOperator<`table.${K}`>({
    id,
    capabilities: {
      acceptsWorldTable: true,
      ...(warningKinds.has(kind) ? {
        tableWarnings: (_node, table) => calculationWarnings(table),
      } : {}),
    },
    parseParams: raw => parseCommandParams(kind, raw) as ParseResult<OperatorParams[`table.${K}`]>,
    infer(node, inputs) {
      const input = getTable(inputs[0]);
      if (!input) return;
      // Validation already checked addresses. A cell edit leaves the table shape intact.
      const schema = kind === 'edit-cells' ? input : describeTableCommand(input, node.params.command);
      return schema.columns.some(column => column.worldVarying) ? schema : { ...schema, world: undefined };
    },
    validate(node, inputs) {
      const input = getTable(inputs[0]);
      if (node.inputs.length !== 1 || !input) {
        return [error(node, 'invalid-table-command', 'A table command needs one table input and parameters.')];
      }
      try {
        describeTableCommand(input, node.params.command);
        return [];
      } catch (cause) {
        return [error(node, 'invalid-table-command', cause instanceof Error ? cause.message : 'Invalid table command.')];
      }
    },
    execute(node, inputs, schema, _prepared, cache, allocate, allocateRowIndices = length => new Uint32Array(length)) {
      const input = inputs[0];
      if (input?.kind !== 'table' || schema.kind !== 'table') throw new Error('Expected a table input.');
      if ((kind === 'edit-cells' || kind === 'range') && schema.world && input.worldColumns &&
          schema.columns.some(column => column.worldVarying && isCalculatedColumn(column))) {
        const { table, recalculations } = tableWork(cache, node, [input.table], () => {
          const table = applyTableCommand(input.table, node.params.command);
          const recalculations = table === input.table ? [] : prepareWorldRecalculations(table, { id: table.id, keys: schema.rows });
          return { table, recalculations };
        });
        preserveWorldCalculationWarnings(input.table, table);
        const worldColumns = new Map(input.worldColumns);
        for (const { id, evaluate } of recalculations) worldColumns.set(id, evaluate(worldColumns, schema.world, allocate));
        return { kind: 'table', table, worldColumns };
      }
      const table = tableWork(cache, node, [input.table], () => applyTableCommand(input.table, node.params.command));
      preserveWorldCalculationWarnings(input.table, table);
      return retainWorldColumns(input, table, allocateRowIndices);
    },
  });
}

const calculateColumnDefinition: OperatorDefinition<'table.calculate-column'> = defineOperator({
  id: 'table.calculate-column',
  capabilities: {
    acceptsWorldTable: true,
    tableWarnings: (node, table) => calculationWarnings(table, node.params.command.id),
  },
  parseParams: parseCalculateColumnParams,
  infer(node, inputs) {
    const input = getTable(inputs[0]);
    if (!input) return;
    const schema = describeTableCommand(input, node.params.command, { variables: node.params.variables ?? [] });
    return schema.columns.some(column => column.worldVarying) ? schema : { ...schema, world: undefined };
  },
  validate(node, inputs) {
    const input = getTable(inputs[0]);
    if (node.inputs.length !== 1 || !input) {
      return [error(node, 'invalid-table-command', 'A table command needs one table input and parameters.')];
    }
    try {
      describeTableCommand(input, node.params.command, { variables: node.params.variables ?? [] });
      return [];
    } catch (cause) {
      return [error(node, 'invalid-table-command', cause instanceof Error ? cause.message : 'Invalid table command.')];
    }
  },
  execute(node, inputs, schema, _prepared, cache, allocate, allocateRowIndices = length => new Uint32Array(length)) {
    const input = inputs[0];
    if (input?.kind !== 'table' || schema.kind !== 'table') throw new Error('Expected a table input.');
    const command = node.params.command;
    const variables = node.params.variables ?? [];
    const column = schema.columns[schema.columns.length - 1];
    if (column.worldVarying) {
      if (!schema.world || !input.worldColumns) throw new Error('A world-varying calculation requires world values.');
      const { table, evaluate } = tableWork(cache, node, [input.table], () => {
        const table = { ...input.table, columns: schema.columns };
        return { table, evaluate: prepareWorldCalculation(table, column, { id: table.id, keys: schema.rows }) };
      });
      preserveTableWarnings(input.table, table);
      preserveWorldCalculationWarnings(input.table, table);
      const worldColumns = new Map(input.worldColumns);
      worldColumns.set(command.id, evaluate(worldColumns, schema.world, allocate));
      return { kind: 'table', table, worldColumns };
    }
    const table = tableWork(cache, node, [input.table], () => applyTableCommand(input.table, command, { variables }));
    preserveWorldCalculationWarnings(input.table, table);
    return retainWorldColumns(input, table, allocateRowIndices);
  },
});

export const tableCommandDefinitions = {
  'table.resize': tableCommandDefinition('resize'),
  'table.edit-cells': tableCommandDefinition('edit-cells'),
  'table.range': tableCommandDefinition('range'),
  'table.add-row': tableCommandDefinition('add-row'),
  'table.remove-row': tableCommandDefinition('remove-row'),
  'table.select': tableCommandDefinition('select'),
  'table.filter': tableCommandDefinition('filter'),
  'table.sort-rows': tableCommandDefinition('sort-rows'),
  'table.group-by': tableCommandDefinition('group-by'),
  'table.add-column': tableCommandDefinition('add-column'),
  'table.calculate-column': calculateColumnDefinition,
  'table.rename-column': tableCommandDefinition('rename-column'),
  'table.remove-column': tableCommandDefinition('remove-column'),
  'table.change-type': tableCommandDefinition('change-type'),
};

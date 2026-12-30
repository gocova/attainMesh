import { applyTableCommand, describeTableCommand, divisionWarnings, type TableCommand } from '../../model/table.ts';
import {
  defineOperator, error, getTable, isRecord, parseError, parseOk, retainWorldColumns, tableWork,
  type OperatorDefinition, type OperatorParams, type ParseResult,
} from '../operator-contract.ts';

type CommandKind = Exclude<TableCommand['kind'], 'join' | 'concat' | 'generate-column'>;

const warningKinds = new Set<CommandKind>(['calculate-column', 'range', 'edit-cells', 'add-row']);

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
    case 'calculate-column':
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

function tableCommandDefinition<K extends CommandKind>(kind: K): OperatorDefinition<`table.${K}`> {
  const id = `table.${kind}` as const;
  return defineOperator<`table.${K}`>({
    id,
    capabilities: {
      acceptsWorldTable: true,
      ...(warningKinds.has(kind) ? {
        tableWarnings: (node, table) => {
          const command = node.params.command;
          return divisionWarnings(table, command.kind === 'calculate-column' ? command.id : undefined);
        },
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
    execute(node, inputs, _schema, _prepared, cache, _allocate, allocateRowIndices = length => new Uint32Array(length)) {
      const input = inputs[0];
      if (input?.kind !== 'table') throw new Error('Expected a table input.');
      const table = tableWork(cache, node, [input.table], () => applyTableCommand(input.table, node.params.command));
      return retainWorldColumns(input, table, allocateRowIndices);
    },
  });
}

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
  'table.calculate-column': tableCommandDefinition('calculate-column'),
  'table.rename-column': tableCommandDefinition('rename-column'),
  'table.remove-column': tableCommandDefinition('remove-column'),
  'table.change-type': tableCommandDefinition('change-type'),
};

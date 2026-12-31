import { allocateColumnBuffers, columnOffset } from '../columnar.ts';
import { appendKeyCandidate, concatColumns, concatTables } from '../../model/table-concat.ts';
import { joinColumns, joinTables } from '../../model/table-join.ts';
import { checkTableSize, materializeColumn, preserveColumnVisibility, preserveTableWarnings, preserveWorldCalculationWarnings, visibleCell, type ConcatCommand, type JoinCommand } from '../../model/table.ts';
import type { Column, ColumnId } from '../../model/project.ts';
import {
  defineOperator, error, getTable, isRecord, parseError, parseOk, tableLookupKey, tableWork,
  type OperatorDefinition, type ParseResult, type RuntimeNode, type TableLookup, type UnifiedSchema,
} from '../operator-contract.ts';

export type JoinRuntimeNode = RuntimeNode<'table.join'>;

function parseJoinParams(raw: unknown): ParseResult<{ readonly command: JoinCommand }> {
  if (!isRecord(raw) || !isRecord(raw.command) || raw.command.kind !== 'join') {
    return parseError('invalid-table-join', 'Join requires two tables and match rules.');
  }
  return parseOk({ command: raw.command as unknown as JoinCommand });
}

function inferJoin(node: JoinRuntimeNode, inputs: readonly UnifiedSchema[]) {
  const left = getTable(inputs[0]), right = getTable(inputs[1]), command = node.params.command;
  if (!left || !right) return;
  const columns = joinColumns(left, right, command).columns;
  const world = columns.some(column => column.worldVarying) ? left.world ?? right.world : undefined;
  return {
    ...left, columns, world,
    keyColumn: undefined, dynamicRows: true, rowSetKind: 'joined' as const,
  };
}

const tableJoinDefinition: OperatorDefinition<'table.join'> = defineOperator({
  id: 'table.join', capabilities: { acceptsWorldTable: true }, parseParams: parseJoinParams,
  infer: inferJoin,
  validate(node, inputs) {
    try {
      const left = getTable(inputs[0]), right = getTable(inputs[1]), command = node.params.command;
      if (node.inputs.length !== 2 || !left || !right || !inferJoin(node, inputs)) throw new Error('Join requires two tables and match rules.');
      const leftWorld = left.world, rightWorld = right.world;
      if (left.columns.some(column => column.worldVarying) &&
          command.columns.some(id => right.columns.some(column => column.id === id && column.worldVarying)) &&
          leftWorld && rightWorld && (leftWorld.id !== rightWorld.id || leftWorld.keys.length !== rightWorld.keys.length || leftWorld.keys.some((key, index) => key !== rightWorld.keys[index]))) {
        throw new Error('Join inputs must use the same world identities.');
      }
      return [];
    } catch (cause) {
      return [error(node, 'invalid-table-join', cause instanceof Error ? cause.message : 'Invalid join.')];
    }
  },
  execute(node, inputs, schema, _prepared, cache, allocate = allocateColumnBuffers) {
    const [left, right] = inputs, command = node.params.command;
    if (left?.kind !== 'table' || right?.kind !== 'table') throw new Error('Expected two tables and match rules.');
    if (schema.kind !== 'table') throw new Error('Expected a table schema.');
    const { table, rowSources, appended, entity } = tableWork(cache, node, [left.table, right.table], () => {
      const joined = joinTables(left.table, right.table, command);
      return {
        ...joined,
        entity: { id: joined.table.id, keys: joined.table.rows.map(row => row.key) },
      };
    });
    preserveWorldCalculationWarnings(left.table, table, index => left.table.rows[rowSources[index].left].key);
    const sources = [
      ...left.table.columns.map(column => ({ output: column.id, source: left.worldColumns?.get(column.id), side: 'left' as const })),
      ...appended.map(({ source, column }) => ({ output: column.id, source: right.worldColumns?.get(source), side: 'right' as const })),
    ];
    const worldColumns = new Map<ColumnId, import('../columnar.ts').ColumnView>();
    for (const { output, source, side } of sources) {
      if (!source) continue;
      const columnSchema = { ...source.schema, entity, world: schema.world, nullable: source.schema.nullable || side === 'right' };
      const { values, validity } = allocate(columnSchema);
      for (let world = 0; world < (schema.world?.keys.length ?? 0); world++) {
        rowSources.forEach((row, index) => {
          const position = row[side];
          if (position === undefined) return;
          const from = columnOffset(source, world, position), to = world * rowSources.length + index;
          values[to] = source.values[from];
          validity[to] = source.validity[from];
        });
      }
      worldColumns.set(output, { schema: columnSchema, values, validity, ownership: 'produced' });
    }
    return { kind: 'table', table, ...(worldColumns.size && { worldColumns }) };
  },
});

function parseConcatParams(raw: unknown): ParseResult<{ readonly command: ConcatCommand }> {
  if (!isRecord(raw) || !isRecord(raw.command) || raw.command.kind !== 'concat') {
    return parseError('invalid-table-concat', 'Concat requires two table inputs.');
  }
  return parseOk({ command: raw.command as unknown as ConcatCommand });
}

const tableConcatDefinition: OperatorDefinition<'table.concat'> = defineOperator({
  id: 'table.concat',
  capabilities: {
    acceptsWorldTable: true,
    tableRowLimit: (node, [a, b]) => {
      if (a?.kind !== 'table' || b?.kind !== 'table') return undefined;
      return node.params.command.mode === 'append' ? a.table.rows.length + b.table.rows.length : a.table.rows.length;
    },
  },
  parseParams: parseConcatParams,
  infer(node, inputs) {
    const a = getTable(inputs[0]), b = getTable(inputs[1]), command = node.params.command;
    if (!a || !b) return;
    const columns = concatColumns(a, b, command).columns;
    const world = columns.some(column => column.worldVarying) ? a.world ?? b.world : undefined;
    if (command.mode === 'columns') return { ...a, columns, world };
    return {
      ...a, columns, world, keyColumn: undefined, optionalKeyColumn: appendKeyCandidate(a),
      dynamicRows: true, rowSetKind: 'joined' as const,
    };
  },
  validate(node, inputs) {
    try {
      const a = getTable(inputs[0]), b = getTable(inputs[1]), command = node.params.command;
      if (node.inputs.length !== 2 || !a || !b) throw new Error('Concat requires two table inputs.');
      const columns = concatColumns(a, b, command).columns;
      const bWorld = b.world;
      if (a.world && bWorld && (a.world.id !== bWorld.id || a.world.keys.length !== bWorld.keys.length ||
          a.world.keys.some((key, index) => key !== bWorld.keys[index]))) throw new Error('Concat inputs must use the same world identities.');
      if (command.mode === 'columns' && !a.dynamicRows && !b.dynamicRows && a.rows.length !== b.rows.length) {
        throw new Error(`Input A has ${a.rows.length} rows; Input B has ${b.rows.length} rows. Side-by-side concat requires equal row counts.`);
      }
      if (!a.dynamicRows && !b.dynamicRows) checkTableSize(command.mode === 'append' ? a.rows.length + b.rows.length : a.rows.length, columns.length);
      return [];
    } catch (cause) {
      return [error(node, 'invalid-table-concat', cause instanceof Error ? cause.message : 'Invalid concat.')];
    }
  },
  execute(node, inputs, schema, _prepared, cache, allocate = allocateColumnBuffers) {
    const [a, b] = inputs, command = node.params.command;
    if (a?.kind !== 'table' || b?.kind !== 'table' || schema.kind !== 'table') throw new Error('Concat requires two table inputs.');
    const { table, entity, mapping, appended } = tableWork(cache, node, [a.table, b.table], () => {
      const table = concatTables(a.table, b.table, command).table;
      return {
        table, entity: { id: table.id, keys: table.rows.map(row => row.key) },
        mapping: new Map(command.mappings.map(item => [item.left, item.right])),
        appended: new Map(command.columns.map(item => [item.output, item.source])),
      };
    });
    if (command.mode === 'columns') preserveWorldCalculationWarnings(a.table, table);
    const worldColumns = new Map<ColumnId, import('../columnar.ts').ColumnView>();
    for (const column of table.columns) {
      if (!column.worldVarying) continue;
      const left = a.worldColumns?.get(column.id);
      const rightId = appended.get(column.id) ?? mapping.get(column.id);
      const right = rightId ? b.worldColumns?.get(rightId) : undefined;
      if (command.mode === 'columns') {
        const source = left ?? right;
        if (!source) throw new Error('Missing generated concat input.');
        worldColumns.set(column.id, { ...source, schema: { ...source.schema, entity }, ownership: 'inherited' });
        continue;
      }
      const reference = left ?? right;
      if (!reference || !schema.world) throw new Error('Missing generated concat input.');
      const columnSchema = { ...reference.schema, entity, world: schema.world, nullable: true };
      const { values, validity } = allocate(columnSchema);
      for (let world = 0; world < schema.world.keys.length; world++) {
        for (let i = 0; i < table.rows.length; i++) {
          const isA = i < a.table.rows.length, index = isA ? i : i - a.table.rows.length;
          const source = isA ? left : right;
          const sourceId = isA ? (appended.has(column.id) ? undefined : column.id) : rightId;
          const offset = world * table.rows.length + i;
          if (source) {
            const from = columnOffset(source, world, index);
            values[offset] = source.values[from];
            validity[offset] = source.validity[from];
          } else if (sourceId !== undefined) {
            const cell = visibleCell(isA ? a.table.rows[index] : b.table.rows[index], sourceId);
            if (cell == null) continue;
            if (typeof cell !== 'number' || !Number.isFinite(cell)) throw new Error(`“${column.label}” needs a finite numeric value at row ${i + 1}.`);
            values[offset] = cell;
            validity[offset] = 1;
          }
        }
      }
      worldColumns.set(column.id, { schema: columnSchema, values, validity, ownership: 'produced' });
    }
    return { kind: 'table', table, ...(worldColumns.size && { worldColumns }) };
  },
});

function parseTableLookupParams(raw: unknown): ParseResult<{ readonly tableLookup: TableLookup }> {
  if (!isRecord(raw) || !isRecord(raw.tableLookup)) {
    return parseError('invalid-table-lookup', 'Lookup requires two tables and a column mapping.');
  }
  return parseOk({ tableLookup: raw.tableLookup as unknown as TableLookup });
}

const tableLookupDefinition: OperatorDefinition<'table.lookup'> = defineOperator({
  id: 'table.lookup', capabilities: {}, parseParams: parseTableLookupParams,
  infer(node, inputs) {
    const left = getTable(inputs[0]), right = getTable(inputs[1]), config = node.params.tableLookup;
    if (!left || !right || !Array.isArray(config.columns)) return;
    const columns: Column[] = [];
    for (const mapping of config.columns) {
      const column = right.columns.find(item => item.id === mapping.source);
      if (!column) return;
      columns.push({ ...materializeColumn(preserveColumnVisibility(right, column)), id: mapping.output, label: mapping.label });
    }
    return { ...left, columns: [...left.columns, ...columns] };
  },
  validate(node, inputs) {
    const left = getTable(inputs[0]), right = getTable(inputs[1]), config = node.params.tableLookup;
    if (node.inputs.length !== 2 || !left || !right || !Array.isArray(config.columns) ||
        !['null', 'error'].includes(config.missing)) {
      return [error(node, 'invalid-table-lookup', 'Lookup requires two tables and a column mapping.')];
    }
    const leftKey = left.columns.find(column => column.id === config.leftKey);
    const rightKey = right.columns.find(column => column.id === config.rightKey);
    if (!leftKey || !rightKey || leftKey.type !== rightKey.type ||
        (leftKey.type === 'money' && rightKey.type === 'money' && leftKey.currency !== rightKey.currency) ||
        !config.columns.length || config.columns.some(mapping => !mapping ||
          typeof mapping.output !== 'string' || !mapping.output.trim() || typeof mapping.label !== 'string' || !mapping.label.trim() ||
          left.columns.some(column => column.id === mapping.output) ||
          !right.columns.some(column => column.id === mapping.source)) ||
        new Set(config.columns.map(mapping => mapping.output)).size !== config.columns.length) {
      return [error(node, 'invalid-table-lookup', 'Lookup keys must have compatible types and mapped output columns need unique IDs.')];
    }
    return [];
  },
  execute(node, inputs, schema) {
    const left = inputs[0], right = inputs[1], config = node.params.tableLookup;
    if (left?.kind !== 'table' || right?.kind !== 'table' || schema.kind !== 'table') throw new Error('Expected lookup tables.');
    const leftKey = left.table.columns.find(column => column.id === config.leftKey);
    const rightKey = right.table.columns.find(column => column.id === config.rightKey);
    if (!leftKey || !rightKey) throw new Error('Lookup requires compatible key columns.');
    const index = new Map<Exclude<import('../../model/project.ts').Cell, null>, import('../../model/project.ts').InputTable['rows'][number]>();
    for (const row of right.table.rows) {
      const key = tableLookupKey(rightKey, row.cells[rightKey.id]);
      if (index.has(key)) throw new Error('Lookup table contains duplicate keys.');
      index.set(key, row);
    }
    const rows = left.table.rows.map(row => {
      const match = index.get(tableLookupKey(leftKey, row.cells[leftKey.id]));
      if (!match && config.missing === 'error') throw new Error('Lookup key has no match.');
      const cells = { ...row.cells };
      for (const mapping of config.columns) cells[mapping.output] = match?.cells[mapping.source] ?? null;
      const generatedCells = [...row.generatedCells ?? [], ...config.columns
        .filter(mapping => match?.generatedCells?.includes(mapping.source)).map(mapping => mapping.output)];
      return { ...row, cells, ...(generatedCells.length && { generatedCells }) };
    });
    const table = { ...left.table, columns: schema.columns, rows };
    preserveTableWarnings(left.table, table);
    return { kind: 'table', table };
  },
});

export const relationalDefinitions = {
  'table.join': tableJoinDefinition,
  'table.concat': tableConcatDefinition,
  'table.lookup': tableLookupDefinition,
};

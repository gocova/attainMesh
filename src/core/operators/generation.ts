import { compileDistribution, validateDistribution } from '../generators.ts';
import { allocateColumnBuffers, readColumnValue, validAxis, type ColumnSchema, type ColumnView } from '../columnar.ts';
import { prepareGeneratedColumn, requireBindingValue, withParameters, type GenerateColumn } from '../../model/generated-column.ts';
import { compileGeneratorSource } from '../../model/generator.ts';
import { describeTableCommand, preserveTableWarnings, preserveWorldCalculationWarnings } from '../../model/table.ts';
import type { Cell, ColumnId, NodeId } from '../../model/project.ts';
import {
  defineOperator, error, getTable, isRecord, parseError, parseOk, tableWork,
  type AuthoringDrawColumn, type AuthoringDraws, type GeneratorInput, type GenerationParams, type OperatorDefinition, type ParseResult, type TableValue,
} from '../operator-contract.ts';

function parseGeneratorDrawParams(raw: unknown): ParseResult<{ readonly generator: GeneratorInput }> {
  const resolved = isRecord(raw) && isRecord(raw.generator) ? raw.generator.resolved : undefined;
  if (!isRecord(resolved) || !isRecord(resolved.asset) || typeof resolved.binding !== 'string' || !resolved.binding ||
      typeof resolved.stream !== 'string' || !resolved.stream || !(resolved.bySource instanceof Map) ||
      typeof resolved.asset.id !== 'string' || typeof resolved.asset.label !== 'string') {
    return parseError('invalid-generator-binding', 'A generator needs a resolved asset, a world scope and one source table.');
  }
  try {
    validateDistribution(resolved.asset.distribution as Parameters<typeof validateDistribution>[0]);
    for (const [source, distribution] of resolved.bySource) {
      if (typeof source !== 'string' || !source) throw new Error('Each source override needs a unique nonempty source ID.');
      validateDistribution(distribution);
    }
  } catch (cause) {
    return parseError('invalid-generator-binding', cause instanceof Error ? cause.message : 'Invalid generator binding.');
  }
  return parseOk(raw as { readonly generator: GeneratorInput });
}

const generatorDrawDefinition: OperatorDefinition<'generator.draw'> = defineOperator({
  id: 'generator.draw',
  capabilities: { acceptsWorldTable: true },
  parseParams: parseGeneratorDrawParams,
  infer(node, inputs) {
    const table = getTable(inputs[0]), config = node.params.generator;
    if (!table) return;
    return {
      kind: 'column',
      column: {
        type: 'number', storage: 'float64', unit: 'ratio', nullable: false,
        entity: { id: table.tableId, keys: table.rows }, world: config.worlds,
      },
    };
  },
  validate(node, inputs) {
    const config = node.params.generator;
    const table = getTable(inputs[0]);
    if (node.inputs.length !== 1 || !table || !config.resolved) {
      return [error(node, 'invalid-generator-binding', 'A generator needs a resolved asset, a world scope and one source table.')];
    }
    const { seed, worlds } = config;
    if (typeof seed !== 'string' || !seed || !validAxis(worlds)) {
      return [error(node, 'invalid-generator-scope', 'Specify a seed and a world axis with unique nonempty keys.')];
    }
    if (!validAxis({ id: table.tableId, keys: table.rows })) {
      return [error(node, 'invalid-generator-source', 'Generator source rows need unique nonempty identities.')];
    }
    return [];
  },
  execute(node, inputs, schema, _prepared, cache, allocate = allocateColumnBuffers) {
    const input = inputs[0];
    if (input?.kind !== 'table' || schema.kind !== 'column') throw new Error('Expected generator source table and numeric output.');
    const config = node.params.generator;
    const worlds = config.worlds.keys;
    const resolved = config.resolved;
    const fixedAsset = resolved.asset.distribution.kind === 'fixed' ? resolved.asset.distribution : undefined;
    if (fixedAsset && [...resolved.bySource.values()].every(distribution => distribution.kind === 'fixed')) {
      const layout = resolved.bySource.size ? 'row' : 'constant';
      const { values, validity } = allocate(schema.column, layout);
      if (values.length && layout === 'constant') values[0] = fixedAsset.parameters.value;
      else if (values.length) {
        input.table.rows.forEach((row, index) => {
          const distribution = resolved.bySource.get(row.key) ?? fixedAsset;
          if (distribution.kind !== 'fixed') throw new Error('Expected a fixed source override.');
          values[index] = distribution.parameters.value;
        });
      }
      validity.fill(1);
      return { kind: 'column', column: { schema: schema.column, values, validity, ownership: 'produced', layout } };
    }
    const { values, validity } = allocate(schema.column);
    const draws = worlds.length === 0 ? [] : tableWork(cache, node, [input.table], () => {
      if (cache?.tables?.reserveSamplers(input.table.rows.length)) {
        return input.table.rows.map(row => compileGeneratorSource(config.resolved, config.seed, row.key));
      }
      return undefined;
    }) ?? input.table.rows.map(row => compileGeneratorSource(config.resolved, config.seed, row.key));
    let offset = 0;
    for (const world of worlds) {
      for (const draw of draws) values[offset++] = draw(world, 0);
    }
    validity.fill(1);
    return { kind: 'column', column: { schema: schema.column, values, validity, ownership: 'produced' } };
  },
});

function parseGenerateColumnParams(raw: unknown): ParseResult<{ readonly command: GenerateColumn; readonly generation: GenerationParams }> {
  if (!isRecord(raw) || !isRecord(raw.command) || raw.command.kind !== 'generate-column' ||
      !isRecord(raw.generation) || !Array.isArray(raw.generation.variables)) {
    return parseError('invalid-generate-column', 'Generate column needs one input table, a recipe and a simulation scope.');
  }
  return parseOk(raw as { readonly command: GenerateColumn; readonly generation: GenerationParams });
}

function sameDrawInputs(
  previous: AuthoringDrawColumn, input: TableValue,
  bindings: ReturnType<typeof prepareGeneratedColumn>['inputs'],
) {
  const rows = input.table.rows, before = previous.rows;
  if (rows !== before && (rows.length !== before.length || rows.some((row, index) => row.key !== before[index].key))) return false;
  return bindings.every(({ column }) => {
    const oldDraw = previous.bindings.get(column), draw = input.worldColumns?.get(column);
    if (oldDraw === draw && (draw || rows === before)) return true;
    return rows.every((row, index) => Object.is(
      oldDraw ? readColumnValue(oldDraw, 0, index) : before[index].cells[column],
      draw ? readColumnValue(draw, 0, index) : row.cells[column],
    ));
  });
}

function cacheDraw(activeDraws: AuthoringDraws, id: NodeId,
  world: string, input: TableValue, bindings: ReturnType<typeof prepareGeneratedColumn>['inputs'], column: ColumnView) {
  const dependencies = new Map<ColumnId, ColumnView>();
  for (const binding of bindings) {
    const draw = input.worldColumns?.get(binding.column);
    if (draw) dependencies.set(binding.column, draw);
  }
  activeDraws.columns.set(id, { world, rows: input.table.rows, bindings: dependencies, column });
}

const generateColumnDefinition: OperatorDefinition<'table.generate-column'> = defineOperator({
  id: 'table.generate-column',
  capabilities: {
    acceptsWorldTable: true,
    tableRowLimit: (_node, [input]) => input?.kind === 'table' ? input.table.rows.length : undefined,
  },
  parseParams: parseGenerateColumnParams,
  infer(node, inputs) {
    const input = getTable(inputs[0]), recipe = node.params.command, scope = node.params.generation;
    if (!input) return;
    return { ...describeTableCommand(input, recipe), world: scope.worlds };
  },
  validate(node, inputs) {
    try {
      const input = getTable(inputs[0]), recipe = node.params.command, scope = node.params.generation;
      if (inputs.length !== 1 || !input || typeof scope.seed !== 'string' || !scope.seed || !validAxis(scope.worlds)) {
        throw new Error('Generate column needs one input table, a recipe and a simulation scope.');
      }
      if (!validAxis({ id: input.tableId, keys: input.rows })) throw new Error('Generator source row identities must be unique.');
      if (input.world && (input.world.id !== scope.worlds.id || input.world.keys.length !== scope.worlds.keys.length ||
          input.world.keys.some((key, index) => key !== scope.worlds.keys[index]))) throw new Error('Generated inputs must share the requested world axis.');
      describeTableCommand(input, recipe);
      prepareGeneratedColumn(recipe, input.columns, scope.variables);
      return [];
    } catch (cause) {
      return [error(node, 'invalid-generate-column', cause instanceof Error ? cause.message : 'Invalid generated column.')];
    }
  },
  execute(node, inputs, schema, _prepared, cache, allocate = allocateColumnBuffers) {
    const input = inputs[0], recipe = node.params.command, scope = node.params.generation;
    if (input?.kind !== 'table' || schema.kind !== 'table') throw new Error('Invalid generated column.');
    const activeDraws = cache?.authoringDraws;
    const activeWorld = activeDraws?.worlds.get(node.id);
    const { base, bindings, table, samplers, fixed } = tableWork(cache, node, [input.table], () => {
      const { base, inputs: bindings } = prepareGeneratedColumn(recipe, input.table.columns, scope.variables);
      const usesWorldColumn = bindings.some(binding => input.table.columns.some(column => column.id === binding.column && column.worldVarying));
      const fixed = base.kind === 'fixed' && !usesWorldColumn;
      const retainSamplers = !activeDraws && !fixed && !usesWorldColumn && cache?.tables?.reserveSamplers(input.table.rows.length);
      const table = { ...input.table, columns: schema.columns };
      preserveTableWarnings(input.table, table);
      return {
        base, bindings, table, fixed,
        samplers: retainSamplers ? new Array<ReturnType<typeof compileDistribution> | undefined>(input.table.rows.length) : undefined,
      };
    });
    preserveWorldCalculationWarnings(input.table, table);
    const rowCount = input.table.rows.length;
    const columnSchema: ColumnSchema = {
      type: 'number', storage: 'float64', unit: 'ratio', nullable: false,
      entity: { id: schema.tableId, keys: schema.rows }, world: scope.worlds,
    };
    // Authoring uses a common one-world axis for operators and a separate sampler address per generator.
    const worlds = activeWorld === undefined ? scope.worlds.keys : [activeWorld];
    const cached = activeDraws?.columns.get(node.id);
    if (cached && cached.world === activeWorld && sameDrawInputs(cached, input, bindings)) {
      const worldColumns = new Map(input.worldColumns);
      worldColumns.set(recipe.id, cached.column);
      return { kind: 'table', table, worldColumns };
    }
    const varies = bindings.some(binding => input.worldColumns?.has(binding.column));
    if (fixed && base.kind === 'fixed' && !varies) {
      // Validation limits a fixed recipe to the single numeric value parameter.
      const binding = bindings[0];
      const layout = binding ? 'row' : 'constant';
      const { values, validity } = allocate(columnSchema, layout);
      if (values.length && !binding) values[0] = base.parameters.value;
      else if (values.length && binding) {
        const world = worlds[0];
        input.table.rows.forEach((row, index) => {
          try {
            const value = requireBindingValue(row.cells[binding.column], binding.type, binding.key);
            if (typeof value !== 'number') throw new Error('Use finite numeric parameters and a boolean zero clamp.');
            values[index] = value;
          } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'Generator sampling failed.';
            throw new Error(`${recipe.label}, row ${row.key}, world ${world}: ${message} (input parameters: ${binding.key})`);
          }
        });
      }
      validity.fill(1);
      const worldColumns = new Map(input.worldColumns);
      const column: ColumnView = { schema: columnSchema, values, validity, ownership: 'produced', layout };
      if (activeDraws && activeWorld !== undefined) cacheDraw(activeDraws, node.id, activeWorld, input, bindings, column);
      worldColumns.set(recipe.id, column);
      return { kind: 'table', table, worldColumns };
    }
    const { values, validity } = allocate(columnSchema);
    input.table.rows.forEach((row, index) => {
      let sampler = samplers?.[index];
      for (const [worldIndex, world] of worlds.entries()) {
        const offset = worldIndex * rowCount + index;
        try {
          if (!sampler || varies) {
            let distribution = base;
            if (bindings.length) {
              const parameters = new Map<string, Cell>();
              for (const binding of bindings) {
                const column = input.worldColumns?.get(binding.column);
                const value = column ? readColumnValue(column, worldIndex, index) : row.cells[binding.column];
                parameters.set(binding.key, requireBindingValue(value, binding.type, binding.key));
              }
              distribution = withParameters(base, parameters);
            }
            sampler = compileDistribution(distribution,
              { seed: scope.seed, binding: node.id, stream: 'generate-column', source: row.key });
            if (samplers) samplers[index] = sampler;
          }
          values[offset] = sampler(world, 0);
          validity[offset] = 1;
        } catch (cause) {
          const fields = bindings.length ? ` (input parameters: ${bindings.map(binding => binding.key).join(', ')})` : '';
          const message = cause instanceof Error ? cause.message : 'Generator sampling failed.';
          throw new Error(`${recipe.label}, row ${row.key}, world ${world}: ${message}${fields}`);
        }
      }
    });
    const worldColumns = new Map(input.worldColumns);
    const column: ColumnView = { schema: columnSchema, values, validity, ownership: 'produced' };
    if (activeDraws && activeWorld !== undefined) cacheDraw(activeDraws, node.id, activeWorld, input, bindings, column);
    worldColumns.set(recipe.id, column);
    return { kind: 'table', table, worldColumns };
  },
});

export const generationDefinitions = {
  'generator.draw': generatorDrawDefinition,
  'table.generate-column': generateColumnDefinition,
};

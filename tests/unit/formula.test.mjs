import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import {
  bindFormula, compileFormula, createFormulaWarningCollector, evaluateFormula, formulaCanonicalJson,
  formulaDependencies, formulaEquals, formulaLimits, formulaOperations, formulaRowReader, formulaVersion,
  formatFormula, legacyCalculationPayload, parseFormula, prepareFormula, validateFormulaExpression,
  validateFormulaPayload,
} from '../../src/core/formula.ts';

const columns = [
  { id: 'quota', label: 'quota', type: 'ratio' },
  { id: 'score', label: 'score', type: 'ratio' },
  { id: 'under_perf', label: 'under_perf', type: 'ratio' },
  { id: 'core', label: 'core', type: 'ratio' },
  { id: 'over_perf', label: 'over_perf', type: 'ratio' },
  { id: 'approved', label: 'approved', type: 'boolean' },
  { id: 'override', label: 'override', type: 'boolean' },
  { id: 'bonus', label: 'bonus', type: 'money', currency: 'USD' },
  { id: 'usd', label: 'usd', type: 'money', currency: 'USD' },
  { id: 'usd2', label: 'usd2', type: 'money', currency: 'USD' },
  { id: 'eur', label: 'eur', type: 'money', currency: 'EUR' },
  { id: 'note', label: 'note', type: 'text' },
  { id: 'flag', label: 'flag', type: 'boolean' },
  { id: 'empty', label: 'empty', type: 'ratio' },
  { id: 'denom', label: 'denom', type: 'ratio' },
];
const variables = [
  { id: 'g_ratio', name: 'global_ratio', type: 'percentage', value: 0.6 },
  { id: 'target', name: 'target', type: 'number', value: 5 },
  { id: 'core_limit', name: 'core_limit', type: 'number', value: 0.85 },
  { id: 'disabled', name: 'disabled', type: 'boolean', value: false },
  { id: 'label', name: 'label', type: 'text', value: 'hello' },
  { id: 'bad_number', name: 'bad_number', type: 'number', value: NaN },
];
function context(overrides = {}) {
  return { columns: structuredClone(columns), variables: structuredClone(variables), ...overrides };
}
function parseOk(text) {
  const parsed = parseFormula(text);
  assert.equal(parsed.ok, true, `parse failed: ${JSON.stringify(parsed.diagnostics)}`);
  return parsed.raw;
}
function bindOk(text, ctx = context()) {
  const raw = parseOk(text);
  const bound = bindFormula(raw, ctx);
  assert.equal(bound.ok, true, `bind failed: ${JSON.stringify(bound.diagnostics)}`);
  return bound;
}
function prepareOk(text, ctx = context(), options = {}) {
  const parsed = parseFormula(text);
  assert.equal(parsed.ok, true, `parse failed: ${JSON.stringify(parsed.diagnostics)}`);
  const bound = bindFormula(parsed.raw, ctx);
  assert.equal(bound.ok, true, `bind failed: ${JSON.stringify(bound.diagnostics)}`);
  const prepared = prepareFormula(bound.expression, ctx, { ...options, spans: bound.spans });
  assert.equal(prepared.ok, true, `prepare failed: ${JSON.stringify(prepared.diagnostics)}`);
  return { expression: bound.expression, prepared: prepared.prepared, spans: bound.spans, ctx };
}
function prepareFail(text, ctx = context(), options = {}) {
  const parsed = parseFormula(text);
  if (!parsed.ok) return { stage: 'parse', diagnostics: parsed.diagnostics };
  const bound = bindFormula(parsed.raw, ctx);
  if (!bound.ok) return { stage: 'bind', diagnostics: bound.diagnostics };
  const prepared = prepareFormula(bound.expression, ctx, { ...options, spans: bound.spans });
  if (!prepared.ok) return { stage: 'prepare', diagnostics: prepared.diagnostics };
  return { stage: 'ok', diagnostics: [] };
}
function evalWith(compiled, cells, options = {}) {
  return evaluateFormula(compiled.prepared, formulaRowReader(cells), options);
}
function roundTrip(text, ctx = context()) {
  const bound = bindOk(text, ctx);
  const formatted = formatFormula(bound.expression, ctx);
  const reparsed = parseFormula(formatted);
  assert.equal(reparsed.ok, true, `canonical parse failed for ${formatted}: ${JSON.stringify(reparsed.diagnostics)}`);
  const rebound = bindFormula(reparsed.raw, ctx);
  assert.equal(rebound.ok, true, `canonical bind failed for ${formatted}: ${JSON.stringify(rebound.diagnostics)}`);
  assert.ok(formulaEquals(bound.expression, rebound.expression), `canonical tree mismatch for ${formatted}`);
  assert.equal(formulaCanonicalJson(bound.expression), formulaCanonicalJson(rebound.expression));
  assert.equal(formatFormula(rebound.expression, ctx), formatted);
  return formatted;
}

test('typed formula independent examples evaluate and infer types and dependencies', () => {
  const ctx = context();
  const first = prepareOk('({global_ratio} / 3) * [quota]', ctx);
  assert.deepEqual(first.prepared.type, { type: 'ratio' });
  assert.equal(evalWith(first, { quota: 50 }), 10);
  assert.deepEqual(first.prepared.dependencies, { columns: ['quota'], variables: ['g_ratio'] });
  assert.equal(validateFormulaPayload({ version: 1, expression: first.expression }).ok, true);

  const conditionText = '[approved] AND ([score] >= {target} OR [override]) ? [bonus] : MONEY(0, "USD")';
  const condition = prepareOk(conditionText, ctx);
  assert.deepEqual(condition.prepared.type, { type: 'money', currency: 'USD' });
  // Only the right side of OR makes this condition true.
  assert.equal(evalWith(condition, { approved: true, score: 4, override: true, bonus: 12 }), 12);
  assert.equal(evalWith(condition, { approved: true, score: 6, override: false, bonus: 12 }), 12);
  assert.equal(evalWith(condition, { approved: true, score: 4, override: false, bonus: 12 }), 0);
  assert.equal(evalWith(condition, { approved: false, score: 6, override: true, bonus: 12 }), 0);
  // A missing condition yields null.
  assert.equal(evalWith(condition, { approved: true, score: null, override: false, bonus: 12 }), null);
  assert.deepEqual(condition.prepared.dependencies, {
    columns: ['approved', 'score', 'override', 'bonus'],
    variables: ['target'],
  });
  for (const [operator, expected] of [
    ['>', [false, false, true]],
    ['<', [true, false, false]],
    ['>=', [false, true, true]],
    ['<=', [true, true, false]],
    ['==', [false, true, false]],
    ['<>', [true, false, true]],
    ['!=', [true, false, true]],
  ]) {
    const compiled = prepareOk(`[quota] ${operator} [score]`, ctx);
    assert.deepEqual(compiled.prepared.type, { type: 'boolean' });
    assert.deepEqual([1, 2, 3].map(quota => evalWith(compiled, { quota, score: 2 })), expected, operator);
  }
  const neqAngle = bindOk('[quota] <> [score]', ctx);
  const neqBang = bindOk('[quota] != [score]', ctx);
  assert.equal(neqAngle.expression.operation, 'ne');
  assert.equal(neqBang.expression.operation, 'ne');
  assert.ok(formulaEquals(neqAngle.expression, neqBang.expression));
  assert.equal(roundTrip('[quota] != [score]', ctx), '[quota] <> [score]');

  assert.equal(evalWith(prepareOk('[usd] == [usd2]', ctx), { usd: 5, usd2: 5 }), true);
  assert.equal(evalWith(prepareOk('[usd] > [usd2]', ctx), { usd: 7, usd2: 5 }), true);
  assert.equal(evalWith(prepareOk('[usd] == [usd2]', ctx), { usd: 5, usd2: 6 }), false);
  const mismatch = prepareFail('[usd] == [eur]', ctx);
  assert.equal(mismatch.stage, 'prepare');
  assert.ok(mismatch.diagnostics.some(item => item.code === 'formula-type' && item.span?.start === 9 && item.span?.end === 14));
});

test('range switch uses inclusive fixed and global cutoffs, lazy results, and validates thresholds', () => {
  const ctx = context();
  const text = 'RANGE([score], 0.2, [under_perf], {core_limit}, [core], [over_perf])';
  const compiled = prepareOk(text, ctx);
  assert.deepEqual(compiled.prepared.type, { type: 'ratio' });
  const row = (score) => ({ score, under_perf: 1, core: 2, over_perf: 3 });
  assert.equal(evalWith(compiled, row(0.2)), 1);
  assert.equal(evalWith(compiled, row(0.85)), 2);
  assert.equal(evalWith(compiled, row(0.86)), 3);
  assert.equal(evalWith(compiled, row(0.19)), 1);
  assert.equal(evalWith(compiled, row(null)), null);
  assert.deepEqual(compiled.prepared.dependencies, {
    columns: ['score', 'under_perf', 'core', 'over_perf'],
    variables: ['core_limit'],
  });

  // Cutoffs resolve once per compilation.
  const ctxMutable = context();
  const mutable = prepareOk(text, ctxMutable);
  ctxMutable.variables.find(variable => variable.id === 'core_limit').value = 0.1;
  assert.equal(evalWith(mutable, row(0.85)), 2);

  // A skipped result with a zero denominator emits no warning.
  const lazyText = 'RANGE([score], 0.2, 1 / [denom], 0.8, [under_perf], [over_perf])';
  const lazy = prepareOk(lazyText, ctx);
  const skipped = createFormulaWarningCollector('result');
  assert.equal(evalWith(lazy, { score: 0.5, denom: 0, under_perf: 2, over_perf: 3 }, { warnings: skipped, row: 'r1' }), 2);
  assert.deepEqual(skipped.warnings(), []);
  const chosen = createFormulaWarningCollector('result');
  assert.equal(evalWith(lazy, { score: 0.1, denom: 0, under_perf: 2, over_perf: 3 }, { warnings: chosen, row: 'r2' }), null);
  assert.deepEqual(chosen.warnings(), [{ code: 'division-by-zero', count: 1, columnId: 'result' }]);

  for (const bad of [
    ['RANGE([score], 0.8, 1, 0.2, 2, 3)', 'formula-cutoff-order'],
    ['RANGE([score], 0.2, 1, 0.2, 2, 3)', 'formula-duplicate-cutoff'],
  ]) {
    const failure = prepareFail(bad[0], ctx);
    assert.equal(failure.stage, 'prepare');
    assert.ok(failure.diagnostics.some(item => item.code === bad[1] && item.span), bad[0]);
  }
  const invalidForm = parseFormula('RANGE([score], [quota], 1, 0)');
  assert.equal(invalidForm.ok, false);
  assert.equal(invalidForm.diagnostics[0].code, 'formula-invalid-cutoff');
  assert.ok(invalidForm.diagnostics[0].span);
  const wrongCutoffUnit = prepareFail('RANGE([score], MONEY(0, "USD"), 1, 0)', ctx);
  assert.ok(wrongCutoffUnit.diagnostics.some(item => item.code === 'formula-type' && item.span));
  const textSelector = prepareFail('RANGE([note], 0.2, 1, 0)', ctx);
  assert.ok(textSelector.diagnostics.some(item => item.code === 'formula-type' && item.span));
  const boolCutoff = prepareFail('RANGE([score], {disabled}, 1, 0)', ctx);
  assert.ok(boolCutoff.diagnostics.some(item => item.code === 'formula-type' && item.span));
  const missingGlobalCutoff = prepareFail('RANGE([score], {missing}, 1, 0)', ctx);
  assert.equal(missingGlobalCutoff.stage, 'bind');
  assert.ok(missingGlobalCutoff.diagnostics.some(item => item.code === 'formula-unknown-name' && item.span));
  const resultMismatch = prepareFail('RANGE([score], 0.2, [usd], 0.8, [eur], MONEY(0, "USD"))', ctx);
  assert.ok(resultMismatch.diagnostics.some(item => item.code === 'formula-type' && item.span));
  const arity = parseFormula('RANGE([score], 0.2, 1)');
  assert.equal(arity.ok, false);
  assert.equal(arity.diagnostics[0].code, 'formula-arity');
  const negativeCutoff = prepareOk('RANGE([score], -2, 1, -1, 2, 3)', ctx);
  assert.equal(evalWith(negativeCutoff, { score: -2 }), 1);
  assert.equal(evalWith(negativeCutoff, { score: -1.5 }), 2);
  assert.equal(evalWith(negativeCutoff, { score: -1 }), 2);
  assert.equal(evalWith(negativeCutoff, { score: 0 }), 3);
  assert.equal(roundTrip('RANGE([score], -2, 1, {core_limit}, 2, 3)', ctx),
    'RANGE([score], -2, 1, {core_limit}, 2, 3)');
});

test('parser spans, escaping, aliases, precedence, conditionals, and canonical round trips', () => {
  const raw = parseOk('({global_ratio} / 3) * [quota]');
  assert.equal(raw.kind, 'binary');
  assert.equal(raw.operation, 'multiply');
  assert.deepEqual(raw.span, { start: 0, end: 30 });
  assert.equal(raw.left.kind, 'binary');
  assert.equal(raw.left.operation, 'divide');
  assert.deepEqual(raw.left.span, { start: 1, end: 19 });
  assert.equal(raw.left.left.kind, 'global');
  assert.equal(raw.left.left.value, 'global_ratio');
  assert.deepEqual(raw.left.left.span, { start: 1, end: 15 });
  assert.equal(raw.right.kind, 'column');
  assert.equal(raw.right.value, 'quota');
  assert.deepEqual(raw.right.span, { start: 23, end: 30 });
  const conditionalRaw = parseOk('TRUE ? 1 : 2');
  assert.equal(conditionalRaw.kind, 'conditional');
  assert.deepEqual(conditionalRaw.span, { start: 0, end: 12 });
  const rangeRaw = parseOk('RANGE([quota], 0.5, 1, 2)');
  assert.equal(rangeRaw.kind, 'range');
  assert.equal(rangeRaw.branches.length, 1);
  assert.equal(rangeRaw.branches[0].cutoff.kind, 'fixed');
  assert.equal(parseOk('SQUARE(2)').kind, 'unary');
  assert.equal(parseOk('POW(2, 3)').kind, 'binary');
  assert.equal(parseOk('MIN(2, 3)').kind, 'binary');
  assert.equal(parseOk('MIN(2, 3)').operation, 'min');
  assert.equal(parseOk('MAX(2, 3)').operation, 'max');

  const escaped = context({ columns: [...structuredClone(columns), { id: 'escaped', label: 'a]b\\c', type: 'ratio' }] });
  const boundEscaped = bindOk('[a\\]b\\\\c]', escaped);
  assert.equal(boundEscaped.expression.column, 'escaped');
  assert.equal(roundTrip('[a\\]b\\\\c]', escaped), '[a\\]b\\\\c]');
  assert.equal(roundTrip('"a\\n\\"b"', escaped), '"a\\n\\"b"');
  const escapedGlobal = context({ variables: [...structuredClone(variables), { id: 'g_esc', name: 'g}l{obal', type: 'number', value: 2 }] });
  assert.equal(roundTrip('{g\\}l\\{obal}', escapedGlobal), '{g\\}l\\{obal}');

  assert.equal(roundTrip('20%', context()), '0.2');
  assert.equal(roundTrip('1 + 2 * 3', context()), '1 + 2 * 3');
  assert.equal(roundTrip('1 - (2 - 3)', context()), '1 - (2 - 3)');
  assert.equal(roundTrip('1 - 2 - 3', context()), '1 - 2 - 3');
  assert.equal(roundTrip('--[quota]', context()), '-(-[quota])');
  assert.equal(roundTrip('NOT (TRUE AND FALSE)', context()), 'NOT (TRUE AND FALSE)');
  assert.equal(roundTrip('1 + (2 + 3)', context()), '1 + (2 + 3)');
  assert.equal(roundTrip('TRUE ? 1 : FALSE ? 2 : 3', context()), 'TRUE ? 1 : FALSE ? 2 : 3');
  assert.equal(roundTrip('IF(FALSE, 1, IF(TRUE, 2, 3))', context()), 'FALSE ? 1 : TRUE ? 2 : 3');
  assert.equal(roundTrip('IF(TRUE, IF(FALSE, 1, 2), 3)', context()), 'TRUE ? (FALSE ? 1 : 2) : 3');
  assert.equal(roundTrip('abs(-2)', context()), 'ABS(-2)');
  assert.equal(roundTrip('square(3)', context()), 'SQUARE(3)');
  assert.equal(roundTrip('sqrt(9)', context()), 'SQRT(9)');
  assert.equal(roundTrip('pow(2, 3)', context()), 'POW(2, 3)');
  assert.equal(roundTrip('root(9, 2)', context()), 'ROOT(9, 2)');
  assert.equal(roundTrip('min(2, 3)', context()), 'MIN(2, 3)');
  assert.equal(roundTrip('max(2, 3)', context()), 'MAX(2, 3)');
  assert.equal(roundTrip('MIN(MAX(2, 3), 1)', context()), 'MIN(MAX(2, 3), 1)');
  assert.equal(roundTrip('not(false)', context()), 'NOT FALSE');
  assert.equal(roundTrip('money(-1.5, "USD")', context()), 'MONEY(-1.5, "USD")');
  assert.equal(roundTrip('1 == (2 < 3)', context()), '1 == (2 < 3)');
  assert.equal(roundTrip('(1 < 2) == TRUE', context()), '(1 < 2) == TRUE');
  assert.equal(roundTrip('[note] == "hello"', context()), '[note] == "hello"');
  assert.equal(roundTrip('[note] <> "world"', context()), '[note] <> "world"');

  // Bound trees contain stable IDs and no source spans.
  const bound = bindOk('({global_ratio} / 3) * [quota]', context());
  assert.equal(JSON.stringify(bound.expression).includes('span'), false);
  assert.equal(JSON.stringify(bound.expression).includes('global_ratio'), false);
  const round = bindOk(formatFormula(bound.expression, context()), context());
  assert.ok(formulaEquals(bound.expression, round.expression));

  // Parse errors carry source spans.
  for (const [text, code] of [
    ['1 +', 'formula-syntax'],
    ['[quota', 'formula-syntax'],
    ['{global', 'formula-syntax'],
    ['"unterminated', 'formula-syntax'],
    ['"bad\\q"', 'formula-syntax'],
    ['[bad\\q]', 'formula-syntax'],
    ['1e999', 'formula-syntax'],
    ['1 @ 2', 'formula-syntax'],
    ['1 2', 'formula-syntax'],
    ['1 < 2 < 3', 'formula-syntax'],
    ['1 == 2 == 3', 'formula-syntax'],
    ['1 < 2 == TRUE', 'formula-syntax'],
    ['1 == 2 < 3', 'formula-syntax'],
    ['FOO(1)', 'formula-unknown-function'],
    ['ABS(1, 2)', 'formula-arity'],
    ['IF(TRUE, 1)', 'formula-arity'],
    ['POW(1)', 'formula-arity'],
    ['MIN(1)', 'formula-arity'],
    ['MAX(1)', 'formula-arity'],
    ['MONEY(0, "usd")', 'formula-syntax'],
    ['MONEY(0%, "USD")', 'formula-syntax'],
    ['bare', 'formula-unknown-name'],
  ]) {
    const parsed = parseFormula(text);
    assert.equal(parsed.ok, false, text);
    assert.equal(parsed.diagnostics[0].code, code, `${text}: ${parsed.diagnostics[0].message}`);
    assert.ok(parsed.diagnostics[0].span, text);
    assert.ok(parsed.diagnostics[0].span.end > parsed.diagnostics[0].span.start, text);
  }
  const chain = parseFormula('1 < 2 < 3');
  assert.deepEqual(chain.diagnostics[0].span, { start: 6, end: 7 });
  const groupedChain = parseFormula('(1 < 2) < 3');
  assert.equal(groupedChain.ok, true);

  const duplicateContext = context({ columns: [...structuredClone(columns), { id: 'score2', label: 'score', type: 'ratio' }] });
  const ambiguous = bindFormula(parseOk('[score]'), duplicateContext);
  assert.equal(ambiguous.ok, false);
  assert.equal(ambiguous.diagnostics[0].code, 'formula-ambiguous-name');
  assert.ok(ambiguous.diagnostics[0].span);
  const specific = bindOk('COLUMN_ID("score2")', duplicateContext);
  assert.equal(specific.expression.column, 'score2');
  assert.equal(formatFormula(specific.expression, duplicateContext), 'COLUMN_ID("score2")');
  assert.ok(formulaEquals(bindOk(roundTrip('COLUMN_ID("score2")', duplicateContext), duplicateContext).expression, specific.expression));

  const duplicateGlobals = context({ variables: [...structuredClone(variables), { id: 'target2', name: 'target', type: 'number', value: 8 }] });
  const ambiguousGlobal = bindFormula(parseOk('{target}'), duplicateGlobals);
  assert.equal(ambiguousGlobal.ok, false);
  assert.equal(ambiguousGlobal.diagnostics[0].code, 'formula-ambiguous-name');
  assert.ok(ambiguousGlobal.diagnostics[0].span);
  assert.equal(roundTrip('GLOBAL_ID("target2")', duplicateGlobals), 'GLOBAL_ID("target2")');
});

test('binder and type checker enforce names, globals, units, currencies, branches, degrees, and world inputs', () => {
  const ctx = context();
  const unknownColumn = bindFormula(parseOk('[missing]'), ctx);
  assert.equal(unknownColumn.ok, false);
  assert.equal(unknownColumn.diagnostics[0].code, 'formula-unknown-name');
  assert.ok(unknownColumn.diagnostics[0].span);
  const unknownId = bindFormula(parseOk('COLUMN_ID("missing")'), ctx);
  assert.equal(unknownId.ok, false);
  assert.equal(unknownId.diagnostics[0].code, 'formula-unknown-name');
  const unknownGlobal = bindFormula(parseOk('{missing}'), ctx);
  assert.equal(unknownGlobal.ok, false);
  assert.equal(unknownGlobal.diagnostics[0].code, 'formula-unknown-name');
  assert.ok(unknownGlobal.diagnostics[0].span);

  assert.equal(evalWith(prepareOk('{label}', ctx), {}), 'hello');
  assert.equal(evalWith(prepareOk('NOT {disabled}', ctx), {}), true);
  assert.equal(evalWith(prepareOk('{global_ratio} * 10', ctx), {}), 6);
  const badGlobal = prepareFail('{bad_number} + 1', ctx);
  assert.ok(badGlobal.diagnostics.some(item => item.code === 'formula-invalid-context' && item.span));

  assert.deepEqual(prepareOk('-[usd]', ctx).prepared.type, { type: 'money', currency: 'USD' });
  assert.deepEqual(prepareOk('ABS([usd])', ctx).prepared.type, { type: 'money', currency: 'USD' });
  assert.deepEqual(prepareOk('[usd] * 2', ctx).prepared.type, { type: 'money', currency: 'USD' });
  assert.deepEqual(prepareOk('2 * [usd]', ctx).prepared.type, { type: 'money', currency: 'USD' });
  assert.deepEqual(prepareOk('[usd] / 2', ctx).prepared.type, { type: 'money', currency: 'USD' });
  assert.deepEqual(prepareOk('[usd] / [usd2]', ctx).prepared.type, { type: 'ratio' });
  assert.deepEqual(prepareOk('[usd] + [usd2]', ctx).prepared.type, { type: 'money', currency: 'USD' });
  assert.equal(evalWith(prepareOk('-2 + 5', ctx), {}), 3);
  assert.equal(evalWith(prepareOk('ABS(-2)', ctx), {}), 2);
  assert.equal(evalWith(prepareOk('SQUARE(3)', ctx), {}), 9);
  assert.equal(evalWith(prepareOk('SQRT(9)', ctx), {}), 3);
  assert.equal(evalWith(prepareOk('POW(2, 3)', ctx), {}), 8);
  assert.equal(evalWith(prepareOk('ROOT(9, 2)', ctx), {}), 3);
  assert.equal(evalWith(prepareOk('ROOT(-8, 3)', ctx), {}), -2);

  for (const [text, code, spanStart] of [
    ['SQUARE([usd])', 'formula-type', 7],
    ['SQRT([usd])', 'formula-type', 5],
    ['NOT [quota]', 'formula-type', 4],
    ['-[note]', 'formula-type', 1],
    ['[usd] + [eur]', 'formula-type', 8],
    ['[usd] / [eur]', 'formula-type', 8],
    ['[usd] > [eur]', 'formula-type', 8],
    ['[usd] > [quota]', 'formula-type', 8],
    ['POW([usd], 2)', 'formula-type', 4],
    ['ROOT([usd], 2)', 'formula-type', 5],
    ['ROOT(4, 2.5)', 'formula-degree', 8],
    ['ROOT(4, 0)', 'formula-degree', 8],
    ['ROOT(4, -1)', 'formula-degree', 8],
    ['ROOT(4, SQRT(2))', 'formula-degree', 8],
    ['ROOT(4, TRUE ? SQUARE(0) : [quota])', 'formula-degree', 8],
    ['[approved] + 1', 'formula-type', 0],
    ['TRUE + 1', 'formula-type', 0],
    ['1 AND TRUE', 'formula-type', 0],
    ['TRUE AND 1', 'formula-type', 9],
    ['IF(1, TRUE, FALSE)', 'formula-type', 3],
    ['IF(TRUE, [usd], [eur])', 'formula-type', 16],
    ['[usd] == [quota]', 'formula-type', 9],
    ['[note] == [quota]', 'formula-type', 10],
  ]) {
    const failure = prepareFail(text, ctx);
    assert.equal(failure.stage, 'prepare', text);
    const diagnostic = failure.diagnostics.find(item => item.code === code);
    assert.ok(diagnostic, `${text}: expected ${code}`);
    assert.ok(diagnostic.span, `${text}: expected span`);
    if (spanStart !== undefined) assert.equal(diagnostic.span.start, spanStart, `${text}: span start`);
  }
  const worldCtx = context({ columns: [...structuredClone(columns), { id: 'world_col', label: 'world_col', type: 'ratio', worldVarying: true },
    { id: 'world_usd', label: 'world_usd', type: 'money', currency: 'USD', worldVarying: true }] });
  const worldCompiled = prepareOk('[world_col] + 1', worldCtx);
  assert.equal(worldCompiled.prepared.worldVarying, true);
  assert.equal(evalWith(worldCompiled, { world_col: 0.5 }), 1.5);
  const worldMoney = prepareOk('[world_usd] * [world_col]', worldCtx);
  assert.deepEqual(worldMoney.prepared.type, { type: 'money', currency: 'USD' });
  assert.equal(worldMoney.prepared.worldVarying, true);
  assert.deepEqual(prepareOk('[world_col] * [world_usd]', worldCtx).prepared.type, { type: 'money', currency: 'USD' });
  assert.deepEqual(prepareOk('[world_usd] / [world_col]', worldCtx).prepared.type, { type: 'money', currency: 'USD' });
  assert.deepEqual(prepareOk('[world_usd] / [world_usd]', worldCtx).prepared.type, { type: 'ratio' });
  assert.equal(prepareOk('[quota] + 1', context()).prepared.worldVarying, false);

  // Malformed asserted trees are rejected at the typed boundary.
  const malformed = prepareFormula({ kind: 'unknown' }, ctx);
  assert.equal(malformed.ok, false);
  assert.ok(malformed.diagnostics.some(item => item.code === 'formula-payload'));
});

test('calculated arithmetic covers the ratio and money matrix with MIN and MAX', () => {
  const ctx = context();
  const usd = { type: 'money', currency: 'USD' };
  const ratio = { type: 'ratio' };
  const symbols = { add: '+', subtract: '-', multiply: '*', divide: '/' };
  const cases = [
    {
      left: '[quota]', right: '[score]', cells: { quota: 10, score: 4 },
      results: {
        add: [14, ratio], subtract: [6, ratio], multiply: [40, ratio], divide: [2.5, ratio], min: [4, ratio], max: [10, ratio],
      },
    },
    {
      left: '[usd]', right: '[quota]', cells: { usd: 10, quota: 4 },
      results: {
        add: [14, usd], subtract: [6, usd], multiply: [40, usd], divide: [2.5, usd], min: 'reject', max: 'reject',
      },
    },
    {
      left: '[quota]', right: '[usd]', cells: { quota: 4, usd: 10 },
      results: {
        add: [14, usd], subtract: [-6, usd], multiply: [40, usd], divide: [0.4, ratio], min: 'reject', max: 'reject',
      },
    },
    {
      left: '[usd]', right: '[usd2]', cells: { usd: 10, usd2: 4 },
      results: {
        add: [14, usd], subtract: [6, usd], multiply: [40, usd], divide: [2.5, ratio], min: [4, usd], max: [10, usd],
      },
    },
  ];
  for (const row of cases) {
    for (const [operation, expected] of Object.entries(row.results)) {
      const text = operation === 'min' || operation === 'max'
        ? `${operation.toUpperCase()}(${row.left}, ${row.right})`
        : `${row.left} ${symbols[operation]} ${row.right}`;
      if (expected === 'reject') {
        const failure = prepareFail(text, ctx);
        assert.equal(failure.stage, 'prepare', text);
        assert.ok(failure.diagnostics.some(item => item.code === 'formula-type'), text);
        continue;
      }
      const compiled = prepareOk(text, ctx);
      assert.deepEqual(compiled.prepared.type, expected[1], text);
      assert.equal(evalWith(compiled, row.cells), expected[0], text);
    }
  }

  // Cross-currency money and mixed extrema are rejected in both operand orders.
  for (const text of [
    '[usd] + [eur]', '[usd] - [eur]', '[usd] * [eur]', '[usd] / [eur]',
    'MIN([usd], [eur])', 'MAX([usd], [eur])',
    'MIN([usd], [quota])', 'MIN([quota], [usd])', 'MAX([usd], [quota])', 'MAX([quota], [usd])',
    'MIN([usd], 1)', 'MAX(1, [usd])',
  ]) {
    const failure = prepareFail(text, ctx);
    assert.equal(failure.stage, 'prepare', text);
    assert.ok(failure.diagnostics.some(item => item.code === 'formula-type'), text);
  }
  for (const text of ['MIN([usd], [approved])', 'MAX([note], [usd])']) {
    const failure = prepareFail(text, ctx);
    assert.equal(failure.stage, 'prepare', text);
    assert.match(failure.diagnostics[0].message, /requires numeric operands/);
  }

  // Fixed values, globals and invariant columns use the same rules.
  const fixedRight = prepareOk('MONEY(10, "USD") - [usd]', ctx);
  assert.deepEqual(fixedRight.prepared.type, usd);
  assert.equal(evalWith(fixedRight, { usd: 4 }), 6);
  const globalLeft = prepareOk('{global_ratio} + [usd]', ctx);
  assert.deepEqual(globalLeft.prepared.type, usd);
  assert.equal(evalWith(globalLeft, { usd: 10 }), 10.6);
  assert.equal(evalWith(prepareOk('MIN(MONEY(10, "USD"), [usd])', ctx), { usd: 4 }), 4);
  assert.equal(evalWith(prepareOk('MAX([usd], MONEY(4, "USD"))', ctx), { usd: 10 }), 10);

  // Extrema propagate nulls, skip the second operand after a null left operand, and keep division warnings.
  assert.equal(evalWith(prepareOk('MIN([usd], [usd2])', ctx), { usd: null, usd2: 3 }), null);
  assert.equal(evalWith(prepareOk('MAX([usd], [usd2])', ctx), { usd: 3, usd2: null }), null);
  const guardedReader = id => { if (id === 'usd2') throw new Error('skipped column read'); return null; };
  assert.equal(evaluateFormula(prepareOk('MIN([usd], [usd2])', ctx).prepared, guardedReader), null);
  const warning = createFormulaWarningCollector('out');
  assert.equal(evalWith(prepareOk('[usd] / [score]', ctx, { outputColumn: 'out' }), { usd: 10, score: 0 },
    { warnings: warning, row: 'r1' }), null);
  assert.deepEqual(warning.warnings(), [{ code: 'division-by-zero', count: 1, columnId: 'out' }]);

  // Comparisons, range cutoffs and branch results keep their stricter matching rules.
  for (const [text, pattern] of [
    ['[usd] > [quota]', /same unit or currency/],
    ['[usd] == [quota]', /matching types and currencies/],
    ['IF(TRUE, [usd], [quota])', /share a type and currency/],
    ['RANGE([usd], 10, 1, 0)', /cutoffs must match/],
    ['RANGE([quota], 0.5, [usd], [quota])', /share a type and currency/],
  ]) {
    const failure = prepareFail(text, ctx);
    assert.equal(failure.stage, 'prepare', text);
    assert.match(failure.diagnostics[0].message, pattern, text);
  }
});

test('CONVERT multiplies money by a ratio rate and preserves target currency through payloads', () => {
  const ctx = context();
  const fixedConvert = prepareOk('CONVERT([usd], 0.92, "EUR")', ctx);
  assert.deepEqual(fixedConvert.prepared.type, { type: 'money', currency: 'EUR' });
  assert.equal(evalWith(fixedConvert, { usd: 100 }), 92);
  assert.deepEqual(fixedConvert.prepared.dependencies, { columns: ['usd'], variables: [] });
  assert.equal(roundTrip('CONVERT([usd], 0.92, "EUR")', ctx), 'CONVERT([usd], 0.92, "EUR")');

  const globalConvert = prepareOk('CONVERT([usd], {global_ratio}, "EUR")', ctx);
  assert.deepEqual(globalConvert.prepared.type, { type: 'money', currency: 'EUR' });
  assert.equal(evalWith(globalConvert, { usd: 100 }), 60);
  assert.deepEqual(globalConvert.prepared.dependencies, { columns: ['usd'], variables: ['g_ratio'] });

  const columnConvert = prepareOk('CONVERT([usd], [score], "JPY")', ctx);
  assert.deepEqual(columnConvert.prepared.type, { type: 'money', currency: 'JPY' });
  assert.equal(evalWith(columnConvert, { usd: 100, score: 4 }), 400);

  const nested = prepareOk('CONVERT(CONVERT([usd], 2, "EUR"), 0.5, "GBP")', ctx);
  assert.deepEqual(nested.prepared.type, { type: 'money', currency: 'GBP' });
  assert.equal(evalWith(nested, { usd: 100 }), 100);
  assert.equal(evalWith(prepareOk('CONVERT([usd], 0.92, "EUR") + MONEY(8, "EUR")', ctx), { usd: 100 }), 100);

  // Equality includes the target as well as both operands.
  const payload = { version: formulaVersion, expression: fixedConvert.expression };
  assert.equal(validateFormulaPayload(payload).ok, true);
  assert.equal(formulaEquals(fixedConvert.expression, bindOk('CONVERT([usd], 0.92, "EUR")', ctx).expression), true);
  assert.equal(formulaEquals(fixedConvert.expression, { ...fixedConvert.expression, currency: 'GBP' }), false);
  assert.deepEqual(formulaDependencies(nested.expression), { columns: ['usd'], variables: [] });
  for (const malformed of [
    { kind: 'convert', amount: { kind: 'column', column: 'usd' }, rate: { kind: 'fixed', type: 'ratio', value: 1 }, currency: 'usd' },
    { kind: 'convert', amount: { kind: 'column', column: 'usd' }, rate: { kind: 'fixed', type: 'ratio', value: 1 }, currency: 'EUR', extra: true },
    { kind: 'convert', amount: { kind: 'column', column: 'usd' }, rate: { kind: 'fixed', type: 'ratio', value: 1 } },
  ]) {
    assert.equal(validateFormulaExpression(malformed).ok, false, JSON.stringify(malformed));
  }

  // Null amount and rate propagate; a null amount skips reading the rate.
  assert.equal(evalWith(prepareOk('CONVERT([usd], 0.92, "EUR")', ctx), { usd: null }), null);
  assert.equal(evalWith(prepareOk('CONVERT([usd], [score], "EUR")', ctx), { usd: 100, score: null }), null);
  const guardedReader = id => { if (id === 'score') throw new Error('skipped rate read'); return null; };
  assert.equal(evaluateFormula(prepareOk('CONVERT([usd], [score], "EUR")', ctx).prepared, guardedReader), null);

  // Target and operand diagnostics are specific and located.
  for (const [text, pattern] of [
    ['CONVERT([usd], 0.92, [score])', /quoted three-letter target currency/],
    ['CONVERT([usd], 0.92, "US")', /three uppercase letters/],
    ['CONVERT([usd], 0.92, 1)', /quoted three-letter target currency/],
    ['CONVERT([usd], 0.92)', /CONVERT requires an amount, a rate, and a target currency/],
  ]) {
    const parsed = parseFormula(text);
    assert.equal(parsed.ok, false, text);
    assert.match(parsed.diagnostics[0].message, pattern, text);
    assert.ok(parsed.diagnostics[0].span, text);
  }
  for (const [text, pattern] of [
    ['CONVERT([quota], 0.92, "EUR")', /CONVERT amount must be money/],
    ['CONVERT([note], 0.92, "EUR")', /CONVERT amount must be money/],
    ['CONVERT([usd], [usd2], "EUR")', /CONVERT rate must be a ratio/],
    ['CONVERT([usd], [approved], "EUR")', /CONVERT rate must be a ratio/],
    ['CONVERT([usd], [note], "EUR")', /CONVERT rate must be a ratio/],
  ]) {
    const failure = prepareFail(text, ctx);
    assert.equal(failure.stage, 'prepare', text);
    assert.match(failure.diagnostics[0].message, pattern, text);
    assert.ok(failure.diagnostics[0].span, text);
  }

  // Zero/negative rates and overflow produce nulls with attributed warnings.
  const zero = createFormulaWarningCollector('out');
  assert.equal(evalWith(prepareOk('CONVERT([usd], 0, "EUR")', ctx, { outputColumn: 'out' }),
    { usd: 100 }, { warnings: zero, row: 'r1' }), null);
  assert.deepEqual(zero.warnings(), [{ code: 'numeric-domain', count: 1, columnId: 'out' }]);
  const negativeContext = context({ variables: [...structuredClone(variables), { id: 'neg', name: 'neg', type: 'number', value: -0.5 }] });
  const negative = createFormulaWarningCollector('out');
  assert.equal(evalWith(prepareOk('CONVERT([usd], {neg}, "EUR")', negativeContext, { outputColumn: 'out' }),
    { usd: 100 }, { warnings: negative, row: 'r1' }), null);
  assert.deepEqual(negative.warnings(), [{ code: 'numeric-domain', count: 1, columnId: 'out' }]);
  const overflow = createFormulaWarningCollector('out');
  assert.equal(evalWith(prepareOk('CONVERT([usd], 1e308, "EUR")', ctx, { outputColumn: 'out' }),
    { usd: 1e308 }, { warnings: overflow, row: 'r1' }), null);
  assert.deepEqual(overflow.warnings(), [{ code: 'non-finite', count: 1, columnId: 'out' }]);
  const invalidRead = createFormulaWarningCollector('out');
  assert.equal(evalWith(columnConvert, { usd: 100, score: Infinity }, { warnings: invalidRead, row: 'r1' }), null);
  assert.deepEqual(invalidRead.warnings(), [{ code: 'non-finite', count: 1, columnId: 'out' }]);

  // Skipped branches do not warn.
  const lazy = createFormulaWarningCollector('out');
  assert.equal(evalWith(prepareOk('TRUE ? CONVERT([usd], 0.5, "EUR") : CONVERT([usd], 0, "EUR")', ctx,
    { outputColumn: 'out' }), { usd: 100 }, { warnings: lazy, row: 'r1' }), 50);
  assert.deepEqual(lazy.warnings(), []);
});

test('evaluation is lazy, propagates missing values, reports warnings once per row/code, and warns only for executed branches', () => {
  const ctx = context();
  const lazyConditional = prepareOk('IF(FALSE, 1 / 0, 7)', ctx);
  const noWarning = createFormulaWarningCollector('out');
  assert.equal(evalWith(lazyConditional, {}, { warnings: noWarning, row: 'r1' }), 7);
  assert.deepEqual(noWarning.warnings(), []);
  const trueConditional = prepareOk('TRUE ? 1 / 0 : 7', ctx);
  const conditionalWarnings = createFormulaWarningCollector('out');
  assert.equal(evalWith(trueConditional, {}, { warnings: conditionalWarnings, row: 'r1' }), null);
  assert.deepEqual(conditionalWarnings.warnings(), [{ code: 'division-by-zero', count: 1, columnId: 'out' }]);
  const missingCondition = prepareOk('IF([approved], 1 / 0, 7)', ctx);
  const missingWarnings = createFormulaWarningCollector('out');
  assert.equal(evalWith(missingCondition, { approved: null }, { warnings: missingWarnings, row: 'r1' }), null);
  assert.deepEqual(missingWarnings.warnings(), []);

  assert.equal(evalWith(prepareOk('FALSE AND ([quota] > 0)', ctx), { quota: 1 }), false);
  assert.equal(evalWith(prepareOk('TRUE OR ([quota] > 0)', ctx), { quota: 1 }), true);
  assert.equal(evalWith(prepareOk('[approved] AND ([score] > 0)', ctx), { approved: null, score: 1 }), null);
  assert.equal(evalWith(prepareOk('[approved] OR ([score] > 0)', ctx), { approved: null, score: 1 }), null);
  assert.equal(evalWith(prepareOk('[approved] AND ([score] > 0)', ctx), { approved: true, score: null }), null);
  // Skipped branches and short-circuited operands do not read columns.
  const guardedReader = columnId => { if (columnId === 'quota') throw new Error('skipped column read'); return 4; };
  assert.equal(evaluateFormula(prepareOk('FALSE ? [quota] : [score]', ctx).prepared, guardedReader), 4);
  assert.equal(evaluateFormula(prepareOk('FALSE AND ([quota] > 0)', ctx).prepared, guardedReader), false);
  assert.equal(evaluateFormula(prepareOk('TRUE OR ([quota] > 0)', ctx).prepared, guardedReader), true);
  assert.equal(evaluateFormula(prepareOk('RANGE([score], 0.5, [quota], 1)', ctx).prepared, guardedReader), 1);
  assert.equal(evalWith(prepareOk('[approved] OR ([score] > 0)', ctx), { approved: false, score: null }), null);

  assert.equal(evalWith(prepareOk('[quota] + [score]', ctx), { quota: null, score: 1 }), null);
  assert.equal(evalWith(prepareOk('[quota] + [score]', ctx), { quota: 1, score: undefined }), null);
  assert.equal(evalWith(prepareOk('NOT [approved]', ctx), { approved: null }), null);
  assert.equal(evalWith(prepareOk('[usd] == [usd2]', ctx), { usd: null, usd2: 1 }), null);
  assert.equal(evalWith(prepareOk('RANGE([empty], 0.2, 1, 2)', ctx), { empty: null }), null);

  const warnings = createFormulaWarningCollector('out');
  const divide = prepareOk('[quota] / [denom]', ctx, { outputColumn: 'out' });
  assert.equal(evalWith(divide, { quota: 10, denom: 0 }, { warnings, row: 'r1' }), null);
  assert.equal(evalWith(divide, { quota: 10, denom: 0 }, { warnings, row: 'r1' }), null);
  assert.equal(evalWith(divide, { quota: 10, denom: 0 }, { warnings, row: 'r2' }), null);
  assert.equal(evalWith(divide, { quota: null, denom: 0 }, { warnings, row: 'r3' }), null);
  assert.deepEqual(warnings.warnings(), [{ code: 'division-by-zero', count: 2, columnId: 'out' }]);
  assert.equal(evalWith(divide, { quota: 10, denom: 0 }, { warnings, row: 'r1' }), null);
  assert.deepEqual(warnings.warnings(), [{ code: 'division-by-zero', count: 2, columnId: 'out' }]);
  const singlePass = createFormulaWarningCollector(divide.prepared.outputColumn);
  for (const denom of [0, 2, 0]) evalWith(divide, { quota: 10, denom }, { warnings: singlePass });
  assert.deepEqual(singlePass.warnings(), [{ code: 'division-by-zero', count: 2, columnId: 'out' }]);

  const domain = createFormulaWarningCollector('domain');
  assert.equal(evalWith(prepareOk('SQRT(-1)', ctx), {}, { warnings: domain, row: 'r1' }), null);
  assert.equal(evalWith(prepareOk('POW(-2, 0.5)', ctx), {}, { warnings: domain, row: 'r2' }), null);
  assert.equal(evalWith(prepareOk('ROOT(-4, 2)', ctx), {}, { warnings: domain, row: 'r3' }), null);
  assert.equal(evalWith(prepareOk('ROOT(4, [denom])', ctx), { denom: 2.5 }, { warnings: domain, row: 'r4' }), null);
  assert.deepEqual(domain.warnings(), [{ code: 'numeric-domain', count: 4, columnId: 'domain' }]);

  const finite = createFormulaWarningCollector('finite');
  assert.equal(evalWith(prepareOk('1e308 * 1e308', ctx), {}, { warnings: finite, row: 'r1' }), null);
  assert.equal(evalWith(prepareOk('SQUARE(1e308)', ctx), {}, { warnings: finite, row: 'r2' }), null);
  assert.deepEqual(finite.warnings(), [{ code: 'non-finite', count: 2, columnId: 'finite' }]);
  // Missing operands do not warn.
  const silent = createFormulaWarningCollector('out');
  assert.equal(evalWith(prepareOk('1e308 * [quota]', ctx), { quota: null }, { warnings: silent, row: 'r1' }), null);
  assert.deepEqual(silent.warnings(), []);
});

test('dependencies, canonical equality, legacy decoding, and round-trip formatting cover skipped branches and references', () => {
  const ctx = context();
  const expression = bindOk('TRUE ? [quota] : ({global_ratio} > 0 ? [score] : [usd])', ctx).expression;
  assert.deepEqual(formulaDependencies(expression), {
    columns: ['quota', 'score', 'usd'],
    variables: ['g_ratio'],
  });
  const rangeWithBranches = bindOk('RANGE([score], {core_limit}, [quota], 0.9, [usd] / [quota], [under_perf])', ctx).expression;
  assert.deepEqual(formulaDependencies(rangeWithBranches), {
    columns: ['score', 'quota', 'usd', 'under_perf'],
    variables: ['core_limit'],
  });
  const legacy = legacyCalculationPayload({ left: 'quota', right: 'score', operation: 'divide' });
  assert.equal(legacy.version, formulaVersion);
  assert.ok(formulaEquals(legacy.expression, bindOk('[quota] / [score]', ctx).expression));
  assert.equal(validateFormulaPayload(legacy).ok, true);
  assert.equal(formatFormula(legacy.expression, ctx), '[quota] / [score]');
  assert.deepEqual(formulaDependencies(legacy.expression), { columns: ['quota', 'score'], variables: [] });

  const normalized = roundTrip('IF([approved], MONEY(1.25, "USD"), MONEY(-2, "USD"))', ctx);
  assert.equal(normalized, '[approved] ? MONEY(1.25, "USD") : MONEY(-2, "USD")');
  assert.equal(roundTrip('[note] <> "x"', ctx), '[note] <> "x"');
  assert.equal(roundTrip('NOT ([approved] OR [override])', ctx), 'NOT ([approved] OR [override])');
  assert.equal(roundTrip('(([quota]))', ctx), '[quota]');
  assert.equal(roundTrip('ROOT(-8, 3)', ctx), 'ROOT(-8, 3)');
  assert.equal(roundTrip('1 + 2 * 3 - 4 / 2', ctx), '1 + 2 * 3 - 4 / 2');
  assert.equal(roundTrip('([approved] AND FALSE) OR (TRUE OR [approved])', ctx), '[approved] AND FALSE OR (TRUE OR [approved])');
  assert.equal(roundTrip('RANGE([score], 0.2, [quota], 0.8, [usd], MONEY(0, "USD"))', ctx),
    'RANGE([score], 0.2, [quota], 0.8, [usd], MONEY(0, "USD"))');
});

test('limits and serialized payload validation reject malformed, mixed, oversized, and unsupported inputs', () => {
  const ctx = context();
  const valid = bindOk('({global_ratio} / 3) * [quota]', ctx);
  const payload = { version: 1, expression: valid.expression };
  assert.equal(validateFormulaPayload(payload).ok, true);
  assert.equal(validateFormulaExpression(valid.expression).ok, true);

  for (const bad of [
    null, [], 'x', {}, { version: 2, expression: valid.expression }, { version: 1n, expression: valid.expression },
    { version: 1, expression: valid.expression, left: 'a', right: 'b', operation: 'add' },
    { version: 1, expression: null },
    { version: 1, expression: { kind: 'fixed', type: 'ratio', value: Infinity } },
    { version: 1, expression: { kind: 'fixed', type: 'ratio', value: '1' } },
    { version: 1, expression: { kind: 'fixed', type: 'money', currency: 'usd', value: 1 } },
    { version: 1, expression: { kind: 'fixed', type: 'boolean', value: 1 } },
    { version: 1, expression: { kind: 'column', column: '' } },
    { version: 1, expression: { kind: 'global', variable: 5 } },
    { version: 1, expression: { kind: 'unary', operation: 'fake', operand: { kind: 'column', column: 'quota' } } },
    { version: 1, expression: { kind: 'binary', operation: 'fake', left: { kind: 'column', column: 'quota' }, right: { kind: 'column', column: 'score' } } },
    { version: 1, expression: { kind: 'conditional', condition: { kind: 'fixed', type: 'boolean', value: true }, then: { kind: 'column', column: 'quota' } } },
    { version: 1, expression: { kind: 'range', selector: { kind: 'column', column: 'quota' }, branches: [], otherwise: { kind: 'column', column: 'score' } } },
    { version: 1, expression: { kind: 'range', selector: { kind: 'column', column: 'quota' }, branches: [{ cutoff: { kind: 'column', column: 'score' }, result: { kind: 'column', column: 'quota' } }], otherwise: { kind: 'column', column: 'score' } } },
    { version: 1, expression: { kind: 'range', selector: { kind: 'column', column: 'quota' }, branches: [{ cutoff: { kind: 'fixed', type: 'boolean', value: true }, result: { kind: 'column', column: 'quota' } }], otherwise: { kind: 'column', column: 'score' } } },
    { version: 1, expression: { kind: 'fixed', type: 'ratio', value: 1, extra: true } },
  ]) {
    const result = validateFormulaPayload(bad);
    assert.equal(result.ok, false, inspect(bad));
    assert.ok(result.diagnostics.length > 0);
  }
  const cyclic = { kind: 'unary', operation: 'negate' };
  cyclic.operand = cyclic;
  const cycleResult = validateFormulaExpression(cyclic);
  assert.equal(cycleResult.ok, false);
  assert.ok(cycleResult.diagnostics.some(item => item.message.includes('cycle')));

  // Depth limit: 31 unary wrappers + leaf = depth 32 passes; 32 wrappers fails.
  const depthAt = `${'-'.repeat(formulaLimits.depth - 1)}1`;
  assert.equal(parseFormula(depthAt).ok, true);
  const depthBeyond = `${'-'.repeat(formulaLimits.depth)}1`;
  assert.equal(parseFormula(depthBeyond).ok, false);
  assert.equal(parseFormula(depthBeyond).diagnostics[0].code, 'formula-limit');

  // A unary root increases the balanced tree from 255 to exactly 256 nodes.
  const balanced = levels => levels === 1 ? '1' : `(${balanced(levels - 1)} + ${balanced(levels - 1)})`;
  const nodeLimit = `-${balanced(8)}`;
  const atNodeLimit = bindOk(nodeLimit, ctx).expression;
  assert.equal(validateFormulaExpression(atNodeLimit).ok, true);
  const tooMany = parseFormula(`-${nodeLimit}`);
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.diagnostics[0].code, 'formula-limit');
  assert.equal(validateFormulaExpression({ kind: 'unary', operation: 'negate', operand: atNodeLimit }).diagnostics[0].code, 'formula-limit');

  // Text length limit is inclusive.
  const padded = `${' '.repeat(formulaLimits.textLength - 1)}1`;
  assert.equal(parseFormula(padded).ok, true);
  const tooLong = parseFormula(`${' '.repeat(formulaLimits.textLength)}1`);
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.diagnostics[0].code, 'formula-limit');

  // Range branch limit is inclusive: 32 rows pass, 33 fail at the parse boundary.
  const rangeText = count => `RANGE([score], ${Array.from({ length: count }, (_, index) => `${0.01 * (index + 1)}, 1`).join(', ')}, 0)`;
  assert.equal(parseFormula(rangeText(formulaLimits.rangeBranches)).ok, true);
  assert.equal(parseFormula(rangeText(formulaLimits.rangeBranches + 1)).ok, false);
  assert.equal(parseFormula(rangeText(formulaLimits.rangeBranches + 1)).diagnostics[0].code, 'formula-limit');
  const tooManyBranchesPayload = {
    version: 1,
    expression: { kind: 'range', selector: { kind: 'column', column: 'score' },
      branches: Array.from({ length: formulaLimits.rangeBranches + 1 }, () => ({ cutoff: { kind: 'fixed', type: 'ratio', value: 1 }, result: { kind: 'fixed', type: 'ratio', value: 1 } })),
      otherwise: { kind: 'fixed', type: 'ratio', value: 0 } },
  };
  assert.equal(validateFormulaPayload(tooManyBranchesPayload).ok, false);

  // Deep serialized tree limit is consistent with authoring.
  let deep = { kind: 'fixed', type: 'ratio', value: 1 };
  for (let index = 0; index < formulaLimits.depth; index++) deep = { kind: 'unary', operation: 'negate', operand: deep };
  assert.equal(validateFormulaExpression(deep).ok, false);
  const options = formulaOperations;
  assert.equal(options.unary.sqrt.call, 'SQRT');
  assert.equal(options.binary.ne.aliases.includes('!='), true);
});

test('binding and preparation resolve references once and evaluation uses only the ID reader', () => {
  const ctx = context();
  const compiled = compileFormula('[quota] + {global_ratio} * 2', ctx, { outputColumn: 'result' });
  assert.equal(compiled.ok, true);
  assert.deepEqual(compiled.prepared.type, { type: 'ratio' });
  assert.equal(compiled.prepared.outputColumn, 'result');
  // Mutating settings after preparation does not change prepared constants or tree.
  ctx.variables[0].value = 0.1;
  ctx.columns[0].label = 'Renamed';
  assert.equal(evaluateFormula(compiled.prepared, id => id === 'quota' ? 5 : undefined), 6.2);
  assert.deepEqual(compiled.prepared.dependencies, { columns: ['quota'], variables: ['g_ratio'] });
  assert.throws(() => evaluateFormula({ type: { type: 'ratio' }, dependencies: { columns: [], variables: [] } }, () => 1));
  const parsed = parseFormula('[quota]');
  const bound = bindFormula(parsed.raw, context());
  assert.equal(bound.ok, true);
  assert.equal(formatFormula(bound.expression, ctx), '[Renamed]');
  assert.deepEqual(bindOk('[Renamed]', ctx).expression, bound.expression);
  assert.equal(formatFormula(bound.expression, { columns: [], variables: [] }), 'COLUMN_ID("quota")');
});

test('saved negative ratio leaves, unary minus, and unlabeled references reopen as the same tree', () => {
  const ctx = context({ columns: [{ id: 'blank-label', label: '', type: 'ratio' }] });
  const negative = { kind: 'fixed', type: 'ratio', value: -1 };
  for (const [expression, expected] of [
    [negative, 'RATIO(-1)'],
    [{ ...negative, value: -0 }, 'RATIO(-0)'],
    [{ kind: 'unary', operation: 'negate', operand: { ...negative, value: 1 } }, '-1'],
    [{ kind: 'unary', operation: 'negate', operand: negative }, '-RATIO(-1)'],
    [{ kind: 'column', column: 'blank-label' }, 'COLUMN_ID("blank-label")'],
  ]) {
    assert.equal(validateFormulaPayload({ version: formulaVersion, expression }).ok, true);
    assert.equal(formatFormula(expression, ctx), expected);
    assert.deepEqual(bindOk(expected, ctx).expression, expression);
  }
});

test('canonical formatting keeps formulas at the text limit reopenable and rejects oversized saved literals', () => {
  const atLimit = `"${'x'.repeat(formulaLimits.textLength - 6)}"==""`;
  assert.equal(atLimit.length, formulaLimits.textLength);
  assert.equal(roundTrip(atLimit), atLimit);
  const savedText = { kind: 'fixed', type: 'text', value: 'x'.repeat(formulaLimits.textLength - 2) };
  assert.equal(validateFormulaExpression(savedText).ok, true);
  assert.equal(validateFormulaExpression({ ...savedText, value: savedText.value + 'x' }).diagnostics[0].code, 'formula-limit');
  const ctx = context({ columns: [{ id: 'x', label: 'x'.repeat(formulaLimits.textLength), type: 'ratio' }] });
  const formula = compileFormula('COLUMN_ID("x")', ctx);
  assert.equal(formula.ok, true);
  assert.equal(formatFormula(formula.expression, ctx), 'COLUMN_ID("x")');
});

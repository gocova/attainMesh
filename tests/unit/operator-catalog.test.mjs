import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultProgramParameters, operatorCatalog, operatorDetails } from '../../src/ui/operator-catalog.ts';

test('rail classification matches the audited new-draft routes', () => {
  const jsonOperators = [
    'source', 'constant', 'table.column', 'publish',
    'allocate', 'group.sum', 'allocate.table', 'group.sum.table', 'lookup', 'table.lookup', 'consume',
    'table.range', 'table.select', 'table.add-column', 'table.rename-column', 'table.remove-column', 'table.change-type',
  ];
  assert.equal(operatorCatalog.length, 42);
  assert.deepEqual(operatorCatalog.filter(item => item.usesJsonParameters).map(item => item.operation), jsonOperators);
});

test('program defaults retain legacy table commands even when the rail uses a typed editor', () => {
  assert.deepEqual(defaultProgramParameters('table.add-row'), { command: { kind: 'add-row', rowId: '' } });
  assert.equal(operatorDetails('table.add-row').usesJsonParameters, false);
  assert.equal(defaultProgramParameters('table.calculate-column').command.formula.version, 1);
  assert.equal(operatorDetails('table.calculate-column').usesJsonParameters, false);
  assert.deepEqual(defaultProgramParameters('publish'), {});
  assert.equal(operatorDetails('publish').usesJsonParameters, true);
  assert.equal(defaultProgramParameters('multiply'), undefined);
});

test('Program Inspector markers follow creation routes, including program operators with table-prefixed names', () => {
  assert.equal(operatorCatalog.filter(item => item.usesProgramEditor).length, 25);
  assert.equal(operatorCatalog.filter(item => item.usesProgramEditor && item.usesJsonParameters).length, 11);
  for (const operation of ['add', 'table.source', 'table.view', 'table.column', 'table.lookup', 'generator.draw']) {
    assert.equal(operatorDetails(operation).usesProgramEditor, true, operation);
  }
  for (const operation of ['table.calculate-column', 'table.generate-column', 'table.select', 'table.group-by', 'table.join', 'table.edit-cells']) {
    assert.equal(operatorDetails(operation).usesProgramEditor, false, operation);
  }
});
